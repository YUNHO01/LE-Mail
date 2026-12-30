use crate::error::AppError;
use crate::middleware::auth::{AdminUser, PlatformAdminUser};
use crate::services::smtp_ingestion::INBOUND_QUEUE_KEY;
use crate::services::worker_pool::{STATS_COMPLETED_KEY, STATS_FAILED_KEY};
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::Json;
use chrono::{DateTime, Duration as ChronoDuration, FixedOffset, NaiveDateTime, Utc};
use serde::Deserialize;
use sqlx::Row;
use std::collections::HashMap;
use std::sync::OnceLock;
use std::time::Instant;
use sysinfo::{Pid, System};

static START_TIME: OnceLock<Instant> = OnceLock::new();

pub fn init_start_time() {
    let _ = START_TIME.get_or_init(Instant::now);
}

pub fn current_uptime_secs() -> u64 {
    START_TIME.get().map(|t| t.elapsed().as_secs()).unwrap_or(0)
}

async fn fetch_queue_stats(state: &AppState) -> serde_json::Value {
    let mut waiting: i64 = 0;
    let mut completed: i64 = 0;
    let mut failed: i64 = 0;

    if let Some(mut conn) = state.redis.clone() {
        waiting = redis::cmd("LLEN")
            .arg(INBOUND_QUEUE_KEY)
            .query_async(&mut conn)
            .await
            .unwrap_or(0);
        completed = redis::cmd("GET")
            .arg(STATS_COMPLETED_KEY)
            .query_async::<Option<String>>(&mut conn)
            .await
            .ok()
            .flatten()
            .and_then(|s| s.parse().ok())
            .unwrap_or(0);
        failed = redis::cmd("GET")
            .arg(STATS_FAILED_KEY)
            .query_async::<Option<String>>(&mut conn)
            .await
            .ok()
            .flatten()
            .and_then(|s| s.parse().ok())
            .unwrap_or(0);
    }

    serde_json::json!({
        "queueName": "inbound-mail",
        "isPaused": false,
        "counts": {
            "waiting": waiting,
            "active": 0,
            "completed": completed,
            "failed": failed,
            "delayed": 0,
        }
    })
}

async fn fetch_imap_stats(state: &AppState) -> serde_json::Value {
    let mut imap_active: i64 = 0;
    let mut imap_max: i64 = 0;
    let mut imap_healthy = false;
    let mut imap_instances: Vec<serde_json::Value> = Vec::new();

    if let Some(mut conn) = state.redis.clone() {
        let now_ms = Utc::now().timestamp_millis();
        let active_ids = redis::cmd("ZRANGEBYSCORE")
            .arg("imap:stats:instances")
            .arg(now_ms - 15_000)
            .arg("+inf")
            .query_async::<Vec<String>>(&mut conn)
            .await
            .unwrap_or_default();

        if !active_ids.is_empty() {
            let mut pipe = redis::pipe();
            for inst_id in &active_ids {
                pipe.cmd("HGETALL")
                    .arg(format!("imap:stats:instance:{inst_id}"));
            }
            if let Ok(maps) = pipe
                .query_async::<Vec<HashMap<String, String>>>(&mut conn)
                .await
            {
                for m in maps {
                    if m.is_empty() {
                        continue;
                    }
                    let hb_ms = parse_hash_i64(&m, "heartbeat_ms");
                    if hb_ms > 0 && (now_ms - hb_ms) < 15_000 {
                        let active = parse_hash_i64(&m, "active_connections");
                        let max_conn = parse_hash_i64(&m, "max_connections");
                        let inst_id = m.get("instance_id").cloned().unwrap_or_default();
                        imap_active += active;
                        imap_max += max_conn;
                        imap_healthy = true;
                        imap_instances.push(serde_json::json!({
                            "instanceId": inst_id,
                            "activeConnections": active,
                            "maxConnections": max_conn,
                            "isHealthy": true,
                        }));
                    }
                }
            }
        }

        if imap_instances.is_empty() {
            if let Ok(vals) = redis::cmd("MGET")
                .arg("imap:stats:active_connections")
                .arg("imap:stats:max_connections")
                .arg("imap:stats:heartbeat")
                .query_async::<Vec<Option<String>>>(&mut conn)
                .await
            {
                let hb_ms = vals
                    .get(2)
                    .and_then(|v| v.as_deref())
                    .and_then(|s| s.parse::<i64>().ok())
                    .unwrap_or(0);
                imap_healthy = hb_ms > 0 && (now_ms - hb_ms) < 15_000;
                if imap_healthy {
                    imap_active = vals
                        .first()
                        .and_then(|v| v.as_deref())
                        .and_then(|s| s.parse().ok())
                        .unwrap_or(0);
                }
                imap_max = vals
                    .get(1)
                    .and_then(|v| v.as_deref())
                    .and_then(|s| s.parse().ok())
                    .unwrap_or(1000);
            }
        }
    }

    if imap_max == 0 {
        imap_max = 1000;
    }

    serde_json::json!({
        "activeConnections": imap_active,
        "maxConnections": imap_max,
        "isHealthy": imap_healthy,
        "instanceCount": imap_instances.len().max(usize::from(imap_healthy)),
        "instances": imap_instances,
    })
}

async fn fetch_clamav_status(state: &AppState) -> serde_json::Value {
    let mut enabled = false;
    let mut host = "127.0.0.1".to_string();
    let mut port: u64 = 3310;

    if let Some(mut conn) = state.redis.clone() {
        if let Ok(Some(raw)) = redis::cmd("GET")
            .arg("lemail:config:spam_policy")
            .query_async::<Option<String>>(&mut conn)
            .await
        {
            if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) {
                enabled = parsed
                    .get("clamavEnabled")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                if let Some(h) = parsed.get("clamavHost").and_then(|v| v.as_str()) {
                    if !h.is_empty() {
                        host = h.to_string();
                    }
                }
                if let Some(p) = parsed.get("clamavPort").and_then(|v| v.as_u64()) {
                    port = p;
                }
            }
        }
    }

    let started = Instant::now();
    let is_healthy = if enabled {
        tokio::time::timeout(
            std::time::Duration::from_secs(1),
            tokio::net::TcpStream::connect(format!("{host}:{port}")),
        )
        .await
        .is_ok_and(|r| r.is_ok())
    } else {
        false
    };
    let latency_ms = started.elapsed().as_millis() as u64;

    serde_json::json!({
        "enabled": enabled,
        "host": host,
        "port": port,
        "isHealthy": is_healthy,
        "latencyMs": latency_ms,
    })
}

fn fetch_process_metrics() -> (u64, u64) {
    let mut sys = System::new();
    let pid = Pid::from_u32(std::process::id());
    sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);
    let proc_mem_mb = sys
        .process(pid)
        .map(|p| p.memory() / (1024 * 1024))
        .unwrap_or(0);
    let uptime_secs = START_TIME.get().map(|t| t.elapsed().as_secs()).unwrap_or(0);
    (proc_mem_mb, uptime_secs)
}

#[utoipa::path(
    get,
    path = "/api/admin/monitoring/queue",
    tag = "Monitoring",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "메일 큐 작업 현황 (PLATFORM_ADMIN 전용)"))
)]
pub async fn get_queue_stats(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(fetch_queue_stats(&state).await))
}

async fn fetch_api_cluster_metrics(state: &AppState) -> (u64, u64, Vec<serde_json::Value>) {
    let (local_mem_mb, local_uptime) = fetch_process_metrics();
    let local_inst_id = crate::services::distributed_lock::instance_id();

    let mut api_instances: Vec<serde_json::Value> = Vec::new();
    let mut total_mem_mb: u64 = 0;
    let mut max_uptime: u64 = 0;

    if let Some(mut conn) = state.redis.clone() {
        let now_ms = Utc::now().timestamp_millis();
        let active_ids = redis::cmd("ZRANGEBYSCORE")
            .arg("infra:api:instances")
            .arg(now_ms - 120_000)
            .arg("+inf")
            .query_async::<Vec<String>>(&mut conn)
            .await
            .unwrap_or_default();

        if !active_ids.is_empty() {
            let mut pipe = redis::pipe();
            for inst_id in &active_ids {
                pipe.cmd("HGETALL")
                    .arg(format!("infra:api:heartbeat:{inst_id}"));
            }
            if let Ok(maps) = pipe
                .query_async::<Vec<HashMap<String, String>>>(&mut conn)
                .await
            {
                for m in maps {
                    if m.is_empty() {
                        continue;
                    }
                    let inst_id = m.get("instance_id").cloned().unwrap_or_default();
                    let mem_mb = parse_hash_i64(&m, "mem_mb").max(0) as u64;
                    let cpu_pct = (parse_hash_i64(&m, "cpu_tenths") as f64 / 10.0 * 10.0).round() / 10.0;
                    let uptime = parse_hash_i64(&m, "uptime_secs").max(0) as u64;
                    total_mem_mb += mem_mb;
                    max_uptime = max_uptime.max(uptime);
                    api_instances.push(serde_json::json!({
                        "instanceId": inst_id,
                        "memMb": mem_mb,
                        "cpuPct": cpu_pct,
                        "uptimeSeconds": uptime,
                    }));
                }
            }
        }
    }

    if api_instances.is_empty() {
        total_mem_mb = local_mem_mb;
        max_uptime = local_uptime;
        api_instances.push(serde_json::json!({
            "instanceId": local_inst_id,
            "memMb": local_mem_mb,
            "cpuPct": 0.0,
            "uptimeSeconds": local_uptime,
        }));
    }

    (total_mem_mb, max_uptime, api_instances)
}

#[utoipa::path(
    get,
    path = "/api/platform/monitoring/infra",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "플랫폼 공용 인프라 실시간 모니터링 (PLATFORM_ADMIN 전용)"))
)]
pub async fn get_platform_infra_overview(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let (queue_stats, imap_stats, clamav_stats, (total_mem_mb, uptime_secs, api_instances)) =
        tokio::join!(
            fetch_queue_stats(&state),
            fetch_imap_stats(&state),
            fetch_clamav_status(&state),
            fetch_api_cluster_metrics(&state),
        );

    Ok(Json(serde_json::json!({
        "uptimeSeconds": uptime_secs,
        "instanceCount": api_instances.len(),
        "apiInstances": api_instances,
        "memory": {
            "rssMb": total_mem_mb,
            "heapUsedMb": total_mem_mb,
            "heapTotalMb": total_mem_mb,
        },
        "queue": queue_stats,
        "imap": imap_stats,
        "clamav": clamav_stats,
    })))
}

#[utoipa::path(
    get,
    path = "/api/admin/monitoring/overview",
    tag = "Monitoring",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "테넌트별 메일 및 사서함 모니터링 통계"))
)]
pub async fn get_system_overview(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let tid = &admin.tenant_id;

    let total_mails: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ?")
        .bind(tid)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    let processed_mails: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `status` = 'PROCESSED'",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let failed_mails: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `status` = 'FAILED'",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let active_mailboxes: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mailbox` WHERE `tenant_id` = ? AND `is_active` = TRUE",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let total_quarantined: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `status` = 'QUARANTINED'",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    let today_total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND DATE(`created_at`) = CURDATE()",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_processed: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `status` = 'PROCESSED' AND DATE(`created_at`) = CURDATE()",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_failed: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `status` = 'FAILED' AND DATE(`created_at`) = CURDATE()",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_inbound_total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `direction` = 'INBOUND' AND DATE(`created_at`) = CURDATE()",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_inbound_failed: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `direction` = 'INBOUND' AND `status` = 'FAILED' AND DATE(`created_at`) = CURDATE()",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_outbound_total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `direction` = 'OUTBOUND' AND DATE(`created_at`) = CURDATE()",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_outbound_failed: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `direction` = 'OUTBOUND' AND `status` = 'FAILED' AND DATE(`created_at`) = CURDATE()",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_quarantined: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `status` = 'QUARANTINED' AND DATE(`created_at`) = CURDATE()",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_spam_blocked: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `direction` = 'INBOUND' AND DATE(`created_at`) = CURDATE() AND (`status` = 'QUARANTINED' OR `spam_score` >= 5.0)",
    )
    .bind(tid)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    let spam_block_rate = if today_inbound_total > 0 {
        ((today_spam_blocked as f64 / today_inbound_total as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    Ok(Json(serde_json::json!({
        "todayMails": {
            "todayTotal": today_total,
            "todayProcessed": today_processed,
            "todayFailed": today_failed,
            "todayInboundTotal": today_inbound_total,
            "todayInboundFailed": today_inbound_failed,
            "todayOutboundTotal": today_outbound_total,
            "todayOutboundFailed": today_outbound_failed,
            "todayQuarantined": today_quarantined,
            "todaySpamBlocked": today_spam_blocked,
            "todaySpamRate": spam_block_rate,
        },
        "mailSummary": {
            "totalMails": total_mails,
            "processedMails": processed_mails,
            "failedMails": failed_mails,
            "activeMailboxes": active_mailboxes,
        },
        "spamSecurity": {
            "totalQuarantined": total_quarantined,
            "todayQuarantined": today_quarantined,
            "todaySpamBlocked": today_spam_blocked,
            "spamBlockRate": spam_block_rate,
        }
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitoringRangeQuery {
    pub range: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitoringErrorsQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub status: Option<String>,
    pub search: Option<String>,
}

fn parse_range_config(range: Option<&str>) -> (&'static str, i64, i64) {
    // (normalized_range, total_minutes, step_minutes) — max 3d (4320m)
    match range.unwrap_or("1h") {
        "15m" => ("15m", 15, 1),
        "1h" => ("1h", 60, 1),
        "6h" => ("6h", 360, 5),
        "24h" => ("24h", 1440, 15),
        "2d" => ("2d", 2880, 30),
        "3d" => ("3d", 4320, 60),
        _ => ("1h", 60, 1),
    }
}

fn parse_hash_i64(map: &HashMap<String, String>, key: &str) -> i64 {
    map.get(key)
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0)
}

/// Aggregates per-instance system metric hashes for a single minute bucket
/// into `(avg_cpu_tenths, total_mem_mb, reporting_instance_count)`.
fn aggregate_minute_sys_metrics(inst_maps: &[HashMap<String, String>]) -> Option<(i64, i64, usize)> {
    let mut cpu_sum: i64 = 0;
    let mut mem_sum: i64 = 0;
    let mut count: usize = 0;
    for m in inst_maps {
        if m.is_empty() {
            continue;
        }
        cpu_sum += parse_hash_i64(m, "cpu_tenths");
        mem_sum += parse_hash_i64(m, "mem_mb");
        count += 1;
    }
    if count == 0 {
        None
    } else {
        Some((cpu_sum / count as i64, mem_sum, count))
    }
}

#[utoipa::path(
    get,
    path = "/api/platform/monitoring/traffic",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "API 트래픽 및 시스템 리소스 시계열 메트릭 (Redis 기반, 최대 3일)"))
)]
pub async fn get_platform_monitoring_traffic(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Query(query): Query<MonitoringRangeQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let (range_label, total_mins, step_mins) = parse_range_config(query.range.as_deref());
    let now = Utc::now();
    let kst = FixedOffset::east_opt(9 * 3600).unwrap();

    // Build minute timestamps oldest -> newest
    let mut minute_times = Vec::with_capacity(total_mins as usize);
    for offset in (0..total_mins).rev() {
        minute_times.push(now - ChronoDuration::minutes(offset));
    }

    let mut api_maps: Vec<HashMap<String, String>> = vec![HashMap::new(); minute_times.len()];
    let mut sys_agg: Vec<Option<(i64, i64, usize)>> = vec![None; minute_times.len()];
    let mut active_instances: Vec<String> = Vec::new();

    if let Some(mut conn) = state.redis.clone() {
        let cutoff_ts = now.timestamp() - (total_mins * 60) - 120;
        active_instances = redis::cmd("ZRANGEBYSCORE")
            .arg("metrics:sys:instances")
            .arg(cutoff_ts)
            .arg("+inf")
            .query_async::<Vec<String>>(&mut conn)
            .await
            .unwrap_or_default();

        let mut pipe = redis::pipe();
        for dt in &minute_times {
            let bucket = dt.format("%Y%m%d%H%M").to_string();
            pipe.cmd("HGETALL").arg(format!("metrics:api:min:{bucket}"));
            if active_instances.is_empty() {
                pipe.cmd("HGETALL").arg(format!("metrics:sys:min:{bucket}"));
            } else {
                for inst in &active_instances {
                    pipe.cmd("HGETALL")
                        .arg(format!("metrics:sys:min:{bucket}:{inst}"));
                }
            }
        }

        let sys_per_min = active_instances.len().max(1);
        let stride = 1 + sys_per_min;
        if let Ok(results) = pipe
            .query_async::<Vec<HashMap<String, String>>>(&mut conn)
            .await
        {
            for (idx, chunk) in results.chunks(stride).enumerate() {
                if let Some(api_m) = chunk.first() {
                    api_maps[idx] = api_m.clone();
                }
                if chunk.len() > 1 {
                    sys_agg[idx] = aggregate_minute_sys_metrics(&chunk[1..]);
                }
            }
        }
    }

    let mut total_requests: i64 = 0;
    let mut total_s2xx: i64 = 0;
    let mut total_s3xx: i64 = 0;
    let mut total_s4xx: i64 = 0;
    let mut total_s5xx: i64 = 0;
    let mut total_latency_sum: i64 = 0;

    let mut series = Vec::new();
    let step = step_mins as usize;

    for (chunk_idx, dt_chunk) in minute_times.chunks(step).enumerate() {
        let start_idx = chunk_idx * step;
        let mut c_total: i64 = 0;
        let mut c_2xx: i64 = 0;
        let mut c_3xx: i64 = 0;
        let mut c_4xx: i64 = 0;
        let mut c_5xx: i64 = 0;
        let mut c_lat_sum: i64 = 0;
        let mut cpu_sum: i64 = 0;
        let mut mem_sum: i64 = 0;
        let mut sys_samples: i64 = 0;

        for i in 0..dt_chunk.len() {
            let api_m = &api_maps[start_idx + i];
            c_total += parse_hash_i64(api_m, "total");
            c_2xx += parse_hash_i64(api_m, "s2xx");
            c_3xx += parse_hash_i64(api_m, "s3xx");
            c_4xx += parse_hash_i64(api_m, "s4xx");
            c_5xx += parse_hash_i64(api_m, "s5xx");
            c_lat_sum += parse_hash_i64(api_m, "latency_sum_ms");

            if let Some((cpu_tenths, mem_mb, _inst_cnt)) = sys_agg[start_idx + i] {
                cpu_sum += cpu_tenths;
                mem_sum += mem_mb;
                sys_samples += 1;
            }
        }

        total_requests += c_total;
        total_s2xx += c_2xx;
        total_s3xx += c_3xx;
        total_s4xx += c_4xx;
        total_s5xx += c_5xx;
        total_latency_sum += c_lat_sum;

        let bucket_dt = dt_chunk.last().copied().unwrap_or(now);
        let kst_dt = bucket_dt.with_timezone(&kst);
        let label = if total_mins >= 2880 {
            kst_dt.format("%m/%d %H:%M").to_string()
        } else {
            kst_dt.format("%H:%M").to_string()
        };

        let avg_latency_ms = if c_total > 0 {
            (c_lat_sum as f64 / c_total as f64 * 10.0).round() / 10.0
        } else {
            0.0
        };
        let cpu_pct = if sys_samples > 0 {
            ((cpu_sum as f64 / sys_samples as f64) / 10.0 * 10.0).round() / 10.0
        } else {
            0.0
        };
        let mem_mb = if sys_samples > 0 {
            mem_sum / sys_samples
        } else {
            0
        };

        series.push(serde_json::json!({
            "timestamp": bucket_dt.to_rfc3339(),
            "label": label,
            "total": c_total,
            "s2xx": c_2xx,
            "s3xx": c_3xx,
            "s4xx": c_4xx,
            "s5xx": c_5xx,
            "avgLatencyMs": avg_latency_ms,
            "cpuPct": cpu_pct,
            "memMb": mem_mb,
        }));
    }

    let total_errors = total_s4xx + total_s5xx;
    let error_rate_pct = if total_requests > 0 {
        ((total_errors as f64 / total_requests as f64) * 10000.0).round() / 100.0
    } else {
        0.0
    };
    let avg_latency_ms = if total_requests > 0 {
        ((total_latency_sum as f64 / total_requests as f64) * 10.0).round() / 10.0
    } else {
        0.0
    };
    let current_rpm = api_maps
        .last()
        .map(|m| parse_hash_i64(m, "total"))
        .unwrap_or(0);

    Ok(Json(serde_json::json!({
        "range": range_label,
        "stepMinutes": step_mins,
        "activeInstances": active_instances,
        "summary": {
            "totalRequests": total_requests,
            "s2xx": total_s2xx,
            "s3xx": total_s3xx,
            "s4xx": total_s4xx,
            "s5xx": total_s5xx,
            "totalErrors": total_errors,
            "errorRatePct": error_rate_pct,
            "avgLatencyMs": avg_latency_ms,
            "currentRpm": current_rpm,
        },
        "series": series,
    })))
}

#[utoipa::path(
    get,
    path = "/api/platform/monitoring/usage",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "엔드포인트별 API 호출 사용량 및 오류율 Top N (Redis 기반, 최대 3일)"))
)]
pub async fn get_platform_monitoring_usage(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Query(query): Query<MonitoringRangeQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let days: i64 = match query.range.as_deref() {
        Some("2d") => 2,
        Some("3d") => 3,
        _ => 1,
    };

    let now = Utc::now();
    let mut totals: HashMap<String, i64> = HashMap::new();
    let mut errors: HashMap<String, i64> = HashMap::new();

    if let Some(mut conn) = state.redis.clone() {
        let mut pipe = redis::pipe();
        for d in 0..days {
            let day_str = (now - ChronoDuration::days(d)).format("%Y%m%d").to_string();
            pipe.cmd("HGETALL").arg(format!("metrics:api:route:{day_str}"));
            pipe.cmd("HGETALL").arg(format!("metrics:api:route_err:{day_str}"));
        }
        if let Ok(results) = pipe
            .query_async::<Vec<HashMap<String, String>>>(&mut conn)
            .await
        {
            for chunk in results.chunks(2) {
                if let Some(t_map) = chunk.first() {
                    for (k, v) in t_map {
                        if let Ok(cnt) = v.parse::<i64>() {
                            *totals.entry(k.clone()).or_insert(0) += cnt;
                        }
                    }
                }
                if let Some(e_map) = chunk.get(1) {
                    for (k, v) in e_map {
                        if let Ok(cnt) = v.parse::<i64>() {
                            *errors.entry(k.clone()).or_insert(0) += cnt;
                        }
                    }
                }
            }
        }
    }

    let mut items: Vec<(String, i64, i64)> = totals
        .into_iter()
        .map(|(route, total)| {
            let err = errors.get(&route).copied().unwrap_or(0);
            (route, total, err)
        })
        .collect();

    items.sort_by(|a, b| b.1.cmp(&a.1));
    items.truncate(20);

    let list: Vec<serde_json::Value> = items
        .into_iter()
        .map(|(route, total, err)| {
            let (method, path) = route.split_once(' ').unwrap_or(("GET", &route));
            let err_rate = if total > 0 {
                ((err as f64 / total as f64) * 10000.0).round() / 100.0
            } else {
                0.0
            };
            serde_json::json!({
                "route": route,
                "method": method,
                "path": path,
                "totalCalls": total,
                "errorCalls": err,
                "errorRatePct": err_rate,
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "days": days,
        "items": list,
    })))
}

fn row_timestamp_to_iso(row: &sqlx::mysql::MySqlRow, col: &str) -> String {
    if let Ok(Some(dt)) = row.try_get::<Option<DateTime<Utc>>, _>(col) {
        return dt.to_rfc3339();
    }
    if let Ok(Some(naive)) = row.try_get::<Option<NaiveDateTime>, _>(col) {
        return DateTime::<Utc>::from_naive_utc_and_offset(naive, Utc).to_rfc3339();
    }
    Utc::now().to_rfc3339()
}

#[utoipa::path(
    get,
    path = "/api/platform/monitoring/errors",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "최근 15일간 API 오류 로그 목록 조회"))
)]
pub async fn list_platform_monitoring_errors(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Query(query): Query<MonitoringErrorsQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let page = query.page.unwrap_or(1).max(1);
    let limit = query.limit.unwrap_or(20).clamp(1, 100);
    let offset = (page - 1) * limit;

    let status_filter = query.status.as_deref().unwrap_or("all");
    let search_pattern = query
        .search
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let mut where_clauses = vec!["`created_at` >= DATE_SUB(NOW(), INTERVAL 15 DAY)".to_string()];
    match status_filter {
        "4xx" => where_clauses.push("`status_code` >= 400 AND `status_code` < 500".to_string()),
        "5xx" => where_clauses.push("`status_code` >= 500".to_string()),
        _ => {}
    }
    if search_pattern.is_some() {
        where_clauses.push(
            "(`route_pattern` LIKE ? OR `request_path` LIKE ? OR `error_message` LIKE ? OR `request_id` LIKE ?)"
                .to_string(),
        );
    }

    let where_sql = where_clauses.join(" AND ");
    let count_sql = format!("SELECT COUNT(*) FROM `api_error_logs` WHERE {where_sql}");
    let list_sql = format!(
        "SELECT `id`, `request_id`, `method`, `route_pattern`, `request_path`, `status_code`,
                `error_type`, `error_message`, `latency_ms`, `client_ip`, `created_at`
         FROM `api_error_logs`
         WHERE {where_sql}
         ORDER BY `created_at` DESC
         LIMIT ? OFFSET ?"
    );

    let mut count_q = sqlx::query_scalar::<_, i64>(&count_sql);
    let mut list_q = sqlx::query(&list_sql);
    if let Some(ref pat) = search_pattern {
        count_q = count_q.bind(pat).bind(pat).bind(pat).bind(pat);
        list_q = list_q.bind(pat).bind(pat).bind(pat).bind(pat);
    }
    list_q = list_q.bind(limit).bind(offset);

    let total = count_q.fetch_one(&state.db).await.unwrap_or(0);
    let rows = list_q.fetch_all(&state.db).await.unwrap_or_default();

    let items: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.try_get::<String, _>("id").unwrap_or_default(),
                "requestId": r.try_get::<String, _>("request_id").unwrap_or_default(),
                "method": r.try_get::<String, _>("method").unwrap_or_default(),
                "routePattern": r.try_get::<String, _>("route_pattern").unwrap_or_default(),
                "requestPath": r.try_get::<String, _>("request_path").unwrap_or_default(),
                "statusCode": r.try_get::<u16, _>("status_code").unwrap_or(500),
                "errorType": r.try_get::<String, _>("error_type").unwrap_or_default(),
                "errorMessage": r.try_get::<String, _>("error_message").unwrap_or_default(),
                "latencyMs": r.try_get::<u32, _>("latency_ms").unwrap_or(0),
                "clientIp": r.try_get::<Option<String>, _>("client_ip").ok().flatten(),
                "createdAt": row_timestamp_to_iso(&r, "created_at"),
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
    })))
}

#[utoipa::path(
    get,
    path = "/api/platform/monitoring/errors/{id}",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "API 오류 단건 상세 조회"))
)]
pub async fn get_platform_monitoring_error_detail(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query(
        "SELECT `id`, `request_id`, `method`, `route_pattern`, `request_path`, `status_code`,
                `error_type`, `error_message`, `latency_ms`, `client_ip`, `user_agent`, `created_at`
         FROM `api_error_logs`
         WHERE `id` = ?",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("오류 로그를 찾을 수 없습니다.".to_string()))?;

    Ok(Json(serde_json::json!({
        "id": row.try_get::<String, _>("id").unwrap_or_default(),
        "requestId": row.try_get::<String, _>("request_id").unwrap_or_default(),
        "method": row.try_get::<String, _>("method").unwrap_or_default(),
        "routePattern": row.try_get::<String, _>("route_pattern").unwrap_or_default(),
        "requestPath": row.try_get::<String, _>("request_path").unwrap_or_default(),
        "statusCode": row.try_get::<u16, _>("status_code").unwrap_or(500),
        "errorType": row.try_get::<String, _>("error_type").unwrap_or_default(),
        "errorMessage": row.try_get::<String, _>("error_message").unwrap_or_default(),
        "latencyMs": row.try_get::<u32, _>("latency_ms").unwrap_or(0),
        "clientIp": row.try_get::<Option<String>, _>("client_ip").ok().flatten(),
        "userAgent": row.try_get::<Option<String>, _>("user_agent").ok().flatten(),
        "createdAt": row_timestamp_to_iso(&row, "created_at"),
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_aggregate_minute_sys_metrics_multi_instance() {
        let mut m1 = HashMap::new();
        m1.insert("cpu_tenths".to_string(), "120".to_string()); // 12.0%
        m1.insert("mem_mb".to_string(), "256".to_string());

        let mut m2 = HashMap::new();
        m2.insert("cpu_tenths".to_string(), "240".to_string()); // 24.0%
        m2.insert("mem_mb".to_string(), "512".to_string());

        let empty: HashMap<String, String> = HashMap::new();
        let res = aggregate_minute_sys_metrics(&[m1, empty, m2]);
        assert_eq!(res, Some((180, 768, 2)));
    }

    #[test]
    fn test_aggregate_minute_sys_metrics_empty() {
        let empty: HashMap<String, String> = HashMap::new();
        assert_eq!(aggregate_minute_sys_metrics(&[empty]), None);
    }
}
