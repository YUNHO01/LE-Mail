use chrono::Utc;
use redis::aio::ConnectionManager;
use sqlx::MySqlPool;
use std::time::Duration;
use sysinfo::{Pid, System};
use tokio::sync::mpsc;
use uuid::Uuid;

/// 3 days retention in seconds (3 * 24 * 60 * 60)
pub const METRICS_TTL_SECS: i64 = 259_200;

#[derive(Debug, Clone)]
pub struct MetricsEvent {
    pub request_id: String,
    pub method: String,
    pub route_pattern: String,
    pub raw_uri: String,
    pub status_code: u16,
    pub latency_ms: u64,
    pub error_type: Option<String>,
    pub error_message: Option<String>,
    pub client_ip: Option<String>,
    pub user_agent: Option<String>,
}

fn is_sensitive_key(key: &str) -> bool {
    let lower = key.to_ascii_lowercase();
    matches!(
        lower.as_str(),
        "password"
            | "passwd"
            | "pwd"
            | "token"
            | "access_token"
            | "refresh_token"
            | "secret"
            | "jwt"
            | "apikey"
            | "api_key"
            | "credential"
            | "authorization"
            | "cookie"
            | "session"
            | "passkey"
            | "key"
            | "code"
    ) || lower.contains("password")
        || lower.contains("token")
        || lower.contains("secret")
        || lower.contains("apikey")
        || lower.contains("api_key")
}

/// Strip or redact sensitive query parameters from URI paths before storing error logs.
pub fn sanitize_request_path(raw_uri: &str, route_pattern: &str) -> String {
    let (path, query) = match raw_uri.split_once('?') {
        Some((p, q)) => (p, Some(q)),
        None => (raw_uri, None),
    };

    // Never store query parameters on auth/security endpoints
    if route_pattern.starts_with("/api/auth")
        || route_pattern.contains("password")
        || route_pattern.contains("passkey")
        || route_pattern.contains("license")
    {
        return truncate_str(path, 512);
    }

    let Some(q) = query else {
        return truncate_str(path, 512);
    };

    let sanitized_pairs: Vec<String> = q
        .split('&')
        .filter(|part| !part.is_empty())
        .map(|part| match part.split_once('=') {
            Some((k, v)) => {
                if is_sensitive_key(k) {
                    format!("{k}=[REDACTED]")
                } else {
                    format!("{k}={v}")
                }
            }
            None => part.to_string(),
        })
        .collect();

    if sanitized_pairs.is_empty() {
        truncate_str(path, 512)
    } else {
        truncate_str(&format!("{path}?{}", sanitized_pairs.join("&")), 512)
    }
}

/// Redact Bearer tokens or inline secrets from error messages.
pub fn sanitize_error_message(msg: &str) -> String {
    let mut out = msg.to_string();
    // Redact Bearer tokens if accidentally echoed
    if let Some(idx) = out.to_ascii_lowercase().find("bearer ") {
        let end = out[idx + 7..]
            .find(|c: char| c.is_whitespace() || c == ',' || c == ';')
            .map(|e| idx + 7 + e)
            .unwrap_or(out.len());
        out.replace_range(idx + 7..end, "[REDACTED]");
    }
    truncate_str(&out, 2000)
}

fn truncate_str(s: &str, max_chars: usize) -> String {
    if s.chars().count() <= max_chars {
        s.to_string()
    } else {
        s.chars().take(max_chars).collect()
    }
}

pub fn start_metrics_collector(
    db: MySqlPool,
    redis: Option<ConnectionManager>,
) -> mpsc::Sender<MetricsEvent> {
    let (tx, mut rx) = mpsc::channel::<MetricsEvent>(2048);

    // 1. Async event consumer (Redis counters + MySQL error logs only)
    let redis_ev = redis.clone();
    tokio::spawn(async move {
        while let Some(ev) = rx.recv().await {
            let now = Utc::now();
            let min_bucket = now.format("%Y%m%d%H%M").to_string();
            let day_bucket = now.format("%Y%m%d").to_string();

            // Record API call counts & latency ONLY in Redis
            if let Some(mut conn) = redis_ev.clone() {
                let min_key = format!("metrics:api:min:{min_bucket}");
                let route_key = format!("metrics:api:route:{day_bucket}");
                let route_field = format!("{} {}", ev.method, ev.route_pattern);

                let status_field = match ev.status_code {
                    200..=299 => "s2xx",
                    300..=399 => "s3xx",
                    400..=499 => "s4xx",
                    500..=599 => "s5xx",
                    _ => "sother",
                };

                let mut pipe = redis::pipe();
                pipe.cmd("HINCRBY").arg(&min_key).arg("total").arg(1).ignore();
                pipe.cmd("HINCRBY").arg(&min_key).arg(status_field).arg(1).ignore();
                pipe.cmd("HINCRBY")
                    .arg(&min_key)
                    .arg("latency_sum_ms")
                    .arg(ev.latency_ms as i64)
                    .ignore();
                pipe.cmd("EXPIRE").arg(&min_key).arg(METRICS_TTL_SECS).ignore();

                pipe.cmd("HINCRBY")
                    .arg(&route_key)
                    .arg(&route_field)
                    .arg(1)
                    .ignore();
                pipe.cmd("EXPIRE").arg(&route_key).arg(METRICS_TTL_SECS).ignore();

                if ev.status_code >= 400 {
                    let err_route_key = format!("metrics:api:route_err:{day_bucket}");
                    pipe.cmd("HINCRBY")
                        .arg(&err_route_key)
                        .arg(&route_field)
                        .arg(1)
                        .ignore();
                    pipe.cmd("EXPIRE")
                        .arg(&err_route_key)
                        .arg(METRICS_TTL_SECS)
                        .ignore();
                }

                if let Err(e) = pipe.query_async::<()>(&mut conn).await {
                    tracing::debug!("Redis metrics pipeline error: {}", e);
                }
            }

            // Persist ONLY error detail logs (>= 400) to MySQL, excluding security data
            if ev.status_code >= 400 {
                let id = Uuid::new_v4().to_string();
                let sanitized_path = sanitize_request_path(&ev.raw_uri, &ev.route_pattern);
                let error_type = ev
                    .error_type
                    .unwrap_or_else(|| format!("HTTP {}", ev.status_code));
                let error_message = sanitize_error_message(
                    ev.error_message
                        .as_deref()
                        .unwrap_or("Request failed"),
                );
                let ua = ev.user_agent.map(|u| truncate_str(&u, 255));
                let ip = ev.client_ip.map(|i| truncate_str(&i, 64));
                let route_pattern = truncate_str(&ev.route_pattern, 255);
                let method = truncate_str(&ev.method, 16);

                if let Err(e) = sqlx::query(
                    "INSERT INTO `api_error_logs`
                     (`id`, `request_id`, `method`, `route_pattern`, `request_path`, `status_code`, `error_type`, `error_message`, `latency_ms`, `client_ip`, `user_agent`)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(&id)
                .bind(&ev.request_id)
                .bind(&method)
                .bind(&route_pattern)
                .bind(&sanitized_path)
                .bind(ev.status_code)
                .bind(&error_type)
                .bind(&error_message)
                .bind(ev.latency_ms as u32)
                .bind(&ip)
                .bind(&ua)
                .execute(&db)
                .await
                {
                    tracing::debug!("Failed to insert api_error_logs: {}", e);
                }
            }
        }
    });

    // 2. Periodic system resource snapshot (every 60s) into Redis (3-day TTL)
    let redis_sys = redis;
    tokio::spawn(async move {
        let mut sys = System::new();
        let pid = Pid::from_u32(std::process::id());
        // Initial refresh so subsequent cpu_usage() has a baseline
        sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);

        let mut interval = tokio::time::interval(Duration::from_secs(60));
        loop {
            interval.tick().await;
            sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);
            let (cpu_pct, mem_mb) = sys
                .process(pid)
                .map(|p| {
                    let cpu = (p.cpu_usage() * 10.0).round() as i64; // tenths of a percent
                    let mem = (p.memory() / (1024 * 1024)) as i64;
                    (cpu, mem)
                })
                .unwrap_or((0, 0));

            if let Some(mut conn) = redis_sys.clone() {
                let now_utc = Utc::now();
                let min_bucket = now_utc.format("%Y%m%d%H%M").to_string();
                let now_ts = now_utc.timestamp();
                let now_ms = now_utc.timestamp_millis();
                let cutoff_ts = now_ts - METRICS_TTL_SECS;
                let inst_id = crate::services::distributed_lock::instance_id();
                let sys_key = format!("metrics:sys:min:{min_bucket}:{inst_id}");
                let hb_key = format!("infra:api:heartbeat:{inst_id}");
                let uptime_secs = crate::routes::monitoring::current_uptime_secs();

                let mut pipe = redis::pipe();
                pipe.cmd("HSET")
                    .arg(&sys_key)
                    .arg("cpu_tenths")
                    .arg(cpu_pct)
                    .arg("mem_mb")
                    .arg(mem_mb)
                    .ignore();
                pipe.cmd("EXPIRE")
                    .arg(&sys_key)
                    .arg(METRICS_TTL_SECS)
                    .ignore();
                pipe.cmd("ZADD")
                    .arg("metrics:sys:instances")
                    .arg(now_ts)
                    .arg(inst_id)
                    .ignore();
                pipe.cmd("ZREMRANGEBYSCORE")
                    .arg("metrics:sys:instances")
                    .arg("-inf")
                    .arg(cutoff_ts)
                    .ignore();
                pipe.cmd("EXPIRE")
                    .arg("metrics:sys:instances")
                    .arg(METRICS_TTL_SECS)
                    .ignore();
                pipe.cmd("HSET")
                    .arg(&hb_key)
                    .arg("instance_id")
                    .arg(inst_id)
                    .arg("mem_mb")
                    .arg(mem_mb)
                    .arg("cpu_tenths")
                    .arg(cpu_pct)
                    .arg("uptime_secs")
                    .arg(uptime_secs)
                    .arg("heartbeat_ms")
                    .arg(now_ms)
                    .ignore();
                pipe.cmd("EXPIRE")
                    .arg(&hb_key)
                    .arg(120)
                    .ignore();
                pipe.cmd("ZADD")
                    .arg("infra:api:instances")
                    .arg(now_ms)
                    .arg(inst_id)
                    .ignore();
                pipe.cmd("ZREMRANGEBYSCORE")
                    .arg("infra:api:instances")
                    .arg("-inf")
                    .arg(now_ms - 120_000)
                    .ignore();
                let _ = pipe.query_async::<()>(&mut conn).await;
            }
        }
    });

    tx
}
