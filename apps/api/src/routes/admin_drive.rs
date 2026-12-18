use crate::error::AppError;
use crate::middleware::auth::{is_tenant_admin_role, AuthUser};
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::Json;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AdminDriveSummaryDto {
    pub total_used_bytes: i64,
    pub total_file_count: i64,
    pub tenant_storage_limit_bytes: Option<i64>,
    pub tenant_storage_used_bytes: i64,
    pub usage_ratio_percent: f64,
    pub users_with_custom_quota_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AdminDriveUserQuotaDto {
    pub id: String,
    pub email: String,
    pub name: String,
    pub department_name: Option<String>,
    pub drive_used_bytes: i64,
    pub drive_quota_bytes: Option<i64>,
    pub is_active: bool,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AdminDriveUsersQuery {
    pub search: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateUserDriveQuotaRequest {
    pub drive_quota_bytes: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BulkUpdateUserDriveQuotaRequest {
    pub user_ids: Vec<String>,
    pub drive_quota_bytes: Option<i64>,
}

fn require_admin(user: &AuthUser) -> Result<(), AppError> {
    if !is_tenant_admin_role(&user.role) {
        return Err(AppError::Forbidden(
            "테넌트 관리자 권한이 필요합니다.".to_string(),
        ));
    }
    Ok(())
}

#[utoipa::path(
    get,
    path = "/api/admin/drive/summary",
    tag = "AdminDrive",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "테넌트 드라이브 사용량 요약", body = AdminDriveSummaryDto))
)]
pub async fn get_admin_drive_summary(
    State(state): State<AppState>,
    user: AuthUser,
) -> Result<Json<AdminDriveSummaryDto>, AppError> {
    require_admin(&user)?;

    let row = sqlx::query(
        "SELECT COALESCE(CAST(SUM(`size_bytes`) AS SIGNED), 0) AS `used_bytes`,
                CAST(COUNT(*) AS SIGNED) AS `file_count`
         FROM `drive_items`
         WHERE `tenant_id` = ? AND `item_type` = 'FILE'",
    )
    .bind(&user.tenant_id)
    .fetch_one(&state.db)
    .await?;

    let total_used_bytes: i64 = row.try_get("used_bytes").unwrap_or(0);
    let total_file_count: i64 = row.try_get("file_count").unwrap_or(0);

    let ent = crate::services::entitlement::get_entitlement(&state, &user.tenant_id).await?;
    let tenant_storage_used_bytes: i64 = sqlx::query_scalar(
        "SELECT `storage_used_bytes` FROM `tenant_usage_counters` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .unwrap_or(0);

    let custom_count: i64 = sqlx::query_scalar(
        "SELECT CAST(COUNT(*) AS SIGNED) FROM `user` WHERE `tenant_id` = ? AND `drive_quota_bytes` IS NOT NULL",
    )
    .bind(&user.tenant_id)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    let usage_ratio_percent = match ent.storage_limit_bytes {
        Some(limit) if limit > 0 => ((total_used_bytes as f64 / limit as f64) * 1000.0).round() / 10.0,
        _ => 0.0,
    };

    Ok(Json(AdminDriveSummaryDto {
        total_used_bytes,
        total_file_count,
        tenant_storage_limit_bytes: ent.storage_limit_bytes,
        tenant_storage_used_bytes,
        usage_ratio_percent,
        users_with_custom_quota_count: custom_count,
    }))
}

#[utoipa::path(
    get,
    path = "/api/admin/drive/users",
    tag = "AdminDrive",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사용자별 드라이브 용량 목록", body = Vec<AdminDriveUserQuotaDto>))
)]
pub async fn list_admin_drive_users(
    State(state): State<AppState>,
    user: AuthUser,
    Query(q): Query<AdminDriveUsersQuery>,
) -> Result<Json<Vec<AdminDriveUserQuotaDto>>, AppError> {
    require_admin(&user)?;

    let search = q
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let rows = if let Some(ref kw) = search {
        sqlx::query(
            "SELECT u.`id`, u.`email`, u.`name`, d.`name` AS `department_name`,
                    u.`drive_used_bytes`, u.`drive_quota_bytes`, u.`is_active`
             FROM `user` u
             LEFT JOIN `department` d ON d.`id` = u.`department_id`
             WHERE u.`tenant_id` = ? AND (u.`name` LIKE ? OR u.`email` LIKE ?)
             ORDER BY u.`drive_used_bytes` DESC, u.`name` ASC
             LIMIT 500",
        )
        .bind(&user.tenant_id)
        .bind(kw)
        .bind(kw)
        .fetch_all(&state.db)
        .await?
    } else {
        sqlx::query(
            "SELECT u.`id`, u.`email`, u.`name`, d.`name` AS `department_name`,
                    u.`drive_used_bytes`, u.`drive_quota_bytes`, u.`is_active`
             FROM `user` u
             LEFT JOIN `department` d ON d.`id` = u.`department_id`
             WHERE u.`tenant_id` = ?
             ORDER BY u.`drive_used_bytes` DESC, u.`name` ASC
             LIMIT 500",
        )
        .bind(&user.tenant_id)
        .fetch_all(&state.db)
        .await?
    };

    let mut users = Vec::with_capacity(rows.len());
    for r in rows {
        users.push(AdminDriveUserQuotaDto {
            id: r.try_get("id")?,
            email: r.try_get("email")?,
            name: r.try_get("name")?,
            department_name: r.try_get("department_name").ok().flatten(),
            drive_used_bytes: r.try_get("drive_used_bytes").unwrap_or(0),
            drive_quota_bytes: r.try_get("drive_quota_bytes").ok().flatten(),
            is_active: r.try_get("is_active").unwrap_or(true),
        });
    }
    Ok(Json(users))
}

#[utoipa::path(
    patch,
    path = "/api/admin/drive/users/{userId}/quota",
    tag = "AdminDrive",
    security(("bearerAuth" = [])),
    params(("userId" = String, Path, description = "사용자 ID")),
    request_body = UpdateUserDriveQuotaRequest,
    responses((status = 200, description = "사용자 드라이브 용량 상한 수정 성공"))
)]
pub async fn update_admin_user_drive_quota(
    State(state): State<AppState>,
    user: AuthUser,
    Path(user_id): Path<String>,
    Json(body): Json<UpdateUserDriveQuotaRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    require_admin(&user)?;
    if let Some(q) = body.drive_quota_bytes {
        if q < 0 {
            return Err(AppError::BadRequest("용량 상한은 0 이상이어야 합니다.".to_string()));
        }
    }

    let res = sqlx::query(
        "UPDATE `user` SET `drive_quota_bytes` = ? WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(body.drive_quota_bytes)
    .bind(&user_id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("사용자를 찾을 수 없습니다.".to_string()));
    }
    Ok(Json(serde_json::json!({
        "userId": user_id,
        "driveQuotaBytes": body.drive_quota_bytes
    })))
}

#[utoipa::path(
    post,
    path = "/api/admin/drive/users/bulk-quota",
    tag = "AdminDrive",
    security(("bearerAuth" = [])),
    request_body = BulkUpdateUserDriveQuotaRequest,
    responses((status = 200, description = "선택 사용자 드라이브 용량 상한 일괄 수정 성공"))
)]
pub async fn bulk_update_admin_user_drive_quota(
    State(state): State<AppState>,
    user: AuthUser,
    Json(body): Json<BulkUpdateUserDriveQuotaRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    require_admin(&user)?;
    if body.user_ids.is_empty() {
        return Err(AppError::BadRequest("대상 사용자를 선택해 주세요.".to_string()));
    }
    if let Some(q) = body.drive_quota_bytes {
        if q < 0 {
            return Err(AppError::BadRequest("용량 상한은 0 이상이어야 합니다.".to_string()));
        }
    }

    let mut updated = 0u64;
    for uid in &body.user_ids {
        let res = sqlx::query(
            "UPDATE `user` SET `drive_quota_bytes` = ? WHERE `id` = ? AND `tenant_id` = ?",
        )
        .bind(body.drive_quota_bytes)
        .bind(uid)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await?;
        updated += res.rows_affected();
    }

    Ok(Json(serde_json::json!({
        "updatedCount": updated,
        "driveQuotaBytes": body.drive_quota_bytes
    })))
}
