use crate::error::AppError;
use crate::middleware::auth::AdminUser;
use crate::services::smtp_ingestion::INBOUND_QUEUE_KEY;
use crate::services::worker_pool::{STATS_COMPLETED_KEY, STATS_FAILED_KEY};
use crate::state::AppState;
use axum::extract::State;
use axum::Json;
use chrono::Utc;
use std::sync::OnceLock;
use std::time::Instant;
use sysinfo::{Pid, System};

static START_TIME: OnceLock<Instant> = OnceLock::new();

pub fn init_start_time() {
    let _ = START_TIME.get_or_init(Instant::now);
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

#[utoipa::path(
    get,
    path = "/api/admin/monitoring/queue",
    tag = "Monitoring",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "메일 큐 작업 현황"))
)]
pub async fn get_queue_stats(
    _admin: AdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    Ok(Json(fetch_queue_stats(&state).await))
}

#[utoipa::path(
    get,
    path = "/api/admin/monitoring/overview",
    tag = "Monitoring",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "시스템 리소스 및 메일 통계 통합 개요"))
)]
pub async fn get_system_overview(
    _admin: AdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let queue_stats = fetch_queue_stats(&state).await;

    // IMAP metrics from Redis
    let mut imap_active: i64 = 0;
    let mut imap_max: i64 = 1000;
    let mut imap_healthy = false;
    if let Some(mut conn) = state.redis.clone() {
        if let Ok(vals) = redis::cmd("MGET")
            .arg("imap:stats:active_connections")
            .arg("imap:stats:max_connections")
            .arg("imap:stats:heartbeat")
            .query_async::<Vec<Option<String>>>(&mut conn)
            .await
        {
            let now_ms = Utc::now().timestamp_millis();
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

    // Mail statistics
    let total_mails: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `mail_message`")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    let processed_mails: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `mail_message` WHERE `status` = 'PROCESSED'")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let failed_mails: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `mail_message` WHERE `status` = 'FAILED'")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let active_mailboxes: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `mailbox` WHERE `is_active` = TRUE")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let total_quarantined: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `mail_message` WHERE `status` = 'QUARANTINED'")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);

    let today_total: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `mail_message` WHERE DATE(`created_at`) = CURDATE()")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let today_processed: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `status` = 'PROCESSED' AND DATE(`created_at`) = CURDATE()",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_failed: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `status` = 'FAILED' AND DATE(`created_at`) = CURDATE()",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_inbound_total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `direction` = 'INBOUND' AND DATE(`created_at`) = CURDATE()",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_inbound_failed: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `direction` = 'INBOUND' AND `status` = 'FAILED' AND DATE(`created_at`) = CURDATE()",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_outbound_total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `direction` = 'OUTBOUND' AND DATE(`created_at`) = CURDATE()",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_outbound_failed: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `direction` = 'OUTBOUND' AND `status` = 'FAILED' AND DATE(`created_at`) = CURDATE()",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_quarantined: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `status` = 'QUARANTINED' AND DATE(`created_at`) = CURDATE()",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let today_spam_blocked: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `direction` = 'INBOUND' AND DATE(`created_at`) = CURDATE() AND (`status` = 'QUARANTINED' OR `spam_score` >= 5.0)",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    let spam_block_rate = if today_inbound_total > 0 {
        ((today_spam_blocked as f64 / today_inbound_total as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    let mut sys = System::new();
    let pid = Pid::from_u32(std::process::id());
    sys.refresh_processes(sysinfo::ProcessesToUpdate::Some(&[pid]), true);
    let proc_mem_mb = sys
        .process(pid)
        .map(|p| p.memory() / (1024 * 1024))
        .unwrap_or(0);
    let uptime_secs = START_TIME.get().map(|t| t.elapsed().as_secs()).unwrap_or(0);

    Ok(Json(serde_json::json!({
        "uptimeSeconds": uptime_secs,
        "memory": {
            "rssMb": proc_mem_mb,
            "heapUsedMb": proc_mem_mb,
            "heapTotalMb": proc_mem_mb,
        },
        "queue": queue_stats,
        "imap": {
            "activeConnections": imap_active,
            "maxConnections": imap_max,
            "isHealthy": imap_healthy,
        },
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
