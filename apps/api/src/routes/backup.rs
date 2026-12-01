use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::state::AppState;
use axum::body::Body;
use axum::extract::{Path, State};
use axum::http::{header, StatusCode};
use axum::response::Response;
use axum::Json;
use chrono::{Duration, Utc};
use serde::Deserialize;
use sqlx::Row;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use utoipa::ToSchema;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateBackupDto {
    pub folder_id: Option<String>,
    pub folder_ids: Option<Vec<String>>,
}

#[utoipa::path(
    get,
    path = "/api/mail/backup",
    tag = "MailBackup",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "메일 백업 작업 목록 조회"))
)]
pub async fn list_backups(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<serde_json::Value>>, AppError> {
    let rows = sqlx::query(
        "SELECT `id`, `folder_id`, `folder_name`, `status`, `total_count`, `file_size_bytes`, `download_token`, `error_message`, `expires_at`, `created_at`
         FROM `mail_backup` WHERE `user_id` = ? AND `tenant_id` = ? ORDER BY `created_at` DESC LIMIT 30",
    )
    .bind(&user.id)
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let now = Utc::now().naive_utc();
    let dt_iso = |dt: Option<chrono::NaiveDateTime>| -> Option<String> {
        dt.map(|n| chrono::DateTime::<chrono::Utc>::from_naive_utc_and_offset(n, chrono::Utc).to_rfc3339())
    };
    let items = rows
        .into_iter()
        .map(|r| {
            let db_status = r.try_get::<String, _>("status").unwrap_or_else(|_| "PENDING".to_string());
            let expires_at: Option<chrono::NaiveDateTime> = r.try_get("expires_at").ok().flatten();
            let is_expired = expires_at.map(|e| e <= now).unwrap_or(false);
            let effective_status = if db_status != "FAILED" && is_expired {
                "EXPIRED".to_string()
            } else {
                db_status
            };
            let raw_token: String = r.try_get("download_token").unwrap_or_default();
            let (token_opt, url_opt) = if effective_status == "COMPLETED" && !is_expired && !raw_token.is_empty() {
                (
                    Some(raw_token.clone()),
                    Some(format!("/api/mail/backup/download/{raw_token}")),
                )
            } else {
                (None, None)
            };
            serde_json::json!({
                "id": r.try_get::<String, _>("id").unwrap_or_default(),
                "folderId": r.try_get::<Option<String>, _>("folder_id").ok().flatten(),
                "folderName": r.try_get::<String, _>("folder_name").unwrap_or_default(),
                "status": effective_status,
                "totalCount": r.try_get::<i32, _>("total_count").unwrap_or(0),
                "fileSizeBytes": r.try_get::<i64, _>("file_size_bytes").unwrap_or(0),
                "downloadToken": token_opt,
                "downloadUrl": url_opt,
                "errorMessage": r.try_get::<Option<String>, _>("error_message").ok().flatten(),
                "expiresAt": dt_iso(expires_at),
                "createdAt": dt_iso(r.try_get("created_at").ok().flatten()),
            })
        })
        .collect();

    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/mail/backup",
    tag = "MailBackup",
    security(("bearerAuth" = [])),
    request_body = CreateBackupDto,
    responses((status = 201, description = "메일 백업 ZIP 생성"))
)]
pub async fn create_backup(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateBackupDto>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    let active_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_backup` WHERE `user_id` = ? AND `status` IN ('PENDING', 'PROCESSING')",
    )
    .bind(&user.id)
    .fetch_one(&state.db)
    .await?;
    if active_count > 0 {
        return Err(AppError::Conflict(
            "이미 진행 중인 백업 작업이 있습니다. 완료 후 다시 시도해 주세요.".to_string(),
        ));
    }

    let mut target_folder_ids: Vec<String> = dto
        .folder_ids
        .clone()
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    if target_folder_ids.is_empty() {
        if let Some(ref fid) = dto.folder_id {
            if !fid.trim().is_empty() {
                target_folder_ids.push(fid.trim().to_string());
            }
        }
    }

    let folder_name = if target_folder_ids.is_empty() {
        "전체 메일".to_string()
    } else if target_folder_ids.len() == 1 {
        sqlx::query_scalar::<_, String>(
            "SELECT `name` FROM `mail_folder` WHERE `id` = ? AND `user_id` = ?",
        )
        .bind(&target_folder_ids[0])
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?
        .unwrap_or_else(|| "폴더".to_string())
    } else {
        format!("선택한 편지함 ({}개)", target_folder_ids.len())
    };

    let rows = sqlx::query(
        "SELECT mm.`id`, mm.`subject`, mm.`raw_file_path`, um.`uid`, um.`folder_id`, mf.`name` AS folder_name, mm.`created_at`
         FROM `user_mail` um
         INNER JOIN `mail_message` mm ON mm.`id` = um.`message_id`
         LEFT JOIN `mail_folder` mf ON mf.`id` = um.`folder_id`
         WHERE um.`user_id` = ? AND um.`is_deleted` = FALSE",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;

    let filtered_rows: Vec<_> = if target_folder_ids.is_empty() {
        rows
    } else {
        rows.into_iter()
            .filter(|r| {
                r.try_get::<Option<String>, _>("folder_id")
                    .ok()
                    .flatten()
                    .map(|fid| target_folder_ids.contains(&fid))
                    .unwrap_or(false)
            })
            .collect()
    };

    let backup_id = uuid::Uuid::new_v4().to_string();
    let token = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let backup_dir = PathBuf::from(&state.config.smtp.archive_dir)
        .join("backups")
        .join(&user.id);
    let _ = fs::create_dir_all(&backup_dir);
    let zip_path = backup_dir.join(format!("LEMail_Backup_{backup_id}.zip"));

    let file = fs::File::create(&zip_path)
        .map_err(|e| AppError::Internal(format!("백업 파일 생성 실패: {e}")))?;
    let mut zip = ZipWriter::new(file);
    let options = SimpleFileOptions::default();

    let sanitize = |s: &str, max_len: usize| -> String {
        let cleaned: String = s
            .chars()
            .map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { c })
            .collect();
        cleaned.chars().take(max_len).collect()
    };

    let total_count = filtered_rows.len() as i32;
    for r in &filtered_rows {
        let mid: String = r.try_get("id").unwrap_or_default();
        let raw_path: String = r.try_get("raw_file_path").unwrap_or_default();
        let uid: u32 = r.try_get("uid").unwrap_or(0);
        let f_name: String = r
            .try_get::<Option<String>, _>("folder_name")
            .ok()
            .flatten()
            .unwrap_or_else(|| "Mail".to_string());
        let subj: String = r
            .try_get::<Option<String>, _>("subject")
            .ok()
            .flatten()
            .unwrap_or_else(|| mid.clone());
        let date_str = r
            .try_get::<Option<chrono::NaiveDateTime>, _>("created_at")
            .ok()
            .flatten()
            .map(|d| d.format("%Y%m%d").to_string())
            .unwrap_or_else(|| Utc::now().format("%Y%m%d").to_string());

        let entry_name = format!(
            "{}/{}_{}_{}.eml",
            sanitize(&f_name, 40),
            date_str,
            sanitize(&subj, 60),
            uid
        );
        if let Ok(bytes) = fs::read(&raw_path) {
            if zip.start_file(entry_name, options).is_ok() {
                let _ = zip.write_all(&bytes);
            }
        }
    }
    zip.finish()
        .map_err(|e| AppError::Internal(format!("ZIP 마무리 실패: {e}")))?;

    let size_bytes = fs::metadata(&zip_path).map(|m| m.len() as i64).unwrap_or(0);
    let expires_dt = Utc::now() + Duration::days(7);
    let expires_at = expires_dt.naive_utc();
    let stored_folder_id = target_folder_ids.first().cloned();

    sqlx::query(
        "INSERT INTO `mail_backup` (`id`, `tenant_id`, `user_id`, `folder_id`, `folder_name`, `status`, `total_count`, `file_size_bytes`, `file_path`, `download_token`, `expires_at`)
         VALUES (?, ?, ?, ?, ?, 'COMPLETED', ?, ?, ?, ?, ?)",
    )
    .bind(&backup_id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&stored_folder_id)
    .bind(&folder_name)
    .bind(total_count)
    .bind(size_bytes)
    .bind(zip_path.to_string_lossy().to_string())
    .bind(&token)
    .bind(expires_at)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": backup_id,
            "folderId": stored_folder_id,
            "folderName": folder_name,
            "status": "COMPLETED",
            "totalCount": total_count,
            "fileSizeBytes": size_bytes,
            "downloadToken": token,
            "downloadUrl": format!("/api/mail/backup/download/{token}"),
            "errorMessage": null,
            "expiresAt": expires_dt.to_rfc3339(),
            "createdAt": Utc::now().to_rfc3339(),
        })),
    ))
}

#[utoipa::path(
    get,
    path = "/api/mail/backup/download/{token}",
    tag = "MailBackup",
    responses((status = 200, description = "백업 ZIP 파일 다운로드"))
)]
pub async fn download_backup(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> Result<Response, AppError> {
    let row = sqlx::query(
        "SELECT `id`, `file_path`, `folder_name`, `expires_at` FROM `mail_backup` WHERE `download_token` = ? AND `status` = 'COMPLETED' LIMIT 1",
    )
    .bind(&token)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("백업 파일을 찾을 수 없습니다.".to_string()))?;

    let backup_id: String = row.try_get("id").unwrap_or_default();
    let file_path: String = row.try_get("file_path").unwrap_or_default();
    let folder_name: String = row
        .try_get::<Option<String>, _>("folder_name")
        .ok()
        .flatten()
        .unwrap_or_else(|| "backup".to_string());
    let expires_at: Option<chrono::NaiveDateTime> = row.try_get("expires_at").ok().flatten();

    if expires_at.map(|e| e <= Utc::now().naive_utc()).unwrap_or(false) {
        let _ = fs::remove_file(&file_path);
        let _ = sqlx::query(
            "UPDATE `mail_backup` SET `status` = 'EXPIRED', `file_path` = NULL WHERE `id` = ?",
        )
        .bind(&backup_id)
        .execute(&state.db)
        .await;
        return Err(AppError::NotFound("만료된 백업 파일입니다.".to_string()));
    }

    let bytes = fs::read(&file_path)
        .map_err(|_| AppError::NotFound("백업 파일이 디스크에 없습니다.".to_string()))?;

    let safe_folder: String = folder_name
        .chars()
        .map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') { '_' } else { c })
        .collect();
    let date_str = Utc::now().format("%Y%m%d").to_string();
    let filename = format!("LEMail_Backup_{safe_folder}_{date_str}.zip");
    let disp = format!("attachment; filename=\"{filename}\"");

    let resp = Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, "application/zip")
        .header(header::CONTENT_DISPOSITION, disp)
        .body(Body::from(bytes))
        .map_err(|e| AppError::Internal(e.to_string()))?;

    Ok(resp)
}
