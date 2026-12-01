use crate::error::AppError;
use crate::middleware::auth::AdminUser;
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, NaiveDateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use utoipa::ToSchema;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MailboxQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub search: Option<String>,
    pub domain: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct MailboxDto {
    pub id: String,
    pub email: String,
    pub domain: String,
    pub is_active: bool,
    pub created_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateMailboxDto {
    pub email: String,
    pub is_active: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMailboxDto {
    pub is_active: Option<bool>,
}

fn dt_to_iso(dt: Option<NaiveDateTime>) -> String {
    dt.map(|n| DateTime::<Utc>::from_naive_utc_and_offset(n, Utc).to_rfc3339())
        .unwrap_or_else(|| Utc::now().to_rfc3339())
}

fn row_to_mailbox(row: &sqlx::mysql::MySqlRow) -> MailboxDto {
    MailboxDto {
        id: row.try_get("id").unwrap_or_default(),
        email: row.try_get("email").unwrap_or_default(),
        domain: row.try_get("domain").unwrap_or_default(),
        is_active: row.try_get("is_active").unwrap_or(true),
        created_at: dt_to_iso(row.try_get("created_at").ok().flatten()),
    }
}

#[utoipa::path(
    get,
    path = "/api/mailboxes/statistics",
    tag = "Mailboxes",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사서함 및 도메인 통계"))
)]
pub async fn get_statistics(
    admin: AdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let total_mailboxes: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `mailbox` WHERE `tenant_id` = ?")
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;
    let active_mailboxes: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `mailbox` WHERE `tenant_id` = ? AND `is_active` = TRUE")
            .bind(tenant_id)
            .fetch_one(&state.db)
            .await?;
    let total_domains: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `domain` WHERE `tenant_id` = ?")
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;
    let inactive_mailboxes = (total_mailboxes - active_mailboxes).max(0);

    Ok(Json(serde_json::json!({
        "totalMailboxes": total_mailboxes,
        "activeMailboxes": active_mailboxes,
        "inactiveMailboxes": inactive_mailboxes,
        "totalDomains": total_domains,
    })))
}

#[utoipa::path(
    get,
    path = "/api/mailboxes",
    tag = "Mailboxes",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사서함 목록 조회"))
)]
pub async fn list_mailboxes(
    admin: AdminUser,
    State(state): State<AppState>,
    Query(query): Query<MailboxQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let page = query.page.unwrap_or(1).max(1);
    let limit = query.limit.unwrap_or(20).clamp(1, 200);
    let offset = (page - 1) * limit;
    let search = query
        .search
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));
    let domain = query
        .domain
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty());

    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mailbox` WHERE `tenant_id` = ? AND (? IS NULL OR `email` LIKE ?) AND (? IS NULL OR `domain` = ?)",
    )
    .bind(tenant_id)
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(domain)
    .bind(domain)
    .fetch_one(&state.db)
    .await?;

    let rows = sqlx::query(
        "SELECT * FROM `mailbox` WHERE `tenant_id` = ? AND (? IS NULL OR `email` LIKE ?) AND (? IS NULL OR `domain` = ?) ORDER BY `created_at` DESC LIMIT ? OFFSET ?",
    )
    .bind(tenant_id)
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(domain)
    .bind(domain)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;

    let items: Vec<MailboxDto> = rows.iter().map(row_to_mailbox).collect();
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
    path = "/api/mailboxes/{id}",
    tag = "Mailboxes",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사서함 상세 조회", body = MailboxDto))
)]
pub async fn get_mailbox(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<MailboxDto>, AppError> {
    let row = sqlx::query("SELECT * FROM `mailbox` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1")
        .bind(&id)
        .bind(&admin.0.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("사서함을 찾을 수 없습니다.".to_string()))?;

    Ok(Json(row_to_mailbox(&row)))
}

#[utoipa::path(
    post,
    path = "/api/mailboxes",
    tag = "Mailboxes",
    security(("bearerAuth" = [])),
    request_body = CreateMailboxDto,
    responses((status = 201, description = "사서함 생성", body = MailboxDto))
)]
pub async fn create_mailbox(
    admin: AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateMailboxDto>,
) -> Result<(StatusCode, Json<MailboxDto>), AppError> {
    let tenant_id = &admin.0.tenant_id;
    let email = dto.email.trim().to_lowercase();
    let (_, domain) = email
        .split_once('@')
        .ok_or_else(|| AppError::BadRequest("유효한 이메일 주소를 입력해 주세요.".to_string()))?;

    let domain_active: Option<bool> = sqlx::query_scalar(
        "SELECT `is_active` FROM `domain` WHERE LOWER(`name`) = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(domain)
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?;
    match domain_active {
        None => {
            return Err(AppError::BadRequest(format!(
                "등록되지 않은 도메인({domain})입니다."
            )));
        }
        Some(false) => {
            return Err(AppError::BadRequest(format!(
                "비활성화된 도메인({domain})입니다."
            )));
        }
        Some(true) => {}
    }

    let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `mailbox` WHERE `email` = ?")
        .bind(&email)
        .fetch_one(&state.db)
        .await?;
    if exists > 0 {
        return Err(AppError::Conflict("이미 존재하는 사서함입니다.".to_string()));
    }

    let id = uuid::Uuid::new_v4().to_string();
    let is_active = dto.is_active.unwrap_or(true);
    sqlx::query("INSERT INTO `mailbox` (`id`, `tenant_id`, `email`, `domain`, `is_active`) VALUES (?, ?, ?, ?, ?)")
        .bind(&id)
        .bind(tenant_id)
        .bind(&email)
        .bind(domain)
        .bind(is_active)
        .execute(&state.db)
        .await?;

    let row = sqlx::query("SELECT * FROM `mailbox` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;

    Ok((StatusCode::CREATED, Json(row_to_mailbox(&row))))
}

#[utoipa::path(
    patch,
    path = "/api/mailboxes/{id}",
    tag = "Mailboxes",
    security(("bearerAuth" = [])),
    request_body = UpdateMailboxDto,
    responses((status = 200, description = "사서함 수정", body = MailboxDto))
)]
pub async fn update_mailbox(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateMailboxDto>,
) -> Result<Json<MailboxDto>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `mailbox` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;
    if exists == 0 {
        return Err(AppError::NotFound("사서함을 찾을 수 없습니다.".to_string()));
    }

    sqlx::query("UPDATE `mailbox` SET `is_active` = COALESCE(?, `is_active`) WHERE `id` = ? AND `tenant_id` = ?")
        .bind(dto.is_active)
        .bind(&id)
        .bind(tenant_id)
        .execute(&state.db)
        .await?;

    let row = sqlx::query("SELECT * FROM `mailbox` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;

    Ok(Json(row_to_mailbox(&row)))
}

#[utoipa::path(
    delete,
    path = "/api/mailboxes/{id}",
    tag = "Mailboxes",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사서함 삭제"))
)]
pub async fn delete_mailbox(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let res = sqlx::query("DELETE FROM `mailbox` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&admin.0.tenant_id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("사서함을 찾을 수 없습니다.".to_string()));
    }
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}
