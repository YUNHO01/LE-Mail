use crate::config::DeploymentMode;
use crate::error::AppError;
use crate::middleware::auth::{AdminUser, PlatformAdminUser};
use crate::services::entitlement::{
    get_entitlement, get_tenant_storage_breakdown, invalidate_entitlement_cache,
    reconcile_tenant_storage, TenantEntitlement, TenantStorageBreakdownDto,
    TenantStorageReconcileResult,
};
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
pub struct TenantListQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub search: Option<String>,
    pub status: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PlatformTenantDto {
    pub id: String,
    pub slug: String,
    pub name: String,
    pub status: String,
    pub deployment_mode: String,
    pub plan_code: String,
    pub plan_name: String,
    pub seat_count: i32,
    pub active_users: i64,
    pub storage_used_bytes: i64,
    pub mail_used_bytes: i64,
    pub non_mail_used_bytes: i64,
    pub mailbox_quota_total_mb: i64,
    pub effective_allocated_bytes: i64,
    pub remaining_storage_bytes: Option<i64>,
    pub is_over_allocated: bool,
    pub storage_limit_bytes: Option<i64>,
    pub storage_override_mode: String,
    pub storage_override_bytes: Option<i64>,
    pub sort_order: i32,
    pub shared_org_count: i64,
    pub mcp_call_count: i32,
    pub created_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TenantOrgSharingTargetDto {
    pub tenant_id: String,
    pub slug: String,
    pub name: String,
    pub status: String,
    pub sort_order: i32,
    pub enabled: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTenantOrgSharingDto {
    pub target_tenant_ids: Vec<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReorderTenantsDto {
    pub tenant_ids: Vec<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PlatformPlanDto {
    pub id: String,
    pub code: String,
    pub name: String,
    pub max_users: Option<i32>,
    pub storage_limit_total_bytes: Option<i64>,
    pub storage_limit_per_user_bytes: Option<i64>,
    pub mcp_monthly_limit: i32,
    pub features: serde_json::Value,
    pub is_public: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreatePlatformTenantDto {
    pub slug: String,
    pub name: String,
    pub admin_email: String,
    pub admin_password: String,
    pub admin_name: Option<String>,
    pub plan_code: Option<String>,
    pub seat_count: Option<i32>,
    pub storage_override_mode: Option<String>,
    pub storage_override_bytes: Option<i64>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTenantStatusDto {
    pub status: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTenantSubscriptionDto {
    pub plan_code: String,
    pub seat_count: Option<i32>,
    pub status: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePlatformTenantDto {
    pub name: Option<String>,
    pub status: Option<String>,
    pub plan_code: Option<String>,
    pub seat_count: Option<i32>,
    pub admin_password: Option<String>,
    pub storage_override_mode: Option<String>,
    pub storage_override_bytes: Option<i64>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePlanDto {
    pub name: Option<String>,
    pub max_users: Option<i32>,
    pub unlimited_users: Option<bool>,
    pub storage_mode: Option<String>,
    pub storage_limit_total_bytes: Option<i64>,
    pub storage_limit_per_user_bytes: Option<i64>,
    pub mcp_monthly_limit: Option<i32>,
    pub is_public: Option<bool>,
}

fn dt_to_iso(dt: Option<NaiveDateTime>) -> String {
    dt.map(|n| DateTime::<Utc>::from_naive_utc_and_offset(n, Utc).to_rfc3339())
        .unwrap_or_else(|| Utc::now().to_rfc3339())
}

async fn get_total_allocated_seats(
    db: &sqlx::MySqlPool,
    exclude_tenant_id: Option<&str>,
) -> Result<i64, AppError> {
    let sum: i64 = sqlx::query_scalar(
        "SELECT COALESCE(CAST(SUM(COALESCE(ts.`seat_count`, 10)) AS SIGNED), 0)
         FROM `tenants` t
         LEFT JOIN `tenant_subscriptions` ts ON ts.`tenant_id` = t.`id` AND ts.`status` IN ('ACTIVE', 'TRIAL')
         WHERE t.`status` <> 'DELETED'
           AND (? IS NULL OR t.`id` <> ?)",
    )
    .bind(exclude_tenant_id)
    .bind(exclude_tenant_id)
    .fetch_one(db)
    .await?;
    Ok(sum)
}

async fn check_license_seat_allocation_limit(
    db: &sqlx::MySqlPool,
    exclude_tenant_id: Option<&str>,
    new_seat_count: i32,
) -> Result<(), AppError> {
    if new_seat_count < 1 {
        return Err(AppError::BadRequest(
            "할당 사용자 수는 최소 1명 이상이어야 합니다.".to_string(),
        ));
    }
    let lic = crate::services::license::get_license_status(db).await?;
    if !lic.is_valid {
        return Err(AppError::Forbidden(if lic.message.is_empty() {
            "유효한 시스템 라이선스가 없습니다.".to_string()
        } else {
            lic.message
        }));
    }
    if let Some(max_users) = lic.max_users.filter(|&m| m > 0) {
        let other_seats = get_total_allocated_seats(db, exclude_tenant_id).await?;
        let projected = other_seats + (new_seat_count as i64);
        if projected > max_users as i64 {
            let available = (max_users as i64 - other_seats).max(0);
            return Err(AppError::BadRequest(format!(
                "라이선스 최대 사용자 수({max_users}명)를 초과하여 할당할 수 없습니다. 현재 할당 가능한 잔여 사용자 수는 {available}명입니다."
            )));
        }
    }
    Ok(())
}

#[utoipa::path(
    get,
    path = "/api/platform/overview",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "플랫폼 전체 통계 요약"))
)]
pub async fn get_platform_overview(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let total_tenants: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `tenants`")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    let active_tenants: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `tenants` WHERE `status` = 'ACTIVE'")
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let total_users: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `user`")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    let total_storage_bytes: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`storage_used_bytes`), 0) AS SIGNED) FROM `tenant_usage_counters`",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let total_mails: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `mail_message`")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);

    Ok(Json(serde_json::json!({
        "deploymentMode": state.config.deployment_mode.as_db_str(),
        "totalTenants": total_tenants,
        "activeTenants": active_tenants,
        "totalUsers": total_users,
        "totalStorageBytes": total_storage_bytes,
        "totalMails": total_mails,
    })))
}

#[utoipa::path(
    get,
    path = "/api/platform/tenants",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "전체 테넌트 목록 조회"))
)]
pub async fn list_tenants(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Query(query): Query<TenantListQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let page = query.page.unwrap_or(1).max(1);
    let limit = query.limit.unwrap_or(20).clamp(1, 200);
    let offset = (page - 1) * limit;
    let search = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));
    let status = query
        .status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `tenants`
         WHERE (? IS NULL OR `name` LIKE ? OR `slug` LIKE ?)
           AND (? IS NULL OR `status` = ?)",
    )
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(status)
    .bind(status)
    .fetch_one(&state.db)
    .await?;

    let rows = sqlx::query(
        "SELECT t.`id`, t.`slug`, t.`name`, t.`status`, t.`deployment_mode`, t.`sort_order`, t.`created_at`,
                COALESCE(p.`code`, 'FREE') AS `plan_code`,
                COALESCE(p.`name`, 'Free') AS `plan_name`,
                p.`storage_limit_total_bytes`,
                p.`storage_limit_per_user_bytes`,
                COALESCE(ts.`seat_count`, 10) AS `seat_count`,
                CAST(COALESCE(ts.`storage_override_mode`, 'INHERIT') AS CHAR) AS `storage_override_mode`,
                ts.`storage_override_bytes`,
                COALESCE(tuc.`storage_used_bytes`, 0) AS `storage_used_bytes`,
                COALESCE(tss_mail.`used_bytes`, 0) AS `mail_used_bytes`,
                CASE WHEN tuc.`mcp_month_key` = DATE_FORMAT(UTC_TIMESTAMP(), '%Y-%m') THEN COALESCE(tuc.`mcp_call_count`, 0) ELSE 0 END AS `mcp_call_count`,
                (SELECT COUNT(*) FROM `user` u WHERE u.`tenant_id` = t.`id` AND u.`is_active` = TRUE) AS `active_users`,
                (SELECT CAST(COALESCE(SUM(u.`mailbox_quota_mb`), 0) AS SIGNED) FROM `user` u WHERE u.`tenant_id` = t.`id` AND u.`is_active` = TRUE) AS `mailbox_quota_total_mb`,
                (SELECT COUNT(*) FROM `tenant_org_sharing` tos INNER JOIN `tenants` tt ON tt.`id` = tos.`target_tenant_id` WHERE tos.`source_tenant_id` = t.`id` AND tt.`status` = 'ACTIVE') AS `shared_org_count`
         FROM `tenants` t
         LEFT JOIN `tenant_subscriptions` ts ON ts.`tenant_id` = t.`id` AND ts.`status` IN ('ACTIVE', 'TRIAL')
         LEFT JOIN `plans` p ON p.`id` = ts.`plan_id`
         LEFT JOIN `tenant_usage_counters` tuc ON tuc.`tenant_id` = t.`id`
         LEFT JOIN `tenant_service_storage` tss_mail ON tss_mail.`tenant_id` = t.`id` AND tss_mail.`service_code` = 'MAIL'
         WHERE (? IS NULL OR t.`name` LIKE ? OR t.`slug` LIKE ?)
           AND (? IS NULL OR t.`status` = ?)
         ORDER BY t.`sort_order` ASC, t.`name` ASC, t.`created_at` DESC
         LIMIT ? OFFSET ?",
    )
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(status)
    .bind(status)
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;

    let items: Vec<PlatformTenantDto> = rows
        .into_iter()
        .map(|r| {
            let seat_count: i32 = r.try_get("seat_count").unwrap_or(10);
            let total_limit: Option<i64> = r.try_get("storage_limit_total_bytes").ok().flatten();
            let per_user_limit: Option<i64> = r.try_get("storage_limit_per_user_bytes").ok().flatten();
            let override_mode: String = r
                .try_get::<Option<String>, _>("storage_override_mode")
                .ok()
                .flatten()
                .unwrap_or_else(|| "INHERIT".to_string());
            let override_bytes: Option<i64> = r.try_get("storage_override_bytes").ok().flatten();
            let storage_limit_bytes = match override_mode.as_str() {
                "UNLIMITED" => None,
                "TOTAL" => override_bytes,
                "PER_USER" => override_bytes.map(|u| u.saturating_mul((seat_count as i64).max(1))),
                _ => total_limit.or_else(|| per_user_limit.map(|u| u.saturating_mul((seat_count as i64).max(1)))),
            };
            let storage_used_bytes: i64 = r.try_get("storage_used_bytes").unwrap_or(0);
            let mail_used_bytes: i64 = r.try_get("mail_used_bytes").unwrap_or(0);
            let non_mail_used_bytes: i64 = (storage_used_bytes - mail_used_bytes).max(0);
            let mailbox_quota_total_mb: i64 = r.try_get("mailbox_quota_total_mb").unwrap_or(0);
            let mailbox_quota_bytes = mailbox_quota_total_mb.saturating_mul(1024 * 1024);
            let effective_allocated_bytes = mailbox_quota_bytes
                .max(mail_used_bytes)
                .saturating_add(non_mail_used_bytes);
            let remaining_storage_bytes =
                storage_limit_bytes.map(|limit| (limit - effective_allocated_bytes).max(0));
            let is_over_allocated =
                storage_limit_bytes.is_some_and(|limit| effective_allocated_bytes > limit);
            PlatformTenantDto {
                id: r.try_get("id").unwrap_or_default(),
                slug: r.try_get("slug").unwrap_or_default(),
                name: r.try_get("name").unwrap_or_default(),
                status: r.try_get("status").unwrap_or_else(|_| "ACTIVE".to_string()),
                deployment_mode: r
                    .try_get("deployment_mode")
                    .unwrap_or_else(|_| "SAAS".to_string()),
                plan_code: r.try_get("plan_code").unwrap_or_else(|_| "FREE".to_string()),
                plan_name: r.try_get("plan_name").unwrap_or_else(|_| "Free".to_string()),
                seat_count,
                active_users: r.try_get("active_users").unwrap_or(0),
                storage_used_bytes,
                mail_used_bytes,
                non_mail_used_bytes,
                mailbox_quota_total_mb,
                effective_allocated_bytes,
                remaining_storage_bytes,
                is_over_allocated,
                storage_limit_bytes,
                storage_override_mode: override_mode,
                storage_override_bytes: override_bytes,
                sort_order: r.try_get("sort_order").unwrap_or(0),
                shared_org_count: r.try_get("shared_org_count").unwrap_or(0),
                mcp_call_count: r.try_get("mcp_call_count").unwrap_or(0),
                created_at: dt_to_iso(r.try_get("created_at").ok().flatten()),
            }
        })
        .collect();

    let total_allocated_seats = get_total_allocated_seats(&state.db, None).await.unwrap_or(0);

    Ok(Json(serde_json::json!({
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
        "totalPages": ((total as f64) / (limit as f64)).ceil().max(1.0) as i64,
        "totalAllocatedSeats": total_allocated_seats,
    })))
}

#[utoipa::path(
    post,
    path = "/api/platform/tenants",
    tag = "Platform",
    security(("bearerAuth" = [])),
    request_body = CreatePlatformTenantDto,
    responses((status = 201, description = "플랫폼 운영자에 의한 테넌트 생성"))
)]
pub async fn create_tenant(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreatePlatformTenantDto>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    let slug = dto.slug.trim().to_lowercase();
    let name = dto.name.trim();
    let admin_email = dto.admin_email.trim().to_lowercase();
    if slug.is_empty() || name.is_empty() || !admin_email.contains('@') || dto.admin_password.len() < 6 {
        return Err(AppError::BadRequest(
            "유효한 slug, 조직명, 관리자 이메일, 비밀번호(6자 이상)를 입력해 주세요.".to_string(),
        ));
    }

    let slug_exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `tenants` WHERE `slug` = ?")
        .bind(&slug)
        .fetch_one(&state.db)
        .await?;
    if slug_exists > 0 {
        return Err(AppError::Conflict("이미 사용 중인 테넌트 slug입니다.".to_string()));
    }

    let email_exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `user` WHERE `email` = ?")
        .bind(&admin_email)
        .fetch_one(&state.db)
        .await?;
    if email_exists > 0 {
        return Err(AppError::Conflict("이미 등록된 관리자 이메일입니다.".to_string()));
    }

    let (_, domain_name) = admin_email
        .split_once('@')
        .ok_or_else(|| AppError::BadRequest("이메일 형식이 올바르지 않습니다.".to_string()))?;

    let domain_exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `domain` WHERE `name` = ?")
        .bind(domain_name)
        .fetch_one(&state.db)
        .await?;
    if domain_exists > 0 {
        return Err(AppError::Conflict(format!("도메인({domain_name})이 이미 다른 테넌트에 등록되어 있습니다.")));
    }

    // 테넌트 생성 시 기본 관리자(TENANT_ADMIN) 1명이 활성 사용자로 추가되므로 전역 라이선스 정원 검증
    crate::services::entitlement::check_global_license_seat_quota(&state).await?;
    let requested_seats = dto.seat_count.unwrap_or(10);
    check_license_seat_allocation_limit(&state.db, None, requested_seats).await?;

    let plan_code = dto.plan_code.as_deref().unwrap_or("FREE");

    let plan_id: String = sqlx::query_scalar("SELECT `id` FROM `plans` WHERE `code` = ? LIMIT 1")
        .bind(plan_code)
        .fetch_optional(&state.db)
        .await?
        .unwrap_or_else(|| "00000000-0000-0000-0000-000000000101".to_string());

    let tenant_id = uuid::Uuid::new_v4().to_string();
    let user_id = uuid::Uuid::new_v4().to_string();
    let dom_id = uuid::Uuid::new_v4().to_string();
    let mb_id = uuid::Uuid::new_v4().to_string();
    let sub_id = uuid::Uuid::new_v4().to_string();
    let pw_hash = bcrypt::hash(&dto.admin_password, 10)
        .map_err(|e| AppError::Internal(format!("비밀번호 해시 오류: {e}")))?;

    let next_sort_order: i32 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(MAX(`sort_order`), -1) + 1 AS SIGNED) FROM `tenants`",
    )
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "INSERT INTO `tenants` (`id`, `slug`, `name`, `status`, `deployment_mode`, `owner_user_id`, `sort_order`) VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?)",
    )
    .bind(&tenant_id)
    .bind(&slug)
    .bind(name)
    .bind(if state.config.deployment_mode == DeploymentMode::Saas { "SAAS" } else { "ONPREM" })
    .bind(&user_id)
    .bind(next_sort_order)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `domain` (`id`, `tenant_id`, `name`, `is_active`, `is_default`, `description`) VALUES (?, ?, ?, TRUE, TRUE, '기본 도메인')",
    )
    .bind(&dom_id)
    .bind(&tenant_id)
    .bind(domain_name)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `user` (`id`, `tenant_id`, `email`, `password_hash`, `name`, `role`, `is_active`, `mailbox_quota_mb`)
         VALUES (?, ?, ?, ?, ?, 'TENANT_ADMIN', TRUE, 2048)",
    )
    .bind(&user_id)
    .bind(&tenant_id)
    .bind(&admin_email)
    .bind(&pw_hash)
    .bind(dto.admin_name.as_deref().unwrap_or("테넌트 관리자"))
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `mailbox` (`id`, `tenant_id`, `email`, `domain`, `is_active`) VALUES (?, ?, ?, ?, TRUE)",
    )
    .bind(&mb_id)
    .bind(&tenant_id)
    .bind(&admin_email)
    .bind(domain_name)
    .execute(&mut *tx)
    .await?;

    let override_mode = dto
        .storage_override_mode
        .as_deref()
        .map(|s| s.trim().to_uppercase())
        .unwrap_or_else(|| "INHERIT".to_string());
    if !matches!(override_mode.as_str(), "INHERIT" | "TOTAL" | "PER_USER" | "UNLIMITED") {
        return Err(AppError::BadRequest("유효하지 않은 스토리지 기준입니다.".to_string()));
    }
    let override_bytes = if matches!(override_mode.as_str(), "TOTAL" | "PER_USER") {
        dto.storage_override_bytes
    } else {
        None
    };

    sqlx::query(
        "INSERT INTO `tenant_subscriptions` (`id`, `tenant_id`, `plan_id`, `status`, `billing_cycle`, `seat_count`, `storage_override_mode`, `storage_override_bytes`, `started_at`)
         VALUES (?, ?, ?, 'ACTIVE', ?, ?, ?, ?, NOW())",
    )
    .bind(&sub_id)
    .bind(&tenant_id)
    .bind(&plan_id)
    .bind(if plan_code == "FREE" { "FREE" } else { "MONTHLY" })
    .bind(dto.seat_count.unwrap_or(10))
    .bind(&override_mode)
    .bind(override_bytes)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `tenant_usage_counters` (`tenant_id`, `active_user_count`, `storage_used_bytes`, `mcp_month_key`, `mcp_call_count`)
         VALUES (?, 1, 0, DATE_FORMAT(NOW(), '%Y-%m'), 0)",
    )
    .bind(&tenant_id)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    let _ = crate::routes::users::ensure_user_system_folders(&state.db, &user_id).await;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": tenant_id,
            "slug": slug,
            "name": name,
            "adminEmail": admin_email,
            "planCode": plan_code,
        })),
    ))
}

#[utoipa::path(
    patch,
    path = "/api/platform/tenants/{id}/status",
    tag = "Platform",
    security(("bearerAuth" = [])),
    request_body = UpdateTenantStatusDto,
    responses((status = 200, description = "테넌트 상태 변경"))
)]
pub async fn update_tenant_status(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateTenantStatusDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let st = dto.status.trim().to_uppercase();
    if !matches!(st.as_str(), "ACTIVE" | "SUSPENDED" | "PENDING" | "DELETED") {
        return Err(AppError::BadRequest("유효하지 않은 테넌트 상태입니다.".to_string()));
    }
    let res = sqlx::query("UPDATE `tenants` SET `status` = ? WHERE `id` = ?")
        .bind(&st)
        .bind(&id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("테넌트를 찾을 수 없습니다.".to_string()));
    }
    invalidate_entitlement_cache(&state, &id).await;
    Ok(Json(serde_json::json!({ "success": true, "id": id, "status": st })))
}

#[utoipa::path(
    patch,
    path = "/api/platform/tenants/{id}/subscription",
    tag = "Platform",
    security(("bearerAuth" = [])),
    request_body = UpdateTenantSubscriptionDto,
    responses((status = 200, description = "테넌트 구독/플랜 변경"))
)]
pub async fn update_tenant_subscription(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateTenantSubscriptionDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    if let Some(seat_count) = dto.seat_count {
        check_license_seat_allocation_limit(&state.db, Some(&id), seat_count).await?;
    }

    let plan_id: String = sqlx::query_scalar("SELECT `id` FROM `plans` WHERE `code` = ? LIMIT 1")
        .bind(dto.plan_code.trim())
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("요금제를 찾을 수 없습니다.".to_string()))?;

    let existing_sub: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `tenant_subscriptions` WHERE `tenant_id` = ? ORDER BY `created_at` DESC LIMIT 1",
    )
    .bind(&id)
    .fetch_optional(&state.db)
    .await?;

    if let Some(sub_id) = existing_sub {
        sqlx::query(
            "UPDATE `tenant_subscriptions` SET `plan_id` = ?, `seat_count` = COALESCE(?, `seat_count`), `status` = COALESCE(?, `status`) WHERE `id` = ?",
        )
        .bind(&plan_id)
        .bind(dto.seat_count)
        .bind(dto.status.as_deref())
        .bind(&sub_id)
        .execute(&state.db)
        .await?;
    } else {
        sqlx::query(
            "INSERT INTO `tenant_subscriptions` (`id`, `tenant_id`, `plan_id`, `status`, `billing_cycle`, `seat_count`, `started_at`)
             VALUES (?, ?, ?, 'ACTIVE', 'CUSTOM', ?, NOW())",
        )
        .bind(uuid::Uuid::new_v4().to_string())
        .bind(&id)
        .bind(&plan_id)
        .bind(dto.seat_count.unwrap_or(10))
        .execute(&state.db)
        .await?;
    }

    invalidate_entitlement_cache(&state, &id).await;
    Ok(Json(serde_json::json!({ "success": true, "tenantId": id, "planCode": dto.plan_code })))
}

#[utoipa::path(
    patch,
    path = "/api/platform/tenants/{id}",
    tag = "Platform",
    security(("bearerAuth" = [])),
    request_body = UpdatePlatformTenantDto,
    responses((status = 200, description = "테넌트 정보 및 구독 수정"))
)]
pub async fn update_tenant(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdatePlatformTenantDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `tenants` WHERE `id` = ?")
        .bind(&id)
        .fetch_one(&state.db)
        .await?;
    if exists == 0 {
        return Err(AppError::NotFound("테넌트를 찾을 수 없습니다.".to_string()));
    }

    if let Some(ref raw_name) = dto.name {
        let name = raw_name.trim();
        if name.is_empty() {
            return Err(AppError::BadRequest("조직명은 비워둘 수 없습니다.".to_string()));
        }
        sqlx::query("UPDATE `tenants` SET `name` = ? WHERE `id` = ?")
            .bind(name)
            .bind(&id)
            .execute(&state.db)
            .await?;
    }

    if let Some(ref raw_status) = dto.status {
        let st = raw_status.trim().to_uppercase();
        if !matches!(st.as_str(), "ACTIVE" | "SUSPENDED" | "PENDING" | "DELETED") {
            return Err(AppError::BadRequest("유효하지 않은 테넌트 상태입니다.".to_string()));
        }
        sqlx::query("UPDATE `tenants` SET `status` = ? WHERE `id` = ?")
            .bind(&st)
            .bind(&id)
            .execute(&state.db)
            .await?;
    }

    if let Some(seat_count) = dto.seat_count {
        check_license_seat_allocation_limit(&state.db, Some(&id), seat_count).await?;
    }

    if dto.plan_code.is_some()
        || dto.seat_count.is_some()
        || dto.storage_override_mode.is_some()
        || dto.storage_override_bytes.is_some()
    {
        let override_mode_opt = dto
            .storage_override_mode
            .as_deref()
            .map(|s| s.trim().to_uppercase());
        if let Some(ref mode) = override_mode_opt {
            if !matches!(mode.as_str(), "INHERIT" | "TOTAL" | "PER_USER" | "UNLIMITED") {
                return Err(AppError::BadRequest("유효하지 않은 스토리지 기준입니다.".to_string()));
            }
        }

        let plan_id = if let Some(ref code) = dto.plan_code {
            let pid: String = sqlx::query_scalar("SELECT `id` FROM `plans` WHERE `code` = ? LIMIT 1")
                .bind(code.trim())
                .fetch_optional(&state.db)
                .await?
                .ok_or_else(|| AppError::NotFound("요금제를 찾을 수 없습니다.".to_string()))?;
            Some(pid)
        } else {
            None
        };

        let existing_sub: Option<String> = sqlx::query_scalar(
            "SELECT `id` FROM `tenant_subscriptions` WHERE `tenant_id` = ? ORDER BY `created_at` DESC LIMIT 1",
        )
        .bind(&id)
        .fetch_optional(&state.db)
        .await?;

        if let Some(sub_id) = existing_sub {
            sqlx::query(
                "UPDATE `tenant_subscriptions`
                 SET `plan_id` = COALESCE(?, `plan_id`),
                     `seat_count` = COALESCE(?, `seat_count`),
                     `storage_override_mode` = COALESCE(?, `storage_override_mode`),
                     `storage_override_bytes` = CASE
                         WHEN ? IN ('INHERIT', 'UNLIMITED') THEN NULL
                         WHEN ? IN ('TOTAL', 'PER_USER') THEN ?
                         ELSE COALESCE(?, `storage_override_bytes`)
                     END
                 WHERE `id` = ?",
            )
            .bind(plan_id.as_deref())
            .bind(dto.seat_count)
            .bind(override_mode_opt.as_deref())
            .bind(override_mode_opt.as_deref())
            .bind(override_mode_opt.as_deref())
            .bind(dto.storage_override_bytes)
            .bind(dto.storage_override_bytes)
            .bind(&sub_id)
            .execute(&state.db)
            .await?;
        } else {
            let fallback_plan_id = match plan_id {
                Some(p) => p,
                None => sqlx::query_scalar("SELECT `id` FROM `plans` WHERE `code` = 'FREE' LIMIT 1")
                    .fetch_optional(&state.db)
                    .await?
                    .unwrap_or_else(|| "00000000-0000-0000-0000-000000000101".to_string()),
            };
            let ins_mode = override_mode_opt.unwrap_or_else(|| "INHERIT".to_string());
            let ins_bytes = if matches!(ins_mode.as_str(), "TOTAL" | "PER_USER") {
                dto.storage_override_bytes
            } else {
                None
            };
            sqlx::query(
                "INSERT INTO `tenant_subscriptions` (`id`, `tenant_id`, `plan_id`, `status`, `billing_cycle`, `seat_count`, `storage_override_mode`, `storage_override_bytes`, `started_at`)
                 VALUES (?, ?, ?, 'ACTIVE', 'CUSTOM', ?, ?, ?, NOW())",
            )
            .bind(uuid::Uuid::new_v4().to_string())
            .bind(&id)
            .bind(&fallback_plan_id)
            .bind(dto.seat_count.unwrap_or(10))
            .bind(&ins_mode)
            .bind(ins_bytes)
            .execute(&state.db)
            .await?;
        }
    }

    if let Some(ref raw_pw) = dto.admin_password {
        let pw = raw_pw.trim();
        if !pw.is_empty() {
            if pw.len() < 6 {
                return Err(AppError::BadRequest(
                    "관리자 비밀번호는 최소 6자 이상이어야 합니다.".to_string(),
                ));
            }
            let owner_id: Option<String> = sqlx::query_scalar(
                "SELECT `owner_user_id` FROM `tenants` WHERE `id` = ? LIMIT 1",
            )
            .bind(&id)
            .fetch_optional(&state.db)
            .await?
            .flatten();

            let target_admin_id = match owner_id {
                Some(uid) if !uid.is_empty() => Some(uid),
                _ => sqlx::query_scalar(
                    "SELECT `id` FROM `user` WHERE `tenant_id` = ? AND `role` IN ('TENANT_ADMIN', 'SYSTEM_ADMIN') ORDER BY `created_at` ASC LIMIT 1",
                )
                .bind(&id)
                .fetch_optional(&state.db)
                .await?,
            };

            let admin_id = target_admin_id.ok_or_else(|| {
                AppError::NotFound("해당 테넌트의 관리자 계정을 찾을 수 없습니다.".to_string())
            })?;

            let pw_hash = bcrypt::hash(pw, 10)
                .map_err(|e| AppError::Internal(format!("비밀번호 해시 오류: {e}")))?;

            sqlx::query("UPDATE `user` SET `password_hash` = ? WHERE `id` = ?")
                .bind(&pw_hash)
                .bind(&admin_id)
                .execute(&state.db)
                .await?;
        }
    }

    invalidate_entitlement_cache(&state, &id).await;
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(
    get,
    path = "/api/platform/plans",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "플랫폼 요금제 마스터 목록", body = Vec<PlatformPlanDto>))
)]
pub async fn list_platform_plans(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<PlatformPlanDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT `id`, `code`, `name`, `max_users`, `storage_limit_total_bytes`, `storage_limit_per_user_bytes`, `mcp_monthly_limit`, CAST(`features_json` AS CHAR) AS `features_json`, `is_public`
         FROM `plans` ORDER BY `mcp_monthly_limit` ASC",
    )
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| {
            let f_str: String = r.try_get("features_json").unwrap_or_else(|_| "{}".to_string());
            PlatformPlanDto {
                id: r.try_get("id").unwrap_or_default(),
                code: r.try_get("code").unwrap_or_default(),
                name: r.try_get("name").unwrap_or_default(),
                max_users: r.try_get("max_users").ok().flatten(),
                storage_limit_total_bytes: r.try_get("storage_limit_total_bytes").ok().flatten(),
                storage_limit_per_user_bytes: r.try_get("storage_limit_per_user_bytes").ok().flatten(),
                mcp_monthly_limit: r.try_get("mcp_monthly_limit").unwrap_or(100),
                features: serde_json::from_str(&f_str).unwrap_or_else(|_| serde_json::json!({})),
                is_public: r.try_get("is_public").unwrap_or(true),
            }
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    patch,
    path = "/api/platform/plans/{id}",
    tag = "Platform",
    security(("bearerAuth" = [])),
    request_body = UpdatePlanDto,
    responses((status = 200, description = "요금제 설정 수정"))
)]
pub async fn update_platform_plan(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdatePlanDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    if let Some(ref name) = dto.name {
        if name.trim().is_empty() {
            return Err(AppError::BadRequest("요금제 이름은 비워둘 수 없습니다.".to_string()));
        }
    }

    let res = sqlx::query(
        "UPDATE `plans` SET
            `name` = COALESCE(?, `name`),
            `max_users` = CASE
                WHEN ? = TRUE THEN NULL
                ELSE COALESCE(?, `max_users`)
            END,
            `storage_limit_total_bytes` = CASE
                WHEN ? = 'TOTAL' THEN ?
                WHEN ? IN ('PER_USER', 'UNLIMITED') THEN NULL
                ELSE COALESCE(?, `storage_limit_total_bytes`)
            END,
            `storage_limit_per_user_bytes` = CASE
                WHEN ? = 'PER_USER' THEN ?
                WHEN ? IN ('TOTAL', 'UNLIMITED') THEN NULL
                ELSE COALESCE(?, `storage_limit_per_user_bytes`)
            END,
            `mcp_monthly_limit` = COALESCE(?, `mcp_monthly_limit`),
            `is_public` = COALESCE(?, `is_public`)
         WHERE `id` = ?",
    )
    .bind(dto.name.as_deref().map(str::trim))
    .bind(dto.unlimited_users.unwrap_or(false))
    .bind(dto.max_users)
    .bind(dto.storage_mode.as_deref())
    .bind(dto.storage_limit_total_bytes)
    .bind(dto.storage_mode.as_deref())
    .bind(dto.storage_limit_total_bytes)
    .bind(dto.storage_mode.as_deref())
    .bind(dto.storage_limit_per_user_bytes)
    .bind(dto.storage_mode.as_deref())
    .bind(dto.storage_limit_per_user_bytes)
    .bind(dto.mcp_monthly_limit)
    .bind(dto.is_public)
    .bind(&id)
    .execute(&state.db)
    .await?;

    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("요금제를 찾을 수 없습니다.".to_string()));
    }

    if let Ok(tenant_ids) = sqlx::query_scalar::<_, String>(
        "SELECT DISTINCT `tenant_id` FROM `tenant_subscriptions` WHERE `plan_id` = ?",
    )
    .bind(&id)
    .fetch_all(&state.db)
    .await
    {
        for tid in tenant_ids {
            invalidate_entitlement_cache(&state, &tid).await;
        }
    }

    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(
    get,
    path = "/api/billing/subscription",
    tag = "Billing",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "현재 테넌트 구독 및 사용량 조회"))
)]
pub async fn get_my_subscription(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let ent: TenantEntitlement = get_entitlement(&state, &admin.tenant_id).await?;
    let active_users: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `user` WHERE `tenant_id` = ? AND `is_active` = TRUE",
    )
    .bind(&admin.tenant_id)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    let usage_row = sqlx::query(
        "SELECT `storage_used_bytes`, `mcp_month_key`, `mcp_call_count` FROM `tenant_usage_counters` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?;

    let current_month_key = Utc::now().format("%Y-%m").to_string();
    let (storage_used_bytes, mcp_month_key, mcp_call_count) = if let Some(r) = usage_row {
        let stored_month = r
            .try_get::<String, _>("mcp_month_key")
            .unwrap_or_else(|_| current_month_key.clone());
        let stored_count = r.try_get::<i32, _>("mcp_call_count").unwrap_or(0);
        let effective_count = if stored_month == current_month_key {
            stored_count
        } else {
            0
        };
        (
            r.try_get::<i64, _>("storage_used_bytes").unwrap_or(0),
            current_month_key,
            effective_count,
        )
    } else {
        (0, current_month_key, 0)
    };

    Ok(Json(serde_json::json!({
        "entitlement": ent,
        "usage": {
            "activeUsers": active_users,
            "storageUsedBytes": storage_used_bytes,
            "mcpMonthKey": mcp_month_key,
            "mcpCallCount": mcp_call_count,
        }
    })))
}

#[utoipa::path(
    get,
    path = "/api/billing/plans",
    tag = "Billing",
    responses((status = 200, description = "공개 요금제 목록 조회", body = Vec<PlatformPlanDto>))
)]
pub async fn list_public_plans(
    State(state): State<AppState>,
) -> Result<Json<Vec<PlatformPlanDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT `id`, `code`, `name`, `max_users`, `storage_limit_total_bytes`, `storage_limit_per_user_bytes`, `mcp_monthly_limit`, CAST(`features_json` AS CHAR) AS `features_json`, `is_public`
         FROM `plans` WHERE `is_public` = TRUE ORDER BY `mcp_monthly_limit` ASC",
    )
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| {
            let f_str: String = r.try_get("features_json").unwrap_or_else(|_| "{}".to_string());
            PlatformPlanDto {
                id: r.try_get("id").unwrap_or_default(),
                code: r.try_get("code").unwrap_or_default(),
                name: r.try_get("name").unwrap_or_default(),
                max_users: r.try_get("max_users").ok().flatten(),
                storage_limit_total_bytes: r.try_get("storage_limit_total_bytes").ok().flatten(),
                storage_limit_per_user_bytes: r.try_get("storage_limit_per_user_bytes").ok().flatten(),
                mcp_monthly_limit: r.try_get("mcp_monthly_limit").unwrap_or(100),
                features: serde_json::from_str(&f_str).unwrap_or_else(|_| serde_json::json!({})),
                is_public: r.try_get("is_public").unwrap_or(true),
            }
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    get,
    path = "/api/platform/tenants/{id}/storage",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "테넌트별 통합 스토리지 및 서비스별 사용량 조회", body = TenantStorageBreakdownDto))
)]
pub async fn get_platform_tenant_storage(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<TenantStorageBreakdownDto>, AppError> {
    let breakdown = get_tenant_storage_breakdown(&state, &id).await?;
    Ok(Json(breakdown))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BulkPlatformTenantMailboxQuotaDto {
    pub mailbox_quota_mb: i32,
}

#[utoipa::path(
    patch,
    path = "/api/platform/tenants/{id}/mailbox-quota",
    tag = "Platform",
    security(("bearerAuth" = [])),
    request_body = BulkPlatformTenantMailboxQuotaDto,
    responses((status = 200, description = "테넌트 전체 활성 사용자 메일함 용량 일괄 변경"))
)]
pub async fn bulk_update_platform_tenant_mailbox_quota(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<BulkPlatformTenantMailboxQuotaDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    if dto.mailbox_quota_mb < 1 {
        return Err(AppError::BadRequest(
            "메일함 용량은 최소 1 MB 이상이어야 합니다.".to_string(),
        ));
    }
    let active_cnt: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `user` WHERE `tenant_id` = ? AND `is_active` = TRUE",
    )
    .bind(&id)
    .fetch_one(&state.db)
    .await?;

    let projected_bytes = active_cnt
        .saturating_mul(dto.mailbox_quota_mb as i64)
        .saturating_mul(1024 * 1024);
    crate::services::entitlement::check_mailbox_quota_allocation(&state, &id, projected_bytes).await?;

    let updated = sqlx::query(
        "UPDATE `user` SET `mailbox_quota_mb` = ? WHERE `tenant_id` = ? AND `is_active` = TRUE",
    )
    .bind(dto.mailbox_quota_mb)
    .bind(&id)
    .execute(&state.db)
    .await?
    .rows_affected();

    Ok(Json(serde_json::json!({
        "success": true,
        "tenantId": id,
        "updatedCount": updated,
        "mailboxQuotaMb": dto.mailbox_quota_mb,
    })))
}

#[utoipa::path(
    post,
    path = "/api/platform/tenants/{id}/storage/reconcile",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "테넌트 통합 스토리지 용량 재산정 (1일 1회 제한)", body = TenantStorageReconcileResult))
)]
pub async fn reconcile_platform_tenant_storage(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<TenantStorageReconcileResult>, AppError> {
    let storage = state.storage_service().await;
    let res = reconcile_tenant_storage(&state.db, &storage, &id).await?;
    Ok(Json(res))
}

#[utoipa::path(
    get,
    path = "/api/billing/storage",
    tag = "Billing",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "현재 테넌트 통합 스토리지 및 서비스별 사용량 조회", body = TenantStorageBreakdownDto))
)]
pub async fn get_my_storage_breakdown(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<TenantStorageBreakdownDto>, AppError> {
    let breakdown = get_tenant_storage_breakdown(&state, &admin.tenant_id).await?;
    Ok(Json(breakdown))
}

async fn load_tenant_org_sharing_targets(
    db: &sqlx::MySqlPool,
    source_tenant_id: &str,
) -> Result<Vec<TenantOrgSharingTargetDto>, AppError> {
    let rows = sqlx::query(
        "SELECT t.`id`, t.`slug`, t.`name`, t.`status`, t.`sort_order`,
                (s.`target_tenant_id` IS NOT NULL) AS `enabled`
         FROM `tenants` t
         LEFT JOIN `tenant_org_sharing` s
           ON s.`source_tenant_id` = ? AND s.`target_tenant_id` = t.`id`
         WHERE t.`id` != ? AND t.`status` = 'ACTIVE'
         ORDER BY t.`sort_order` ASC, t.`name` ASC",
    )
    .bind(source_tenant_id)
    .bind(source_tenant_id)
    .fetch_all(db)
    .await?;

    Ok(rows
        .into_iter()
        .map(|r| TenantOrgSharingTargetDto {
            tenant_id: r.try_get("id").unwrap_or_default(),
            slug: r.try_get("slug").unwrap_or_default(),
            name: r.try_get("name").unwrap_or_default(),
            status: r.try_get("status").unwrap_or_else(|_| "ACTIVE".to_string()),
            sort_order: r.try_get("sort_order").unwrap_or(0),
            enabled: r.try_get::<i64, _>("enabled").unwrap_or(0) != 0,
        })
        .collect())
}

#[utoipa::path(
    get,
    path = "/api/platform/tenants/{id}/org-sharing",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "테넌트별 단방향 조직공유 대상 목록 조회 (자기 자신 제외 ACTIVE 테넌트)", body = Vec<TenantOrgSharingTargetDto>))
)]
pub async fn get_tenant_org_sharing(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Vec<TenantOrgSharingTargetDto>>, AppError> {
    let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `tenants` WHERE `id` = ?")
        .bind(&id)
        .fetch_one(&state.db)
        .await?;
    if exists == 0 {
        return Err(AppError::NotFound("테넌트를 찾을 수 없습니다.".to_string()));
    }

    let targets = load_tenant_org_sharing_targets(&state.db, &id).await?;
    Ok(Json(targets))
}

#[utoipa::path(
    put,
    path = "/api/platform/tenants/{id}/org-sharing",
    tag = "Platform",
    security(("bearerAuth" = [])),
    request_body = UpdateTenantOrgSharingDto,
    responses((status = 200, description = "테넌트별 단방향 조직공유 대상 저장", body = Vec<TenantOrgSharingTargetDto>))
)]
pub async fn update_tenant_org_sharing(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateTenantOrgSharingDto>,
) -> Result<Json<Vec<TenantOrgSharingTargetDto>>, AppError> {
    let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `tenants` WHERE `id` = ?")
        .bind(&id)
        .fetch_one(&state.db)
        .await?;
    if exists == 0 {
        return Err(AppError::NotFound("테넌트를 찾을 수 없습니다.".to_string()));
    }

    let mut seen = std::collections::HashSet::<String>::new();
    let unique_targets: Vec<String> = dto
        .target_tenant_ids
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s != &id && seen.insert(s.clone()))
        .collect();

    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM `tenant_org_sharing` WHERE `source_tenant_id` = ?")
        .bind(&id)
        .execute(&mut *tx)
        .await?;

    if !unique_targets.is_empty() {
        let mut active_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
            "SELECT `id` FROM `tenants` WHERE `status` = 'ACTIVE' AND `id` IN (",
        );
        {
            let mut sep = active_qb.separated(", ");
            for tid in &unique_targets {
                sep.push_bind(tid);
            }
            sep.push_unseparated(")");
        }
        let valid_ids: Vec<String> = active_qb.build_query_scalar().fetch_all(&mut *tx).await?;
        for tid in valid_ids {
            sqlx::query(
                "INSERT IGNORE INTO `tenant_org_sharing` (`source_tenant_id`, `target_tenant_id`) VALUES (?, ?)",
            )
            .bind(&id)
            .bind(&tid)
            .execute(&mut *tx)
            .await?;
        }
    }

    tx.commit().await?;

    let targets = load_tenant_org_sharing_targets(&state.db, &id).await?;
    Ok(Json(targets))
}

#[utoipa::path(
    put,
    path = "/api/platform/tenants/reorder",
    tag = "Platform",
    security(("bearerAuth" = [])),
    request_body = ReorderTenantsDto,
    responses((status = 200, description = "테넌트 전역 표시 순서 일괄 저장"))
)]
pub async fn reorder_tenants(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Json(dto): Json<ReorderTenantsDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let mut tx = state.db.begin().await?;
    let mut seen = std::collections::HashSet::<String>::new();
    let mut order = 0i32;
    for raw_id in dto.tenant_ids {
        let tid = raw_id.trim().to_string();
        if tid.is_empty() || !seen.insert(tid.clone()) {
            continue;
        }
        sqlx::query("UPDATE `tenants` SET `sort_order` = ? WHERE `id` = ?")
            .bind(order)
            .bind(&tid)
            .execute(&mut *tx)
            .await?;
        order += 1;
    }
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "ok": true })))
}
