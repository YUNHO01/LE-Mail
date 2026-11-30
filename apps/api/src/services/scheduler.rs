use crate::state::AppState;
use chrono::Utc;
use sqlx::Row;
use std::time::Duration;

pub fn start_background_schedulers(state: AppState) {
    // 1. Expired mail backup cleanup (every 1 hour)
    let st_backup = state.clone();
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(3600));
        loop {
            interval.tick().await;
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

                    let _ = sqlx::query("UPDATE `calendar_event` SET `reminder_sent_at` = NOW() WHERE `id` = ?")
                        .bind(&eid)
                        .execute(&st_cal.db)
                        .await;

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
                            let eml = format!(
                                "From: LEMail Calendar <noreply@lemail.local>\r\nTo: <{user_email}>\r\nSubject: {subj}\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n일정 '{title}' 시작 알림입니다.\r\n시작 시각: {start_str}{loc_line}\r\n"
                            );
                            let now_utc = Utc::now();
                            let eml_dir = std::path::PathBuf::from(&st_cal.config.smtp.archive_dir)
                                .join(now_utc.format("%Y").to_string())
                                .join(now_utc.format("%m").to_string())
                                .join(now_utc.format("%d").to_string());
                            let _ = std::fs::create_dir_all(&eml_dir);
                            let eml_path = eml_dir.join(format!("{msg_id}.eml"));
                            if std::fs::write(&eml_path, eml.as_bytes()).is_ok() {
                                let _ = sqlx::query(
                                    "INSERT INTO `mail_message` (`id`, `direction`, `sender`, `subject`, `raw_file_path`, `status`) VALUES (?, 'INBOUND', 'noreply@lemail.local', ?, ?, 'PROCESSED')",
                                )
                                .bind(&msg_id)
                                .bind(&subj)
                                .bind(eml_path.to_string_lossy().to_string())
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

    // 3. AMS auto-sync scheduler (checks every 60s)
    let st_ams = state;
    tokio::spawn(async move {
        let mut interval = tokio::time::interval(Duration::from_secs(60));
        let mut last_sync = Utc::now() - chrono::Duration::hours(24);
        loop {
            interval.tick().await;
            let enabled = sqlx::query_scalar::<_, String>(
                "SELECT `value` FROM `system_settings` WHERE `key` = 'AMS_SYNC_ENABLED' LIMIT 1",
            )
            .fetch_optional(&st_ams.db)
            .await
            .ok()
            .flatten()
            .is_some_and(|v| v == "true" || v == "1");
            if !enabled {
                continue;
            }
            let mins = sqlx::query_scalar::<_, String>(
                "SELECT `value` FROM `system_settings` WHERE `key` = 'AMS_SYNC_INTERVAL_MINUTES' LIMIT 1",
            )
            .fetch_optional(&st_ams.db)
            .await
            .ok()
            .flatten()
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(60)
            .clamp(5, 1440);
            if Utc::now() - last_sync >= chrono::Duration::minutes(mins) {
                last_sync = Utc::now();
                let admin = crate::middleware::auth::AdminUser(crate::middleware::auth::AuthUser {
                    id: "scheduler".to_string(),
                    email: "scheduler@localhost".to_string(),
                    name: "AMS Scheduler".to_string(),
                    role: "SYSTEM_ADMIN".to_string(),
                    is_active: true,
                });
                if let Err(e) = crate::routes::org::pull_sync(admin, axum::extract::State(st_ams.clone())).await {
                    tracing::warn!("AMS auto-sync failed: {:?}", e);
                }
            }
        }
    });
}
