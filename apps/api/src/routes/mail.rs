use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::state::AppState;
use axum::body::Body;
use axum::extract::{Path, Query, State};
use axum::http::{header, StatusCode};
use axum::response::Response;
use axum::Json;
use chrono::{DateTime, Utc};
use lettre::message::{header::ContentType, Mailbox, MultiPart, SinglePart};
use lettre::{Message, Transport};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use utoipa::ToSchema;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MailQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub folder_id: Option<String>,
    pub folder_type: Option<String>,
    pub search: Option<String>,
    pub is_read: Option<bool>,
    pub is_starred: Option<bool>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct MailListItemDto {
    pub id: String,
    pub message_id: String,
    pub folder_id: String,
    pub direction: String,
    pub sender: String,
    pub subject: Option<String>,
    pub status: String,
    pub is_read: bool,
    pub is_starred: bool,
    pub is_important: bool,
    pub is_secure: bool,
    pub created_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct SendMailDto {
    pub to: Vec<String>,
    pub cc: Option<Vec<String>>,
    pub bcc: Option<Vec<String>>,
    pub subject: String,
    pub html: Option<String>,
    pub text: Option<String>,
    pub body_html: Option<String>,
    pub body_text: Option<String>,
    pub is_important: Option<bool>,
    pub is_secure: Option<bool>,
    pub security_password: Option<String>,
    pub reply_to_mail_id: Option<String>,
    pub forward_from_mail_id: Option<String>,
    pub attachments: Option<Vec<serde_json::Value>>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct MarkReadDto {
    pub is_read: bool,
    pub folder_id: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct MarkStarDto {
    pub is_starred: bool,
    pub folder_id: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct MoveMailDto {
    pub target_folder_id: String,
    #[serde(alias = "sourceFolderId")]
    pub folder_id: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BulkDeleteDto {
    pub ids: Vec<String>,
    pub permanent: Option<bool>,
    pub folder_id: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BulkMoveDto {
    pub ids: Vec<String>,
    pub target_folder_id: String,
    #[serde(alias = "sourceFolderId")]
    pub folder_id: Option<String>,
}

fn dt_to_iso(dt: Option<DateTime<Utc>>) -> String {
    dt.map(|d| d.to_rfc3339())
        .unwrap_or_else(|| Utc::now().to_rfc3339())
}

fn parse_addr_parts(raw: &str) -> (Option<String>, String) {
    let trimmed = raw.trim();
    if let (Some(lt), Some(gt)) = (trimmed.rfind('<'), trimmed.rfind('>')) {
        if lt < gt {
            let email = trimmed[lt + 1..gt].trim().to_string();
            let name_part = trimmed[..lt].trim().trim_matches('"').trim();
            let name = if name_part.is_empty() {
                None
            } else {
                Some(name_part.to_string())
            };
            return (name, email);
        }
    }
    (None, trimmed.to_string())
}

async fn lookup_user_name(db: &sqlx::MySqlPool, email: &str) -> Option<String> {
    sqlx::query_scalar::<_, String>(
        "SELECT `name` FROM `user` WHERE LOWER(`email`) = ? LIMIT 1",
    )
    .bind(email.trim().to_lowercase())
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .filter(|s| !s.trim().is_empty())
}

#[utoipa::path(
    get,
    path = "/api/mails",
    tag = "Mails",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "메일 목록 조회"))
)]
pub async fn list_mails(
    user: AuthUser,
    State(state): State<AppState>,
    Query(query): Query<MailQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let page = query.page.unwrap_or(1).max(1);
    let limit = query.limit.unwrap_or(20).clamp(1, 200);
    let offset = (page - 1) * limit;

    let search = query
        .search
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(DISTINCT mm.`id`)
         FROM `user_mail` um
         INNER JOIN `mail_message` mm ON mm.`id` = um.`message_id`
         INNER JOIN `mail_folder` mf ON mf.`id` = um.`folder_id`
         WHERE um.`user_id` = ? AND um.`is_deleted` = FALSE
           AND (? IS NULL OR um.`folder_id` = ?)
           AND (? IS NULL OR mf.`type` = ?)
           AND (? IS NULL OR um.`is_read` = ?)
           AND (? IS NULL OR um.`is_starred` = ?)
           AND (? IS NULL OR mm.`subject` LIKE ? OR mm.`sender` LIKE ?)",
    )
    .bind(&user.id)
    .bind(query.folder_id.as_deref())
    .bind(query.folder_id.as_deref())
    .bind(query.folder_type.as_deref())
    .bind(query.folder_type.as_deref())
    .bind(query.is_read)
    .bind(query.is_read)
    .bind(query.is_starred)
    .bind(query.is_starred)
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(search.as_deref())
    .fetch_one(&state.db)
    .await?;

    let rows = sqlx::query(
        "SELECT um.`message_id`,
                MAX(um.`folder_id`) AS folder_id,
                MAX(um.`is_read`) AS is_read,
                MAX(um.`is_starred`) AS is_starred,
                mm.`created_at`,
                mm.`direction`, mm.`sender`, mm.`subject`, mm.`status`, mm.`is_important`, mm.`is_secure`
         FROM `user_mail` um
         INNER JOIN `mail_message` mm ON mm.`id` = um.`message_id`
         INNER JOIN `mail_folder` mf ON mf.`id` = um.`folder_id`
         WHERE um.`user_id` = ? AND um.`is_deleted` = FALSE
           AND (? IS NULL OR um.`folder_id` = ?)
           AND (? IS NULL OR mf.`type` = ?)
           AND (? IS NULL OR um.`is_read` = ?)
           AND (? IS NULL OR um.`is_starred` = ?)
           AND (? IS NULL OR mm.`subject` LIKE ? OR mm.`sender` LIKE ?)
         GROUP BY um.`message_id`, mm.`created_at`, mm.`direction`, mm.`sender`, mm.`subject`, mm.`status`, mm.`is_important`, mm.`is_secure`
         ORDER BY mm.`created_at` DESC
         LIMIT ? OFFSET ?",
    )
    .bind(&user.id)
    .bind(query.folder_id.as_deref())
    .bind(query.folder_id.as_deref())
    .bind(query.folder_type.as_deref())
    .bind(query.folder_type.as_deref())
    .bind(query.is_read)
    .bind(query.is_read)
    .bind(query.is_starred)
    .bind(query.is_starred)
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;

    let mut items: Vec<serde_json::Value> = Vec::with_capacity(rows.len());
    for r in rows {
        let mid: String = r.try_get("message_id").unwrap_or_default();
        let rcpts = sqlx::query("SELECT `id`, `type`, `address` FROM `mail_recipient` WHERE `message_id` = ?")
            .bind(&mid)
            .fetch_all(&state.db)
            .await
            .unwrap_or_default();
        let mut recipients: Vec<serde_json::Value> = Vec::with_capacity(rcpts.len());
        for rc in rcpts {
            let raw_addr: String = rc.try_get("address").unwrap_or_default();
            let (parsed_name, bare_email) = parse_addr_parts(&raw_addr);
            let name = match parsed_name {
                Some(n) => Some(n),
                None => lookup_user_name(&state.db, &bare_email).await,
            };
            recipients.push(serde_json::json!({
                "id": rc.try_get::<i64, _>("id").unwrap_or(0),
                "type": rc.try_get::<String, _>("type").unwrap_or_else(|_| "TO".to_string()),
                "address": bare_email,
                "name": name,
            }));
        }

        let atts = sqlx::query("SELECT `id`, `filename`, `content_type`, `size_bytes` FROM `mail_attachment` WHERE `message_id` = ?")
            .bind(&mid)
            .fetch_all(&state.db)
            .await
            .unwrap_or_default();
        let attachments: Vec<serde_json::Value> = atts
            .into_iter()
            .map(|a| serde_json::json!({
                "id": a.try_get::<String, _>("id").unwrap_or_default(),
                "filename": a.try_get::<String, _>("filename").unwrap_or_default(),
                "contentType": a.try_get::<String, _>("content_type").unwrap_or_default(),
                "sizeBytes": a.try_get::<i64, _>("size_bytes").unwrap_or(0),
            }))
            .collect();

        let raw_sender: String = r.try_get("sender").unwrap_or_default();
        let (parsed_sender_name, bare_sender) = parse_addr_parts(&raw_sender);
        let sender_name = match parsed_sender_name {
            Some(n) => Some(n),
            None => lookup_user_name(&state.db, &bare_sender).await,
        };
        let is_read = r.try_get::<bool, _>("is_read").unwrap_or_else(|_| r.try_get::<i64, _>("is_read").unwrap_or(0) != 0);
        let is_starred = r.try_get::<bool, _>("is_starred").unwrap_or_else(|_| r.try_get::<i64, _>("is_starred").unwrap_or(0) != 0);
        items.push(serde_json::json!({
            "id": mid,
            "messageId": mid,
            "folderId": r.try_get::<String, _>("folder_id").unwrap_or_default(),
            "direction": r.try_get::<String, _>("direction").unwrap_or_else(|_| "INBOUND".to_string()),
            "sender": bare_sender,
            "senderName": sender_name,
            "subject": r.try_get::<Option<String>, _>("subject").ok().flatten(),
            "status": r.try_get::<String, _>("status").unwrap_or_else(|_| "PROCESSED".to_string()),
            "isRead": is_read,
            "isSeen": is_read,
            "isNew": !is_read,
            "isStarred": is_starred,
            "isImportant": r.try_get::<bool, _>("is_important").unwrap_or(false),
            "isSecure": r.try_get::<bool, _>("is_secure").unwrap_or(false),
            "recipients": recipients,
            "attachments": attachments,
            "createdAt": dt_to_iso(r.try_get("created_at").ok().flatten()),
        }));
    }

    let total_pages = ((total as f64) / (limit as f64)).ceil() as i64;
    Ok(Json(serde_json::json!({
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
        "totalPages": total_pages.max(1)
    })))
}

#[utoipa::path(
    get,
    path = "/api/mails/{id}",
    tag = "Mails",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "메일 상세 조회"))
)]
pub async fn get_mail(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(q): Query<std::collections::HashMap<String, String>>,
) -> Result<Json<serde_json::Value>, AppError> {
    let folder_filter = q
        .get("folderId")
        .or_else(|| q.get("folder_id"))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let row = if let Some(ref fid) = folder_filter {
        sqlx::query(
            "SELECT um.`id` AS user_mail_id, um.`folder_id`, mf.`type` AS folder_type, um.`is_read`, um.`is_starred`,
                    mm.`id`, mm.`direction`, mm.`message_id`, mm.`sender`, mm.`subject`, mm.`raw_file_path`,
                    mm.`spf_result`, mm.`dkim_result`, mm.`dmarc_result`, mm.`status`, mm.`is_important`, mm.`is_secure`, mm.`created_at`
             FROM `user_mail` um
             INNER JOIN `mail_message` mm ON mm.`id` = um.`message_id`
             LEFT JOIN `mail_folder` mf ON mf.`id` = um.`folder_id`
             WHERE um.`user_id` = ? AND um.`folder_id` = ? AND (mm.`id` = ? OR um.`id` = ?) LIMIT 1",
        )
        .bind(&user.id)
        .bind(fid)
        .bind(&id)
        .bind(&id)
        .fetch_optional(&state.db)
        .await?
    } else {
        sqlx::query(
            "SELECT um.`id` AS user_mail_id, um.`folder_id`, mf.`type` AS folder_type, um.`is_read`, um.`is_starred`,
                    mm.`id`, mm.`direction`, mm.`message_id`, mm.`sender`, mm.`subject`, mm.`raw_file_path`,
                    mm.`spf_result`, mm.`dkim_result`, mm.`dmarc_result`, mm.`status`, mm.`is_important`, mm.`is_secure`, mm.`created_at`
             FROM `user_mail` um
             INNER JOIN `mail_message` mm ON mm.`id` = um.`message_id`
             LEFT JOIN `mail_folder` mf ON mf.`id` = um.`folder_id`
             WHERE um.`user_id` = ? AND (mm.`id` = ? OR um.`id` = ?) LIMIT 1",
        )
        .bind(&user.id)
        .bind(&id)
        .bind(&id)
        .fetch_optional(&state.db)
        .await?
    }
    .ok_or_else(|| AppError::NotFound("메일을 찾을 수 없습니다.".to_string()))?;

    let msg_id: String = row.try_get("id").unwrap_or_default();
    let user_mail_id: String = row.try_get("user_mail_id").unwrap_or_default();
    let raw_path: String = row.try_get("raw_file_path").unwrap_or_default();

    // Mark as read
    let _ = sqlx::query("UPDATE `user_mail` SET `is_read` = TRUE, `is_seen` = TRUE WHERE `id` = ?")
        .bind(&user_mail_id)
        .execute(&state.db)
        .await;

    let storage = state.storage_service().await;
    let mut eml_sender_name: Option<String> = None;
    let mut eml_rcpt_names: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let (text_body, html_body): (Option<String>, Option<String>) =
        if let Ok(bytes) = storage.get_object(&raw_path).await {
            if let Some(parsed) = mail_parser::MessageParser::default().parse(&bytes) {
                if let Some(from_addr) = parsed.from().and_then(|a| a.first()) {
                    if let Some(n) = from_addr.name() {
                        let t = n.trim();
                        if !t.is_empty() {
                            eml_sender_name = Some(t.to_string());
                        }
                    }
                }
                for addr_list in [parsed.to(), parsed.cc(), parsed.bcc()] {
                    if let Some(list) = addr_list {
                        for a in list.iter() {
                            if let (Some(addr_str), Some(n)) = (a.address(), a.name()) {
                                let nt = n.trim();
                                if !nt.is_empty() {
                                    eml_rcpt_names.insert(addr_str.trim().to_lowercase(), nt.to_string());
                                }
                            }
                        }
                    }
                }
                let txt = parsed.body_text(0).map(|s| s.to_string());
                let html = parsed.body_html(0).map(|s| s.to_string());
                (txt, html)
            } else {
                (None, None)
            }
        } else {
            tracing::warn!("EML file not found in storage: {}", raw_path);
            (None, None)
        };

    let rcpts = sqlx::query("SELECT `type`, `address` FROM `mail_recipient` WHERE `message_id` = ?")
        .bind(&msg_id)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();

    let mut recipients: Vec<serde_json::Value> = Vec::with_capacity(rcpts.len());
    for r in rcpts {
        let raw_addr: String = r.try_get("address").unwrap_or_default();
        let (parsed_name, bare_email) = parse_addr_parts(&raw_addr);
        let name = if let Some(n) = parsed_name {
            Some(n)
        } else if let Some(n) = eml_rcpt_names.get(&bare_email.to_lowercase()) {
            Some(n.clone())
        } else {
            lookup_user_name(&state.db, &bare_email).await
        };
        recipients.push(serde_json::json!({
            "type": r.try_get::<String, _>("type").unwrap_or_else(|_| "TO".to_string()),
            "address": bare_email,
            "name": name,
        }));
    }

    let atts = sqlx::query(
        "SELECT `id`, `filename`, `content_type`, `size_bytes` FROM `mail_attachment` WHERE `message_id` = ?",
    )
    .bind(&msg_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let attachments: Vec<serde_json::Value> = atts
        .into_iter()
        .map(|a| {
            serde_json::json!({
                "id": a.try_get::<String, _>("id").unwrap_or_default(),
                "filename": a.try_get::<String, _>("filename").unwrap_or_default(),
                "contentType": a.try_get::<String, _>("content_type").unwrap_or_default(),
                "sizeBytes": a.try_get::<i64, _>("size_bytes").unwrap_or(0),
            })
        })
        .collect();

    let raw_sender: String = row.try_get("sender").unwrap_or_default();
    let (parsed_sender_name, bare_sender) = parse_addr_parts(&raw_sender);
    let sender_name = if let Some(n) = eml_sender_name {
        Some(n)
    } else if let Some(n) = parsed_sender_name {
        Some(n)
    } else {
        lookup_user_name(&state.db, &bare_sender).await
    };

    Ok(Json(serde_json::json!({
        "id": msg_id,
        "folderId": row.try_get::<String, _>("folder_id").unwrap_or_default(),
        "folderType": row.try_get::<Option<String>, _>("folder_type").ok().flatten(),
        "direction": row.try_get::<String, _>("direction").unwrap_or_else(|_| "INBOUND".to_string()),
        "messageId": row.try_get::<Option<String>, _>("message_id").ok().flatten(),
        "sender": bare_sender,
        "senderName": sender_name,
        "subject": row.try_get::<Option<String>, _>("subject").ok().flatten(),
        "body": {
            "text": text_body,
            "html": html_body,
        },
        "recipients": recipients,
        "attachments": attachments,
        "spfResult": row.try_get::<String, _>("spf_result").unwrap_or_else(|_| "NONE".to_string()),
        "dkimResult": row.try_get::<String, _>("dkim_result").unwrap_or_else(|_| "NONE".to_string()),
        "dmarcResult": row.try_get::<String, _>("dmarc_result").unwrap_or_else(|_| "NONE".to_string()),
        "isRead": true,
        "isStarred": row.try_get::<bool, _>("is_starred").unwrap_or(false),
        "isImportant": row.try_get::<bool, _>("is_important").unwrap_or(false),
        "isSecure": row.try_get::<bool, _>("is_secure").unwrap_or(false),
        "createdAt": dt_to_iso(row.try_get("created_at").ok().flatten()),
    })))
}

#[utoipa::path(
    get,
    path = "/api/mails/{id}/raw",
    tag = "Mails",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "원본 EML 다운로드"))
)]
pub async fn download_raw(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Response, AppError> {
    let raw_path: String = sqlx::query_scalar(
        "SELECT mm.`raw_file_path`
         FROM `user_mail` um
         INNER JOIN `mail_message` mm ON mm.`id` = um.`message_id`
         WHERE um.`user_id` = ? AND (mm.`id` = ? OR um.`id` = ?) LIMIT 1",
    )
    .bind(&user.id)
    .bind(&id)
    .bind(&id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("메일을 찾을 수 없습니다.".to_string()))?;

    let storage = state.storage_service().await;
    let bytes = storage
        .get_object(&raw_path)
        .await
        .map_err(|_| AppError::NotFound("원본 EML 파일을 찾을 수 없습니다.".to_string()))?;

    let resp = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "message/rfc822")
        .header(
            header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"{id}.eml\""),
        )
        .body(Body::from(bytes))
        .map_err(|e| AppError::Internal(e.to_string()))?;

    Ok(resp)
}

pub(crate) fn build_content_disposition(disp_type: &str, filename: &str) -> String {
    let ascii_fallback: String = filename
        .chars()
        .map(|c| {
            if c.is_ascii_graphic() && c != '"' && c != '\\' && c != ';' {
                c
            } else if c == ' ' {
                ' '
            } else {
                '_'
            }
        })
        .collect();
    let ascii_fallback = ascii_fallback.trim();
    let ascii_fallback = if ascii_fallback.is_empty() {
        "attachment"
    } else {
        ascii_fallback
    };

    let mut utf8_encoded = String::with_capacity(filename.len() * 3);
    for &b in filename.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
            utf8_encoded.push(b as char);
        } else {
            use std::fmt::Write;
            let _ = write!(utf8_encoded, "%{b:02X}");
        }
    }

    format!("{disp_type}; filename=\"{ascii_fallback}\"; filename*=UTF-8''{utf8_encoded}")
}

#[utoipa::path(
    get,
    path = "/api/mails/{id}/attachments/{attachment_id}",
    tag = "Mails",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "첨부파일 다운로드"))
)]
pub async fn download_attachment(
    user: AuthUser,
    State(state): State<AppState>,
    Path((id, attachment_id)): Path<(String, String)>,
) -> Result<Response, AppError> {
    let row = sqlx::query(
        "SELECT a.`filename`, a.`content_type`, a.`storage_path`
         FROM `mail_attachment` a
         INNER JOIN `user_mail` um ON um.`message_id` = a.`message_id`
         WHERE um.`user_id` = ? AND (a.`message_id` = ? OR um.`id` = ?) AND a.`id` = ? LIMIT 1",
    )
    .bind(&user.id)
    .bind(&id)
    .bind(&id)
    .bind(&attachment_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("첨부파일을 찾을 수 없습니다.".to_string()))?;

    let filename: String = row.try_get("filename").unwrap_or_else(|_| "file".to_string());
    let content_type: String = row
        .try_get("content_type")
        .unwrap_or_else(|_| "application/octet-stream".to_string());
    let storage_path: String = row.try_get("storage_path").unwrap_or_default();

    let storage = state.storage_service().await;
    let bytes = storage
        .get_object(&storage_path)
        .await
        .map_err(|_| AppError::NotFound("첨부파일이 스토리지에 존재하지 않습니다.".to_string()))?;

    let safe_ct = if header::HeaderValue::from_str(&content_type).is_ok() {
        content_type.as_str()
    } else {
        "application/octet-stream"
    };
    let content_disposition = build_content_disposition("attachment", &filename);

    let resp = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, safe_ct)
        .header(header::CONTENT_DISPOSITION, content_disposition)
        .body(Body::from(bytes))
        .map_err(|e| AppError::Internal(e.to_string()))?;

    Ok(resp)
}

#[utoipa::path(
    post,
    path = "/api/mails/send",
    tag = "Mails",
    security(("bearerAuth" = [])),
    request_body = SendMailDto,
    responses((status = 201, description = "메일 발송 성공"))
)]
pub async fn send_mail(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<SendMailDto>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    if dto.to.is_empty() {
        return Err(AppError::BadRequest("수신자를 1명 이상 지정해 주세요.".to_string()));
    }

    let is_secure = dto.is_secure.unwrap_or(false);
    let mut final_subject = dto.subject.clone();
    let html_part_raw = dto
        .body_html
        .clone()
        .or_else(|| dto.html.clone())
        .unwrap_or_default();
    let text_part_raw = dto
        .body_text
        .clone()
        .or_else(|| dto.text.clone())
        .unwrap_or_else(|| html_part_raw.clone());

    let mut decoded_atts: Vec<(String, String, Vec<u8>)> = Vec::new();
    if let Some(attachments) = &dto.attachments {
        use base64::Engine as _;
        for att in attachments {
            let filename = att
                .get("filename")
                .and_then(|v| v.as_str())
                .unwrap_or("attachment.bin")
                .to_string();
            let content_type = att
                .get("contentType")
                .and_then(|v| v.as_str())
                .unwrap_or("application/octet-stream")
                .to_string();
            let b64 = att
                .get("contentBase64")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if b64.is_empty() {
                continue;
            }
            if let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(b64.trim()) {
                decoded_atts.push((filename, content_type, bytes));
            }
        }
    }

    let (text_part, html_part, final_attachments): (String, String, Vec<(String, String, Vec<u8>)>) = if is_secure {
        let sec_pw = dto
            .security_password
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .ok_or_else(|| AppError::BadRequest("보안 메일 비밀번호를 입력해 주세요.".to_string()))?;

        let raw_subj = if final_subject.trim().is_empty() {
            "(제목 없음)".to_string()
        } else {
            final_subject.clone()
        };
        let sanitized_subj: String = raw_subj
            .chars()
            .map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { c })
            .take(50)
            .collect();
        let pdf_filename = format!(
            "[보안메일]_{}.pdf",
            if sanitized_subj.trim().is_empty() { "본문문서" } else { sanitized_subj.trim() }
        );
        let cc_slice = dto.cc.as_deref().unwrap_or(&[]);
        let pdf_bytes = crate::services::secure_mail::generate_encrypted_pdf(
            &raw_subj,
            &user.email,
            &user.name,
            &dto.to,
            cc_slice,
            &html_part_raw,
            &text_part_raw,
            sec_pw,
        )
        .await
        .map_err(AppError::Internal)?;

        let mut sec_atts = vec![(pdf_filename.clone(), "application/pdf".to_string(), pdf_bytes)];
        let zip_filename = if !decoded_atts.is_empty() {
            let zip_inputs: Vec<(String, Vec<u8>)> = decoded_atts
                .iter()
                .map(|(n, _, b)| (n.clone(), b.clone()))
                .collect();
            let zip_bytes = crate::services::secure_mail::generate_encrypted_zip(&zip_inputs, sec_pw)
                .map_err(AppError::Internal)?;
            let zf = "[보안메일]_첨부파일.zip".to_string();
            sec_atts.push((zf.clone(), "application/zip".to_string(), zip_bytes));
            Some(zf)
        } else {
            None
        };

        let (notice_txt, notice_html) = crate::services::secure_mail::generate_secure_notification(
            &raw_subj,
            &user.email,
            &user.name,
            &pdf_filename,
            zip_filename.as_deref(),
        );
        if !final_subject.starts_with("[보안메일]") {
            final_subject = format!("[보안메일] {raw_subj}");
        }
        (notice_txt, notice_html, sec_atts)
    } else {
        (text_part_raw, html_part_raw, decoded_atts)
    };

    let eml_bytes = {
        let from_addr: lettre::Address = user
            .email
            .trim()
            .parse()
            .map_err(|e| AppError::BadRequest(format!("발신자 주소 오류: {e}")))?;
        let from_name = user.name.trim();
        let from_mb = Mailbox::new(
            (!from_name.is_empty()).then(|| from_name.to_string()),
            from_addr,
        );

        let parse_rcpt_mailbox = |raw: &str| -> Result<Mailbox, String> {
            let (disp, bare) = parse_addr_parts(raw);
            let email_addr: lettre::Address = bare.trim().parse().map_err(|e| format!("{e}"))?;
            let disp_clean = disp
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            Ok(Mailbox::new(disp_clean, email_addr))
        };

        let mut builder = Message::builder().from(from_mb).subject(&final_subject);
        for addr in &dto.to {
            let mb = parse_rcpt_mailbox(addr)
                .map_err(|e| AppError::BadRequest(format!("수신자 주소 오류({addr}): {e}")))?;
            builder = builder.to(mb);
        }
        if let Some(cc_list) = &dto.cc {
            for addr in cc_list {
                if let Ok(mb) = parse_rcpt_mailbox(addr) {
                    builder = builder.cc(mb);
                }
            }
        }
        if let Some(bcc_list) = &dto.bcc {
            for addr in bcc_list {
                if let Ok(mb) = parse_rcpt_mailbox(addr) {
                    builder = builder.bcc(mb);
                }
            }
        }

        let alt_part = MultiPart::alternative()
            .singlepart(SinglePart::builder().header(ContentType::TEXT_PLAIN).body(text_part))
            .singlepart(SinglePart::builder().header(ContentType::TEXT_HTML).body(html_part));

        let email_msg = if final_attachments.is_empty() {
            builder.multipart(alt_part)
        } else {
            let mut mixed = MultiPart::mixed().multipart(alt_part);
            for (fname, ctype, bytes) in &final_attachments {
                let ct: ContentType = ctype
                    .parse()
                    .unwrap_or_else(|_| ContentType::parse("application/octet-stream").unwrap());
                let att_part = lettre::message::Attachment::new(fname.clone()).body(bytes.clone(), ct);
                mixed = mixed.singlepart(att_part);
            }
            builder.multipart(mixed)
        }
        .map_err(|e| AppError::Internal(format!("메일 빌드 실패: {e}")))?;
        email_msg.formatted()
    };
    let msg_id = uuid::Uuid::new_v4().to_string();

    // Sign outbound EML with DKIM if sender domain has an active DKIM private key
    let eml_bytes = if let Some((_, sender_dom)) = user.email.split_once('@') {
        if let Ok(Some(d_row)) = sqlx::query(
            "SELECT `dkim_selector`, `dkim_private_key` FROM `domain` WHERE LOWER(`name`) = ? AND `is_active` = TRUE LIMIT 1",
        )
        .bind(sender_dom.to_lowercase())
        .fetch_optional(&state.db)
        .await
        {
            let sel = d_row
                .try_get::<Option<String>, _>("dkim_selector")
                .ok()
                .flatten()
                .unwrap_or_else(|| "default".to_string());
            let priv_pem = d_row
                .try_get::<Option<String>, _>("dkim_private_key")
                .ok()
                .flatten()
                .unwrap_or_default();
            if !priv_pem.is_empty() {
                crate::services::dkim::sign_eml(&eml_bytes, sender_dom, &sel, &priv_pem)
                    .unwrap_or(eml_bytes)
            } else {
                eml_bytes
            }
        } else {
            eml_bytes
        }
    } else {
        eml_bytes
    };

    let storage = state.storage_service().await;
    let eml_key = crate::services::storage::StorageService::tenant_eml_key(&user.tenant_id, &msg_id);
    let eml_storage_path = storage
        .put_object(&eml_key, &eml_bytes, "message/rfc822")
        .await?;

    // Check optional smarthost relay in system_settings (only if there are external recipients)
    let mut all_rcpts_lower: Vec<String> = dto
        .to
        .iter()
        .map(|s| parse_addr_parts(s).1.to_lowercase())
        .collect();
    if let Some(cc_list) = &dto.cc {
        all_rcpts_lower.extend(cc_list.iter().map(|s| parse_addr_parts(s).1.to_lowercase()));
    }
    if let Some(bcc_list) = &dto.bcc {
        all_rcpts_lower.extend(bcc_list.iter().map(|s| parse_addr_parts(s).1.to_lowercase()));
    }
    let mut has_external = false;
    for rcpt in &all_rcpts_lower {
        if rcpt.is_empty() {
            continue;
        }
        let is_local: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM `user` WHERE LOWER(`email`) = ? AND `is_active` = TRUE",
        )
        .bind(rcpt)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
        if is_local == 0 {
            has_external = true;
            break;
        }
    }

    let mut send_status = "PROCESSED";
    let mut failure_reason: Option<String> = None;

    if has_external {
        match crate::services::smtp_relay::resolve_outbound_transport(&state).await {
            Ok(Some(mailer)) => {
                let env_from: Option<lettre::Address> = user.email.parse().ok();
                let env_to: Vec<lettre::Address> = all_rcpts_lower
                    .iter()
                    .filter_map(|s| s.parse().ok())
                    .collect();
                match lettre::address::Envelope::new(env_from, env_to) {
                    Ok(env) => {
                        let raw_bytes = eml_bytes.clone();
                        let send_res = tokio::task::spawn_blocking(move || {
                            mailer.send_raw(&env, &raw_bytes)
                        })
                        .await;
                        match send_res {
                            Ok(Ok(_)) => {}
                            Ok(Err(e)) => {
                                tracing::warn!("외부 메일 발송 실패 (msg_id={msg_id}): {e}");
                                send_status = "FAILED";
                                failure_reason = Some(e.to_string());
                            }
                            Err(e) => {
                                tracing::warn!("외부 메일 발송 태스크 실패 (msg_id={msg_id}): {e}");
                                send_status = "FAILED";
                                failure_reason = Some(e.to_string());
                            }
                        }
                    }
                    Err(e) => {
                        send_status = "FAILED";
                        failure_reason = Some(format!("SMTP 봉투 생성 실패: {e}"));
                    }
                }
            }
            Ok(None) => {
                send_status = "FAILED";
                failure_reason = Some("외부 릴레이 및 Haraka MTA가 모두 비활성화되어 있습니다.".to_string());
            }
            Err(e) => {
                tracing::warn!("SMTP 릴레이 설정 구성 실패 (msg_id={msg_id}): {e}");
                send_status = "FAILED";
                failure_reason = Some(e);
            }
        }
    }

    let total_att_bytes: i64 = final_attachments.iter().map(|(_, _, b)| b.len() as i64).sum();
    let expected_msg_bytes: i64 = (eml_bytes.len() as i64) + total_att_bytes;
    crate::services::entitlement::check_storage_quota(&state, &user.tenant_id, expected_msg_bytes).await?;

    sqlx::query(
        "INSERT INTO `mail_message` (`id`, `tenant_id`, `direction`, `sender`, `subject`, `raw_file_path`, `status`, `failure_reason`, `is_secure`, `is_important`)
         VALUES (?, ?, 'OUTBOUND', ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&msg_id)
    .bind(&user.tenant_id)
    .bind(&user.email)
    .bind(&final_subject)
    .bind(&eml_storage_path)
    .bind(send_status)
    .bind(&failure_reason)
    .bind(is_secure)
    .bind(dto.is_important.unwrap_or(false))
    .execute(&state.db)
    .await?;

    let mut stored_att_bytes: i64 = 0;
    if !final_attachments.is_empty() {
        for (filename, content_type, bytes) in &final_attachments {
            let att_id = uuid::Uuid::new_v4().to_string();
            let safe_name = filename.replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");
            let obj_key = crate::services::storage::StorageService::tenant_mail_attachment_key(
                &user.tenant_id,
                &msg_id,
                &att_id,
                &safe_name,
            );
            if let Ok(storage_path) = storage.put_object(&obj_key, bytes, content_type).await {
                stored_att_bytes += bytes.len() as i64;
                let _ = sqlx::query(
                    "INSERT INTO `mail_attachment` (`id`, `tenant_id`, `message_id`, `filename`, `content_type`, `size_bytes`, `storage_path`)
                     VALUES (?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(&att_id)
                .bind(&user.tenant_id)
                .bind(&msg_id)
                .bind(filename)
                .bind(content_type)
                .bind(bytes.len() as i64)
                .bind(&storage_path)
                .execute(&state.db)
                .await;
            }
        }
    }
    let msg_logical_bytes: i64 = (eml_bytes.len() as i64) + stored_att_bytes;

    for addr in &dto.to {
        let (_, bare_email) = parse_addr_parts(addr);
        let _ = sqlx::query(
            "INSERT INTO `mail_recipient` (`tenant_id`, `message_id`, `type`, `address`) VALUES (?, ?, 'TO', ?)",
        )
        .bind(&user.tenant_id)
        .bind(&msg_id)
        .bind(&bare_email)
        .execute(&state.db)
        .await;
    }
    if let Some(cc_list) = &dto.cc {
        for addr in cc_list {
            let (_, bare_email) = parse_addr_parts(addr);
            let _ = sqlx::query(
                "INSERT INTO `mail_recipient` (`tenant_id`, `message_id`, `type`, `address`) VALUES (?, ?, 'CC', ?)",
            )
            .bind(&user.tenant_id)
            .bind(&msg_id)
            .bind(&bare_email)
            .execute(&state.db)
            .await;
        }
    }
    if let Some(bcc_list) = &dto.bcc {
        for addr in bcc_list {
            let (_, bare_email) = parse_addr_parts(addr);
            let _ = sqlx::query(
                "INSERT INTO `mail_recipient` (`tenant_id`, `message_id`, `type`, `address`) VALUES (?, ?, 'BCC', ?)",
            )
            .bind(&user.tenant_id)
            .bind(&msg_id)
            .bind(&bare_email)
            .execute(&state.db)
            .await;
        }
    }

    // Deliver locally to internal recipients' INBOX (TO + CC + BCC)
    let mut all_rcpts: Vec<String> = dto
        .to
        .iter()
        .map(|s| parse_addr_parts(s).1.to_lowercase())
        .collect();
    if let Some(cc_list) = &dto.cc {
        all_rcpts.extend(cc_list.iter().map(|s| parse_addr_parts(s).1.to_lowercase()));
    }
    if let Some(bcc_list) = &dto.bcc {
        all_rcpts.extend(bcc_list.iter().map(|s| parse_addr_parts(s).1.to_lowercase()));
    }
    let is_important = dto.is_important.unwrap_or(false);
    let mut delivered_users = std::collections::HashSet::<String>::new();
    for rcpt_email in all_rcpts {
        if rcpt_email.is_empty() {
            continue;
        }
        if let Ok(Some(rcpt_row)) = sqlx::query(
            "SELECT `id`, `tenant_id` FROM `user` WHERE LOWER(`email`) = ? AND `is_active` = TRUE LIMIT 1",
        )
        .bind(&rcpt_email)
        .fetch_optional(&state.db)
        .await
        {
            let rcpt_uid: String = rcpt_row.try_get("id").unwrap_or_default();
            let rcpt_tenant_id: String = rcpt_row
                .try_get::<String, _>("tenant_id")
                .unwrap_or_else(|_| crate::db::DEFAULT_TENANT_ID.to_string());
            if rcpt_uid.is_empty() || !delivered_users.insert(rcpt_uid.clone()) {
                continue;
            }
            let _ = crate::routes::users::ensure_user_system_folders(&state.db, &rcpt_uid).await;
            if let Ok(Some(inbox_row)) = sqlx::query(
                "SELECT `id`, `uidnext` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'INBOX' LIMIT 1",
            )
            .bind(&rcpt_uid)
            .fetch_optional(&state.db)
            .await
            {
                let inbox_fid: String = inbox_row.try_get("id").unwrap_or_default();
                let uidnext: u32 = inbox_row.try_get("uidnext").unwrap_or(1);
                let um_id = uuid::Uuid::new_v4().to_string();
                let _ = sqlx::query(
                    "INSERT INTO `user_mail` (`id`, `tenant_id`, `user_id`, `folder_id`, `message_id`, `uid`, `is_starred`) VALUES (?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(&um_id)
                .bind(&rcpt_tenant_id)
                .bind(&rcpt_uid)
                .bind(&inbox_fid)
                .bind(&msg_id)
                .bind(uidnext)
                .bind(is_important)
                .execute(&state.db)
                .await;
                let _ = sqlx::query("UPDATE `mail_folder` SET `uidnext` = `uidnext` + 1 WHERE `id` = ?")
                    .bind(&inbox_fid)
                    .execute(&state.db)
                    .await;
                crate::services::entitlement::adjust_service_storage_usage(
                    &state,
                    &rcpt_tenant_id,
                    "MAIL",
                    msg_logical_bytes,
                    1,
                )
                .await;

                if let Some(ref redis_client) = state.redis {
                    let mut conn = redis_client.clone();
                    let evt = serde_json::json!({
                        "type": "NEW_MAIL",
                        "mailId": msg_id,
                        "subject": dto.subject,
                        "sender": user.email,
                    });
                    let _: Result<(), _> = redis::cmd("PUBLISH")
                        .arg(format!("mailbox:events:{rcpt_uid}"))
                        .arg(evt.to_string())
                        .query_async(&mut conn)
                        .await;
                }
                let push_db = state.db.clone();
                let push_crypto = state.crypto.clone();
                let push_uid = rcpt_uid.clone();
                let push_payload = serde_json::json!({
                    "title": format!("새 메일: {}", user.name),
                    "body": dto.subject,
                    "url": format!("/mail/{msg_id}"),
                });
                tokio::spawn(async move {
                    let enabled: bool = sqlx::query_scalar::<_, bool>(
                        "SELECT `push_enabled` FROM `user` WHERE `id` = ? LIMIT 1",
                    )
                    .bind(&push_uid)
                    .fetch_optional(&push_db)
                    .await
                    .ok()
                    .flatten()
                    .unwrap_or(true);
                    if enabled {
                        let _ = crate::services::webpush::send_web_push_to_user(
                            &push_db,
                            &push_crypto,
                            &push_uid,
                            &push_payload,
                        )
                        .await;
                    }
                });
            }
        }
    }

    // Save in sender's SENT folder
    let _ = crate::routes::users::ensure_user_system_folders(&state.db, &user.id).await;
    if let Ok(Some(sent_row)) = sqlx::query(
        "SELECT `id`, `uidnext` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'SENT' LIMIT 1",
    )
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await
    {
        let folder_id: String = sent_row.try_get("id").unwrap_or_default();
        let uidnext: u32 = sent_row.try_get("uidnext").unwrap_or(1);
        let um_id = uuid::Uuid::new_v4().to_string();
        let sent_res = sqlx::query(
            "INSERT INTO `user_mail` (`id`, `tenant_id`, `user_id`, `folder_id`, `message_id`, `uid`, `is_read`, `is_seen`, `is_starred`) VALUES (?, ?, ?, ?, ?, ?, TRUE, TRUE, ?)",
        )
        .bind(um_id)
        .bind(&user.tenant_id)
        .bind(&user.id)
        .bind(&folder_id)
        .bind(&msg_id)
        .bind(uidnext)
        .bind(is_important)
        .execute(&state.db)
        .await;
        if sent_res.is_ok() {
            crate::services::entitlement::adjust_service_storage_usage(
                &state,
                &user.tenant_id,
                "MAIL",
                msg_logical_bytes,
                1,
            )
            .await;
        }
        let _ = sqlx::query("UPDATE `mail_folder` SET `uidnext` = `uidnext` + 1 WHERE `id` = ?")
            .bind(&folder_id)
            .execute(&state.db)
            .await;
    }

    if let Some(ref reply_id) = dto.reply_to_mail_id {
        let _ = sqlx::query(
            "UPDATE `user_mail` SET `is_answered` = TRUE WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?)",
        )
        .bind(&user.id)
        .bind(reply_id)
        .bind(reply_id)
        .execute(&state.db)
        .await;
    }
    if let Some(ref fwd_id) = dto.forward_from_mail_id {
        let _ = sqlx::query(
            "UPDATE `user_mail` SET `is_forwarded` = TRUE WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?)",
        )
        .bind(&user.id)
        .bind(fwd_id)
        .bind(fwd_id)
        .execute(&state.db)
        .await;
    }

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": msg_id,
            "status": send_status,
            "failureReason": failure_reason,
        })),
    ))
}

#[utoipa::path(
    patch,
    path = "/api/mails/{id}/read",
    tag = "Mails",
    security(("bearerAuth" = [])),
    request_body = MarkReadDto,
    responses((status = 200, description = "읽음 상태 변경"))
)]
pub async fn mark_read(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<MarkReadDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    sqlx::query(
        "UPDATE `user_mail` SET `is_read` = ?, `is_seen` = ? WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?) AND (? IS NULL OR `folder_id` = ?)",
    )
    .bind(dto.is_read)
    .bind(dto.is_read)
    .bind(&user.id)
    .bind(&id)
    .bind(&id)
    .bind(dto.folder_id.as_deref())
    .bind(dto.folder_id.as_deref())
    .execute(&state.db)
    .await?;

    Ok(Json(serde_json::json!({ "success": true, "isRead": dto.is_read })))
}

#[utoipa::path(
    patch,
    path = "/api/mails/{id}/star",
    tag = "Mails",
    security(("bearerAuth" = [])),
    request_body = MarkStarDto,
    responses((status = 200, description = "중요 표시 변경"))
)]
pub async fn mark_starred(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<MarkStarDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    sqlx::query(
        "UPDATE `user_mail` SET `is_starred` = ? WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?) AND (? IS NULL OR `folder_id` = ?)",
    )
    .bind(dto.is_starred)
    .bind(&user.id)
    .bind(&id)
    .bind(&id)
    .bind(dto.folder_id.as_deref())
    .bind(dto.folder_id.as_deref())
    .execute(&state.db)
    .await?;

    Ok(Json(serde_json::json!({ "success": true, "isStarred": dto.is_starred })))
}

/// 대상 폴더에 연속된 고유 `uid` 블록을 원자적으로 할당하고 시작 UID를 반환한다.
async fn allocate_folder_uids(
    db: &sqlx::MySqlPool,
    folder_id: &str,
    count: u32,
) -> Result<u32, AppError> {
    if count == 0 {
        return Ok(1);
    }
    let mut tx = db.begin().await?;
    let max_uid: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(MAX(`uid`), 0) AS SIGNED) FROM `user_mail` WHERE `folder_id` = ?",
    )
    .bind(folder_id)
    .fetch_one(&mut *tx)
    .await
    .unwrap_or(0);

    let uidnext: u32 = sqlx::query_scalar(
        "SELECT `uidnext` FROM `mail_folder` WHERE `id` = ? LIMIT 1 FOR UPDATE",
    )
    .bind(folder_id)
    .fetch_optional(&mut *tx)
    .await?
    .unwrap_or(1);

    let start_uid = std::cmp::max((max_uid + 1) as u32, uidnext);
    let next_uid = start_uid.saturating_add(count);
    sqlx::query("UPDATE `mail_folder` SET `uidnext` = ? WHERE `id` = ?")
        .bind(next_uid)
        .bind(folder_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(start_uid)
}

/// 여러 `user_mail` 레코드를 각각 고유한 `uid`를 부여하며 대상 폴더로 이동한다.
async fn move_user_mails_to_folder(
    db: &sqlx::MySqlPool,
    um_ids: &[String],
    target_folder_id: &str,
) -> Result<usize, AppError> {
    if um_ids.is_empty() {
        return Ok(0);
    }
    let start_uid = allocate_folder_uids(db, target_folder_id, um_ids.len() as u32).await?;
    let mut moved = 0usize;
    for (idx, um_id) in um_ids.iter().enumerate() {
        let res = sqlx::query("UPDATE `user_mail` SET `folder_id` = ?, `uid` = ? WHERE `id` = ?")
            .bind(target_folder_id)
            .bind(start_uid + idx as u32)
            .bind(um_id)
            .execute(db)
            .await?;
        moved += res.rows_affected() as usize;
    }
    Ok(moved)
}

#[utoipa::path(
    patch,
    path = "/api/mails/{id}/move",
    tag = "Mails",
    security(("bearerAuth" = [])),
    request_body = MoveMailDto,
    responses((status = 200, description = "메일 폴더 이동"))
)]
pub async fn move_mail(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<MoveMailDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let _folder_exists: String = sqlx::query_scalar(
        "SELECT `id` FROM `mail_folder` WHERE `id` = ? AND `user_id` = ? LIMIT 1",
    )
    .bind(&dto.target_folder_id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("대상 편지함을 찾을 수 없습니다.".to_string()))?;

    let folder_filter = dto
        .folder_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let um_ids: Vec<String> = if let Some(fid) = folder_filter {
        sqlx::query_scalar(
            "SELECT `id` FROM `user_mail` WHERE `user_id` = ? AND `folder_id` = ? AND (`message_id` = ? OR `id` = ?) AND `folder_id` <> ?",
        )
        .bind(&user.id)
        .bind(fid)
        .bind(&id)
        .bind(&id)
        .bind(&dto.target_folder_id)
        .fetch_all(&state.db)
        .await?
    } else {
        sqlx::query_scalar(
            "SELECT `id` FROM `user_mail` WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?) AND `folder_id` <> ?",
        )
        .bind(&user.id)
        .bind(&id)
        .bind(&id)
        .bind(&dto.target_folder_id)
        .fetch_all(&state.db)
        .await?
    };

    move_user_mails_to_folder(&state.db, &um_ids, &dto.target_folder_id).await?;

    Ok(Json(serde_json::json!({ "success": true })))
}

/// 남은 사용자 참조(`user_mail`)가 0건인 경우 원본 EML, 첨부파일(및 빈 message_id 디렉토리), `mail_message`를 완전 삭제한다.
async fn purge_unreferenced_message(
    db: &sqlx::MySqlPool,
    storage: &crate::services::storage::StorageService,
    mid: &str,
) {
    let rem: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `user_mail` WHERE `message_id` = ?")
        .bind(mid)
        .fetch_one(db)
        .await
        .unwrap_or(1);
    if rem != 0 {
        return;
    }

    if let Ok(Some(raw_path)) = sqlx::query_scalar::<_, String>(
        "SELECT `raw_file_path` FROM `mail_message` WHERE `id` = ? LIMIT 1",
    )
    .bind(mid)
    .fetch_optional(db)
    .await
    {
        let _ = storage.delete_object(&raw_path).await;
    }

    if let Ok(att_paths) = sqlx::query_scalar::<_, String>(
        "SELECT `storage_path` FROM `mail_attachment` WHERE `message_id` = ?",
    )
    .bind(mid)
    .fetch_all(db)
    .await
    {
        for ap in att_paths {
            let _ = storage.delete_object(&ap).await;
        }
    }

    let _ = sqlx::query("DELETE FROM `mail_message` WHERE `id` = ?")
        .bind(mid)
        .execute(db)
        .await;
}

async fn compute_message_storage_bytes(
    db: &sqlx::MySqlPool,
    storage: &crate::services::storage::StorageService,
    mid: &str,
) -> i64 {
    let att_bytes: i64 = sqlx::query_scalar(
        "SELECT COALESCE(CAST(SUM(`size_bytes`) AS SIGNED), 0) FROM `mail_attachment` WHERE `message_id` = ?",
    )
    .bind(mid)
    .fetch_one(db)
    .await
    .unwrap_or(0);

    let eml_bytes: i64 = if let Ok(Some(raw_path)) = sqlx::query_scalar::<_, String>(
        "SELECT `raw_file_path` FROM `mail_message` WHERE `id` = ? LIMIT 1",
    )
    .bind(mid)
    .fetch_optional(db)
    .await
    {
        i64::try_from(storage.head_object_size(&raw_path).await).unwrap_or(0)
    } else {
        0
    };

    att_bytes + eml_bytes
}

#[utoipa::path(
    delete,
    path = "/api/mails/{id}",
    tag = "Mails",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "메일 삭제 또는 휴지통 이동"))
)]
pub async fn delete_mail(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Query(q): Query<std::collections::HashMap<String, String>>,
) -> Result<Json<serde_json::Value>, AppError> {
    let permanent = q.get("permanent").is_some_and(|v| v == "true" || v == "1");
    let folder_filter = q
        .get("folderId")
        .or_else(|| q.get("folder_id"))
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let _ = crate::routes::users::ensure_user_system_folders(&state.db, &user.id).await;
    let trash_id: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'TRASH' LIMIT 1",
    )
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?;

    let um_rows = if let Some(ref fid) = folder_filter {
        sqlx::query(
            "SELECT `id`, `folder_id`, `message_id` FROM `user_mail` WHERE `user_id` = ? AND `folder_id` = ? AND (`message_id` = ? OR `id` = ?)",
        )
        .bind(&user.id)
        .bind(fid)
        .bind(&id)
        .bind(&id)
        .fetch_all(&state.db)
        .await?
    } else {
        sqlx::query(
            "SELECT `id`, `folder_id`, `message_id` FROM `user_mail` WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?)",
        )
        .bind(&user.id)
        .bind(&id)
        .bind(&id)
        .fetch_all(&state.db)
        .await?
    };

    let already_in_trash = !um_rows.is_empty()
        && trash_id
            .as_ref()
            .is_some_and(|tid| um_rows.iter().all(|r| r.try_get::<String, _>("folder_id").ok().as_ref() == Some(tid)));

    if permanent || already_in_trash {
        let mut msg_ids: Vec<String> = um_rows
            .iter()
            .filter_map(|r| r.try_get::<String, _>("message_id").ok())
            .collect();
        msg_ids.sort();
        msg_ids.dedup();

        let storage = state.storage_service().await;
        let mut size_cache: std::collections::HashMap<String, i64> = std::collections::HashMap::new();
        for mid in &msg_ids {
            size_cache.insert(mid.clone(), compute_message_storage_bytes(&state.db, &storage, mid).await);
        }

        for um_row in &um_rows {
            if let Ok(um_id) = um_row.try_get::<String, _>("id") {
                let del_res = sqlx::query("DELETE FROM `user_mail` WHERE `id` = ?")
                    .bind(&um_id)
                    .execute(&state.db)
                    .await?;
                if del_res.rows_affected() > 0 {
                    if let Ok(mid) = um_row.try_get::<String, _>("message_id") {
                        let msg_bytes = size_cache.get(&mid).copied().unwrap_or(0);
                        crate::services::entitlement::adjust_service_storage_usage(
                            &state,
                            &user.tenant_id,
                            "MAIL",
                            -msg_bytes,
                            -1,
                        )
                        .await;
                    }
                }
            }
        }

        for mid in msg_ids {
            purge_unreferenced_message(&state.db, &storage, &mid).await;
        }
    } else if let Some(tid) = trash_id {
        let um_ids_to_move: Vec<String> = um_rows
            .iter()
            .filter_map(|r| {
                let fid = r.try_get::<String, _>("folder_id").ok()?;
                if fid == tid {
                    None
                } else {
                    r.try_get::<String, _>("id").ok()
                }
            })
            .collect();
        move_user_mails_to_folder(&state.db, &um_ids_to_move, &tid).await?;
    }

    Ok(Json(serde_json::json!({ "success": true })))
}

#[utoipa::path(
    post,
    path = "/api/mails/bulk-delete",
    tag = "Mails",
    security(("bearerAuth" = [])),
    request_body = BulkDeleteDto,
    responses((status = 200, description = "일괄 삭제"))
)]
pub async fn bulk_delete(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<BulkDeleteDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let permanent = dto.permanent.unwrap_or(false);
    let folder_filter = dto
        .folder_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let _ = crate::routes::users::ensure_user_system_folders(&state.db, &user.id).await;
    let trash_id: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'TRASH' LIMIT 1",
    )
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?;

    let mut um_ids_to_trash: Vec<String> = Vec::new();
    let mut msg_ids_to_purge: Vec<String> = Vec::new();
    let mut size_cache: std::collections::HashMap<String, i64> = std::collections::HashMap::new();

    for id in &dto.ids {
        let um_rows = if let Some(fid) = folder_filter {
            sqlx::query(
                "SELECT `id`, `folder_id`, `message_id` FROM `user_mail` WHERE `user_id` = ? AND `folder_id` = ? AND (`message_id` = ? OR `id` = ?)",
            )
            .bind(&user.id)
            .bind(fid)
            .bind(id)
            .bind(id)
            .fetch_all(&state.db)
            .await?
        } else {
            sqlx::query(
                "SELECT `id`, `folder_id`, `message_id` FROM `user_mail` WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?)",
            )
            .bind(&user.id)
            .bind(id)
            .bind(id)
            .fetch_all(&state.db)
            .await?
        };

        let already_in_trash = !um_rows.is_empty()
            && trash_id
                .as_ref()
                .is_some_and(|tid| um_rows.iter().all(|r| r.try_get::<String, _>("folder_id").ok().as_ref() == Some(tid)));

        if permanent || already_in_trash {
            for um_row in &um_rows {
                if let Ok(mid) = um_row.try_get::<String, _>("message_id") {
                    if !size_cache.contains_key(&mid) {
                        let storage = state.storage_service().await;
                        size_cache.insert(mid.clone(), compute_message_storage_bytes(&state.db, &storage, &mid).await);
                    }
                }
                if let Ok(um_id) = um_row.try_get::<String, _>("id") {
                    let del_res = sqlx::query("DELETE FROM `user_mail` WHERE `id` = ?")
                        .bind(&um_id)
                        .execute(&state.db)
                        .await?;
                    if del_res.rows_affected() > 0 {
                        if let Ok(mid) = um_row.try_get::<String, _>("message_id") {
                            let msg_bytes = size_cache.get(&mid).copied().unwrap_or(0);
                            crate::services::entitlement::adjust_service_storage_usage(
                                &state,
                                &user.tenant_id,
                                "MAIL",
                                -msg_bytes,
                                -1,
                            )
                            .await;
                        }
                    }
                }
                if let Ok(mid) = um_row.try_get::<String, _>("message_id") {
                    msg_ids_to_purge.push(mid);
                }
            }
        } else if let Some(ref tid) = trash_id {
            for um_row in &um_rows {
                if let (Ok(um_id), Ok(fid)) = (
                    um_row.try_get::<String, _>("id"),
                    um_row.try_get::<String, _>("folder_id"),
                ) {
                    if &fid != tid {
                        um_ids_to_trash.push(um_id);
                    }
                }
            }
        }
    }

    msg_ids_to_purge.sort();
    msg_ids_to_purge.dedup();
    if !msg_ids_to_purge.is_empty() {
        let storage = state.storage_service().await;
        for mid in msg_ids_to_purge {
            purge_unreferenced_message(&state.db, &storage, &mid).await;
        }
    }

    if let Some(ref tid) = trash_id {
        um_ids_to_trash.sort();
        um_ids_to_trash.dedup();
        move_user_mails_to_folder(&state.db, &um_ids_to_trash, tid).await?;
    }

    Ok(Json(serde_json::json!({ "success": true, "count": dto.ids.len() })))
}

#[utoipa::path(
    post,
    path = "/api/mails/bulk-move",
    tag = "Mails",
    security(("bearerAuth" = [])),
    request_body = BulkMoveDto,
    responses((status = 200, description = "일괄 이동"))
)]
pub async fn bulk_move(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<BulkMoveDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let _folder_exists: String = sqlx::query_scalar(
        "SELECT `id` FROM `mail_folder` WHERE `id` = ? AND `user_id` = ? LIMIT 1",
    )
    .bind(&dto.target_folder_id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("대상 편지함을 찾을 수 없습니다.".to_string()))?;

    let folder_filter = dto
        .folder_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut um_ids: Vec<String> = Vec::new();
    for id in &dto.ids {
        let rows: Vec<String> = if let Some(fid) = folder_filter {
            sqlx::query_scalar(
                "SELECT `id` FROM `user_mail` WHERE `user_id` = ? AND `folder_id` = ? AND (`message_id` = ? OR `id` = ?) AND `folder_id` <> ?",
            )
            .bind(&user.id)
            .bind(fid)
            .bind(id)
            .bind(id)
            .bind(&dto.target_folder_id)
            .fetch_all(&state.db)
            .await?
        } else {
            sqlx::query_scalar(
                "SELECT `id` FROM `user_mail` WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?) AND `folder_id` <> ?",
            )
            .bind(&user.id)
            .bind(id)
            .bind(id)
            .bind(&dto.target_folder_id)
            .fetch_all(&state.db)
            .await?
        };
        um_ids.extend(rows);
    }
    um_ids.sort();
    um_ids.dedup();
    move_user_mails_to_folder(&state.db, &um_ids, &dto.target_folder_id).await?;

    Ok(Json(serde_json::json!({ "success": true, "count": dto.ids.len() })))
}

#[utoipa::path(post, path = "/api/mails/drafts", tag = "Mails", security(("bearerAuth" = [])), responses((status = 201, description = "메일 임시저장")))]
pub async fn save_draft(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    let subject = body
        .get("subject")
        .and_then(|v| v.as_str())
        .unwrap_or("(제목 없음)")
        .to_string();
    let html = body
        .get("bodyHtml")
        .or_else(|| body.get("html"))
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .to_string();
    let text = body
        .get("bodyText")
        .or_else(|| body.get("text"))
        .and_then(|v| v.as_str())
        .unwrap_or(&html)
        .to_string();
    let html_final = if html.is_empty() { text.clone() } else { html };
    let from_mb: Mailbox = format!("{} <{}>", user.name, user.email)
        .parse()
        .map_err(|e| AppError::BadRequest(format!("발신자 오류: {e}")))?;
    let mut builder = Message::builder().from(from_mb).subject(&subject);
    if let Some(to_arr) = body.get("to").and_then(|v| v.as_array()) {
        for addr in to_arr.iter().filter_map(|v| v.as_str()) {
            if let Ok(mb) = addr.trim().parse::<Mailbox>() {
                builder = builder.to(mb);
            }
        }
    }
    if let Some(cc_arr) = body.get("cc").and_then(|v| v.as_array()) {
        for addr in cc_arr.iter().filter_map(|v| v.as_str()) {
            if let Ok(mb) = addr.trim().parse::<Mailbox>() {
                builder = builder.cc(mb);
            }
        }
    }
    let email_msg = builder
        .multipart(MultiPart::alternative()
            .singlepart(SinglePart::builder().header(ContentType::TEXT_PLAIN).body(text))
            .singlepart(SinglePart::builder().header(ContentType::TEXT_HTML).body(html_final)))
        .map_err(|e| AppError::Internal(e.to_string()))?;

    let msg_id = body
        .get("draftId")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let storage = state.storage_service().await;
    let eml_key = crate::services::storage::StorageService::tenant_eml_key(&user.tenant_id, &msg_id);
    let eml_storage_path = storage
        .put_object(&eml_key, &email_msg.formatted(), "message/rfc822")
        .await?;

    let existing: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `mail_message` WHERE `id` = ? LIMIT 1",
    )
    .bind(&msg_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    if existing.is_some() {
        sqlx::query(
            "UPDATE `mail_message` SET `subject` = ?, `raw_file_path` = ? WHERE `id` = ?",
        )
        .bind(&subject)
        .bind(&eml_storage_path)
        .bind(&msg_id)
        .execute(&state.db)
        .await?;
    } else {
        sqlx::query(
            "INSERT INTO `mail_message` (`id`, `tenant_id`, `direction`, `sender`, `subject`, `raw_file_path`, `status`) VALUES (?, ?, 'OUTBOUND', ?, ?, ?, 'PROCESSED')",
        )
        .bind(&msg_id)
        .bind(&user.tenant_id)
        .bind(&user.email)
        .bind(&subject)
        .bind(&eml_storage_path)
        .execute(&state.db)
        .await?;

        if let Ok(Some(draft_row)) = sqlx::query("SELECT `id`, `uidnext` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'DRAFTS' LIMIT 1")
            .bind(&user.id)
            .fetch_optional(&state.db)
            .await
        {
            let fid: String = draft_row.try_get("id").unwrap_or_default();
            let uidnext: u32 = draft_row.try_get("uidnext").unwrap_or(1);
            let _ = sqlx::query(
                "INSERT INTO `user_mail` (`id`, `tenant_id`, `user_id`, `folder_id`, `message_id`, `uid`, `is_read`, `is_seen`, `is_draft`) VALUES (?, ?, ?, ?, ?, ?, TRUE, TRUE, TRUE)",
            )
            .bind(uuid::Uuid::new_v4().to_string())
            .bind(&user.tenant_id)
            .bind(&user.id)
            .bind(&fid)
            .bind(&msg_id)
            .bind(uidnext)
            .execute(&state.db)
            .await;
            let _ = sqlx::query("UPDATE `mail_folder` SET `uidnext` = `uidnext` + 1 WHERE `id` = ?").bind(&fid).execute(&state.db).await;
        }
    }

    Ok((StatusCode::CREATED, Json(serde_json::json!({ "id": msg_id, "success": true }))))
}

#[utoipa::path(post, path = "/api/mails/{id}/retry", tag = "Mails", security(("bearerAuth" = [])), responses((status = 200, description = "단건 재발송")))]
pub async fn retry_mail(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query("SELECT `direction`, `raw_file_path` FROM `mail_message` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1")
        .bind(&id)
        .bind(&user.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("메일을 찾을 수 없습니다.".to_string()))?;
    let direction: String = row.try_get("direction").unwrap_or_default();
    if direction != "OUTBOUND" {
        return Err(AppError::BadRequest("발신 메일만 재발송할 수 있습니다.".to_string()));
    }
    let raw_path: String = row.try_get("raw_file_path").unwrap_or_default();
    let storage = state.storage_service().await;
    let _eml_bytes = storage
        .get_object(&raw_path)
        .await
        .map_err(|_| AppError::NotFound("원본 EML 파일을 찾을 수 없습니다.".to_string()))?;

    sqlx::query("UPDATE `mail_message` SET `status` = 'PROCESSED', `failure_reason` = NULL WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "success": true, "id": id, "status": "PROCESSED" })))
}

#[utoipa::path(post, path = "/api/mails/bulk-retry", tag = "Mails", security(("bearerAuth" = [])), responses((status = 200, description = "일괄 재발송")))]
pub async fn bulk_retry_mail(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let ids = body.get("ids").and_then(|v| v.as_array()).cloned().unwrap_or_default();
    let mut retried = 0usize;
    for id_val in &ids {
        if let Some(id) = id_val.as_str() {
            if let Ok(res) = sqlx::query("UPDATE `mail_message` SET `status` = 'PROCESSED', `failure_reason` = NULL WHERE `id` = ? AND `tenant_id` = ? AND `direction` = 'OUTBOUND'")
                .bind(id)
                .bind(&user.tenant_id)
                .execute(&state.db)
                .await
            {
                if res.rows_affected() > 0 {
                    retried += 1;
                }
            }
        }
    }
    Ok(Json(serde_json::json!({ "success": true, "retried": retried })))
}

#[utoipa::path(post, path = "/api/mails/{id}/report-spam", tag = "Mails", security(("bearerAuth" = [])), responses((status = 200, description = "스팸 신고")))]
pub async fn report_spam(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let _ = crate::routes::users::ensure_user_system_folders(&state.db, &user.id).await;
    let spam_row = sqlx::query(
        "SELECT `id`, `uidnext` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'SPAM' LIMIT 1",
    )
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("스팸메일함을 찾을 수 없습니다.".to_string()))?;
    let spam_fid: String = spam_row.try_get("id").unwrap_or_default();
    let uidnext: u32 = spam_row.try_get("uidnext").unwrap_or(1);

    let res = sqlx::query(
        "UPDATE `user_mail` SET `folder_id` = ?, `uid` = ? WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?)",
    )
    .bind(&spam_fid)
    .bind(uidnext)
    .bind(&user.id)
    .bind(&id)
    .bind(&id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() > 0 {
        let _ = sqlx::query("UPDATE `mail_folder` SET `uidnext` = `uidnext` + 1 WHERE `id` = ?")
            .bind(&spam_fid)
            .execute(&state.db)
            .await;
    }

    if let Ok(Some(sender)) = sqlx::query_scalar::<_, String>(
        "SELECT mm.`sender` FROM `mail_message` mm LEFT JOIN `user_mail` um ON um.`message_id` = mm.`id` WHERE mm.`id` = ? OR um.`id` = ? LIMIT 1",
    )
    .bind(&id)
    .bind(&id)
    .fetch_optional(&state.db)
    .await
    {
        let pattern = sender.trim().to_lowercase();
        if !pattern.is_empty() {
            let _ = sqlx::query("DELETE FROM `spam_rules` WHERE `tenant_id` = ? AND `user_id` = ? AND `type` = 'WHITELIST' AND LOWER(`pattern`) = ?")
                .bind(&user.tenant_id)
                .bind(&user.id)
                .bind(&pattern)
                .execute(&state.db)
                .await;
            let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `spam_rules` WHERE `tenant_id` = ? AND `user_id` = ? AND `type` = 'BLACKLIST' AND LOWER(`pattern`) = ?")
                .bind(&user.tenant_id)
                .bind(&user.id)
                .bind(&pattern)
                .fetch_one(&state.db)
                .await
                .unwrap_or(0);
            if exists == 0 {
                let _ = sqlx::query("INSERT INTO `spam_rules` (`id`, `tenant_id`, `user_id`, `type`, `target_type`, `pattern`) VALUES (?, ?, ?, 'BLACKLIST', 'EMAIL', ?)")
                    .bind(uuid::Uuid::new_v4().to_string())
                    .bind(&user.tenant_id)
                    .bind(&user.id)
                    .bind(&pattern)
                    .execute(&state.db)
                    .await;
            }
        }
    }
    Ok(Json(serde_json::json!({ "success": true })))
}

#[utoipa::path(post, path = "/api/mails/{id}/unreport-spam", tag = "Mails", security(("bearerAuth" = [])), responses((status = 200, description = "스팸 해제")))]
pub async fn unreport_spam(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let _ = crate::routes::users::ensure_user_system_folders(&state.db, &user.id).await;
    let inbox_row = sqlx::query(
        "SELECT `id`, `uidnext` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'INBOX' LIMIT 1",
    )
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("받은편지함을 찾을 수 없습니다.".to_string()))?;
    let inbox_fid: String = inbox_row.try_get("id").unwrap_or_default();
    let uidnext: u32 = inbox_row.try_get("uidnext").unwrap_or(1);

    let res = sqlx::query(
        "UPDATE `user_mail` SET `folder_id` = ?, `uid` = ? WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?)",
    )
    .bind(&inbox_fid)
    .bind(uidnext)
    .bind(&user.id)
    .bind(&id)
    .bind(&id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() > 0 {
        let _ = sqlx::query("UPDATE `mail_folder` SET `uidnext` = `uidnext` + 1 WHERE `id` = ?")
            .bind(&inbox_fid)
            .execute(&state.db)
            .await;
    }

    if let Ok(Some(sender)) = sqlx::query_scalar::<_, String>(
        "SELECT mm.`sender` FROM `mail_message` mm LEFT JOIN `user_mail` um ON um.`message_id` = mm.`id` WHERE mm.`id` = ? OR um.`id` = ? LIMIT 1",
    )
    .bind(&id)
    .bind(&id)
    .fetch_optional(&state.db)
    .await
    {
        let pattern = sender.trim().to_lowercase();
        if !pattern.is_empty() {
            let _ = sqlx::query("DELETE FROM `spam_rules` WHERE `tenant_id` = ? AND `user_id` = ? AND `type` = 'BLACKLIST' AND LOWER(`pattern`) = ?")
                .bind(&user.tenant_id)
                .bind(&user.id)
                .bind(&pattern)
                .execute(&state.db)
                .await;
            let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `spam_rules` WHERE `tenant_id` = ? AND `user_id` = ? AND `type` = 'WHITELIST' AND LOWER(`pattern`) = ?")
                .bind(&user.tenant_id)
                .bind(&user.id)
                .bind(&pattern)
                .fetch_one(&state.db)
                .await
                .unwrap_or(0);
            if exists == 0 {
                let _ = sqlx::query("INSERT INTO `spam_rules` (`id`, `tenant_id`, `user_id`, `type`, `target_type`, `pattern`) VALUES (?, ?, ?, 'WHITELIST', 'EMAIL', ?)")
                    .bind(uuid::Uuid::new_v4().to_string())
                    .bind(&user.tenant_id)
                    .bind(&user.id)
                    .bind(&pattern)
                    .execute(&state.db)
                    .await;
            }
        }
    }
    Ok(Json(serde_json::json!({ "success": true })))
}
