use crate::config::AppConfig;
use crate::crypto::CryptoService;
use crate::services::smtp_ingestion::{InboundMailJob, INBOUND_QUEUE_KEY};
use crate::services::storage::StorageService;
use mail_parser::MimeHeaders;
use redis::aio::ConnectionManager;
use sqlx::{MySqlPool, Row};
use std::fs;
use std::sync::Arc;
use tokio::sync::{mpsc, Mutex, RwLock};

pub const STATS_COMPLETED_KEY: &str = "lemail:stats:completed";
pub const STATS_FAILED_KEY: &str = "lemail:stats:failed";

async fn process_inbound_job(
    pool: &MySqlPool,
    redis_mgr: &Option<ConnectionManager>,
    crypto: &Arc<CryptoService>,
    storage_lock: &Arc<RwLock<StorageService>>,
    spool_cleanup: bool,
    job: InboundMailJob,
) {
    let raw_bytes = match fs::read(&job.spool_path) {
        Ok(b) => b,
        Err(e) => {
            tracing::error!("Worker failed reading spool {}: {}", job.spool_path, e);
            let _ = sqlx::query(
                "UPDATE `mail_message` SET `status` = 'FAILED', `failure_reason` = ? WHERE `id` = ?",
            )
            .bind(format!("Spool read error: {e}"))
            .bind(&job.message_id)
            .execute(pool)
            .await;
            return;
        }
    };

    // Archive EML permanently via StorageService
    let storage = storage_lock.read().await.clone();
    let eml_key = StorageService::tenant_eml_key(&job.tenant_id, &job.message_id);
    let stored_path = match storage.put_object(&eml_key, &raw_bytes, "message/rfc822").await {
        Ok(p) => {
            if spool_cleanup {
                let _ = fs::remove_file(&job.spool_path);
            }
            p
        }
        Err(e) => {
            tracing::warn!("Worker failed storing EML via StorageService ({}): {}", job.message_id, e);
            job.spool_path.clone()
        }
    };

    let parsed = mail_parser::MessageParser::default().parse(&raw_bytes);
    let subject = parsed
        .as_ref()
        .and_then(|m| m.subject())
        .unwrap_or("(제목 없음)")
        .chars()
        .take(500)
        .collect::<String>();
    let rfc_msg_id = parsed
        .as_ref()
        .and_then(|m| m.message_id())
        .map(|s| s.chars().take(255).collect::<String>());
    let sender_display = parsed
        .as_ref()
        .and_then(|m| m.from())
        .and_then(|addrs| addrs.first())
        .and_then(|addr| {
            addr.name()
                .map(|n| n.trim().to_string())
                .filter(|n| !n.is_empty())
                .or_else(|| addr.address().map(|a| a.to_string()))
        })
        .unwrap_or_else(|| job.sender.clone());

    // Check global/sender blacklist
    let is_blacklisted: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `spam_rules` WHERE `type` = 'BLACKLIST' AND `user_id` IS NULL AND (`pattern` = ? OR ? LIKE CONCAT('%@', `pattern`))",
    )
    .bind(&job.sender)
    .bind(&job.sender)
    .fetch_one(pool)
    .await
    .unwrap_or(0);

    let (msg_status, target_folder_type, spam_score) = if is_blacklisted > 0 {
        ("PROCESSED", "SPAM", 100.0_f32)
    } else {
        ("PROCESSED", "INBOX", 0.0_f32)
    };

    let _ = sqlx::query(
        "UPDATE `mail_message` SET `subject` = ?, `message_id` = ?, `raw_file_path` = ?, `status` = ?, `spam_score` = ? WHERE `id` = ?",
    )
    .bind(&subject)
    .bind(&rfc_msg_id)
    .bind(&stored_path)
    .bind(msg_status)
    .bind(spam_score)
    .bind(&job.message_id)
    .execute(pool)
    .await;

    // Extract & store attachments
    let mut total_att_bytes: i64 = 0;
    if let Some(ref msg) = parsed {
        for (idx, att) in msg.attachments().enumerate() {
            let filename = att
                .attachment_name()
                .unwrap_or(&format!("attachment_{idx}"))
                .chars()
                .take(255)
                .collect::<String>();
            let safe_name = filename.replace(['/', '\\', '\0'], "_");
            let contents = att.contents();
            let ctype = att
                .content_type()
                .map(|ct| match &ct.c_subtype {
                    Some(sub) => format!("{}/{}", ct.c_type, sub),
                    None => ct.c_type.to_string(),
                })
                .unwrap_or_else(|| "application/octet-stream".to_string());
            let att_id = uuid::Uuid::new_v4().to_string();
            let obj_key = StorageService::tenant_mail_attachment_key(
                &job.tenant_id,
                &job.message_id,
                &att_id,
                &safe_name,
            );
            if let Ok(storage_path) = storage.put_object(&obj_key, contents, &ctype).await {
                total_att_bytes += contents.len() as i64;
                let _ = sqlx::query(
                    "INSERT INTO `mail_attachment` (`id`, `tenant_id`, `message_id`, `filename`, `content_type`, `size_bytes`, `storage_path`) VALUES (?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(att_id)
                .bind(&job.tenant_id)
                .bind(&job.message_id)
                .bind(&safe_name)
                .bind(&ctype)
                .bind(contents.len() as i64)
                .bind(storage_path)
                .execute(pool)
                .await;
            }
        }
    }

    // Deliver to each recipient's mailbox folder
    for rcpt in &job.recipients {
        let user_row = sqlx::query("SELECT `id`, `tenant_id` FROM `user` WHERE `email` = ? LIMIT 1")
            .bind(rcpt)
            .fetch_optional(pool)
            .await
            .ok()
            .flatten();

        let Some(user_row) = user_row else { continue };
        let user_id: String = user_row.try_get("id").unwrap_or_default();
        let user_tenant_id: String = user_row
            .try_get::<String, _>("tenant_id")
            .unwrap_or_else(|_| job.tenant_id.clone());

        let folder_row = sqlx::query(
            "SELECT `id`, `uidnext` FROM `mail_folder` WHERE `user_id` = ? AND `type` = ? LIMIT 1",
        )
        .bind(&user_id)
        .bind(target_folder_type)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();

        let Some(folder_row) = folder_row else { continue };
        let folder_id: String = folder_row.try_get("id").unwrap_or_default();
        let uidnext: u32 = folder_row.try_get("uidnext").unwrap_or(1);

        let um_id = uuid::Uuid::new_v4().to_string();
        let insert_res = sqlx::query(
            "INSERT INTO `user_mail` (`id`, `tenant_id`, `user_id`, `folder_id`, `message_id`, `uid`) VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(um_id)
        .bind(&user_tenant_id)
        .bind(&user_id)
        .bind(&folder_id)
        .bind(&job.message_id)
        .bind(uidnext)
        .execute(pool)
        .await;

        if insert_res.is_ok() {
            let _ = sqlx::query("UPDATE `mail_folder` SET `uidnext` = `uidnext` + 1 WHERE `id` = ?")
                .bind(&folder_id)
                .execute(pool)
                .await;
            let msg_logical_bytes = (raw_bytes.len() as i64) + total_att_bytes;
            crate::services::entitlement::adjust_service_storage_usage_db(
                pool,
                &user_tenant_id,
                "MAIL",
                msg_logical_bytes,
                1,
            )
            .await;

            if target_folder_type == "INBOX" {
                if let Some(mut conn) = redis_mgr.clone() {
                    let evt = serde_json::json!({
                        "type": "NEW_MAIL",
                        "mailId": job.message_id,
                        "subject": subject,
                        "sender": job.sender,
                    });
                    let _: Result<(), _> = redis::cmd("PUBLISH")
                        .arg(format!("mailbox:events:{user_id}"))
                        .arg(evt.to_string())
                        .query_async(&mut conn)
                        .await;
                }

                let push_db = pool.clone();
                let push_crypto = crypto.clone();
                let push_uid = user_id.clone();
                let sender_for_push = sender_display.clone();
                let subject_for_push = subject.clone();
                let msg_id_for_push = job.message_id.clone();
                let folder_id_for_push = folder_id.clone();
                tokio::spawn(async move {
                    let prefs = sqlx::query(
                        "SELECT `push_enabled`, `push_preview_enabled` FROM `user` WHERE `id` = ? LIMIT 1",
                    )
                    .bind(&push_uid)
                    .fetch_optional(&push_db)
                    .await
                    .ok()
                    .flatten();
                    let enabled: bool = prefs
                        .as_ref()
                        .map(|r| r.try_get("push_enabled").unwrap_or(true))
                        .unwrap_or(true);
                    if !enabled {
                        return;
                    }
                    let preview_enabled: bool = prefs
                        .as_ref()
                        .map(|r| r.try_get("push_preview_enabled").unwrap_or(true))
                        .unwrap_or(true);
                    let (push_title, push_body) = if preview_enabled {
                        (format!("새 메일: {}", sender_for_push), subject_for_push)
                    } else {
                        ("새 메일 도착".to_string(), "새로운 메일이 도착했습니다.".to_string())
                    };
                    let push_payload = serde_json::json!({
                        "type": "NEW_MAIL",
                        "title": push_title,
                        "body": push_body,
                        "messageId": msg_id_for_push,
                        "folderId": folder_id_for_push,
                        "url": format!("/mail/{}", msg_id_for_push),
                        "tag": format!("mail-{}", msg_id_for_push),
                    });
                    let _ = crate::services::webpush::send_web_push_to_user(
                        &push_db,
                        &push_crypto,
                        &push_uid,
                        &push_payload,
                    )
                    .await;
                });
            }
        }
    }

    if let Some(mut conn) = redis_mgr.clone() {
        let _: Result<i64, _> = redis::cmd("INCR")
            .arg(STATS_COMPLETED_KEY)
            .query_async(&mut conn)
            .await;
    }
}

pub fn start_worker_pool(
    cfg: AppConfig,
    pool: MySqlPool,
    redis_mgr: Option<ConnectionManager>,
    crypto: Arc<CryptoService>,
    storage: Arc<RwLock<StorageService>>,
    fallback_rx: mpsc::Receiver<InboundMailJob>,
) {
    let concurrency = cfg.worker_concurrency.max(1);
    let spool_cleanup = cfg.smtp.spool_cleanup;
    let shared_rx = Arc::new(Mutex::new(fallback_rx));

    tracing::info!("Starting {} inbound mail worker(s)...", concurrency);

    for worker_idx in 0..concurrency {
        let pool_c = pool.clone();
        let redis_c = redis_mgr.clone();
        let crypto_c = crypto.clone();
        let storage_c = storage.clone();
        let rx_c = shared_rx.clone();

        tokio::spawn(async move {
            loop {
                // Prefer Redis list queue when available (non-blocking LPOP so shared ConnectionManager is never blocked)
                if let Some(mut conn) = redis_c.clone() {
                    let res: Result<Option<String>, _> = redis::cmd("LPOP")
                        .arg(INBOUND_QUEUE_KEY)
                        .query_async(&mut conn)
                        .await;
                    if let Ok(Some(payload)) = res {
                        if let Ok(job) = serde_json::from_str::<InboundMailJob>(&payload) {
                            process_inbound_job(
                                &pool_c,
                                &redis_c,
                                &crypto_c,
                                &storage_c,
                                spool_cleanup,
                                job,
                            )
                            .await;
                        }
                        continue;
                    }
                }

                // Fallback in-memory channel
                let maybe_job = {
                    let mut guard = rx_c.lock().await;
                    tokio::time::timeout(std::time::Duration::from_millis(250), guard.recv())
                        .await
                        .ok()
                        .flatten()
                };
                if let Some(job) = maybe_job {
                    process_inbound_job(
                        &pool_c,
                        &redis_c,
                        &crypto_c,
                        &storage_c,
                        spool_cleanup,
                        job,
                    )
                    .await;
                }
            }
        });
        tracing::debug!("Worker #{} initialized", worker_idx);
    }
}
