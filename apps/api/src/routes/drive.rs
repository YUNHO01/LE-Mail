use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::services::storage::StorageService;
use crate::state::AppState;
use axum::body::Bytes;
use axum::extract::{Path, Query, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::IntoResponse;
use axum::Json;
use base64::Engine as _;
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::Row;
use utoipa::ToSchema;

const DEFAULT_CHUNK_SIZE_BYTES: i64 = 5 * 1024 * 1024; // 5 MiB
const MIN_CHUNK_SIZE_BYTES: i64 = 64 * 1024; // 64 KiB
const MAX_CHUNK_SIZE_BYTES: i64 = 50 * 1024 * 1024; // 50 MiB
const MAX_SINGLE_UPLOAD_BYTES: usize = 25 * 1024 * 1024; // 25 MiB
const UPLOAD_SESSION_TTL_HOURS: i64 = 24;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct InitUploadRequest {
    pub file_name: String,
    pub total_size: i64,
    pub chunk_size: Option<i64>,
    pub parent_id: Option<String>,
    pub scope: Option<String>,
    pub mime_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct InitUploadResponse {
    pub session_id: String,
    pub file_name: String,
    pub total_size: i64,
    pub chunk_size: i64,
    pub total_chunks: i32,
    pub status: String,
    pub expires_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UploadPartResponse {
    pub session_id: String,
    pub part_number: i32,
    pub etag: String,
    pub uploaded_parts_count: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CompleteUploadRequest {
    pub checksum_sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SingleUploadRequest {
    pub file_name: String,
    pub parent_id: Option<String>,
    pub scope: Option<String>,
    pub mime_type: Option<String>,
    pub content_base64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DriveItemDto {
    pub id: String,
    pub tenant_id: String,
    pub owner_id: String,
    pub parent_id: Option<String>,
    pub scope: String,
    pub item_type: String,
    pub name: String,
    pub storage_key: Option<String>,
    pub size_bytes: i64,
    pub mime_type: Option<String>,
    pub checksum_sha256: Option<String>,
    pub is_starred: bool,
    pub trashed_at: Option<DateTime<Utc>>,
    pub created_by: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UserDriveQuotaSummaryDto {
    pub user_id: String,
    pub drive_quota_bytes: Option<i64>,
    pub drive_used_bytes: i64,
    pub tenant_storage_limit_bytes: Option<i64>,
    pub tenant_storage_used_bytes: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateFolderRequest {
    pub name: String,
    pub parent_id: Option<String>,
    pub scope: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RenameDriveItemRequest {
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct MoveDriveItemRequest {
    pub target_parent_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CopyDriveItemRequest {
    pub target_parent_id: Option<String>,
    pub name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ToggleStarRequest {
    pub is_starred: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DriveBreadcrumbDto {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DriveListResponse {
    pub items: Vec<DriveItemDto>,
    pub breadcrumbs: Vec<DriveBreadcrumbDto>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ContentQuery {
    pub download: Option<bool>,
    pub password: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DriveShareDto {
    pub id: String,
    pub tenant_id: String,
    pub item_id: String,
    pub target_type: String,
    pub target_id: String,
    pub permission: String,
    pub shared_by: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpsertDriveShareRequest {
    pub target_type: String,
    pub target_id: String,
    pub permission: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DrivePublicLinkDto {
    pub id: String,
    pub tenant_id: String,
    pub item_id: String,
    pub token: String,
    pub share_url: String,
    pub file_name: String,
    pub size_bytes: i64,
    pub has_password: bool,
    pub expires_at: Option<DateTime<Utc>>,
    pub max_downloads: Option<i32>,
    pub download_count: i32,
    pub allow_download: bool,
    pub is_active: bool,
    pub created_by: String,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreatePublicLinkRequest {
    pub password: Option<String>,
    pub expires_at: Option<DateTime<Utc>>,
    pub max_downloads: Option<i32>,
    pub allow_download: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PublicDriveLinkInfoDto {
    pub item_name: String,
    pub item_type: String,
    pub size_bytes: i64,
    pub mime_type: Option<String>,
    pub has_password: bool,
    pub allow_download: bool,
    pub expires_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ListDriveItemsQuery {
    pub parent_id: Option<String>,
    pub scope: Option<String>,
    pub sort_by: Option<String>,
    pub sort_dir: Option<String>,
    pub item_type: Option<String>,
    pub starred_only: Option<bool>,
    pub q: Option<String>,
    pub ext: Option<String>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct SessionChunkMetadata {
    upload_id: Option<String>,
    parts: Vec<UploadedPartMeta>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UploadedPartMeta {
    part_number: i32,
    etag: String,
    size: i64,
}

pub(crate) fn sanitize_drive_filename(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(AppError::BadRequest("파일명이 비어 있습니다.".to_string()));
    }
    let cleaned: String = trimmed
        .chars()
        .map(|c| match c {
            '/' | '\\' | '\0' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            _ => c,
        })
        .collect();
    let final_name = cleaned.trim_matches('.').trim();
    if final_name.is_empty() {
        return Err(AppError::BadRequest("유효하지 않은 파일명입니다.".to_string()));
    }
    if final_name.chars().count() > 255 {
        return Err(AppError::BadRequest(
            "파일명은 255자를 초과할 수 없습니다.".to_string(),
        ));
    }
    Ok(final_name.to_string())
}

pub(crate) fn compute_total_chunks(total_size: i64, chunk_size: i64) -> Result<i32, AppError> {
    if total_size <= 0 {
        return Err(AppError::BadRequest("totalSize는 0보다 커야 합니다.".to_string()));
    }
    if !(MIN_CHUNK_SIZE_BYTES..=MAX_CHUNK_SIZE_BYTES).contains(&chunk_size) {
        return Err(AppError::BadRequest(format!(
            "chunkSize는 {MIN_CHUNK_SIZE_BYTES}~{MAX_CHUNK_SIZE_BYTES} 바이트 범위여야 합니다."
        )));
    }
    let count = (total_size + chunk_size - 1) / chunk_size;
    i32::try_from(count)
        .map_err(|_| AppError::BadRequest("청크 수가 허용 범위를 초과했습니다.".to_string()))
}

fn normalize_scope(raw: Option<&str>) -> String {
    match raw.map(|s| s.trim().to_ascii_uppercase()).as_deref() {
        Some("TEAM") => "TEAM".to_string(),
        _ => "MY".to_string(),
    }
}

async fn validate_parent_folder(
    state: &AppState,
    tenant_id: &str,
    parent_id: Option<&str>,
) -> Result<Option<String>, AppError> {
    let Some(pid) = parent_id.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let row = sqlx::query(
        "SELECT `id`, `item_type`, `trashed_at` FROM `drive_items` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(pid)
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("상위 폴더를 찾을 수 없습니다.".to_string()));
    };
    let item_type: String = r.try_get("item_type").unwrap_or_default();
    let trashed: Option<DateTime<Utc>> = r.try_get("trashed_at").ok().flatten();
    if item_type != "FOLDER" || trashed.is_some() {
        return Err(AppError::BadRequest(
            "유효한 상위 폴더가 아닙니다.".to_string(),
        ));
    }
    Ok(Some(pid.to_string()))
}

#[utoipa::path(
    post,
    path = "/api/drive/uploads/init",
    tag = "Drive",
    security(("bearerAuth" = [])),
    request_body = InitUploadRequest,
    responses(
        (status = 201, description = "분할 업로드 세션 초기화 성공", body = InitUploadResponse),
        (status = 403, description = "스토리지 용량 한도 초과")
    )
)]
pub async fn init_chunked_upload(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<InitUploadRequest>,
) -> Result<(StatusCode, Json<InitUploadResponse>), AppError> {
    let safe_name = sanitize_drive_filename(&body.file_name)?;
    let chunk_size = body.chunk_size.unwrap_or(DEFAULT_CHUNK_SIZE_BYTES);
    let total_chunks = compute_total_chunks(body.total_size, chunk_size)?;
    let scope = normalize_scope(body.scope.as_deref());
    let parent_id = validate_parent_folder(&state, &user.tenant_id, body.parent_id.as_deref()).await?;

    crate::services::entitlement::check_drive_upload_quotas(
        &state,
        &user.tenant_id,
        &user.id,
        body.total_size,
    )
    .await?;

    let session_id = uuid::Uuid::new_v4().to_string();
    let file_id = uuid::Uuid::new_v4().to_string();
    let storage_key = StorageService::tenant_drive_key(&user.tenant_id, &file_id, &safe_name);
    let mime_type = body
        .mime_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("application/octet-stream")
        .to_string();

    let storage = state.storage_service().await;
    let init_res = storage
        .initiate_multipart_upload(&storage_key, &mime_type, &session_id)
        .await?;

    let meta = SessionChunkMetadata {
        upload_id: init_res.upload_id,
        parts: Vec::new(),
    };
    let meta_json = serde_json::to_string(&meta)
        .map_err(|e| AppError::Internal(format!("메타데이터 직렬화 실패: {e}")))?;
    let expires_at = Utc::now() + Duration::hours(UPLOAD_SESSION_TTL_HOURS);

    sqlx::query(
        "INSERT INTO `drive_upload_sessions` (
            `id`, `tenant_id`, `user_id`, `parent_id`, `scope`, `file_name`, `mime_type`,
            `total_size`, `chunk_size`, `total_chunks`, `uploaded_chunks_json`,
            `storage_key`, `temp_dir`, `status`, `expires_at`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'INIT', ?)",
    )
    .bind(&session_id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&parent_id)
    .bind(&scope)
    .bind(&safe_name)
    .bind(&mime_type)
    .bind(body.total_size)
    .bind(chunk_size)
    .bind(total_chunks)
    .bind(&meta_json)
    .bind(&storage_key)
    .bind(&init_res.temp_dir)
    .bind(expires_at)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(InitUploadResponse {
            session_id,
            file_name: safe_name,
            total_size: body.total_size,
            chunk_size,
            total_chunks,
            status: "INIT".to_string(),
            expires_at,
        }),
    ))
}

#[utoipa::path(
    put,
    path = "/api/drive/uploads/{sessionId}/parts/{partNumber}",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(
        ("sessionId" = String, Path, description = "업로드 세션 ID"),
        ("partNumber" = i32, Path, description = "청크 파트 번호 (1-based)")
    ),
    request_body(content = Vec<u8>, content_type = "application/octet-stream"),
    responses(
        (status = 200, description = "청크 파트 업로드 성공", body = UploadPartResponse)
    )
)]
pub async fn upload_chunk_part(
    State(state): State<AppState>,
    user: AuthUser,
    Path((session_id, part_number)): Path<(String, i32)>,
    body: Bytes,
) -> Result<Json<UploadPartResponse>, AppError> {
    if body.is_empty() {
        return Err(AppError::BadRequest("빈 청크는 업로드할 수 없습니다.".to_string()));
    }

    let row = sqlx::query(
        "SELECT `total_chunks`, `uploaded_chunks_json`, `storage_key`, `status`, `expires_at`
         FROM `drive_upload_sessions`
         WHERE `id` = ? AND `tenant_id` = ? AND `user_id` = ? LIMIT 1",
    )
    .bind(&session_id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("업로드 세션을 찾을 수 없습니다.".to_string()));
    };

    let status: String = r.try_get("status").unwrap_or_default();
    if status != "INIT" && status != "UPLOADING" {
        return Err(AppError::BadRequest(format!(
            "업로드 가능한 세션 상태가 아닙니다: {status}"
        )));
    }
    let expires_at: DateTime<Utc> = r.try_get("expires_at")?;
    if Utc::now() > expires_at {
        return Err(AppError::BadRequest("만료된 업로드 세션입니다.".to_string()));
    }

    let total_chunks: i32 = r.try_get("total_chunks")?;
    if part_number < 1 || part_number > total_chunks {
        return Err(AppError::BadRequest(format!(
            "partNumber는 1~{total_chunks} 범위여야 합니다."
        )));
    }

    let storage_key: String = r.try_get("storage_key")?;
    let meta_str: String = r.try_get("uploaded_chunks_json").unwrap_or_default();
    let mut meta: SessionChunkMetadata =
        serde_json::from_str(&meta_str).unwrap_or_default();

    let storage = state.storage_service().await;
    let etag = storage
        .upload_part(
            &storage_key,
            &session_id,
            meta.upload_id.as_deref(),
            part_number,
            &body,
        )
        .await?;

    let part_size = i64::try_from(body.len()).unwrap_or(0);
    if let Some(existing) = meta.parts.iter_mut().find(|p| p.part_number == part_number) {
        existing.etag = etag.clone();
        existing.size = part_size;
    } else {
        meta.parts.push(UploadedPartMeta {
            part_number,
            etag: etag.clone(),
            size: part_size,
        });
    }
    meta.parts.sort_by_key(|p| p.part_number);
    let uploaded_parts_count = meta.parts.len();

    let updated_json = serde_json::to_string(&meta)
        .map_err(|e| AppError::Internal(format!("메타데이터 직렬화 실패: {e}")))?;

    sqlx::query(
        "UPDATE `drive_upload_sessions` SET `uploaded_chunks_json` = ?, `status` = 'UPLOADING' WHERE `id` = ?",
    )
    .bind(&updated_json)
    .bind(&session_id)
    .execute(&state.db)
    .await?;

    Ok(Json(UploadPartResponse {
        session_id,
        part_number,
        etag,
        uploaded_parts_count,
    }))
}

#[utoipa::path(
    post,
    path = "/api/drive/uploads/{sessionId}/complete",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("sessionId" = String, Path, description = "업로드 세션 ID")),
    request_body = Option<CompleteUploadRequest>,
    responses(
        (status = 201, description = "분할 업로드 병합 및 파일 등록 완료", body = DriveItemDto)
    )
)]
pub async fn complete_chunked_upload(
    State(state): State<AppState>,
    user: AuthUser,
    Path(session_id): Path<String>,
    body: Option<Json<CompleteUploadRequest>>,
) -> Result<(StatusCode, Json<DriveItemDto>), AppError> {
    let row = sqlx::query(
        "SELECT `parent_id`, `scope`, `file_name`, `mime_type`, `total_size`, `total_chunks`,
                `uploaded_chunks_json`, `storage_key`, `status`
         FROM `drive_upload_sessions`
         WHERE `id` = ? AND `tenant_id` = ? AND `user_id` = ? LIMIT 1",
    )
    .bind(&session_id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("업로드 세션을 찾을 수 없습니다.".to_string()));
    };

    let status: String = r.try_get("status").unwrap_or_default();
    if status != "INIT" && status != "UPLOADING" {
        return Err(AppError::BadRequest(format!(
            "완료할 수 없는 세션 상태입니다: {status}"
        )));
    }

    let parent_id: Option<String> = r.try_get("parent_id").ok().flatten();
    let scope: String = r.try_get("scope").unwrap_or_else(|_| "MY".to_string());
    let file_name: String = r.try_get("file_name")?;
    let mime_type: Option<String> = r.try_get("mime_type").ok().flatten();
    let total_size: i64 = r.try_get("total_size")?;
    let total_chunks: i32 = r.try_get("total_chunks")?;
    let storage_key: String = r.try_get("storage_key")?;
    let meta_str: String = r.try_get("uploaded_chunks_json").unwrap_or_default();
    let meta: SessionChunkMetadata = serde_json::from_str(&meta_str).unwrap_or_default();

    for part_no in 1..=total_chunks {
        if !meta.parts.iter().any(|p| p.part_number == part_no) {
            return Err(AppError::BadRequest(format!(
                "아직 업로드되지 않은 청크가 있습니다: part {part_no}/{total_chunks}"
            )));
        }
    }

    crate::services::entitlement::check_drive_upload_quotas(
        &state,
        &user.tenant_id,
        &user.id,
        total_size,
    )
    .await?;

    let storage = state.storage_service().await;
    let parts_input: Vec<(i32, String)> = meta
        .parts
        .iter()
        .map(|p| (p.part_number, p.etag.clone()))
        .collect();
    let stored_path = storage
        .complete_multipart_upload(
            &storage_key,
            &session_id,
            meta.upload_id.as_deref(),
            parts_input,
        )
        .await?;

    let checksum = body
        .and_then(|b| b.0.checksum_sha256)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    let item_id = uuid::Uuid::new_v4().to_string();
    let now = Utc::now();

    sqlx::query(
        "INSERT INTO `drive_items` (
            `id`, `tenant_id`, `owner_id`, `parent_id`, `scope`, `item_type`,
            `name`, `storage_key`, `size_bytes`, `mime_type`, `checksum_sha256`,
            `is_starred`, `created_by`, `created_at`, `updated_at`
        ) VALUES (?, ?, ?, ?, ?, 'FILE', ?, ?, ?, ?, ?, FALSE, ?, ?, ?)",
    )
    .bind(&item_id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&parent_id)
    .bind(&scope)
    .bind(&file_name)
    .bind(&stored_path)
    .bind(total_size)
    .bind(&mime_type)
    .bind(&checksum)
    .bind(&user.id)
    .bind(now)
    .bind(now)
    .execute(&state.db)
    .await?;

    sqlx::query("UPDATE `drive_upload_sessions` SET `status` = 'COMPLETED' WHERE `id` = ?")
        .bind(&session_id)
        .execute(&state.db)
        .await?;

    crate::services::entitlement::adjust_user_drive_used_bytes(
        &state.db,
        &user.tenant_id,
        &user.id,
        total_size,
    )
    .await;

    crate::services::entitlement::adjust_service_storage_usage(
        &state,
        &user.tenant_id,
        "drive",
        total_size,
        1,
    )
    .await;

    Ok((
        StatusCode::CREATED,
        Json(DriveItemDto {
            id: item_id,
            tenant_id: user.tenant_id,
            owner_id: user.id.clone(),
            parent_id,
            scope,
            item_type: "FILE".to_string(),
            name: file_name,
            storage_key: Some(stored_path),
            size_bytes: total_size,
            mime_type,
            checksum_sha256: checksum,
            is_starred: false,
            trashed_at: None,
            created_by: user.id,
            created_at: now,
            updated_at: now,
        }),
    ))
}

#[utoipa::path(
    delete,
    path = "/api/drive/uploads/{sessionId}",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("sessionId" = String, Path, description = "업로드 세션 ID")),
    responses(
        (status = 200, description = "업로드 세션 취소 및 임시 파일 정리")
    )
)]
pub async fn abort_chunked_upload(
    State(state): State<AppState>,
    user: AuthUser,
    Path(session_id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query(
        "SELECT `uploaded_chunks_json`, `storage_key`, `status`
         FROM `drive_upload_sessions`
         WHERE `id` = ? AND `tenant_id` = ? AND `user_id` = ? LIMIT 1",
    )
    .bind(&session_id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("업로드 세션을 찾을 수 없습니다.".to_string()));
    };

    let status: String = r.try_get("status").unwrap_or_default();
    if status == "COMPLETED" {
        return Err(AppError::BadRequest("이미 완료된 업로드 세션입니다.".to_string()));
    }

    let storage_key: String = r.try_get("storage_key").unwrap_or_default();
    let meta_str: String = r.try_get("uploaded_chunks_json").unwrap_or_default();
    let meta: SessionChunkMetadata = serde_json::from_str(&meta_str).unwrap_or_default();

    let storage = state.storage_service().await;
    storage
        .abort_multipart_upload(&storage_key, &session_id, meta.upload_id.as_deref())
        .await?;

    sqlx::query("UPDATE `drive_upload_sessions` SET `status` = 'ABORTED' WHERE `id` = ?")
        .bind(&session_id)
        .execute(&state.db)
        .await?;

    Ok(Json(serde_json::json!({ "aborted": true, "sessionId": session_id })))
}

#[utoipa::path(
    post,
    path = "/api/drive/files/upload",
    tag = "Drive",
    security(("bearerAuth" = [])),
    request_body = SingleUploadRequest,
    responses(
        (status = 201, description = "단일 소용량 파일 업로드 성공", body = DriveItemDto),
        (status = 403, description = "스토리지 용량 한도 초과")
    )
)]
pub async fn upload_single_file(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<SingleUploadRequest>,
) -> Result<(StatusCode, Json<DriveItemDto>), AppError> {
    let safe_name = sanitize_drive_filename(&body.file_name)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(body.content_base64.trim())
        .map_err(|_| AppError::BadRequest("잘못된 Base64 파일 데이터입니다.".to_string()))?;

    if bytes.is_empty() {
        return Err(AppError::BadRequest("빈 파일은 업로드할 수 없습니다.".to_string()));
    }
    if bytes.len() > MAX_SINGLE_UPLOAD_BYTES {
        return Err(AppError::BadRequest(
            "단일 업로드 최대 크기(25MB)를 초과했습니다. 분할 업로드를 이용해 주세요.".to_string(),
        ));
    }

    let add_bytes = i64::try_from(bytes.len()).unwrap_or(i64::MAX);
    crate::services::entitlement::check_drive_upload_quotas(
        &state,
        &user.tenant_id,
        &user.id,
        add_bytes,
    )
    .await?;

    let scope = normalize_scope(body.scope.as_deref());
    let parent_id = validate_parent_folder(&state, &user.tenant_id, body.parent_id.as_deref()).await?;
    let mime_type = body
        .mime_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("application/octet-stream")
        .to_string();

    let mut hasher = Sha256::new();
    hasher.update(&bytes);
    let checksum = hex::encode(hasher.finalize());

    let item_id = uuid::Uuid::new_v4().to_string();
    let obj_key = StorageService::tenant_drive_key(&user.tenant_id, &item_id, &safe_name);
    let storage = state.storage_service().await;
    let stored_path = storage.put_object(&obj_key, &bytes, &mime_type).await?;
    let now = Utc::now();

    sqlx::query(
        "INSERT INTO `drive_items` (
            `id`, `tenant_id`, `owner_id`, `parent_id`, `scope`, `item_type`,
            `name`, `storage_key`, `size_bytes`, `mime_type`, `checksum_sha256`,
            `is_starred`, `created_by`, `created_at`, `updated_at`
        ) VALUES (?, ?, ?, ?, ?, 'FILE', ?, ?, ?, ?, ?, FALSE, ?, ?, ?)",
    )
    .bind(&item_id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&parent_id)
    .bind(&scope)
    .bind(&safe_name)
    .bind(&stored_path)
    .bind(add_bytes)
    .bind(&mime_type)
    .bind(&checksum)
    .bind(&user.id)
    .bind(now)
    .bind(now)
    .execute(&state.db)
    .await?;

    crate::services::entitlement::adjust_user_drive_used_bytes(
        &state.db,
        &user.tenant_id,
        &user.id,
        add_bytes,
    )
    .await;

    crate::services::entitlement::adjust_service_storage_usage(
        &state,
        &user.tenant_id,
        "drive",
        add_bytes,
        1,
    )
    .await;

    Ok((
        StatusCode::CREATED,
        Json(DriveItemDto {
            id: item_id,
            tenant_id: user.tenant_id,
            owner_id: user.id.clone(),
            parent_id,
            scope,
            item_type: "FILE".to_string(),
            name: safe_name,
            storage_key: Some(stored_path),
            size_bytes: add_bytes,
            mime_type: Some(mime_type),
            checksum_sha256: Some(checksum),
            is_starred: false,
            trashed_at: None,
            created_by: user.id,
            created_at: now,
            updated_at: now,
        }),
    ))
}

pub struct LoadedDriveFile {
    pub name: String,
    pub mime_type: String,
    pub bytes: Vec<u8>,
}

/// 드라이브 파일 읽기 권한을 검증하고 파일 메타데이터 및 바이트를 로드합니다.
pub async fn load_drive_file_for_user(
    state: &AppState,
    user: &AuthUser,
    item_id: &str,
) -> Result<LoadedDriveFile, AppError> {
    let row = sqlx::query(
        "SELECT `owner_id`, `scope`, `item_type`, `name`, `storage_key`, `mime_type`
         FROM `drive_items`
         WHERE `id` = ? AND `tenant_id` = ? AND `trashed_at` IS NULL LIMIT 1",
    )
    .bind(item_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("드라이브 파일을 찾을 수 없습니다.".to_string()));
    };

    let item_type: String = r.try_get("item_type").unwrap_or_default();
    if item_type != "FILE" {
        return Err(AppError::BadRequest("폴더는 직접 첨부하거나 다운로드할 수 없습니다.".to_string()));
    }

    let owner_id: String = r.try_get("owner_id").unwrap_or_default();
    let scope: String = r.try_get("scope").unwrap_or_default();
    if owner_id != user.id && scope != "TEAM" {
        let shared = sqlx::query(
            "SELECT 1 FROM `drive_shares` WHERE `item_id` = ? AND `tenant_id` = ? AND `target_id` = ? LIMIT 1",
        )
        .bind(item_id)
        .bind(&user.tenant_id)
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?;
        if shared.is_none() {
            return Err(AppError::Forbidden("드라이브 파일 접근 권한이 없습니다.".to_string()));
        }
    }

    let storage_key: String = r
        .try_get::<Option<String>, _>("storage_key")
        .ok()
        .flatten()
        .ok_or_else(|| AppError::NotFound("저장된 파일 경로가 없습니다.".to_string()))?;
    let name: String = r.try_get("name").unwrap_or_else(|_| "download.bin".to_string());
    let mime_type: String = r
        .try_get::<Option<String>, _>("mime_type")
        .ok()
        .flatten()
        .unwrap_or_else(|| "application/octet-stream".to_string());

    let storage = state.storage_service().await;
    let bytes = storage.get_object(&storage_key).await?;

    Ok(LoadedDriveFile {
        name,
        mime_type,
        bytes,
    })
}

#[utoipa::path(
    get,
    path = "/api/drive/files/{id}/download",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 파일 ID")),
    responses(
        (status = 200, description = "드라이브 파일 다운로드")
    )
)]
pub async fn download_drive_file(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    let LoadedDriveFile {
        name,
        mime_type,
        bytes,
    } = load_drive_file_for_user(&state, &user, &id).await?;

    let mut headers = HeaderMap::new();
    if let Ok(ct) = HeaderValue::from_str(&mime_type) {
        headers.insert(header::CONTENT_TYPE, ct);
    }
    let disposition = crate::routes::mail::build_content_disposition("attachment", &name);
    if let Ok(cd) = HeaderValue::from_str(&disposition) {
        headers.insert(header::CONTENT_DISPOSITION, cd);
    }

    Ok((StatusCode::OK, headers, bytes))
}

#[utoipa::path(
    get,
    path = "/api/drive/quota",
    tag = "Drive",
    security(("bearerAuth" = [])),
    responses(
        (status = 200, description = "사용자 및 테넌트 드라이브 용량 요약 조회", body = UserDriveQuotaSummaryDto)
    )
)]
pub async fn get_my_drive_quota(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<UserDriveQuotaSummaryDto>, AppError> {
    let row = sqlx::query(
        "SELECT `drive_quota_bytes`, `drive_used_bytes` FROM `user` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&user.id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;

    let (drive_quota_bytes, drive_used_bytes) = if let Some(r) = row {
        (
            r.try_get("drive_quota_bytes").ok().flatten(),
            r.try_get("drive_used_bytes").unwrap_or(0),
        )
    } else {
        (None, 0)
    };

    let ent = crate::services::entitlement::get_entitlement(&state, &user.tenant_id).await?;
    let tenant_storage_used_bytes: i64 = sqlx::query_scalar(
        "SELECT `storage_used_bytes` FROM `tenant_usage_counters` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .unwrap_or(0);

    Ok(Json(UserDriveQuotaSummaryDto {
        user_id: user.id,
        drive_quota_bytes,
        drive_used_bytes,
        tenant_storage_limit_bytes: ent.storage_limit_bytes,
        tenant_storage_used_bytes,
    }))
}

fn map_drive_item_row(r: &sqlx::mysql::MySqlRow) -> Result<DriveItemDto, AppError> {
    Ok(DriveItemDto {
        id: r.try_get("id")?,
        tenant_id: r.try_get("tenant_id")?,
        owner_id: r.try_get("owner_id")?,
        parent_id: r.try_get("parent_id").ok().flatten(),
        scope: r.try_get("scope")?,
        item_type: r.try_get("item_type")?,
        name: r.try_get("name")?,
        storage_key: r.try_get("storage_key").ok().flatten(),
        size_bytes: r.try_get("size_bytes").unwrap_or(0),
        mime_type: r.try_get("mime_type").ok().flatten(),
        checksum_sha256: r.try_get("checksum_sha256").ok().flatten(),
        is_starred: r.try_get("is_starred").unwrap_or(false),
        trashed_at: r.try_get("trashed_at").ok().flatten(),
        created_by: r.try_get("created_by")?,
        created_at: r.try_get("created_at")?,
        updated_at: r.try_get("updated_at")?,
    })
}

pub(crate) fn resolve_drive_sort_clause(sort_by: Option<&str>, sort_dir: Option<&str>) -> &'static str {
    let desc = sort_dir
        .map(|d| d.trim().eq_ignore_ascii_case("desc"))
        .unwrap_or(false);
    match sort_by.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("size") | Some("sizebytes") | Some("size_bytes") => {
            if desc {
                "CASE WHEN `item_type` = 'FOLDER' THEN 0 ELSE 1 END ASC, `size_bytes` DESC, `name` ASC"
            } else {
                "CASE WHEN `item_type` = 'FOLDER' THEN 0 ELSE 1 END ASC, `size_bytes` ASC, `name` ASC"
            }
        }
        Some("updatedat") | Some("updated_at") => {
            if desc {
                "CASE WHEN `item_type` = 'FOLDER' THEN 0 ELSE 1 END ASC, `updated_at` DESC, `name` ASC"
            } else {
                "CASE WHEN `item_type` = 'FOLDER' THEN 0 ELSE 1 END ASC, `updated_at` ASC, `name` ASC"
            }
        }
        _ => {
            if desc {
                "CASE WHEN `item_type` = 'FOLDER' THEN 0 ELSE 1 END ASC, `name` DESC"
            } else {
                "CASE WHEN `item_type` = 'FOLDER' THEN 0 ELSE 1 END ASC, `name` ASC"
            }
        }
    }
}

pub(crate) fn detect_cycle_from_ancestors(item_id: &str, ancestor_chain: &[String]) -> bool {
    ancestor_chain.iter().any(|id| id == item_id)
}

async fn collect_breadcrumbs(
    state: &AppState,
    tenant_id: &str,
    folder_id: Option<&str>,
) -> Result<Vec<DriveBreadcrumbDto>, AppError> {
    let mut crumbs = Vec::new();
    let mut current = folder_id.map(str::to_string);
    let mut guard = 0usize;
    while let Some(cid) = current {
        if guard >= 32 {
            break;
        }
        guard += 1;
        let row = sqlx::query(
            "SELECT `id`, `name`, `parent_id` FROM `drive_items` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
        )
        .bind(&cid)
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?;
        let Some(r) = row else {
            break;
        };
        let id: String = r.try_get("id")?;
        let name: String = r.try_get("name")?;
        let parent_id: Option<String> = r.try_get("parent_id").ok().flatten();
        crumbs.push(DriveBreadcrumbDto { id, name });
        current = parent_id;
    }
    crumbs.reverse();
    Ok(crumbs)
}

async fn ensure_drive_item_write_access(
    state: &AppState,
    user: &AuthUser,
    item_id: &str,
) -> Result<DriveItemDto, AppError> {
    let row = sqlx::query(
        "SELECT `id`, `tenant_id`, `owner_id`, `parent_id`, `scope`, CAST(`item_type` AS CHAR) AS `item_type`,
                `name`, `storage_key`, `size_bytes`, `mime_type`, `checksum_sha256`,
                `is_starred`, `trashed_at`, `created_by`, `created_at`, `updated_at`
         FROM `drive_items`
         WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(item_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("드라이브 항목을 찾을 수 없습니다.".to_string()));
    };
    let item = map_drive_item_row(&r)?;
    if item.owner_id != user.id && item.scope != "TEAM" {
        let user_dept: Option<String> = sqlx::query_scalar(
            "SELECT `department_id` FROM `user` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
        )
        .bind(&user.id)
        .bind(&user.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .flatten();

        let edit_share = sqlx::query(
            "SELECT 1 FROM `drive_shares`
             WHERE `item_id` = ? AND `tenant_id` = ?
               AND `permission` IN ('EDIT', 'MANAGE')
               AND ((`target_type` = 'USER' AND `target_id` = ?)
                 OR (`target_type` = 'DEPARTMENT' AND `target_id` = ?))
             LIMIT 1",
        )
        .bind(&item.id)
        .bind(&user.tenant_id)
        .bind(&user.id)
        .bind(user_dept.as_deref().unwrap_or(""))
        .fetch_optional(&state.db)
        .await?;
        if edit_share.is_none() {
            return Err(AppError::Forbidden("해당 항목에 대한 수정 권한이 없습니다.".to_string()));
        }
    }
    Ok(item)
}

#[utoipa::path(
    post,
    path = "/api/drive/folders",
    tag = "Drive",
    security(("bearerAuth" = [])),
    request_body = CreateFolderRequest,
    responses((status = 201, description = "폴더 생성 성공", body = DriveItemDto))
)]
pub async fn create_drive_folder(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<CreateFolderRequest>,
) -> Result<(StatusCode, Json<DriveItemDto>), AppError> {
    let safe_name = sanitize_drive_filename(&body.name)?;
    let scope = normalize_scope(body.scope.as_deref());
    let parent_id = validate_parent_folder(&state, &user.tenant_id, body.parent_id.as_deref()).await?;

    let id = uuid::Uuid::new_v4().to_string();
    let now = Utc::now();

    sqlx::query(
        "INSERT INTO `drive_items` (
            `id`, `tenant_id`, `owner_id`, `parent_id`, `scope`, `item_type`,
            `name`, `size_bytes`, `is_starred`, `created_by`, `created_at`, `updated_at`
        ) VALUES (?, ?, ?, ?, ?, 'FOLDER', ?, 0, FALSE, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&parent_id)
    .bind(&scope)
    .bind(&safe_name)
    .bind(&user.id)
    .bind(now)
    .bind(now)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(DriveItemDto {
            id,
            tenant_id: user.tenant_id,
            owner_id: user.id.clone(),
            parent_id,
            scope,
            item_type: "FOLDER".to_string(),
            name: safe_name,
            storage_key: None,
            size_bytes: 0,
            mime_type: None,
            checksum_sha256: None,
            is_starred: false,
            trashed_at: None,
            created_by: user.id,
            created_at: now,
            updated_at: now,
        }),
    ))
}

#[utoipa::path(
    get,
    path = "/api/drive/items",
    tag = "Drive",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "드라이브 항목 목록 및 Breadcrumb 조회", body = DriveListResponse))
)]
pub async fn list_drive_items(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<ListDriveItemsQuery>,
) -> Result<Json<DriveListResponse>, AppError> {
    let scope = normalize_scope(q.scope.as_deref());
    let order_by = resolve_drive_sort_clause(q.sort_by.as_deref(), q.sort_dir.as_deref());
    let limit = q.limit.unwrap_or(200).clamp(1, 500);

    let mut sql = String::from(
        "SELECT `id`, `tenant_id`, `owner_id`, `parent_id`, `scope`, CAST(`item_type` AS CHAR) AS `item_type`,
                `name`, `storage_key`, `size_bytes`, `mime_type`, `checksum_sha256`,
                `is_starred`, `trashed_at`, `created_by`, `created_at`, `updated_at`
         FROM `drive_items`
         WHERE `tenant_id` = ? AND `trashed_at` IS NULL",
    );

    if scope == "TEAM" {
        sql.push_str(" AND `scope` = 'TEAM'");
    } else {
        sql.push_str(" AND `scope` = 'MY' AND `owner_id` = ?");
    }

    let parent_id_clean = q
        .parent_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let keyword = q
        .q
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let ext_filter = q
        .ext
        .as_deref()
        .map(|s| s.trim().trim_start_matches('.').to_ascii_lowercase())
        .filter(|s| !s.is_empty());
    let starred_only = q.starred_only.unwrap_or(false);

    if !starred_only && keyword.is_none() && ext_filter.is_none() {
        if parent_id_clean.is_some() {
            sql.push_str(" AND `parent_id` = ?");
        } else {
            sql.push_str(" AND `parent_id` IS NULL");
        }
    }

    if starred_only {
        sql.push_str(" AND `is_starred` = TRUE");
    }
    if let Some(ref it) = q.item_type {
        let up = it.trim().to_ascii_uppercase();
        if up == "FOLDER" || up == "FILE" {
            sql.push_str(&format!(" AND `item_type` = '{up}'"));
        }
    }
    if keyword.is_some() {
        sql.push_str(" AND `name` LIKE ?");
    }
    if ext_filter.is_some() {
        sql.push_str(" AND `item_type` = 'FILE' AND LOWER(`name`) LIKE ?");
    }

    sql.push_str(&format!(" ORDER BY {order_by} LIMIT {limit}"));

    let mut query = sqlx::query(&sql).bind(&user.tenant_id);
    if scope != "TEAM" {
        query = query.bind(&user.id);
    }
    if !starred_only && keyword.is_none() && ext_filter.is_none() {
        if let Some(ref pid) = parent_id_clean {
            query = query.bind(pid);
        }
    }
    if let Some(ref kw) = keyword {
        query = query.bind(format!("%{kw}%"));
    }
    if let Some(ref ext) = ext_filter {
        query = query.bind(format!("%.{ext}"));
    }

    let rows = query.fetch_all(&state.db).await?;
    let mut items = Vec::with_capacity(rows.len());
    for r in rows {
        items.push(map_drive_item_row(&r)?);
    }

    let breadcrumbs = collect_breadcrumbs(&state, &user.tenant_id, parent_id_clean.as_deref()).await?;

    Ok(Json(DriveListResponse { items, breadcrumbs }))
}

#[utoipa::path(
    get,
    path = "/api/drive/items/recent",
    tag = "Drive",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "최근 수정 항목 조회", body = Vec<DriveItemDto>))
)]
pub async fn list_recent_drive_items(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Vec<DriveItemDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT `id`, `tenant_id`, `owner_id`, `parent_id`, `scope`, CAST(`item_type` AS CHAR) AS `item_type`,
                `name`, `storage_key`, `size_bytes`, `mime_type`, `checksum_sha256`,
                `is_starred`, `trashed_at`, `created_by`, `created_at`, `updated_at`
         FROM `drive_items`
         WHERE `tenant_id` = ? AND (`owner_id` = ? OR `scope` = 'TEAM') AND `trashed_at` IS NULL
         ORDER BY `updated_at` DESC
         LIMIT 50",
    )
    .bind(&user.tenant_id)
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;

    let mut items = Vec::with_capacity(rows.len());
    for r in rows {
        items.push(map_drive_item_row(&r)?);
    }
    Ok(Json(items))
}

#[utoipa::path(
    patch,
    path = "/api/drive/items/{id}/rename",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 항목 ID")),
    request_body = RenameDriveItemRequest,
    responses((status = 200, description = "이름 변경 성공", body = DriveItemDto))
)]
pub async fn rename_drive_item(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<RenameDriveItemRequest>,
) -> Result<Json<DriveItemDto>, AppError> {
    let mut item = ensure_drive_item_write_access(&state, &user, &id).await?;
    let safe_name = sanitize_drive_filename(&body.name)?;
    let now = Utc::now();

    sqlx::query("UPDATE `drive_items` SET `name` = ?, `updated_at` = ? WHERE `id` = ?")
        .bind(&safe_name)
        .bind(now)
        .bind(&id)
        .execute(&state.db)
        .await?;

    item.name = safe_name;
    item.updated_at = now;
    Ok(Json(item))
}

#[utoipa::path(
    post,
    path = "/api/drive/items/{id}/move",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 항목 ID")),
    request_body = MoveDriveItemRequest,
    responses((status = 200, description = "항목 이동 성공", body = DriveItemDto))
)]
pub async fn move_drive_item(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<MoveDriveItemRequest>,
) -> Result<Json<DriveItemDto>, AppError> {
    let mut item = ensure_drive_item_write_access(&state, &user, &id).await?;
    let target_parent_id =
        validate_parent_folder(&state, &user.tenant_id, body.target_parent_id.as_deref()).await?;

    if item.item_type == "FOLDER" {
        if let Some(ref target_id) = target_parent_id {
            if target_id == &item.id {
                return Err(AppError::BadRequest(
                    "폴더를 자기 자신으로 이동할 수 없습니다.".to_string(),
                ));
            }
            let crumbs = collect_breadcrumbs(&state, &user.tenant_id, Some(target_id)).await?;
            let ancestor_ids: Vec<String> = crumbs.into_iter().map(|c| c.id).collect();
            if detect_cycle_from_ancestors(&item.id, &ancestor_ids) {
                return Err(AppError::BadRequest(
                    "하위 폴더로 이동할 수 없습니다 (순환 참조 방지).".to_string(),
                ));
            }
        }
    }

    let now = Utc::now();
    sqlx::query("UPDATE `drive_items` SET `parent_id` = ?, `updated_at` = ? WHERE `id` = ?")
        .bind(&target_parent_id)
        .bind(now)
        .bind(&id)
        .execute(&state.db)
        .await?;

    item.parent_id = target_parent_id;
    item.updated_at = now;
    Ok(Json(item))
}

#[utoipa::path(
    post,
    path = "/api/drive/items/{id}/copy",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 파일 ID")),
    request_body = CopyDriveItemRequest,
    responses((status = 201, description = "파일 복사 성공", body = DriveItemDto))
)]
pub async fn copy_drive_item(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<CopyDriveItemRequest>,
) -> Result<(StatusCode, Json<DriveItemDto>), AppError> {
    let source = ensure_drive_item_write_access(&state, &user, &id).await?;
    if source.item_type != "FILE" {
        return Err(AppError::BadRequest("현재 파일 복사만 지원합니다.".to_string()));
    }

    crate::services::entitlement::check_drive_upload_quotas(
        &state,
        &user.tenant_id,
        &user.id,
        source.size_bytes,
    )
    .await?;

    let target_parent_id = match body.target_parent_id.as_deref() {
        Some(p) => validate_parent_folder(&state, &user.tenant_id, Some(p)).await?,
        None => source.parent_id.clone(),
    };
    let copy_name = match body.name.as_deref() {
        Some(n) if !n.trim().is_empty() => sanitize_drive_filename(n)?,
        _ => sanitize_drive_filename(&format!("복사본 - {}", source.name))?,
    };

    let src_key = source
        .storage_key
        .as_deref()
        .ok_or_else(|| AppError::NotFound("원본 파일 경로가 없습니다.".to_string()))?;
    let storage = state.storage_service().await;
    let bytes = storage.get_object(src_key).await?;

    let new_id = uuid::Uuid::new_v4().to_string();
    let new_key = StorageService::tenant_drive_key(&user.tenant_id, &new_id, &copy_name);
    let mime = source
        .mime_type
        .as_deref()
        .unwrap_or("application/octet-stream");
    let stored_path = storage.put_object(&new_key, &bytes, mime).await?;
    let now = Utc::now();

    sqlx::query(
        "INSERT INTO `drive_items` (
            `id`, `tenant_id`, `owner_id`, `parent_id`, `scope`, `item_type`,
            `name`, `storage_key`, `size_bytes`, `mime_type`, `checksum_sha256`,
            `is_starred`, `created_by`, `created_at`, `updated_at`
        ) VALUES (?, ?, ?, ?, ?, 'FILE', ?, ?, ?, ?, ?, FALSE, ?, ?, ?)",
    )
    .bind(&new_id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&target_parent_id)
    .bind(&source.scope)
    .bind(&copy_name)
    .bind(&stored_path)
    .bind(source.size_bytes)
    .bind(&source.mime_type)
    .bind(&source.checksum_sha256)
    .bind(&user.id)
    .bind(now)
    .bind(now)
    .execute(&state.db)
    .await?;

    crate::services::entitlement::adjust_user_drive_used_bytes(
        &state.db,
        &user.tenant_id,
        &user.id,
        source.size_bytes,
    )
    .await;

    crate::services::entitlement::adjust_service_storage_usage(
        &state,
        &user.tenant_id,
        "drive",
        source.size_bytes,
        1,
    )
    .await;

    Ok((
        StatusCode::CREATED,
        Json(DriveItemDto {
            id: new_id,
            tenant_id: user.tenant_id,
            owner_id: user.id.clone(),
            parent_id: target_parent_id,
            scope: source.scope,
            item_type: "FILE".to_string(),
            name: copy_name,
            storage_key: Some(stored_path),
            size_bytes: source.size_bytes,
            mime_type: source.mime_type,
            checksum_sha256: source.checksum_sha256,
            is_starred: false,
            trashed_at: None,
            created_by: user.id,
            created_at: now,
            updated_at: now,
        }),
    ))
}

#[utoipa::path(
    post,
    path = "/api/drive/items/{id}/star",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 항목 ID")),
    request_body = Option<ToggleStarRequest>,
    responses((status = 200, description = "즐겨찾기 상태 변경 성공", body = DriveItemDto))
)]
pub async fn toggle_drive_item_star(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    body: Option<Json<ToggleStarRequest>>,
) -> Result<Json<DriveItemDto>, AppError> {
    let mut item = ensure_drive_item_write_access(&state, &user, &id).await?;
    let next_starred = body
        .and_then(|b| b.0.is_starred)
        .unwrap_or(!item.is_starred);
    let now = Utc::now();

    sqlx::query("UPDATE `drive_items` SET `is_starred` = ?, `updated_at` = ? WHERE `id` = ?")
        .bind(next_starred)
        .bind(now)
        .bind(&id)
        .execute(&state.db)
        .await?;

    item.is_starred = next_starred;
    item.updated_at = now;
    Ok(Json(item))
}

pub(crate) fn resolve_restore_parent_id(
    original_parent_id: Option<String>,
    parent_exists_and_active: bool,
) -> Option<String> {
    if parent_exists_and_active {
        original_parent_id
    } else {
        None
    }
}

async fn collect_subtree_ids(
    db: &sqlx::MySqlPool,
    tenant_id: &str,
    root_id: &str,
) -> Result<Vec<String>, AppError> {
    let mut result = vec![root_id.to_string()];
    let mut queue = vec![root_id.to_string()];
    while let Some(current) = queue.pop() {
        let children: Vec<String> = sqlx::query_scalar(
            "SELECT `id` FROM `drive_items` WHERE `tenant_id` = ? AND `parent_id` = ?",
        )
        .bind(tenant_id)
        .bind(&current)
        .fetch_all(db)
        .await?;
        for cid in children {
            if !result.contains(&cid) {
                result.push(cid.clone());
                queue.push(cid);
            }
        }
    }
    Ok(result)
}

async fn permanently_delete_item_ids(
    db: &sqlx::MySqlPool,
    storage: &StorageService,
    tenant_id: &str,
    ids: &[String],
) -> Result<(i64, i64), AppError> {
    if ids.is_empty() {
        return Ok((0, 0));
    }

    let mut total_bytes: i64 = 0;
    let mut total_files: i64 = 0;
    let mut per_owner_bytes: std::collections::HashMap<String, i64> = std::collections::HashMap::new();

    for id in ids {
        let row = sqlx::query(
            "SELECT `owner_id`, CAST(`item_type` AS CHAR) AS `item_type`, `storage_key`, `size_bytes`
             FROM `drive_items` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
        )
        .bind(id)
        .bind(tenant_id)
        .fetch_optional(db)
        .await?;

        if let Some(r) = row {
            let owner_id: String = r.try_get("owner_id").unwrap_or_default();
            let item_type: String = r.try_get("item_type").unwrap_or_default();
            let storage_key: Option<String> = r.try_get("storage_key").ok().flatten();
            let size_bytes: i64 = r.try_get("size_bytes").unwrap_or(0);

            if item_type == "FILE" {
                if let Some(ref key) = storage_key {
                    let _ = storage.delete_object(key).await;
                }
                total_bytes = total_bytes.saturating_add(size_bytes);
                total_files = total_files.saturating_add(1);
                *per_owner_bytes.entry(owner_id).or_insert(0) += size_bytes;
            }
        }
    }

    // Delete in reverse order (children before parents) to satisfy self-referencing FK
    for id in ids.iter().rev() {
        let _ = sqlx::query("DELETE FROM `drive_items` WHERE `id` = ? AND `tenant_id` = ?")
            .bind(id)
            .bind(tenant_id)
            .execute(db)
            .await;
    }

    for (owner_id, bytes) in per_owner_bytes {
        crate::services::entitlement::adjust_user_drive_used_bytes(db, tenant_id, &owner_id, -bytes).await;
    }
    if total_bytes > 0 || total_files > 0 {
        crate::services::entitlement::adjust_service_storage_usage_db(
            db,
            tenant_id,
            "drive",
            -total_bytes,
            -total_files,
        )
        .await;
    }

    Ok((total_bytes, total_files))
}

#[utoipa::path(
    post,
    path = "/api/drive/items/{id}/trash",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 항목 ID")),
    responses((status = 200, description = "휴지통 이동 성공"))
)]
pub async fn trash_drive_item(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let _item = ensure_drive_item_write_access(&state, &user, &id).await?;
    let ids = collect_subtree_ids(&state.db, &user.tenant_id, &id).await?;
    let now = Utc::now();

    for tid in &ids {
        sqlx::query(
            "UPDATE `drive_items` SET `trashed_at` = ?, `trashed_by` = ? WHERE `id` = ? AND `tenant_id` = ? AND `trashed_at` IS NULL",
        )
        .bind(now)
        .bind(&user.id)
        .bind(tid)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await?;
    }

    Ok(Json(serde_json::json!({ "trashedCount": ids.len(), "trashedAt": now })))
}

#[utoipa::path(
    get,
    path = "/api/drive/trash",
    tag = "Drive",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "휴지통 항목 목록 조회", body = Vec<DriveItemDto>))
)]
pub async fn list_drive_trash(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Vec<DriveItemDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT `id`, `tenant_id`, `owner_id`, `parent_id`, `scope`, CAST(`item_type` AS CHAR) AS `item_type`,
                `name`, `storage_key`, `size_bytes`, `mime_type`, `checksum_sha256`,
                `is_starred`, `trashed_at`, `created_by`, `created_at`, `updated_at`
         FROM `drive_items`
         WHERE `tenant_id` = ? AND `owner_id` = ? AND `trashed_at` IS NOT NULL
         ORDER BY `trashed_at` DESC
         LIMIT 500",
    )
    .bind(&user.tenant_id)
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;

    let mut items = Vec::with_capacity(rows.len());
    for r in rows {
        items.push(map_drive_item_row(&r)?);
    }
    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/drive/items/{id}/restore",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 항목 ID")),
    responses((status = 200, description = "휴지통 복원 성공", body = DriveItemDto))
)]
pub async fn restore_drive_item(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<DriveItemDto>, AppError> {
    let mut item = ensure_drive_item_write_access(&state, &user, &id).await?;
    let parent_active = if let Some(ref pid) = item.parent_id {
        sqlx::query_scalar::<_, i64>(
            "SELECT COUNT(*) FROM `drive_items` WHERE `id` = ? AND `tenant_id` = ? AND `trashed_at` IS NULL",
        )
        .bind(pid)
        .bind(&user.tenant_id)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0)
            > 0
    } else {
        true
    };
    let restored_parent_id = resolve_restore_parent_id(item.parent_id.clone(), parent_active);
    let ids = collect_subtree_ids(&state.db, &user.tenant_id, &id).await?;
    let now = Utc::now();

    sqlx::query(
        "UPDATE `drive_items` SET `parent_id` = ?, `trashed_at` = NULL, `trashed_by` = NULL, `updated_at` = ? WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&restored_parent_id)
    .bind(now)
    .bind(&id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await?;

    for cid in ids.iter().skip(1) {
        sqlx::query(
            "UPDATE `drive_items` SET `trashed_at` = NULL, `trashed_by` = NULL, `updated_at` = ? WHERE `id` = ? AND `tenant_id` = ?",
        )
        .bind(now)
        .bind(cid)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await?;
    }

    item.parent_id = restored_parent_id;
    item.trashed_at = None;
    item.updated_at = now;
    Ok(Json(item))
}

#[utoipa::path(
    delete,
    path = "/api/drive/items/{id}/permanent",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 항목 ID")),
    responses((status = 200, description = "영구 삭제 성공"))
)]
pub async fn permanent_delete_drive_item(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let _item = ensure_drive_item_write_access(&state, &user, &id).await?;
    let ids = collect_subtree_ids(&state.db, &user.tenant_id, &id).await?;
    let storage = state.storage_service().await;
    let (deleted_bytes, deleted_files) =
        permanently_delete_item_ids(&state.db, &storage, &user.tenant_id, &ids).await?;

    Ok(Json(serde_json::json!({
        "deletedCount": ids.len(),
        "deletedFiles": deleted_files,
        "freedBytes": deleted_bytes
    })))
}

#[utoipa::path(
    delete,
    path = "/api/drive/trash",
    tag = "Drive",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "휴지통 비우기 성공"))
)]
pub async fn empty_drive_trash(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<serde_json::Value>, AppError> {
    let ids: Vec<String> = sqlx::query_scalar(
        "SELECT `id` FROM `drive_items` WHERE `tenant_id` = ? AND `owner_id` = ? AND `trashed_at` IS NOT NULL",
    )
    .bind(&user.tenant_id)
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;

    let storage = state.storage_service().await;
    let (deleted_bytes, deleted_files) =
        permanently_delete_item_ids(&state.db, &storage, &user.tenant_id, &ids).await?;

    Ok(Json(serde_json::json!({
        "deletedCount": ids.len(),
        "deletedFiles": deleted_files,
        "freedBytes": deleted_bytes
    })))
}

pub async fn purge_expired_drive_trash_and_sessions(state: &AppState) {
    let storage = state.storage_service().await;

    // 1. Purge trash items older than 30 days grouped by tenant
    if let Ok(tenant_ids) = sqlx::query_scalar::<_, String>(
        "SELECT DISTINCT `tenant_id` FROM `drive_items`
         WHERE `trashed_at` IS NOT NULL AND `trashed_at` < DATE_SUB(NOW(), INTERVAL 30 DAY)",
    )
    .fetch_all(&state.db)
    .await
    {
        for tid in tenant_ids {
            if let Ok(ids) = sqlx::query_scalar::<_, String>(
                "SELECT `id` FROM `drive_items`
                 WHERE `tenant_id` = ? AND `trashed_at` IS NOT NULL AND `trashed_at` < DATE_SUB(NOW(), INTERVAL 30 DAY)",
            )
            .bind(&tid)
            .fetch_all(&state.db)
            .await
            {
                let _ = permanently_delete_item_ids(&state.db, &storage, &tid, &ids).await;
            }
        }
    }

    // 2. Clean up expired upload sessions
    if let Ok(rows) = sqlx::query(
        "SELECT `id`, `storage_key`, `uploaded_chunks_json`
         FROM `drive_upload_sessions`
         WHERE `status` IN ('INIT', 'UPLOADING') AND `expires_at` < NOW()
         LIMIT 200",
    )
    .fetch_all(&state.db)
    .await
    {
        for r in rows {
            let sid: String = r.try_get("id").unwrap_or_default();
            let storage_key: String = r.try_get("storage_key").unwrap_or_default();
            let meta_str: String = r.try_get("uploaded_chunks_json").unwrap_or_default();
            let meta: SessionChunkMetadata = serde_json::from_str(&meta_str).unwrap_or_default();
            let _ = storage
                .abort_multipart_upload(&storage_key, &sid, meta.upload_id.as_deref())
                .await;
            let _ = sqlx::query("UPDATE `drive_upload_sessions` SET `status` = 'EXPIRED' WHERE `id` = ?")
                .bind(&sid)
                .execute(&state.db)
                .await;
        }
    }
}

pub(crate) fn parse_http_range(range_header: &str, total_len: usize) -> Result<(usize, usize), AppError> {
    if total_len == 0 {
        return Err(AppError::BadRequest("빈 파일에는 Range 요청을 사용할 수 없습니다.".to_string()));
    }
    let spec = range_header
        .trim()
        .strip_prefix("bytes=")
        .ok_or_else(|| AppError::BadRequest("지원하지 않는 Range 단위입니다.".to_string()))?;
    let first_range = spec.split(',').next().unwrap_or("").trim();
    let (start_str, end_str) = first_range
        .split_once('-')
        .ok_or_else(|| AppError::BadRequest("잘못된 Range 헤더 형식입니다.".to_string()))?;

    let (start, end) = if start_str.is_empty() {
        let suffix: usize = end_str
            .parse()
            .map_err(|_| AppError::BadRequest("잘못된 Range suffix입니다.".to_string()))?;
        if suffix == 0 {
            return Err(AppError::BadRequest("잘못된 Range suffix입니다.".to_string()));
        }
        let s = total_len.saturating_sub(suffix);
        (s, total_len - 1)
    } else {
        let s: usize = start_str
            .parse()
            .map_err(|_| AppError::BadRequest("잘못된 Range 시작 오프셋입니다.".to_string()))?;
        let e = if end_str.is_empty() {
            total_len - 1
        } else {
            let parsed_e: usize = end_str
                .parse()
                .map_err(|_| AppError::BadRequest("잘못된 Range 종료 오프셋입니다.".to_string()))?;
            parsed_e.min(total_len - 1)
        };
        (s, e)
    };

    if start >= total_len || start > end {
        return Err(AppError::BadRequest("요청한 Range 범위를 만족할 수 없습니다.".to_string()));
    }
    Ok((start, end))
}

pub(crate) fn validate_public_link_creation(
    item_type: &str,
    is_trashed: bool,
    max_downloads: Option<i32>,
    expires_at: Option<DateTime<Utc>>,
    now: DateTime<Utc>,
) -> Result<(), AppError> {
    if is_trashed {
        return Err(AppError::BadRequest(
            "휴지통에 있는 항목은 공개 링크를 생성할 수 없습니다.".to_string(),
        ));
    }
    if item_type != "FILE" {
        return Err(AppError::BadRequest(
            "파일 항목만 공개 링크를 생성할 수 있습니다.".to_string(),
        ));
    }
    if let Some(max_dl) = max_downloads {
        if max_dl <= 0 {
            return Err(AppError::BadRequest(
                "최대 다운로드 횟수는 1 이상이어야 합니다.".to_string(),
            ));
        }
    }
    if let Some(exp) = expires_at {
        if exp <= now {
            return Err(AppError::BadRequest(
                "만료 일시는 현재 시각 이후여야 합니다.".to_string(),
            ));
        }
    }
    Ok(())
}

pub(crate) fn validate_public_link_state(
    is_active: bool,
    expires_at: Option<DateTime<Utc>>,
    max_downloads: Option<i32>,
    download_count: i32,
    now: DateTime<Utc>,
) -> Result<(), AppError> {
    if !is_active {
        return Err(AppError::Forbidden("비활성화된 공유 링크입니다.".to_string()));
    }
    if let Some(exp) = expires_at {
        if now > exp {
            return Err(AppError::Forbidden("만료된 공유 링크입니다.".to_string()));
        }
    }
    if let Some(max_dl) = max_downloads {
        if download_count >= max_dl {
            return Err(AppError::Forbidden("최대 다운로드 횟수를 초과했습니다.".to_string()));
        }
    }
    Ok(())
}

pub(crate) async fn ensure_drive_item_read_access(
    state: &AppState,
    user: &AuthUser,
    item_id: &str,
) -> Result<DriveItemDto, AppError> {
    let row = sqlx::query(
        "SELECT `id`, `tenant_id`, `owner_id`, `parent_id`, `scope`, CAST(`item_type` AS CHAR) AS `item_type`,
                `name`, `storage_key`, `size_bytes`, `mime_type`, `checksum_sha256`,
                `is_starred`, `trashed_at`, `created_by`, `created_at`, `updated_at`
         FROM `drive_items`
         WHERE `id` = ? AND `tenant_id` = ? AND `trashed_at` IS NULL LIMIT 1",
    )
    .bind(item_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("드라이브 항목을 찾을 수 없습니다.".to_string()));
    };
    let item = map_drive_item_row(&r)?;
    if item.owner_id == user.id || item.scope == "TEAM" {
        return Ok(item);
    }

    let user_dept: Option<String> = sqlx::query_scalar(
        "SELECT `department_id` FROM `user` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&user.id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .flatten();

    let shared = sqlx::query(
        "SELECT 1 FROM `drive_shares`
         WHERE `item_id` = ? AND `tenant_id` = ?
           AND ((`target_type` = 'USER' AND `target_id` = ?)
             OR (`target_type` = 'DEPARTMENT' AND `target_id` = ?))
         LIMIT 1",
    )
    .bind(&item.id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(user_dept.as_deref().unwrap_or(""))
    .fetch_optional(&state.db)
    .await?;

    if shared.is_none() {
        return Err(AppError::Forbidden("파일 접근 권한이 없습니다.".to_string()));
    }
    Ok(item)
}

fn build_file_stream_response(
    bytes: Vec<u8>,
    name: &str,
    mime_type: &str,
    inline: bool,
    range_header: Option<&str>,
) -> Result<axum::response::Response, AppError> {
    let total_len = bytes.len();
    let disp_type = if inline { "inline" } else { "attachment" };
    let disposition = crate::routes::mail::build_content_disposition(disp_type, &name);

    if let Some(rh) = range_header {
        match parse_http_range(rh, total_len) {
            Ok((start, end)) => {
                let slice = bytes[start..=end].to_vec();
                let mut headers = HeaderMap::new();
                if let Ok(ct) = HeaderValue::from_str(mime_type) {
                    headers.insert(header::CONTENT_TYPE, ct);
                }
                if let Ok(cd) = HeaderValue::from_str(&disposition) {
                    headers.insert(header::CONTENT_DISPOSITION, cd);
                }
                headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
                if let Ok(cr) = HeaderValue::from_str(&format!("bytes {start}-{end}/{total_len}")) {
                    headers.insert(header::CONTENT_RANGE, cr);
                }
                return Ok((StatusCode::PARTIAL_CONTENT, headers, slice).into_response());
            }
            Err(_) => {
                let mut headers = HeaderMap::new();
                if let Ok(cr) = HeaderValue::from_str(&format!("bytes */{total_len}")) {
                    headers.insert(header::CONTENT_RANGE, cr);
                }
                return Ok((StatusCode::RANGE_NOT_SATISFIABLE, headers, Vec::<u8>::new()).into_response());
            }
        }
    }

    let mut headers = HeaderMap::new();
    if let Ok(ct) = HeaderValue::from_str(mime_type) {
        headers.insert(header::CONTENT_TYPE, ct);
    }
    if let Ok(cd) = HeaderValue::from_str(&disposition) {
        headers.insert(header::CONTENT_DISPOSITION, cd);
    }
    headers.insert(header::ACCEPT_RANGES, HeaderValue::from_static("bytes"));
    Ok((StatusCode::OK, headers, bytes).into_response())
}

#[utoipa::path(
    get,
    path = "/api/drive/files/{id}/content",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 파일 ID")),
    responses(
        (status = 200, description = "전체 파일 스트리밍"),
        (status = 206, description = "HTTP Range 부분 스트리밍")
    )
)]
pub async fn stream_drive_file_content(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Query(q): Query<ContentQuery>,
    req_headers: HeaderMap,
) -> Result<axum::response::Response, AppError> {
    let item = ensure_drive_item_read_access(&state, &user, &id).await?;
    if item.item_type != "FILE" {
        return Err(AppError::BadRequest("폴더는 미리보기할 수 없습니다.".to_string()));
    }
    let storage_key = item
        .storage_key
        .as_deref()
        .ok_or_else(|| AppError::NotFound("저장된 파일 경로가 없습니다.".to_string()))?;
    let mime = item
        .mime_type
        .as_deref()
        .unwrap_or("application/octet-stream");

    let storage = state.storage_service().await;
    let bytes = storage.get_object(storage_key).await?;
    let range_hdr = req_headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());
    let inline = !q.download.unwrap_or(false);
    build_file_stream_response(bytes, &item.name, mime, inline, range_hdr)
}

#[utoipa::path(
    get,
    path = "/api/drive/items/{id}/shares",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 항목 ID")),
    responses((status = 200, description = "공유 목록 조회", body = Vec<DriveShareDto>))
)]
pub async fn list_drive_item_shares(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<Vec<DriveShareDto>>, AppError> {
    let _item = ensure_drive_item_read_access(&state, &user, &id).await?;
    let rows = sqlx::query(
        "SELECT `id`, `tenant_id`, `item_id`, CAST(`target_type` AS CHAR) AS `target_type`,
                `target_id`, CAST(`permission` AS CHAR) AS `permission`, `shared_by`,
                `created_at`, `updated_at`
         FROM `drive_shares`
         WHERE `tenant_id` = ? AND `item_id` = ?
         ORDER BY `created_at` DESC",
    )
    .bind(&user.tenant_id)
    .bind(&id)
    .fetch_all(&state.db)
    .await?;

    let mut shares = Vec::with_capacity(rows.len());
    for r in rows {
        shares.push(DriveShareDto {
            id: r.try_get("id")?,
            tenant_id: r.try_get("tenant_id")?,
            item_id: r.try_get("item_id")?,
            target_type: r.try_get("target_type")?,
            target_id: r.try_get("target_id")?,
            permission: r.try_get("permission")?,
            shared_by: r.try_get("shared_by")?,
            created_at: r.try_get("created_at")?,
            updated_at: r.try_get("updated_at")?,
        });
    }
    Ok(Json(shares))
}

#[utoipa::path(
    post,
    path = "/api/drive/items/{id}/shares",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 항목 ID")),
    request_body = UpsertDriveShareRequest,
    responses((status = 201, description = "내부 공유 부여/갱신 성공", body = DriveShareDto))
)]
pub async fn upsert_drive_item_share(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<UpsertDriveShareRequest>,
) -> Result<(StatusCode, Json<DriveShareDto>), AppError> {
    let item = ensure_drive_item_write_access(&state, &user, &id).await?;
    let target_type = match body.target_type.trim().to_ascii_uppercase().as_str() {
        "DEPARTMENT" => "DEPARTMENT".to_string(),
        _ => "USER".to_string(),
    };
    let target_id = body.target_id.trim().to_string();
    if target_id.is_empty() {
        return Err(AppError::BadRequest("공유 대상 ID가 비어 있습니다.".to_string()));
    }
    let permission = match body
        .permission
        .as_deref()
        .map(|s| s.trim().to_ascii_uppercase())
        .as_deref()
    {
        Some("EDIT") => "EDIT".to_string(),
        Some("MANAGE") => "MANAGE".to_string(),
        _ => "VIEW".to_string(),
    };

    let share_id = uuid::Uuid::new_v4().to_string();
    let now = Utc::now();

    sqlx::query(
        "INSERT INTO `drive_shares` (
            `id`, `tenant_id`, `item_id`, `target_type`, `target_id`, `permission`, `shared_by`, `created_at`, `updated_at`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON DUPLICATE KEY UPDATE
          `permission` = VALUES(`permission`),
          `shared_by` = VALUES(`shared_by`),
          `updated_at` = VALUES(`updated_at`)",
    )
    .bind(&share_id)
    .bind(&user.tenant_id)
    .bind(&item.id)
    .bind(&target_type)
    .bind(&target_id)
    .bind(&permission)
    .bind(&user.id)
    .bind(now)
    .bind(now)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(DriveShareDto {
            id: share_id,
            tenant_id: user.tenant_id,
            item_id: item.id,
            target_type,
            target_id,
            permission,
            shared_by: user.id,
            created_at: now,
            updated_at: now,
        }),
    ))
}

#[utoipa::path(
    delete,
    path = "/api/drive/items/{id}/shares/{shareId}",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(
        ("id" = String, Path, description = "드라이브 항목 ID"),
        ("shareId" = String, Path, description = "공유 ID")
    ),
    responses((status = 200, description = "공유 해제 성공"))
)]
pub async fn delete_drive_item_share(
    State(state): State<AppState>,
    user: AuthUser,
    Path((id, share_id)): Path<(String, String)>,
) -> Result<Json<serde_json::Value>, AppError> {
    let _item = ensure_drive_item_write_access(&state, &user, &id).await?;
    sqlx::query("DELETE FROM `drive_shares` WHERE `id` = ? AND `item_id` = ? AND `tenant_id` = ?")
        .bind(&share_id)
        .bind(&id)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "deleted": true })))
}

#[utoipa::path(
    get,
    path = "/api/drive/shared-with-me",
    tag = "Drive",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "나에게 공유된 항목 목록", body = Vec<DriveItemDto>))
)]
pub async fn list_shared_with_me(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<Vec<DriveItemDto>>, AppError> {
    let user_dept: Option<String> = sqlx::query_scalar(
        "SELECT `department_id` FROM `user` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&user.id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .flatten();

    let rows = sqlx::query(
        "SELECT DISTINCT di.`id`, di.`tenant_id`, di.`owner_id`, di.`parent_id`, di.`scope`,
                CAST(di.`item_type` AS CHAR) AS `item_type`,
                di.`name`, di.`storage_key`, di.`size_bytes`, di.`mime_type`, di.`checksum_sha256`,
                di.`is_starred`, di.`trashed_at`, di.`created_by`, di.`created_at`, di.`updated_at`
         FROM `drive_items` di
         INNER JOIN `drive_shares` ds ON ds.`item_id` = di.`id` AND ds.`tenant_id` = di.`tenant_id`
         WHERE di.`tenant_id` = ? AND di.`trashed_at` IS NULL
           AND ((ds.`target_type` = 'USER' AND ds.`target_id` = ?)
             OR (ds.`target_type` = 'DEPARTMENT' AND ds.`target_id` = ?))
         ORDER BY di.`updated_at` DESC
         LIMIT 200",
    )
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(user_dept.as_deref().unwrap_or(""))
    .fetch_all(&state.db)
    .await?;

    let mut items = Vec::with_capacity(rows.len());
    for r in rows {
        items.push(map_drive_item_row(&r)?);
    }
    Ok(Json(items))
}

#[utoipa::path(
    get,
    path = "/api/drive/items/{id}/public-links",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 항목 ID")),
    responses((status = 200, description = "외부 공개 링크 목록", body = Vec<DrivePublicLinkDto>))
)]
pub async fn list_drive_public_links(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
) -> Result<Json<Vec<DrivePublicLinkDto>>, AppError> {
    let item = ensure_drive_item_write_access(&state, &user, &id).await?;
    let rows = sqlx::query(
        "SELECT `id`, `tenant_id`, `item_id`, `token`, `password_hash`, `expires_at`,
                `max_downloads`, `download_count`, `allow_download`, `is_active`,
                `created_by`, `created_at`, `updated_at`
         FROM `drive_public_links`
         WHERE `tenant_id` = ? AND `item_id` = ?
         ORDER BY `created_at` DESC",
    )
    .bind(&user.tenant_id)
    .bind(&id)
    .fetch_all(&state.db)
    .await?;

    let mut links = Vec::with_capacity(rows.len());
    for r in rows {
        let ph: Option<String> = r.try_get("password_hash").ok().flatten();
        let token: String = r.try_get("token")?;
        let share_url = format!("/s/{token}");
        links.push(DrivePublicLinkDto {
            id: r.try_get("id")?,
            tenant_id: r.try_get("tenant_id")?,
            item_id: r.try_get("item_id")?,
            token,
            share_url,
            file_name: item.name.clone(),
            size_bytes: item.size_bytes,
            has_password: ph.is_some(),
            expires_at: r.try_get("expires_at").ok().flatten(),
            max_downloads: r.try_get("max_downloads").ok().flatten(),
            download_count: r.try_get("download_count").unwrap_or(0),
            allow_download: r.try_get("allow_download").unwrap_or(true),
            is_active: r.try_get("is_active").unwrap_or(true),
            created_by: r.try_get("created_by")?,
            created_at: r.try_get("created_at")?,
            updated_at: r.try_get("updated_at")?,
        });
    }
    Ok(Json(links))
}

#[utoipa::path(
    post,
    path = "/api/drive/items/{id}/public-links",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "드라이브 항목 ID")),
    request_body = CreatePublicLinkRequest,
    responses((status = 201, description = "외부 공개 링크 생성 성공", body = DrivePublicLinkDto))
)]
pub async fn create_drive_public_link(
    State(state): State<AppState>,
    user: AuthUser,
    Path(id): Path<String>,
    Json(body): Json<CreatePublicLinkRequest>,
) -> Result<(StatusCode, Json<DrivePublicLinkDto>), AppError> {
    // 소유자(MY), 팀 드라이브(TEAM), 또는 EDIT/MANAGE 권한이 부여된 공유 항목만 공개 링크 발급 허용
    let item = ensure_drive_item_write_access(&state, &user, &id).await?;
    let now = Utc::now();
    validate_public_link_creation(
        &item.item_type,
        item.trashed_at.is_some(),
        body.max_downloads,
        body.expires_at,
        now,
    )?;

    let link_id = uuid::Uuid::new_v4().to_string();
    let token = format!(
        "drv_{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let share_url = format!("/s/{token}");
    let password_hash = match body.password.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(pw) => Some(
            bcrypt::hash(pw, bcrypt::DEFAULT_COST)
                .map_err(|e| AppError::Internal(format!("비밀번호 해시 실패: {e}")))?,
        ),
        None => None,
    };
    let allow_download = body.allow_download.unwrap_or(true);

    sqlx::query(
        "INSERT INTO `drive_public_links` (
            `id`, `tenant_id`, `item_id`, `token`, `password_hash`, `expires_at`,
            `max_downloads`, `download_count`, `allow_download`, `is_active`,
            `created_by`, `created_at`, `updated_at`
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, TRUE, ?, ?, ?)",
    )
    .bind(&link_id)
    .bind(&user.tenant_id)
    .bind(&item.id)
    .bind(&token)
    .bind(&password_hash)
    .bind(&body.expires_at)
    .bind(&body.max_downloads)
    .bind(allow_download)
    .bind(&user.id)
    .bind(now)
    .bind(now)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(DrivePublicLinkDto {
            id: link_id,
            tenant_id: user.tenant_id,
            item_id: item.id,
            token,
            share_url,
            file_name: item.name,
            size_bytes: item.size_bytes,
            has_password: password_hash.is_some(),
            expires_at: body.expires_at,
            max_downloads: body.max_downloads,
            download_count: 0,
            allow_download,
            is_active: true,
            created_by: user.id,
            created_at: now,
            updated_at: now,
        }),
    ))
}

#[utoipa::path(
    delete,
    path = "/api/drive/items/{id}/public-links/{linkId}",
    tag = "Drive",
    security(("bearerAuth" = [])),
    params(
        ("id" = String, Path, description = "드라이브 항목 ID"),
        ("linkId" = String, Path, description = "공개 링크 ID")
    ),
    responses((status = 200, description = "공개 링크 비활성화 성공"))
)]
pub async fn delete_drive_public_link(
    State(state): State<AppState>,
    user: AuthUser,
    Path((id, link_id)): Path<(String, String)>,
) -> Result<Json<serde_json::Value>, AppError> {
    let _item = ensure_drive_item_write_access(&state, &user, &id).await?;
    sqlx::query(
        "DELETE FROM `drive_public_links` WHERE `id` = ? AND `item_id` = ? AND `tenant_id` = ?",
    )
    .bind(&link_id)
    .bind(&id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await?;
    Ok(Json(serde_json::json!({ "deleted": true })))
}

#[utoipa::path(
    get,
    path = "/api/public/drive/{token}",
    tag = "Drive",
    params(("token" = String, Path, description = "공개 링크 토큰")),
    responses((status = 200, description = "공개 링크 메타데이터 조회", body = PublicDriveLinkInfoDto))
)]
pub async fn get_public_drive_link_info(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> Result<Json<PublicDriveLinkInfoDto>, AppError> {
    let row = sqlx::query(
        "SELECT dpl.`password_hash`, dpl.`expires_at`, dpl.`max_downloads`, dpl.`download_count`,
                dpl.`allow_download`, dpl.`is_active`,
                di.`name`, CAST(di.`item_type` AS CHAR) AS `item_type`, di.`size_bytes`, di.`mime_type`
         FROM `drive_public_links` dpl
         INNER JOIN `drive_items` di ON di.`id` = dpl.`item_id` AND di.`trashed_at` IS NULL
         WHERE dpl.`token` = ? LIMIT 1",
    )
    .bind(&token)
    .fetch_optional(&state.db)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("공유 링크를 찾을 수 없습니다.".to_string()));
    };

    let is_active: bool = r.try_get("is_active").unwrap_or(false);
    let expires_at: Option<DateTime<Utc>> = r.try_get("expires_at").ok().flatten();
    let max_downloads: Option<i32> = r.try_get("max_downloads").ok().flatten();
    let download_count: i32 = r.try_get("download_count").unwrap_or(0);
    validate_public_link_state(is_active, expires_at, max_downloads, download_count, Utc::now())?;

    let password_hash: Option<String> = r.try_get("password_hash").ok().flatten();
    Ok(Json(PublicDriveLinkInfoDto {
        item_name: r.try_get("name")?,
        item_type: r.try_get("item_type")?,
        size_bytes: r.try_get("size_bytes").unwrap_or(0),
        mime_type: r.try_get("mime_type").ok().flatten(),
        has_password: password_hash.is_some(),
        allow_download: r.try_get("allow_download").unwrap_or(true),
        expires_at,
    }))
}

#[utoipa::path(
    get,
    path = "/api/public/drive/{token}/download",
    tag = "Drive",
    params(("token" = String, Path, description = "공개 링크 토큰")),
    responses((status = 200, description = "공개 링크 파일 다운로드/스트리밍"))
)]
pub async fn download_public_drive_link(
    State(state): State<AppState>,
    Path(token): Path<String>,
    Query(q): Query<ContentQuery>,
    req_headers: HeaderMap,
) -> Result<axum::response::Response, AppError> {
    let row = sqlx::query(
        "SELECT dpl.`id`, dpl.`password_hash`, dpl.`expires_at`, dpl.`max_downloads`, dpl.`download_count`,
                dpl.`allow_download`, dpl.`is_active`,
                di.`name`, CAST(di.`item_type` AS CHAR) AS `item_type`, di.`storage_key`, di.`mime_type`
         FROM `drive_public_links` dpl
         INNER JOIN `drive_items` di ON di.`id` = dpl.`item_id` AND di.`trashed_at` IS NULL
         WHERE dpl.`token` = ? LIMIT 1",
    )
    .bind(&token)
    .fetch_optional(&state.db)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("공유 링크를 찾을 수 없습니다.".to_string()));
    };

    let link_id: String = r.try_get("id")?;
    let is_active: bool = r.try_get("is_active").unwrap_or(false);
    let expires_at: Option<DateTime<Utc>> = r.try_get("expires_at").ok().flatten();
    let max_downloads: Option<i32> = r.try_get("max_downloads").ok().flatten();
    let download_count: i32 = r.try_get("download_count").unwrap_or(0);
    let allow_download: bool = r.try_get("allow_download").unwrap_or(true);
    validate_public_link_state(is_active, expires_at, max_downloads, download_count, Utc::now())?;

    if !allow_download {
        return Err(AppError::Forbidden("다운로드가 허용되지 않은 링크입니다.".to_string()));
    }

    if let Some(ref hash) = r.try_get::<Option<String>, _>("password_hash").ok().flatten() {
        let supplied = q
            .password
            .as_deref()
            .or_else(|| {
                req_headers
                    .get("x-drive-link-password")
                    .and_then(|v| v.to_str().ok())
            })
            .unwrap_or("");
        let ok = bcrypt::verify(supplied, hash).unwrap_or(false);
        if !ok {
            return Err(AppError::Unauthorized("공유 링크 비밀번호가 올바르지 않습니다.".to_string()));
        }
    }

    let item_type: String = r.try_get("item_type")?;
    if item_type != "FILE" {
        return Err(AppError::BadRequest("파일 링크만 다운로드할 수 있습니다.".to_string()));
    }

    let storage_key: String = r
        .try_get::<Option<String>, _>("storage_key")
        .ok()
        .flatten()
        .ok_or_else(|| AppError::NotFound("저장된 파일 경로가 없습니다.".to_string()))?;
    let name: String = r.try_get("name")?;
    let mime: String = r
        .try_get::<Option<String>, _>("mime_type")
        .ok()
        .flatten()
        .unwrap_or_else(|| "application/octet-stream".to_string());

    let _ = sqlx::query(
        "UPDATE `drive_public_links` SET `download_count` = `download_count` + 1 WHERE `id` = ?",
    )
    .bind(&link_id)
    .execute(&state.db)
    .await;

    let storage = state.storage_service().await;
    let bytes = storage.get_object(&storage_key).await?;
    let range_hdr = req_headers
        .get(header::RANGE)
        .and_then(|v| v.to_str().ok());
    let inline = !q.download.unwrap_or(false);
    build_file_stream_response(bytes, &name, &mime, inline, range_hdr)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_sanitize_drive_filename() {
        assert_eq!(sanitize_drive_filename(" report:2026?.pdf ").unwrap(), "report_2026_.pdf");
        assert!(sanitize_drive_filename("   ").is_err());
        assert!(sanitize_drive_filename("...").is_err());
    }

    #[test]
    fn test_compute_total_chunks() {
        assert_eq!(compute_total_chunks(1, 64 * 1024).unwrap(), 1);
        assert_eq!(compute_total_chunks(5 * 1024 * 1024 + 1, 5 * 1024 * 1024).unwrap(), 2);
        assert!(compute_total_chunks(0, 5 * 1024 * 1024).is_err());
        assert!(compute_total_chunks(1024, 100).is_err());
    }

    #[test]
    fn test_detect_cycle_and_sort_clause() {
        let chain = vec!["root".to_string(), "sub-a".to_string(), "sub-b".to_string()];
        assert!(detect_cycle_from_ancestors("sub-a", &chain));
        assert!(!detect_cycle_from_ancestors("other", &chain));
        assert!(resolve_drive_sort_clause(Some("size"), Some("desc")).contains("size_bytes` DESC"));
        assert!(resolve_drive_sort_clause(Some("unknown"), None).contains("name` ASC"));
    }

    #[test]
    fn test_resolve_restore_parent_id() {
        assert_eq!(
            resolve_restore_parent_id(Some("folder-1".to_string()), true),
            Some("folder-1".to_string())
        );
        assert_eq!(
            resolve_restore_parent_id(Some("folder-1".to_string()), false),
            None
        );
        assert_eq!(resolve_restore_parent_id(None, true), None);
    }

    #[test]
    fn test_parse_http_range_and_public_link_validation() {
        assert_eq!(parse_http_range("bytes=0-4", 10).unwrap(), (0, 4));
        assert_eq!(parse_http_range("bytes=5-", 10).unwrap(), (5, 9));
        assert_eq!(parse_http_range("bytes=-3", 10).unwrap(), (7, 9));
        assert!(parse_http_range("bytes=10-12", 10).is_err());
        assert!(parse_http_range("bytes=5-2", 10).is_err());

        let now = Utc::now();
        assert!(validate_public_link_state(true, None, None, 0, now).is_ok());
        assert!(validate_public_link_state(false, None, None, 0, now).is_err());
        assert!(
            validate_public_link_state(true, Some(now - Duration::seconds(1)), None, 0, now)
                .is_err()
        );
        assert!(validate_public_link_state(true, None, Some(3), 3, now).is_err());

        assert!(validate_public_link_creation("FILE", false, Some(5), Some(now + Duration::days(7)), now).is_ok());
        assert!(validate_public_link_creation("FILE", false, None, None, now).is_ok());
        assert!(validate_public_link_creation("FILE", true, None, None, now).is_err());
        assert!(validate_public_link_creation("FOLDER", false, None, None, now).is_err());
        assert!(validate_public_link_creation("FILE", false, Some(0), None, now).is_err());
        assert!(validate_public_link_creation("FILE", false, None, Some(now - Duration::seconds(1)), now).is_err());
    }
}
