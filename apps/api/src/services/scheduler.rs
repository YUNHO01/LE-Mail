use crate::services::distributed_lock::DistributedLockGuard;
use crate::state::AppState;
use chrono::Utc;
use sqlx::Row;
use std::time::Duration;

pub fn start_background_schedulers(state: AppState) {
    // 0. Daily storage reconciliation (runs at most once per day on startup)
    let st_reconcile = state.clone();
    tokio::spawn(async move {
        if let Some(lock) = DistributedLockGuard::try_acquire(
            &st_reconcile.db,
            &st_reconcile.redis,
            "scheduler:storage_daily_reconcile",
            Duration::from_secs(600),
        )
        .await
        {
            let storage = st_reconcile.storage_service().await;
            crate::services::entitlement::reconcile_all_tenants_daily(&st_reconcile.db, &storage).await;
            lock.release().await;
        }
    });

    // 1. Expired mail backup cleanup (every 1 hour)
    let st_backup = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(3600));
        loop {
            interval.tick().await;
            let Some(lock) = DistributedLockGuard::try_acquire(
                &st_backup.db,
                &st_backup.redis,
                "scheduler:backup_cleanup",
                Duration::from_secs(300),
            )
            .await
            else {
                continue;
            };
            if let Ok(rows) = sqlx::query(
                "SELECT `id`, `file_path` FROM `mail_backup` WHERE `expires_at` <= NOW() AND `status` <> 'EXPIRED'",
            )
            .fetch_all(&st_backup.db)
            .await
            {
                for r in rows {
                    let id: String = r.try_get("id").unwrap_or_default();
                    if let Ok(Some(fp)) = r.try_get::<Option<String>, _>("file_path") {
                        let _ = std::fs::remove_file(fp);
                    }
                    let _ = sqlx::query(
                        "UPDATE `mail_backup` SET `status` = 'EXPIRED', `file_path` = NULL WHERE `id` = ?",
                    )
                    .bind(&id)
                    .execute(&st_backup.db)
                    .await;
                }
            }
            lock.release().await;
        }
    });

    // 2. Calendar reminder ticker (every 60s)
    let st_cal = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(60));
        loop {
            interval.tick().await;
            if let Ok(rows) = sqlx::query(
                "SELECT ce.`id`, ce.`user_id`, ce.`title`, ce.`start_at`, ce.`location`, ce.`reminder_channel`,
                        u.`email`, u.`name`, u.`push_enabled`
                 FROM `calendar_event` ce
                 INNER JOIN `user` u ON u.`id` = ce.`user_id`
                 WHERE ce.`reminder_minutes_before` IS NOT NULL
                   AND ce.`reminder_sent_at` IS NULL
                   AND ce.`start_at` <= DATE_ADD(NOW(), INTERVAL ce.`reminder_minutes_before` MINUTE)
                   AND ce.`start_at` >= DATE_SUB(NOW(), INTERVAL 1 DAY)",
            )
            .fetch_all(&st_cal.db)
            .await
            {
                for r in rows {
                    let eid: String = r.try_get("id").unwrap_or_default();
                    let uid: String = r.try_get("user_id").unwrap_or_default();
                    let title: String = r.try_get("title").unwrap_or_default();
                    let location: String = r
                        .try_get::<Option<String>, _>("location")
                        .ok()
                        .flatten()
                        .unwrap_or_default();
                    let channel: String = r
                        .try_get::<Option<String>, _>("reminder_channel")
                        .ok()
                        .flatten()
                        .unwrap_or_else(|| "BOTH".to_string());
                    let user_email: String = r.try_get("email").unwrap_or_default();
                    let push_enabled: bool = r.try_get("push_enabled").unwrap_or(true);
                    let start_str = r
                        .try_get::<Option<chrono::NaiveDateTime>, _>("start_at")
                        .ok()
                        .flatten()
                        .map(|d| {
                            let kst = chrono::FixedOffset::east_opt(9 * 3600).unwrap();
                            chrono::DateTime::<Utc>::from_naive_utc_and_offset(d, Utc)
                                .with_timezone(&kst)
                                .format("%Y-%m-%d %H:%M")
                                .to_string()
                        })
                        .unwrap_or_default();

                    let claimed = sqlx::query(
                        "UPDATE `calendar_event` SET `reminder_sent_at` = NOW() WHERE `id` = ? AND `reminder_sent_at` IS NULL",
                    )
                    .bind(&eid)
                    .execute(&st_cal.db)
                    .await
                    .map(|res| res.rows_affected() > 0)
                    .unwrap_or(false);
                    if !claimed {
                        continue;
                    }

                    if (channel == "PUSH" || channel == "BOTH") && push_enabled {
                        let body_txt = if location.trim().is_empty() {
                            format!("시작 시각: {start_str}")
                        } else {
                            format!("{start_str} · {location}")
                        };
                        let push_payload = serde_json::json!({
                            "type": "CALENDAR_REMINDER",
                            "title": format!("📅 일정 알림: {title}"),
                            "body": body_txt,
                            "url": "/mail/calendar",
                        });
                        let _ = crate::services::webpush::send_web_push_to_user(
                            &st_cal.db,
                            &st_cal.crypto,
                            &uid,
                            &push_payload,
                        )
                        .await;
                    }

                    if channel == "EMAIL" || channel == "BOTH" {
                        if let Ok(Some(inbox_row)) = sqlx::query(
                            "SELECT `id`, `uidnext` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'INBOX' LIMIT 1",
                        )
                        .bind(&uid)
                        .fetch_optional(&st_cal.db)
                        .await
                        {
                            let msg_id = uuid::Uuid::new_v4().to_string();
                            let subj = format!("[일정 알림] {title}");
                            let loc_line = if location.trim().is_empty() {
                                String::new()
                            } else {
                                format!("\r\n장소: {location}")
                            };
                            let eml_bytes = user_email
                                .trim()
                                .parse::<lettre::Address>()
                                .ok()
                                .and_then(|to_addr| {
                                    "noreply@lemail.local"
                                        .parse::<lettre::Address>()
                                        .ok()
                                        .map(|from_addr| (from_addr, to_addr))
                                })
                                .and_then(|(from_addr, to_addr)| {
                                    lettre::Message::builder()
                                        .from(lettre::message::Mailbox::new(
                                            Some("LEMail Calendar".to_string()),
                                            from_addr,
                                        ))
                                        .to(lettre::message::Mailbox::new(None, to_addr))
                                        .subject(&subj)
                                        .header(lettre::message::header::ContentType::TEXT_PLAIN)
                                        .body(format!(
                                            "일정 '{title}' 시작 알림입니다.\r\n시작 시각: {start_str}{loc_line}\r\n"
                                        ))
                                        .ok()
                                        .map(|m| m.formatted())
                                })
                                .unwrap_or_else(|| {
                                    format!(
                                        "From: LEMail Calendar <noreply@lemail.local>\r\nTo: <{user_email}>\r\nSubject: {subj}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n일정 '{title}' 시작 알림입니다.\r\n시작 시각: {start_str}{loc_line}\r\n"
                                    )
                                    .into_bytes()
                                });
                            let storage = st_cal.storage_service().await;
                            let eml_key = crate::services::storage::StorageService::tenant_eml_key(
                                crate::db::DEFAULT_TENANT_ID,
                                &msg_id,
                            );
                            if let Ok(eml_storage_path) = storage.put_object(&eml_key, &eml_bytes, "message/rfc822").await {
                                let _ = sqlx::query(
                                    "INSERT INTO `mail_message` (`id`, `direction`, `sender`, `subject`, `raw_file_path`, `status`) VALUES (?, 'INBOUND', 'noreply@lemail.local', ?, ?, 'PROCESSED')",
                                )
                                .bind(&msg_id)
                                .bind(&subj)
                                .bind(&eml_storage_path)
                                .execute(&st_cal.db)
                                .await;
                                let fid: String = inbox_row.try_get("id").unwrap_or_default();
                                let uidnext: u32 = inbox_row.try_get("uidnext").unwrap_or(1);
                                let _ = sqlx::query(
                                    "INSERT INTO `user_mail` (`id`, `user_id`, `folder_id`, `message_id`, `uid`) VALUES (?, ?, ?, ?, ?)",
                                )
                                .bind(uuid::Uuid::new_v4().to_string())
                                .bind(&uid)
                                .bind(&fid)
                                .bind(&msg_id)
                                .bind(uidnext)
                                .execute(&st_cal.db)
                                .await;
                                let _ = sqlx::query("UPDATE `mail_folder` SET `uidnext` = `uidnext` + 1 WHERE `id` = ?")
                                    .bind(&fid)
                                    .execute(&st_cal.db)
                                    .await;
                            }
                        }
                    }

                    if let Some(ref redis_client) = st_cal.redis {
                        let mut conn = redis_client.clone();
                        let evt = serde_json::json!({
                            "type": "CALENDAR_REMINDER",
                            "eventId": eid,
                            "title": title,
                            "channel": channel,
                        });
                        let _: Result<(), _> = redis::cmd("PUBLISH")
                            .arg(format!("mailbox:events:{uid}"))
                            .arg(evt.to_string())
                            .query_async(&mut conn)
                            .await;
                    }
                }
            }
        }
    });

    // 3. API error logs retention cleanup (keep 15 days max, run every 1 hour)
    let st_err_logs = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(3600));
        loop {
            interval.tick().await;
            let Some(lock) = DistributedLockGuard::try_acquire(
                &st_err_logs.db,
                &st_err_logs.redis,
                "scheduler:api_error_logs_prune",
                Duration::from_secs(300),
            )
            .await
            else {
                continue;
            };
            loop {
                match sqlx::query(
                    "DELETE FROM `api_error_logs` WHERE `created_at` < DATE_SUB(NOW(), INTERVAL 15 DAY) LIMIT 5000",
                )
                .execute(&st_err_logs.db)
                .await
                {
                    Ok(res) if res.rows_affected() >= 5000 => continue,
                    Ok(_) => break,
                    Err(e) => {
                        tracing::debug!("Failed to prune api_error_logs: {}", e);
                        break;
                    }
                }
            }
            lock.release().await;
        }
    });

    // 4. Visitor PII retention purge & NO_SHOW ticker (every 1 hour)
    let st_visitor = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(3600));
        loop {
            interval.tick().await;
            let Some(lock) = DistributedLockGuard::try_acquire(
                &st_visitor.db,
                &st_visitor.redis,
                "scheduler:visitor_retention_purge",
                Duration::from_secs(300),
            )
            .await
            else {
                continue;
            };
            let _ = sqlx::query(
                "UPDATE `visitor_requests` SET `status` = 'NO_SHOW'
                 WHERE `status` = 'APPROVED' AND `planned_end_at` < DATE_SUB(NOW(), INTERVAL 2 HOUR)",
            )
            .execute(&st_visitor.db)
            .await;

            if let Err(e) = crate::services::visitor_notifier::purge_expired_visitor_pii(&st_visitor.db).await {
                tracing::debug!("Failed to purge expired visitor PII: {}", e);
            }
            lock.release().await;
        }
    });

    // 5. Drive 30-day trash purge & expired upload session cleanup (every 24 hours)
    let st_drive = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(86400));
        loop {
            interval.tick().await;
            let Some(lock) = DistributedLockGuard::try_acquire(
                &st_drive.db,
                &st_drive.redis,
                "scheduler:drive_trash_purge",
                Duration::from_secs(600),
            )
            .await
            else {
                continue;
            };
            crate::routes::drive::purge_expired_drive_trash_and_sessions(&st_drive).await;
            lock.release().await;
        }
    });

    // 6. Tenant leave auto-grant scheduler (checks every 60s against each tenant's timezone & run_hour/run_minute)
    let st_leave_batch = state;
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(60));
        loop {
            interval.tick().await;
            crate::services::leave_batch::run_due_leave_batches(&st_leave_batch.db).await;
        }
    });
}
