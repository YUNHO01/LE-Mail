use crate::config::AppConfig;
use redis::aio::ConnectionManager;
use serde::{Deserialize, Serialize};
use sqlx::MySqlPool;
use std::fs;
use std::path::PathBuf;
use std::sync::Arc;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::net::{TcpListener, TcpStream};
use tokio::sync::{mpsc, Semaphore};

pub const INBOUND_QUEUE_KEY: &str = "lemail:inbound:queue";

fn default_tenant_id() -> String {
    crate::db::DEFAULT_TENANT_ID.to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboundMailJob {
    pub message_id: String,
    #[serde(default = "default_tenant_id")]
    pub tenant_id: String,
    pub spool_path: String,
    pub sender: String,
    pub recipients: Vec<String>,
    pub remote_ip: String,
}

fn extract_email_addr(arg: &str) -> String {
    let trimmed = arg.trim();
    if let Some(start) = trimmed.find('<') {
        if let Some(end) = trimmed[start + 1..].find('>') {
            return trimmed[start + 1..start + 1 + end].trim().to_lowercase();
        }
    }
    trimmed.to_lowercase()
}

async fn resolve_local_mailbox_tenant(pool: &MySqlPool, email: &str) -> Option<String> {
    sqlx::query_scalar::<_, String>(
        "SELECT m.`tenant_id`
         FROM `mailbox` m
         LEFT JOIN `tenants` t ON t.`id` = m.`tenant_id`
         WHERE m.`email` = ? AND m.`is_active` = TRUE
           AND (t.`status` IS NULL OR t.`status` = 'ACTIVE')
         LIMIT 1",
    )
    .bind(email)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()
}

async fn is_valid_local_mailbox(pool: &MySqlPool, email: &str) -> bool {
    resolve_local_mailbox_tenant(pool, email).await.is_some()
}

async fn enqueue_job(
    redis_mgr: &Option<ConnectionManager>,
    fallback_tx: &mpsc::Sender<InboundMailJob>,
    job: InboundMailJob,
) {
    if let Some(mut conn) = redis_mgr.clone() {
        if let Ok(payload) = serde_json::to_string(&job) {
            let res: Result<i64, _> = redis::cmd("RPUSH")
                .arg(INBOUND_QUEUE_KEY)
                .arg(&payload)
                .query_async(&mut conn)
                .await;
            if res.is_ok() {
                return;
            }
        }
    }
    let _ = fallback_tx.send(job).await;
}

async fn handle_smtp_client(
    stream: TcpStream,
    remote_ip: String,
    pool: MySqlPool,
    redis_mgr: Option<ConnectionManager>,
    fallback_tx: mpsc::Sender<InboundMailJob>,
    spool_dir: PathBuf,
) {
    let (reader, mut writer) = stream.into_split();
    let mut lines = BufReader::new(reader).lines();

    if writer.write_all(b"220 LEMail ESMTP Ready\r\n").await.is_err() {
        return;
    }

    let mut mail_from: Option<String> = None;
    let mut rcpt_to: Vec<String> = Vec::new();
    let mut in_data = false;
    let mut data_buf = String::new();

    while let Ok(Some(line)) = lines.next_line().await {
        if in_data {
            if line == "." {
                in_data = false;
                let msg_id = uuid::Uuid::new_v4().to_string();
                let spool_file = spool_dir.join(format!("{msg_id}.eml"));
                if let Err(e) = fs::write(&spool_file, data_buf.as_bytes()) {
                    tracing::error!("SMTP spool write failed: {}", e);
                    let _ = writer
                        .write_all(b"451 Requested action aborted: local error\r\n")
                        .await;
                } else {
                    let sender = mail_from.clone().unwrap_or_default();
                    let spool_str = spool_file.to_string_lossy().to_string();
                    let tenant_id = match rcpt_to.first() {
                        Some(first_rcpt) => resolve_local_mailbox_tenant(&pool, first_rcpt)
                            .await
                            .unwrap_or_else(|| crate::db::DEFAULT_TENANT_ID.to_string()),
                        None => crate::db::DEFAULT_TENANT_ID.to_string(),
                    };

                    let _ = sqlx::query(
                        "INSERT INTO `mail_message` (`id`, `tenant_id`, `direction`, `sender`, `raw_file_path`, `status`) VALUES (?, ?, 'INBOUND', ?, ?, 'QUEUED')",
                    )
                    .bind(&msg_id)
                    .bind(&tenant_id)
                    .bind(&sender)
                    .bind(&spool_str)
                    .execute(&pool)
                    .await;

                    for rcpt in &rcpt_to {
                        let rcpt_tenant = resolve_local_mailbox_tenant(&pool, rcpt)
                            .await
                            .unwrap_or_else(|| tenant_id.clone());
                        let _ = sqlx::query(
                            "INSERT INTO `mail_recipient` (`tenant_id`, `message_id`, `type`, `address`) VALUES (?, ?, 'TO', ?)",
                        )
                        .bind(&rcpt_tenant)
                        .bind(&msg_id)
                        .bind(rcpt)
                        .execute(&pool)
                        .await;
                    }

                    enqueue_job(
                        &redis_mgr,
                        &fallback_tx,
                        InboundMailJob {
                            message_id: msg_id.clone(),
                            tenant_id,
                            spool_path: spool_str,
                            sender,
                            recipients: rcpt_to.clone(),
                            remote_ip: remote_ip.clone(),
                        },
                    )
                    .await;

                    let resp = format!("250 2.0.0 Ok: queued as {msg_id}\r\n");
                    let _ = writer.write_all(resp.as_bytes()).await;
                }

                mail_from = None;
                rcpt_to.clear();
                data_buf.clear();
                continue;
            }

            // Dot-unstuffing per RFC 5321
            if let Some(stripped) = line.strip_prefix("..") {
                data_buf.push('.');
                data_buf.push_str(stripped);
            } else {
                data_buf.push_str(&line);
            }
            data_buf.push_str("\r\n");
            continue;
        }

        let upper = line.to_uppercase();
        if upper.starts_with("EHLO") || upper.starts_with("HELO") {
            let _ = writer
                .write_all(b"250-LEMail ESMTP\r\n250-SIZE 52428800\r\n250 8BITMIME\r\n")
                .await;
        } else if upper.starts_with("MAIL FROM:") {
            let addr = extract_email_addr(&line[10..]);
            mail_from = Some(addr);
            rcpt_to.clear();
            let _ = writer.write_all(b"250 2.1.0 Ok\r\n").await;
        } else if upper.starts_with("RCPT TO:") {
            let addr = extract_email_addr(&line[8..]);
            if is_valid_local_mailbox(&pool, &addr).await {
                rcpt_to.push(addr);
                let _ = writer.write_all(b"250 2.1.5 Ok\r\n").await;
            } else {
                let _ = writer
                    .write_all(b"550 5.1.1 User unknown in local recipient table\r\n")
                    .await;
            }
        } else if upper == "DATA" {
            if mail_from.is_none() || rcpt_to.is_empty() {
                let _ = writer
                    .write_all(b"503 5.5.1 Need MAIL and RCPT before DATA\r\n")
                    .await;
            } else {
                in_data = true;
                data_buf.clear();
                let _ = writer
                    .write_all(b"354 End data with <CR><LF>.<CR><LF>\r\n")
                    .await;
            }
        } else if upper == "RSET" {
            mail_from = None;
            rcpt_to.clear();
            let _ = writer.write_all(b"250 2.0.0 Ok\r\n").await;
        } else if upper == "NOOP" {
            let _ = writer.write_all(b"250 2.0.0 Ok\r\n").await;
        } else if upper == "QUIT" {
            let _ = writer.write_all(b"221 2.0.0 Bye\r\n").await;
            break;
        } else {
            let _ = writer
                .write_all(b"500 5.5.2 Command not recognized\r\n")
                .await;
        }
    }
}

pub fn start_smtp_server(
    cfg: AppConfig,
    pool: MySqlPool,
    redis_mgr: Option<ConnectionManager>,
    fallback_tx: mpsc::Sender<InboundMailJob>,
) {
    let spool_dir = PathBuf::from(&cfg.smtp.spool_dir);
    let _ = fs::create_dir_all(&spool_dir);
    let archive_dir = PathBuf::from(&cfg.smtp.archive_dir);
    let _ = fs::create_dir_all(&archive_dir);

    let port = cfg.smtp.port;
    let max_clients = cfg.smtp.max_clients.max(10);

    tokio::spawn(async move {
        let addr = format!("0.0.0.0:{port}");
        let listener = match TcpListener::bind(&addr).await {
            Ok(l) => {
                tracing::info!("SMTP Ingestion Server listening on {}", addr);
                l
            }
            Err(e) => {
                tracing::error!("Failed to bind SMTP port {}: {}", port, e);
                return;
            }
        };

        let semaphore = Arc::new(Semaphore::new(max_clients));
        loop {
            match listener.accept().await {
                Ok((stream, peer)) => {
                    let permit = match semaphore.clone().try_acquire_owned() {
                        Ok(p) => p,
                        Err(_) => {
                            drop(stream);
                            continue;
                        }
                    };
                    let pool_c = pool.clone();
                    let redis_c = redis_mgr.clone();
                    let tx_c = fallback_tx.clone();
                    let spool_c = spool_dir.clone();
                    let remote_ip = peer.ip().to_string();

                    tokio::spawn(async move {
                        let _permit = permit;
                        handle_smtp_client(stream, remote_ip, pool_c, redis_c, tx_c, spool_c).await;
                    });
                }
                Err(e) => {
                    tracing::warn!("SMTP accept error: {}", e);
                }
            }
        }
    });
}
