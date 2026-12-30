use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::HashMap;
use utoipa::ToSchema;

use crate::error::AppError;
use crate::middleware::auth::{AdminUser, AuthUser};
use crate::AppState;

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LeavePolicyDto {
    pub tenant_id: String,
    pub carry_over_enabled: bool,
    pub carry_over_max_minutes: i32,
    pub prorate_under_one_year: bool,
    pub comp_default_expiry_months: Option<i32>,
    pub comp_cancel_expired_policy: String,
    pub comp_cancel_grace_days: i32,
    pub updated_by: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateLeavePolicyDto {
    pub carry_over_enabled: bool,
    pub carry_over_max_minutes: i32,
    pub prorate_under_one_year: bool,
    pub comp_default_expiry_months: Option<i32>,
    pub comp_cancel_expired_policy: String,
    pub comp_cancel_grace_days: i32,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LeaveTypeDto {
    pub id: String,
    pub code: String,
    pub name: String,
    pub pay_type: String,
    pub deduct_pool: String,
    pub unit_type: String,
    pub default_minutes: i32,
    pub exclude_holidays: bool,
    pub is_system: bool,
    pub is_active: bool,
    pub sort_order: i32,
    pub description: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateLeaveTypeDto {
    pub code: String,
    pub name: String,
    pub pay_type: String,
    pub deduct_pool: String,
    pub unit_type: String,
    pub default_minutes: i32,
    pub exclude_holidays: Option<bool>,
    pub is_active: Option<bool>,
    pub sort_order: Option<i32>,
    pub description: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateLeaveTypeDto {
    pub name: Option<String>,
    pub pay_type: Option<String>,
    pub deduct_pool: Option<String>,
    pub unit_type: Option<String>,
    pub default_minutes: Option<i32>,
    pub exclude_holidays: Option<bool>,
    pub is_active: Option<bool>,
    pub sort_order: Option<i32>,
    pub description: Option<String>,
}

fn validate_pay_type(val: &str) -> Result<&'static str, AppError> {
    match val.trim() {
        "PAID" => Ok("PAID"),
        "UNPAID" => Ok("UNPAID"),
        _ => Err(AppError::BadRequest(
            "payType은 PAID 또는 UNPAID여야 합니다.".to_string(),
        )),
    }
}

fn validate_deduct_pool(val: &str) -> Result<&'static str, AppError> {
    match val.trim() {
        "ANNUAL" => Ok("ANNUAL"),
        "COMPENSATORY" => Ok("COMPENSATORY"),
        "NONE" => Ok("NONE"),
        _ => Err(AppError::BadRequest(
            "deductPool은 ANNUAL, COMPENSATORY, NONE 중 하나여야 합니다.".to_string(),
        )),
    }
}

fn validate_unit_type(val: &str) -> Result<&'static str, AppError> {
    match val.trim() {
        "FULL_DAY" => Ok("FULL_DAY"),
        "HALF_DAY" => Ok("HALF_DAY"),
        "HOURLY" => Ok("HOURLY"),
        _ => Err(AppError::BadRequest(
            "unitType은 FULL_DAY, HALF_DAY, HOURLY 중 하나여야 합니다.".to_string(),
        )),
    }
}

async fn ensure_leave_policy_row(pool: &sqlx::MySqlPool, tenant_id: &str) -> Result<(), AppError> {
    sqlx::query(
        "INSERT IGNORE INTO `leave_policies`
         (`tenant_id`, `carry_over_enabled`, `carry_over_max_minutes`, `prorate_under_one_year`,
          `comp_default_expiry_months`, `comp_cancel_expired_policy`, `comp_cancel_grace_days`)
         VALUES (?, FALSE, 0, TRUE, 3, 'RESTORE_EXPIRED', 7)",
    )
    .bind(tenant_id)
    .execute(pool)
    .await?;
    Ok(())
}

async fn fetch_leave_policy(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
) -> Result<LeavePolicyDto, AppError> {
    ensure_leave_policy_row(pool, tenant_id).await?;
    let r = sqlx::query(
        "SELECT `tenant_id`, `carry_over_enabled`, `carry_over_max_minutes`, `prorate_under_one_year`,
                `comp_default_expiry_months`, `comp_cancel_expired_policy`, `comp_cancel_grace_days`,
                `updated_by`, DATE_FORMAT(`updated_at`, '%Y-%m-%dT%H:%i:%sZ') AS `updated_at_iso`
         FROM `leave_policies` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_one(pool)
    .await?;

    Ok(LeavePolicyDto {
        tenant_id: r.try_get("tenant_id").unwrap_or_default(),
        carry_over_enabled: r.try_get("carry_over_enabled").unwrap_or(false),
        carry_over_max_minutes: r.try_get("carry_over_max_minutes").unwrap_or(0),
        prorate_under_one_year: r.try_get("prorate_under_one_year").unwrap_or(true),
        comp_default_expiry_months: r.try_get("comp_default_expiry_months").ok().flatten(),
        comp_cancel_expired_policy: r
            .try_get("comp_cancel_expired_policy")
            .unwrap_or_else(|_| "RESTORE_EXPIRED".to_string()),
        comp_cancel_grace_days: r.try_get("comp_cancel_grace_days").unwrap_or(7),
        updated_by: r.try_get("updated_by").ok().flatten(),
        updated_at: r.try_get("updated_at_iso").unwrap_or_default(),
    })
}

fn row_to_leave_type(r: &sqlx::mysql::MySqlRow) -> LeaveTypeDto {
    LeaveTypeDto {
        id: r.try_get("id").unwrap_or_default(),
        code: r.try_get("code").unwrap_or_default(),
        name: r.try_get("name").unwrap_or_default(),
        pay_type: r
            .try_get("pay_type")
            .unwrap_or_else(|_| "PAID".to_string()),
        deduct_pool: r
            .try_get("deduct_pool")
            .unwrap_or_else(|_| "ANNUAL".to_string()),
        unit_type: r
            .try_get("unit_type")
            .unwrap_or_else(|_| "FULL_DAY".to_string()),
        default_minutes: r.try_get("default_minutes").unwrap_or(480),
        exclude_holidays: r.try_get("exclude_holidays").unwrap_or(true),
        is_system: r.try_get("is_system").unwrap_or(false),
        is_active: r.try_get("is_active").unwrap_or(true),
        sort_order: r.try_get("sort_order").unwrap_or(0),
        description: r.try_get("description").ok().flatten(),
        created_at: r.try_get("created_at_iso").unwrap_or_default(),
        updated_at: r.try_get("updated_at_iso").unwrap_or_default(),
    }
}

#[utoipa::path(
    get,
    path = "/api/admin/leave/policy",
    tag = "Leave",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연차/대체휴가 기본 정책 조회", body = LeavePolicyDto))
)]
pub async fn get_leave_policy(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<LeavePolicyDto>, AppError> {
    let dto = fetch_leave_policy(&state.db, &admin.tenant_id).await?;
    Ok(Json(dto))
}

#[utoipa::path(
    put,
    path = "/api/admin/leave/policy",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = UpdateLeavePolicyDto,
    responses((status = 200, description = "연차/대체휴가 기본 정책 저장", body = LeavePolicyDto))
)]
pub async fn update_leave_policy(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<UpdateLeavePolicyDto>,
) -> Result<Json<LeavePolicyDto>, AppError> {
    if dto.carry_over_max_minutes < 0 {
        return Err(AppError::BadRequest(
            "최대 이월 분은 0 이상이어야 합니다.".to_string(),
        ));
    }
    if let Some(m) = dto.comp_default_expiry_months {
        if !(1..=60).contains(&m) {
            return Err(AppError::BadRequest(
                "대체휴가 기본 만료 개월수는 1 ~ 60 사이여야 합니다.".to_string(),
            ));
        }
    }
    let cancel_policy = dto.comp_cancel_expired_policy.trim();
    if cancel_policy != "RESTORE_EXPIRED" && cancel_policy != "EXTEND_GRACE_DAYS" {
        return Err(AppError::BadRequest(
            "compCancelExpiredPolicy는 RESTORE_EXPIRED 또는 EXTEND_GRACE_DAYS여야 합니다."
                .to_string(),
        ));
    }
    if dto.comp_cancel_grace_days < 0 || dto.comp_cancel_grace_days > 365 {
        return Err(AppError::BadRequest(
            "만료 후 유예 일수는 0 ~ 365 사이여야 합니다.".to_string(),
        ));
    }

    ensure_leave_policy_row(&state.db, &admin.tenant_id).await?;

    sqlx::query(
        "UPDATE `leave_policies`
         SET `carry_over_enabled` = ?, `carry_over_max_minutes` = ?, `prorate_under_one_year` = ?,
             `comp_default_expiry_months` = ?, `comp_cancel_expired_policy` = ?,
             `comp_cancel_grace_days` = ?, `updated_by` = ?
         WHERE `tenant_id` = ?",
    )
    .bind(dto.carry_over_enabled)
    .bind(dto.carry_over_max_minutes)
    .bind(dto.prorate_under_one_year)
    .bind(dto.comp_default_expiry_months)
    .bind(cancel_policy)
    .bind(dto.comp_cancel_grace_days)
    .bind(&admin.id)
    .bind(&admin.tenant_id)
    .execute(&state.db)
    .await?;

    let updated = fetch_leave_policy(&state.db, &admin.tenant_id).await?;
    Ok(Json(updated))
}

#[utoipa::path(
    get,
    path = "/api/leave/types",
    tag = "Leave",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "휴가 유형 목록 조회", body = Vec<LeaveTypeDto>))
)]
pub async fn list_leave_types(
    user: AuthUser,
    State(state): State<AppState>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<Vec<LeaveTypeDto>>, AppError> {
    let active_only = q.get("activeOnly").map(|v| v == "true").unwrap_or(false);
    let pay_type_filter = q.get("payType").map(|v| v.trim().to_string()).filter(|v| !v.is_empty());
    let pool_filter = q.get("deductPool").map(|v| v.trim().to_string()).filter(|v| !v.is_empty());

    let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT `id`, `code`, `name`, `pay_type`, `deduct_pool`, `unit_type`, `default_minutes`,
                `exclude_holidays`, `is_system`, `is_active`, `sort_order`, `description`,
                DATE_FORMAT(`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`,
                DATE_FORMAT(`updated_at`, '%Y-%m-%dT%H:%i:%sZ') AS `updated_at_iso`
         FROM `leave_types` WHERE `tenant_id` = ",
    );
    qb.push_bind(&user.tenant_id);

    if active_only {
        qb.push(" AND `is_active` = TRUE");
    }
    if let Some(ref pt) = pay_type_filter {
        let valid = validate_pay_type(pt)?;
        qb.push(" AND `pay_type` = ");
        qb.push_bind(valid);
    }
    if let Some(ref dp) = pool_filter {
        let valid = validate_deduct_pool(dp)?;
        qb.push(" AND `deduct_pool` = ");
        qb.push_bind(valid);
    }
    qb.push(" ORDER BY `sort_order` ASC, `created_at` ASC");

    let rows = qb.build().fetch_all(&state.db).await?;
    Ok(Json(rows.iter().map(row_to_leave_type).collect()))
}

#[utoipa::path(
    post,
    path = "/api/admin/leave/types",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = CreateLeaveTypeDto,
    responses((status = 201, description = "휴가 유형 등록", body = LeaveTypeDto))
)]
pub async fn create_leave_type(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateLeaveTypeDto>,
) -> Result<(StatusCode, Json<LeaveTypeDto>), AppError> {
    let code = dto.code.trim().to_uppercase();
    let name = dto.name.trim().to_string();
    if code.is_empty() || code.len() > 40 {
        return Err(AppError::BadRequest(
            "유형 코드(code)는 1~40자여야 합니다.".to_string(),
        ));
    }
    if name.is_empty() || name.len() > 80 {
        return Err(AppError::BadRequest(
            "유형명(name)은 1~80자여야 합니다.".to_string(),
        ));
    }
    let pay_type = validate_pay_type(&dto.pay_type)?;
    let deduct_pool = validate_deduct_pool(&dto.deduct_pool)?;
    let unit_type = validate_unit_type(&dto.unit_type)?;
    if dto.default_minutes < 0 || dto.default_minutes > 1440 {
        return Err(AppError::BadRequest(
            "기본 차감 분(defaultMinutes)은 0 ~ 1440 사이여야 합니다.".to_string(),
        ));
    }

    let dup: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `leave_types` WHERE `tenant_id` = ? AND `code` = ?",
    )
    .bind(&admin.tenant_id)
    .bind(&code)
    .fetch_one(&state.db)
    .await?;
    if dup > 0 {
        return Err(AppError::Conflict(format!(
            "이미 존재하는 휴가 유형 코드입니다: {code}"
        )));
    }

    let id = uuid::Uuid::new_v4().to_string();
    let exclude_holidays = dto.exclude_holidays.unwrap_or(true);
    let is_active = dto.is_active.unwrap_or(true);
    let sort_order = dto.sort_order.unwrap_or(100);
    let description = dto
        .description
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    sqlx::query(
        "INSERT INTO `leave_types`
         (`id`, `tenant_id`, `code`, `name`, `pay_type`, `deduct_pool`, `unit_type`,
          `default_minutes`, `exclude_holidays`, `is_system`, `is_active`, `sort_order`, `description`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .bind(&code)
    .bind(&name)
    .bind(pay_type)
    .bind(deduct_pool)
    .bind(unit_type)
    .bind(dto.default_minutes)
    .bind(exclude_holidays)
    .bind(is_active)
    .bind(sort_order)
    .bind(&description)
    .execute(&state.db)
    .await?;

    let row = sqlx::query(
        "SELECT `id`, `code`, `name`, `pay_type`, `deduct_pool`, `unit_type`, `default_minutes`,
                `exclude_holidays`, `is_system`, `is_active`, `sort_order`, `description`,
                DATE_FORMAT(`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`,
                DATE_FORMAT(`updated_at`, '%Y-%m-%dT%H:%i:%sZ') AS `updated_at_iso`
         FROM `leave_types` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_one(&state.db)
    .await?;

    Ok((StatusCode::CREATED, Json(row_to_leave_type(&row))))
}

#[utoipa::path(
    patch,
    path = "/api/admin/leave/types/{id}",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = UpdateLeaveTypeDto,
    responses((status = 200, description = "휴가 유형 수정", body = LeaveTypeDto))
)]
pub async fn update_leave_type(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateLeaveTypeDto>,
) -> Result<Json<LeaveTypeDto>, AppError> {
    let existing = sqlx::query(
        "SELECT `id` FROM `leave_types` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    if existing.is_none() {
        return Err(AppError::NotFound("휴가 유형을 찾을 수 없습니다.".to_string()));
    }

    let pay_type = match dto.pay_type.as_deref() {
        Some(v) => Some(validate_pay_type(v)?),
        None => None,
    };
    let deduct_pool = match dto.deduct_pool.as_deref() {
        Some(v) => Some(validate_deduct_pool(v)?),
        None => None,
    };
    let unit_type = match dto.unit_type.as_deref() {
        Some(v) => Some(validate_unit_type(v)?),
        None => None,
    };
    if let Some(m) = dto.default_minutes {
        if !(0..=1440).contains(&m) {
            return Err(AppError::BadRequest(
                "기본 차감 분(defaultMinutes)은 0 ~ 1440 사이여야 합니다.".to_string(),
            ));
        }
    }

    let name = dto
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    sqlx::query(
        "UPDATE `leave_types`
         SET `name` = COALESCE(?, `name`),
             `pay_type` = COALESCE(?, `pay_type`),
             `deduct_pool` = COALESCE(?, `deduct_pool`),
             `unit_type` = COALESCE(?, `unit_type`),
             `default_minutes` = COALESCE(?, `default_minutes`),
             `exclude_holidays` = COALESCE(?, `exclude_holidays`),
             `is_active` = COALESCE(?, `is_active`),
             `sort_order` = COALESCE(?, `sort_order`),
             `description` = COALESCE(?, `description`)
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&name)
    .bind(pay_type)
    .bind(deduct_pool)
    .bind(unit_type)
    .bind(dto.default_minutes)
    .bind(dto.exclude_holidays)
    .bind(dto.is_active)
    .bind(dto.sort_order)
    .bind(&dto.description)
    .bind(&id)
    .bind(&admin.tenant_id)
    .execute(&state.db)
    .await?;

    let row = sqlx::query(
        "SELECT `id`, `code`, `name`, `pay_type`, `deduct_pool`, `unit_type`, `default_minutes`,
                `exclude_holidays`, `is_system`, `is_active`, `sort_order`, `description`,
                DATE_FORMAT(`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`,
                DATE_FORMAT(`updated_at`, '%Y-%m-%dT%H:%i:%sZ') AS `updated_at_iso`
         FROM `leave_types` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_one(&state.db)
    .await?;

    Ok(Json(row_to_leave_type(&row)))
}

#[utoipa::path(
    delete,
    path = "/api/admin/leave/types/{id}",
    tag = "Leave",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "휴가 유형 삭제"))
)]
pub async fn delete_leave_type(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query(
        "SELECT `is_system` FROM `leave_types` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("휴가 유형을 찾을 수 없습니다.".to_string()));
    };
    if r.try_get::<bool, _>("is_system").unwrap_or(false) {
        return Err(AppError::BadRequest(
            "시스템 기본 휴가 유형은 삭제할 수 없습니다. 비활성화를 이용해 주세요.".to_string(),
        ));
    }

    let used_cnt: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `leave_usages` WHERE `tenant_id` = ? AND `leave_type_id` = ?",
    )
    .bind(&admin.tenant_id)
    .bind(&id)
    .fetch_one(&state.db)
    .await?;
    if used_cnt > 0 {
        return Err(AppError::Conflict(
            "이미 사용 이력이 있는 휴가 유형은 삭제할 수 없습니다. 비활성화를 이용해 주세요."
                .to_string(),
        ));
    }

    sqlx::query("DELETE FROM `leave_types` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&admin.tenant_id)
        .execute(&state.db)
        .await?;

    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

// ============================================================
// Balances, Annual Auto-Generation, Adjustments & Comp Grants
// ============================================================

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AnnualBalanceSummaryDto {
    pub granted_minutes: i32,
    pub adjusted_minutes: i32,
    pub used_minutes: i32,
    pub reserved_minutes: i32,
    pub remaining_minutes: i32,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CompBalanceSummaryDto {
    pub granted_minutes: i32,
    pub used_minutes: i32,
    pub reserved_minutes: i32,
    pub expiring_soon_minutes: i32,
    pub remaining_minutes: i32,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UserLeaveBalanceDto {
    pub user_id: String,
    pub user_name: String,
    pub email: Option<String>,
    pub department_id: Option<String>,
    pub department_name: Option<String>,
    pub hire_date: Option<String>,
    pub leave_year: i32,
    pub daily_work_minutes: i32,
    pub annual: AnnualBalanceSummaryDto,
    pub compensatory: CompBalanceSummaryDto,
    pub paid_used_minutes: i32,
    pub unpaid_used_minutes: i32,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AnnualGrantBatchRequestDto {
    pub leave_year: i32,
    pub user_ids: Option<Vec<String>>,
    pub overwrite: Option<bool>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AnnualGrantPreviewItemDto {
    pub user_id: String,
    pub user_name: String,
    pub department_name: Option<String>,
    pub hire_date: Option<String>,
    pub base_minutes: i32,
    pub monthly_minutes: i32,
    pub carry_over_minutes: i32,
    pub total_minutes: i32,
    pub already_exists: bool,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LeaveAdjustmentDto {
    pub id: String,
    pub user_id: String,
    pub user_name: Option<String>,
    pub leave_year: i32,
    pub delta_minutes: i32,
    pub reason: String,
    pub actor_user_id: String,
    pub created_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateLeaveAdjustmentDto {
    pub user_id: String,
    pub leave_year: i32,
    pub delta_minutes: i32,
    pub reason: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LeaveCompGrantDto {
    pub id: String,
    pub user_id: String,
    pub user_name: Option<String>,
    pub work_type: String,
    pub work_date: String,
    pub worked_minutes: i32,
    pub multiplier: f64,
    pub granted_minutes: i32,
    pub remaining_minutes: i32,
    pub reserved_minutes: i32,
    pub expires_at: Option<String>,
    pub reason: String,
    pub created_by: String,
    pub created_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateLeaveCompGrantDto {
    pub user_id: String,
    pub work_type: String,
    pub work_date: String,
    pub worked_minutes: i32,
    pub multiplier: f64,
    pub granted_minutes: i32,
    pub expires_at: Option<String>,
    pub no_expiry: Option<bool>,
    pub reason: String,
}

async fn get_company_work_config(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
) -> (String, Vec<i32>, i32) {
    let row = sqlx::query(
        "SELECT `fiscal_start_mmdd`, CAST(`work_days_json` AS CHAR) AS `wd`, `daily_work_minutes`
         FROM `company_settings` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();

    if let Some(r) = row {
        let mmdd: String = r
            .try_get("fiscal_start_mmdd")
            .unwrap_or_else(|_| "01-01".to_string());
        let wd_raw: String = r
            .try_get("wd")
            .unwrap_or_else(|_| "[1,2,3,4,5]".to_string());
        let wd = serde_json::from_str::<Vec<i32>>(&wd_raw)
            .ok()
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| vec![1, 2, 3, 4, 5]);
        let daily = r.try_get::<i32, _>("daily_work_minutes").unwrap_or(480).max(1);
        (mmdd, wd, daily)
    } else {
        ("01-01".to_string(), vec![1, 2, 3, 4, 5], 480)
    }
}

pub(crate) async fn compute_user_balance(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
    user_id: &str,
    leave_year: i32,
    daily_work_minutes: i32,
) -> Result<Option<UserLeaveBalanceDto>, AppError> {
    let user_row = sqlx::query(
        "SELECT u.`id`, u.`name`, u.`email`, u.`department_id`, d.`name` AS `department_name`, u.`hire_date`
         FROM `user` u
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         WHERE u.`id` = ? AND u.`tenant_id` = ? LIMIT 1",
    )
    .bind(user_id)
    .bind(tenant_id)
    .fetch_optional(pool)
    .await?;

    let Some(ur) = user_row else {
        return Ok(None);
    };

    let annual_granted: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`granted_minutes`), 0) AS SIGNED) FROM `leave_annual_grants`
         WHERE `tenant_id` = ? AND `user_id` = ? AND `leave_year` = ?",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(leave_year)
    .fetch_one(pool)
    .await?;

    let annual_adj: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`delta_minutes`), 0) AS SIGNED) FROM `leave_adjustments`
         WHERE `tenant_id` = ? AND `user_id` = ? AND `leave_year` = ?",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(leave_year)
    .fetch_one(pool)
    .await?;

    let annual_used: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`minutes`), 0) AS SIGNED) FROM `leave_usages`
         WHERE `tenant_id` = ? AND `user_id` = ? AND `leave_year` = ?
           AND `deduct_pool` = 'ANNUAL' AND `status` = 'CONFIRMED'",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(leave_year)
    .fetch_one(pool)
    .await?;

    let annual_reserved: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`minutes`), 0) AS SIGNED) FROM `leave_usages`
         WHERE `tenant_id` = ? AND `user_id` = ? AND `leave_year` = ?
           AND `deduct_pool` = 'ANNUAL' AND `status` = 'RESERVED'",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(leave_year)
    .fetch_one(pool)
    .await?;

    let comp_row = sqlx::query(
        "SELECT CAST(COALESCE(SUM(`granted_minutes`), 0) AS SIGNED) AS `granted`,
                CAST(COALESCE(SUM(CASE WHEN `expires_at` IS NULL OR `expires_at` >= CURDATE() THEN `remaining_minutes` ELSE 0 END), 0) AS SIGNED) AS `remaining`,
                CAST(COALESCE(SUM(`reserved_minutes`), 0) AS SIGNED) AS `reserved`,
                CAST(COALESCE(SUM(CASE WHEN `expires_at` IS NOT NULL AND `expires_at` >= CURDATE() AND `expires_at` <= DATE_ADD(CURDATE(), INTERVAL 30 DAY) THEN `remaining_minutes` ELSE 0 END), 0) AS SIGNED) AS `expiring_soon`
         FROM `leave_comp_grants`
         WHERE `tenant_id` = ? AND `user_id` = ?",
    )
    .bind(tenant_id)
    .bind(user_id)
    .fetch_one(pool)
    .await?;

    let comp_used: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`minutes`), 0) AS SIGNED) FROM `leave_usages`
         WHERE `tenant_id` = ? AND `user_id` = ? AND `leave_year` = ?
           AND `deduct_pool` = 'COMPENSATORY' AND `status` = 'CONFIRMED'",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(leave_year)
    .fetch_one(pool)
    .await?;

    let paid_used: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`minutes`), 0) AS SIGNED) FROM `leave_usages`
         WHERE `tenant_id` = ? AND `user_id` = ? AND `leave_year` = ?
           AND `pay_type` = 'PAID' AND `status` = 'CONFIRMED'",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(leave_year)
    .fetch_one(pool)
    .await?;

    let unpaid_used: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`minutes`), 0) AS SIGNED) FROM `leave_usages`
         WHERE `tenant_id` = ? AND `user_id` = ? AND `leave_year` = ?
           AND `pay_type` = 'UNPAID' AND `status` = 'CONFIRMED'",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(leave_year)
    .fetch_one(pool)
    .await?;

    let annual_remaining = (annual_granted + annual_adj - annual_used - annual_reserved) as i32;
    let comp_granted = comp_row.try_get::<i64, _>("granted").unwrap_or(0) as i32;
    let comp_remaining = comp_row.try_get::<i64, _>("remaining").unwrap_or(0) as i32;
    let comp_reserved = comp_row.try_get::<i64, _>("reserved").unwrap_or(0) as i32;
    let comp_expiring = comp_row.try_get::<i64, _>("expiring_soon").unwrap_or(0) as i32;

    Ok(Some(UserLeaveBalanceDto {
        user_id: ur.try_get("id").unwrap_or_default(),
        user_name: ur.try_get("name").unwrap_or_default(),
        email: ur.try_get("email").ok().flatten(),
        department_id: ur.try_get("department_id").ok().flatten(),
        department_name: ur.try_get("department_name").ok().flatten(),
        hire_date: ur
            .try_get::<Option<chrono::NaiveDate>, _>("hire_date")
            .ok()
            .flatten()
            .map(|d| d.format("%Y-%m-%d").to_string()),
        leave_year,
        daily_work_minutes,
        annual: AnnualBalanceSummaryDto {
            granted_minutes: annual_granted as i32,
            adjusted_minutes: annual_adj as i32,
            used_minutes: annual_used as i32,
            reserved_minutes: annual_reserved as i32,
            remaining_minutes: annual_remaining,
        },
        compensatory: CompBalanceSummaryDto {
            granted_minutes: comp_granted,
            used_minutes: comp_used as i32,
            reserved_minutes: comp_reserved,
            expiring_soon_minutes: comp_expiring,
            remaining_minutes: comp_remaining,
        },
        paid_used_minutes: paid_used as i32,
        unpaid_used_minutes: unpaid_used as i32,
    }))
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PaginatedLeaveBalancesResponse {
    pub items: Vec<UserLeaveBalanceDto>,
    pub total: i64,
    pub page: i64,
    pub limit: i64,
    pub total_pages: i64,
}

fn push_balance_user_filters<'a>(
    qb: &mut sqlx::QueryBuilder<'a, sqlx::MySql>,
    tenant_id: &'a str,
    department_id: Option<&'a str>,
    unassigned: bool,
    search: Option<&'a str>,
) {
    qb.push(" WHERE u.`tenant_id` = ");
    qb.push_bind(tenant_id);
    qb.push(" AND u.`is_active` = TRUE");

    if unassigned {
        qb.push(" AND u.`department_id` IS NULL");
    } else if let Some(dept_id) = department_id.filter(|s| !s.trim().is_empty()) {
        qb.push(" AND u.`department_id` = ");
        qb.push_bind(dept_id.trim());
    }
    if let Some(q) = search.filter(|s| !s.trim().is_empty()) {
        let pat = format!("%{}%", q.trim());
        qb.push(" AND (u.`name` LIKE ");
        qb.push_bind(pat.clone());
        qb.push(" OR u.`email` LIKE ");
        qb.push_bind(pat);
        qb.push(")");
    }
}

fn push_in_user_ids<'a>(qb: &mut sqlx::QueryBuilder<'a, sqlx::MySql>, user_ids: &'a [String]) {
    qb.push(" IN (");
    let mut sep = qb.separated(", ");
    for uid in user_ids {
        sep.push_bind(uid);
    }
    qb.push(")");
}

async fn query_admin_balances_paginated(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
    leave_year: i32,
    department_id: Option<&str>,
    unassigned: bool,
    search: Option<&str>,
    page: i64,
    limit: Option<i64>,
) -> Result<PaginatedLeaveBalancesResponse, AppError> {
    let (_, _, daily_work_minutes) = get_company_work_config(pool, tenant_id).await;

    let mut count_qb =
        sqlx::QueryBuilder::<sqlx::MySql>::new("SELECT COUNT(*) FROM `user` u");
    push_balance_user_filters(&mut count_qb, tenant_id, department_id, unassigned, search);
    let total: i64 = count_qb.build_query_scalar().fetch_one(pool).await?;

    let effective_limit = limit.unwrap_or_else(|| total.max(1));
    let total_pages = if total == 0 {
        1
    } else {
        ((total as f64) / (effective_limit as f64)).ceil() as i64
    };
    let current_page = page.clamp(1, total_pages);
    let offset = (current_page - 1) * effective_limit;

    let mut user_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT u.`id`, u.`name`, u.`email`, u.`department_id`, d.`name` AS `department_name`, u.`hire_date`
         FROM `user` u
         LEFT JOIN `department` d ON d.`id` = u.`department_id`",
    );
    push_balance_user_filters(&mut user_qb, tenant_id, department_id, unassigned, search);
    user_qb.push(" ORDER BY u.`name` ASC");
    if let Some(lim) = limit {
        user_qb.push(" LIMIT ");
        user_qb.push_bind(lim);
        user_qb.push(" OFFSET ");
        user_qb.push_bind(offset);
    }

    let user_rows = user_qb.build().fetch_all(pool).await?;
    if user_rows.is_empty() {
        return Ok(PaginatedLeaveBalancesResponse {
            items: Vec::new(),
            total,
            page: current_page,
            limit: effective_limit,
            total_pages,
        });
    }

    let user_ids: Vec<String> = user_rows
        .iter()
        .map(|r| r.try_get::<String, _>("id").unwrap_or_default())
        .collect();

    // 1) 연차 부여 일괄 집계
    let mut grant_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT `user_id`, CAST(COALESCE(SUM(`granted_minutes`), 0) AS SIGNED) AS `val`
         FROM `leave_annual_grants`
         WHERE `tenant_id` = ",
    );
    grant_qb.push_bind(tenant_id);
    grant_qb.push(" AND `leave_year` = ");
    grant_qb.push_bind(leave_year);
    grant_qb.push(" AND `user_id`");
    push_in_user_ids(&mut grant_qb, &user_ids);
    grant_qb.push(" GROUP BY `user_id`");
    let mut annual_granted_map: HashMap<String, i32> = HashMap::new();
    for r in grant_qb.build().fetch_all(pool).await? {
        annual_granted_map.insert(
            r.try_get("user_id").unwrap_or_default(),
            r.try_get::<i64, _>("val").unwrap_or(0) as i32,
        );
    }

    // 2) 연차 수동 조정 일괄 집계
    let mut adj_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT `user_id`, CAST(COALESCE(SUM(`delta_minutes`), 0) AS SIGNED) AS `val`
         FROM `leave_adjustments`
         WHERE `tenant_id` = ",
    );
    adj_qb.push_bind(tenant_id);
    adj_qb.push(" AND `leave_year` = ");
    adj_qb.push_bind(leave_year);
    adj_qb.push(" AND `user_id`");
    push_in_user_ids(&mut adj_qb, &user_ids);
    adj_qb.push(" GROUP BY `user_id`");
    let mut annual_adj_map: HashMap<String, i32> = HashMap::new();
    for r in adj_qb.build().fetch_all(pool).await? {
        annual_adj_map.insert(
            r.try_get("user_id").unwrap_or_default(),
            r.try_get::<i64, _>("val").unwrap_or(0) as i32,
        );
    }

    // 3) 사용 내역 조건부 일괄 집계 (연차 사용/예약, 대체휴가 사용, 유급/무급 사용)
    let mut usage_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT `user_id`,
                CAST(COALESCE(SUM(CASE WHEN `deduct_pool` = 'ANNUAL' AND `status` = 'CONFIRMED' THEN `minutes` ELSE 0 END), 0) AS SIGNED) AS `annual_used`,
                CAST(COALESCE(SUM(CASE WHEN `deduct_pool` = 'ANNUAL' AND `status` = 'RESERVED' THEN `minutes` ELSE 0 END), 0) AS SIGNED) AS `annual_reserved`,
                CAST(COALESCE(SUM(CASE WHEN `deduct_pool` = 'COMPENSATORY' AND `status` = 'CONFIRMED' THEN `minutes` ELSE 0 END), 0) AS SIGNED) AS `comp_used`,
                CAST(COALESCE(SUM(CASE WHEN `pay_type` = 'PAID' AND `status` = 'CONFIRMED' THEN `minutes` ELSE 0 END), 0) AS SIGNED) AS `paid_used`,
                CAST(COALESCE(SUM(CASE WHEN `pay_type` = 'UNPAID' AND `status` = 'CONFIRMED' THEN `minutes` ELSE 0 END), 0) AS SIGNED) AS `unpaid_used`
         FROM `leave_usages`
         WHERE `tenant_id` = ",
    );
    usage_qb.push_bind(tenant_id);
    usage_qb.push(" AND `leave_year` = ");
    usage_qb.push_bind(leave_year);
    usage_qb.push(" AND `status` IN ('CONFIRMED', 'RESERVED') AND `user_id`");
    push_in_user_ids(&mut usage_qb, &user_ids);
    usage_qb.push(" GROUP BY `user_id`");
    let mut usage_map: HashMap<String, (i32, i32, i32, i32, i32)> = HashMap::new();
    for r in usage_qb.build().fetch_all(pool).await? {
        usage_map.insert(
            r.try_get("user_id").unwrap_or_default(),
            (
                r.try_get::<i64, _>("annual_used").unwrap_or(0) as i32,
                r.try_get::<i64, _>("annual_reserved").unwrap_or(0) as i32,
                r.try_get::<i64, _>("comp_used").unwrap_or(0) as i32,
                r.try_get::<i64, _>("paid_used").unwrap_or(0) as i32,
                r.try_get::<i64, _>("unpaid_used").unwrap_or(0) as i32,
            ),
        );
    }

    // 4) 대체휴가 부여/잔여/예약/만료예정 일괄 집계
    let mut comp_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT `user_id`,
                CAST(COALESCE(SUM(`granted_minutes`), 0) AS SIGNED) AS `granted`,
                CAST(COALESCE(SUM(CASE WHEN `expires_at` IS NULL OR `expires_at` >= CURDATE() THEN `remaining_minutes` ELSE 0 END), 0) AS SIGNED) AS `remaining`,
                CAST(COALESCE(SUM(`reserved_minutes`), 0) AS SIGNED) AS `reserved`,
                CAST(COALESCE(SUM(CASE WHEN `expires_at` IS NOT NULL AND `expires_at` >= CURDATE() AND `expires_at` <= DATE_ADD(CURDATE(), INTERVAL 30 DAY) THEN `remaining_minutes` ELSE 0 END), 0) AS SIGNED) AS `expiring_soon`
         FROM `leave_comp_grants`
         WHERE `tenant_id` = ",
    );
    comp_qb.push_bind(tenant_id);
    comp_qb.push(" AND `user_id`");
    push_in_user_ids(&mut comp_qb, &user_ids);
    comp_qb.push(" GROUP BY `user_id`");
    let mut comp_map: HashMap<String, (i32, i32, i32, i32)> = HashMap::new();
    for r in comp_qb.build().fetch_all(pool).await? {
        comp_map.insert(
            r.try_get("user_id").unwrap_or_default(),
            (
                r.try_get::<i64, _>("granted").unwrap_or(0) as i32,
                r.try_get::<i64, _>("remaining").unwrap_or(0) as i32,
                r.try_get::<i64, _>("reserved").unwrap_or(0) as i32,
                r.try_get::<i64, _>("expiring_soon").unwrap_or(0) as i32,
            ),
        );
    }

    let items = user_rows
        .into_iter()
        .map(|ur| {
            let uid: String = ur.try_get("id").unwrap_or_default();
            let annual_granted = *annual_granted_map.get(&uid).unwrap_or(&0);
            let annual_adj = *annual_adj_map.get(&uid).unwrap_or(&0);
            let (annual_used, annual_reserved, comp_used, paid_used, unpaid_used) =
                *usage_map.get(&uid).unwrap_or(&(0, 0, 0, 0, 0));
            let (comp_granted, comp_remaining, comp_reserved, comp_expiring) =
                *comp_map.get(&uid).unwrap_or(&(0, 0, 0, 0));

            UserLeaveBalanceDto {
                user_id: uid,
                user_name: ur.try_get("name").unwrap_or_default(),
                email: ur.try_get("email").ok().flatten(),
                department_id: ur.try_get("department_id").ok().flatten(),
                department_name: ur.try_get("department_name").ok().flatten(),
                hire_date: ur
                    .try_get::<Option<chrono::NaiveDate>, _>("hire_date")
                    .ok()
                    .flatten()
                    .map(|d| d.format("%Y-%m-%d").to_string()),
                leave_year,
                daily_work_minutes,
                annual: AnnualBalanceSummaryDto {
                    granted_minutes: annual_granted,
                    adjusted_minutes: annual_adj,
                    used_minutes: annual_used,
                    reserved_minutes: annual_reserved,
                    remaining_minutes: annual_granted + annual_adj - annual_used - annual_reserved,
                },
                compensatory: CompBalanceSummaryDto {
                    granted_minutes: comp_granted,
                    used_minutes: comp_used,
                    reserved_minutes: comp_reserved,
                    expiring_soon_minutes: comp_expiring,
                    remaining_minutes: comp_remaining,
                },
                paid_used_minutes: paid_used,
                unpaid_used_minutes: unpaid_used,
            }
        })
        .collect();

    Ok(PaginatedLeaveBalancesResponse {
        items,
        total,
        page: current_page,
        limit: effective_limit,
        total_pages,
    })
}

#[utoipa::path(
    get,
    path = "/api/admin/leave/balances",
    tag = "Leave",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "전사/부서별 연차·대체휴가 현황 목록 (페이지네이션)", body = PaginatedLeaveBalancesResponse))
)]
pub async fn list_admin_leave_balances(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<PaginatedLeaveBalancesResponse>, AppError> {
    let year = q
        .get("year")
        .and_then(|v| v.parse::<i32>().ok())
        .unwrap_or_else(|| chrono::Datelike::year(&chrono::Local::now().date_naive()));
    let dept = q.get("departmentId").map(String::as_str);
    let unassigned = q.get("unassigned").map(|v| v == "true").unwrap_or(false);
    let search = q.get("search").map(String::as_str);
    let page = q.get("page").and_then(|v| v.parse::<i64>().ok()).unwrap_or(1).max(1);
    let limit = q
        .get("limit")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(10)
        .clamp(1, 200);

    let res = query_admin_balances_paginated(
        &state.db,
        &admin.tenant_id,
        year,
        dept,
        unassigned,
        search,
        page,
        Some(limit),
    )
    .await?;
    Ok(Json(res))
}

#[utoipa::path(
    get,
    path = "/api/admin/leave/balances/export",
    tag = "Leave",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연차·대체휴가 현황 CSV 다운로드"))
)]
pub async fn export_admin_leave_balances_csv(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<(axum::http::HeaderMap, String), AppError> {
    let year = q
        .get("year")
        .and_then(|v| v.parse::<i32>().ok())
        .unwrap_or_else(|| chrono::Datelike::year(&chrono::Local::now().date_naive()));
    let dept = q.get("departmentId").map(String::as_str);
    let unassigned = q.get("unassigned").map(|v| v == "true").unwrap_or(false);
    let search = q.get("search").map(String::as_str);

    let res = query_admin_balances_paginated(
        &state.db,
        &admin.tenant_id,
        year,
        dept,
        unassigned,
        search,
        1,
        None,
    )
    .await?;
    let items = res.items;
    let mut csv = String::from("\u{FEFF}이름,이메일,부서,입사일,연도,연차부여(일),연차조정(일),연차사용(일),연차예약(일),연차잔여(일),대체휴가부여(시간),대체휴가사용(시간),대체휴가잔여(시간),유급사용(일),무급사용(일)\n");
    for b in items {
        let d = b.daily_work_minutes.max(1) as f64;
        csv.push_str(&format!(
            "\"{}\",\"{}\",\"{}\",\"{}\",{},{:.2},{:.2},{:.2},{:.2},{:.2},{:.2},{:.2},{:.2},{:.2},{:.2}\n",
            b.user_name.replace('"', "\"\""),
            b.email.unwrap_or_default().replace('"', "\"\""),
            b.department_name.unwrap_or_default().replace('"', "\"\""),
            b.hire_date.unwrap_or_default(),
            b.leave_year,
            b.annual.granted_minutes as f64 / d,
            b.annual.adjusted_minutes as f64 / d,
            b.annual.used_minutes as f64 / d,
            b.annual.reserved_minutes as f64 / d,
            b.annual.remaining_minutes as f64 / d,
            b.compensatory.granted_minutes as f64 / 60.0,
            b.compensatory.used_minutes as f64 / 60.0,
            b.compensatory.remaining_minutes as f64 / 60.0,
            b.paid_used_minutes as f64 / d,
            b.unpaid_used_minutes as f64 / d,
        ));
    }

    let mut headers = axum::http::HeaderMap::new();
    headers.insert(
        axum::http::header::CONTENT_TYPE,
        "text/csv; charset=utf-8".parse().unwrap(),
    );
    headers.insert(
        axum::http::header::CONTENT_DISPOSITION,
        format!("attachment; filename=\"leave-balances-{year}.csv\"")
            .parse()
            .unwrap(),
    );
    Ok((headers, csv))
}

#[utoipa::path(
    post,
    path = "/api/admin/leave/annual-grants/preview",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = AnnualGrantBatchRequestDto,
    responses((status = 200, description = "연도별 연차 자동 산정 미리보기", body = Vec<AnnualGrantPreviewItemDto>))
)]
pub async fn preview_annual_grants(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<AnnualGrantBatchRequestDto>,
) -> Result<Json<Vec<AnnualGrantPreviewItemDto>>, AppError> {
    let (mmdd, _, daily_minutes) = get_company_work_config(&state.db, &admin.tenant_id).await;
    let policy = fetch_leave_policy(&state.db, &admin.tenant_id).await?;
    let (period_start, period_end) =
        crate::services::leave_calc::compute_fiscal_period(dto.leave_year, &mmdd);

    let rows = sqlx::query(
        "SELECT u.`id`, u.`name`, d.`name` AS `department_name`, u.`hire_date`,
                EXISTS(SELECT 1 FROM `leave_annual_grants` g WHERE g.`tenant_id` = u.`tenant_id` AND g.`user_id` = u.`id` AND g.`leave_year` = ?) AS `already_exists`
         FROM `user` u
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         WHERE u.`tenant_id` = ? AND u.`is_active` = TRUE AND u.`role` <> 'PLATFORM_ADMIN'
         ORDER BY u.`name` ASC",
    )
    .bind(dto.leave_year)
    .bind(&admin.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let mut out = Vec::new();
    for r in rows {
        let uid: String = r.try_get("id").unwrap_or_default();
        if let Some(ref filter_ids) = dto.user_ids {
            if !filter_ids.is_empty() && !filter_ids.contains(&uid) {
                continue;
            }
        }
        let hire_date = r.try_get::<Option<chrono::NaiveDate>, _>("hire_date").ok().flatten();
        let (base_minutes, monthly_minutes) = crate::services::leave_calc::compute_annual_grant_minutes(
            hire_date,
            period_start,
            period_end,
            daily_minutes,
            policy.prorate_under_one_year,
        );
        let carry_over_minutes = crate::services::leave_batch::compute_user_carry_over_minutes(
            &state.db,
            &admin.tenant_id,
            &uid,
            dto.leave_year,
            policy.carry_over_enabled,
            policy.carry_over_max_minutes,
        )
        .await?;
        out.push(AnnualGrantPreviewItemDto {
            user_id: uid,
            user_name: r.try_get("name").unwrap_or_default(),
            department_name: r.try_get("department_name").ok().flatten(),
            hire_date: hire_date.map(|d| d.format("%Y-%m-%d").to_string()),
            base_minutes,
            monthly_minutes,
            carry_over_minutes,
            total_minutes: base_minutes + monthly_minutes + carry_over_minutes,
            already_exists: r.try_get::<i64, _>("already_exists").unwrap_or(0) > 0,
        });
    }

    Ok(Json(out))
}

#[utoipa::path(
    post,
    path = "/api/admin/leave/annual-grants/generate",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = AnnualGrantBatchRequestDto,
    responses((status = 200, description = "연도별 연차 일괄 생성/부여"))
)]
pub async fn generate_annual_grants(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<AnnualGrantBatchRequestDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let (mmdd, _, daily_minutes) = get_company_work_config(&state.db, &admin.tenant_id).await;
    let policy = fetch_leave_policy(&state.db, &admin.tenant_id).await?;
    let (period_start, period_end) =
        crate::services::leave_calc::compute_fiscal_period(dto.leave_year, &mmdd);
    let overwrite = dto.overwrite.unwrap_or(false);

    let rows = sqlx::query(
        "SELECT u.`id`, u.`hire_date` FROM `user` u
         WHERE u.`tenant_id` = ? AND u.`is_active` = TRUE AND u.`role` <> 'PLATFORM_ADMIN'",
    )
    .bind(&admin.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let mut created_or_updated = 0i32;
    for r in rows {
        let uid: String = r.try_get("id").unwrap_or_default();
        if let Some(ref filter_ids) = dto.user_ids {
            if !filter_ids.is_empty() && !filter_ids.contains(&uid) {
                continue;
            }
        }
        let hire_date = r.try_get::<Option<chrono::NaiveDate>, _>("hire_date").ok().flatten();
        let (base_minutes, monthly_minutes) = crate::services::leave_calc::compute_annual_grant_minutes(
            hire_date,
            period_start,
            period_end,
            daily_minutes,
            policy.prorate_under_one_year,
        );
        let carry_over_minutes = crate::services::leave_batch::compute_user_carry_over_minutes(
            &state.db,
            &admin.tenant_id,
            &uid,
            dto.leave_year,
            policy.carry_over_enabled,
            policy.carry_over_max_minutes,
        )
        .await?;
        let granted_minutes = base_minutes + monthly_minutes + carry_over_minutes;
        let id = uuid::Uuid::new_v4().to_string();

        if overwrite {
            sqlx::query(
                "INSERT INTO `leave_annual_grants`
                 (`id`, `tenant_id`, `user_id`, `leave_year`, `period_start`, `period_end`,
                  `base_minutes`, `monthly_minutes`, `carry_over_minutes`, `granted_minutes`, `generation_mode`, `created_by`)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AUTO_FISCAL', ?)
                 ON DUPLICATE KEY UPDATE
                   `period_start` = VALUES(`period_start`),
                   `period_end` = VALUES(`period_end`),
                   `base_minutes` = VALUES(`base_minutes`),
                   `monthly_minutes` = VALUES(`monthly_minutes`),
                   `carry_over_minutes` = VALUES(`carry_over_minutes`),
                   `granted_minutes` = VALUES(`granted_minutes`)",
            )
            .bind(&id)
            .bind(&admin.tenant_id)
            .bind(&uid)
            .bind(dto.leave_year)
            .bind(period_start)
            .bind(period_end)
            .bind(base_minutes)
            .bind(monthly_minutes)
            .bind(carry_over_minutes)
            .bind(granted_minutes)
            .bind(&admin.id)
            .execute(&state.db)
            .await?;
            let _ = crate::services::leave_batch::insert_annual_grant_log(
                &state.db,
                &admin.tenant_id,
                Some(&id),
                &uid,
                dto.leave_year,
                "MANUAL_GENERATE",
                "OVERWRITTEN",
                period_start,
                period_end,
                base_minutes,
                monthly_minutes,
                carry_over_minutes,
                granted_minutes,
                Some(&admin.id),
            )
            .await;
            created_or_updated += 1;
        } else {
            let res = sqlx::query(
                "INSERT IGNORE INTO `leave_annual_grants`
                 (`id`, `tenant_id`, `user_id`, `leave_year`, `period_start`, `period_end`,
                  `base_minutes`, `monthly_minutes`, `carry_over_minutes`, `granted_minutes`, `generation_mode`, `created_by`)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AUTO_FISCAL', ?)",
            )
            .bind(&id)
            .bind(&admin.tenant_id)
            .bind(&uid)
            .bind(dto.leave_year)
            .bind(period_start)
            .bind(period_end)
            .bind(base_minutes)
            .bind(monthly_minutes)
            .bind(carry_over_minutes)
            .bind(granted_minutes)
            .bind(&admin.id)
            .execute(&state.db)
            .await?;
            if res.rows_affected() > 0 {
                let _ = crate::services::leave_batch::insert_annual_grant_log(
                    &state.db,
                    &admin.tenant_id,
                    Some(&id),
                    &uid,
                    dto.leave_year,
                    "MANUAL_GENERATE",
                    "CREATED",
                    period_start,
                    period_end,
                    base_minutes,
                    monthly_minutes,
                    carry_over_minutes,
                    granted_minutes,
                    Some(&admin.id),
                )
                .await;
                created_or_updated += 1;
            }
        }
    }

    Ok(Json(serde_json::json!({
        "leaveYear": dto.leave_year,
        "processedCount": created_or_updated,
        "periodStart": period_start.format("%Y-%m-%d").to_string(),
        "periodEnd": period_end.format("%Y-%m-%d").to_string(),
    })))
}

#[utoipa::path(
    post,
    path = "/api/admin/leave/adjustments",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = CreateLeaveAdjustmentDto,
    responses((status = 201, description = "연차 수동 가감 조정", body = LeaveAdjustmentDto))
)]
pub async fn create_leave_adjustment(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateLeaveAdjustmentDto>,
) -> Result<(StatusCode, Json<LeaveAdjustmentDto>), AppError> {
    if dto.delta_minutes == 0 {
        return Err(AppError::BadRequest(
            "조정 분(deltaMinutes)은 0이 될 수 없습니다.".to_string(),
        ));
    }
    let reason = dto.reason.trim().to_string();
    if reason.is_empty() {
        return Err(AppError::BadRequest("조정 사유는 필수입니다.".to_string()));
    }

    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `leave_adjustments`
         (`id`, `tenant_id`, `user_id`, `leave_year`, `delta_minutes`, `reason`, `actor_user_id`)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .bind(&dto.user_id)
    .bind(dto.leave_year)
    .bind(dto.delta_minutes)
    .bind(&reason)
    .bind(&admin.id)
    .execute(&state.db)
    .await?;

    let row = sqlx::query(
        "SELECT a.`id`, a.`user_id`, u.`name` AS `user_name`, a.`leave_year`, a.`delta_minutes`,
                a.`reason`, a.`actor_user_id`, DATE_FORMAT(a.`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`
         FROM `leave_adjustments` a
         LEFT JOIN `user` u ON u.`id` = a.`user_id`
         WHERE a.`id` = ? LIMIT 1",
    )
    .bind(&id)
    .fetch_one(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(LeaveAdjustmentDto {
            id: row.try_get("id").unwrap_or_default(),
            user_id: row.try_get("user_id").unwrap_or_default(),
            user_name: row.try_get("user_name").ok().flatten(),
            leave_year: row.try_get("leave_year").unwrap_or(dto.leave_year),
            delta_minutes: row.try_get("delta_minutes").unwrap_or(dto.delta_minutes),
            reason: row.try_get("reason").unwrap_or_default(),
            actor_user_id: row.try_get("actor_user_id").unwrap_or_default(),
            created_at: row.try_get("created_at_iso").unwrap_or_default(),
        }),
    ))
}

#[utoipa::path(
    get,
    path = "/api/admin/leave/adjustments",
    tag = "Leave",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연차 수동 조정 이력 조회", body = Vec<LeaveAdjustmentDto>))
)]
pub async fn list_leave_adjustments(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<Vec<LeaveAdjustmentDto>>, AppError> {
    let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT a.`id`, a.`user_id`, u.`name` AS `user_name`, a.`leave_year`, a.`delta_minutes`,
                a.`reason`, a.`actor_user_id`, DATE_FORMAT(a.`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`
         FROM `leave_adjustments` a
         LEFT JOIN `user` u ON u.`id` = a.`user_id`
         WHERE a.`tenant_id` = ",
    );
    qb.push_bind(&admin.tenant_id);
    if let Some(uid) = q.get("userId").filter(|s| !s.trim().is_empty()) {
        qb.push(" AND a.`user_id` = ");
        qb.push_bind(uid.trim());
    }
    if let Some(yr) = q.get("year").and_then(|v| v.parse::<i32>().ok()) {
        qb.push(" AND a.`leave_year` = ");
        qb.push_bind(yr);
    }
    qb.push(" ORDER BY a.`created_at` DESC LIMIT 200");

    let rows = qb.build().fetch_all(&state.db).await?;
    let items = rows
        .into_iter()
        .map(|r| LeaveAdjustmentDto {
            id: r.try_get("id").unwrap_or_default(),
            user_id: r.try_get("user_id").unwrap_or_default(),
            user_name: r.try_get("user_name").ok().flatten(),
            leave_year: r.try_get("leave_year").unwrap_or(0),
            delta_minutes: r.try_get("delta_minutes").unwrap_or(0),
            reason: r.try_get("reason").unwrap_or_default(),
            actor_user_id: r.try_get("actor_user_id").unwrap_or_default(),
            created_at: r.try_get("created_at_iso").unwrap_or_default(),
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/admin/leave/comp-grants",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = CreateLeaveCompGrantDto,
    responses((status = 201, description = "대체휴가(보상휴가) 부여", body = LeaveCompGrantDto))
)]
pub async fn create_comp_grant(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateLeaveCompGrantDto>,
) -> Result<(StatusCode, Json<LeaveCompGrantDto>), AppError> {
    let work_type = match dto.work_type.trim() {
        "OVERTIME" => "OVERTIME",
        "HOLIDAY_WORK" => "HOLIDAY_WORK",
        "NIGHT_WORK" => "NIGHT_WORK",
        "OTHER" => "OTHER",
        _ => {
            return Err(AppError::BadRequest(
                "workType은 OVERTIME, HOLIDAY_WORK, NIGHT_WORK, OTHER 중 하나여야 합니다."
                    .to_string(),
            ));
        }
    };
    let work_date = chrono::NaiveDate::parse_from_str(dto.work_date.trim(), "%Y-%m-%d")
        .map_err(|_| AppError::BadRequest("workDate는 YYYY-MM-DD 형식이어야 합니다.".to_string()))?;

    if dto.worked_minutes <= 0 || dto.granted_minutes <= 0 {
        return Err(AppError::BadRequest(
            "근무 시간과 부여 시간은 0보다 커야 합니다.".to_string(),
        ));
    }
    let reason = dto.reason.trim().to_string();
    if reason.is_empty() {
        return Err(AppError::BadRequest("부여 사유는 필수입니다.".to_string()));
    }

    let expires_at: Option<chrono::NaiveDate> = if dto.no_expiry.unwrap_or(false) {
        None
    } else if let Some(ref raw_exp) = dto.expires_at.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(
            chrono::NaiveDate::parse_from_str(raw_exp, "%Y-%m-%d")
                .map_err(|_| AppError::BadRequest("expiresAt은 YYYY-MM-DD 형식이어야 합니다.".to_string()))?,
        )
    } else {
        let policy = fetch_leave_policy(&state.db, &admin.tenant_id).await?;
        policy
            .comp_default_expiry_months
            .and_then(|m| work_date.checked_add_months(chrono::Months::new(m as u32)))
    };

    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `leave_comp_grants`
         (`id`, `tenant_id`, `user_id`, `work_type`, `work_date`, `worked_minutes`, `multiplier`,
          `granted_minutes`, `remaining_minutes`, `reserved_minutes`, `expires_at`, `reason`, `created_by`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .bind(&dto.user_id)
    .bind(work_type)
    .bind(work_date)
    .bind(dto.worked_minutes)
    .bind(dto.multiplier)
    .bind(dto.granted_minutes)
    .bind(dto.granted_minutes)
    .bind(expires_at)
    .bind(&reason)
    .bind(&admin.id)
    .execute(&state.db)
    .await?;

    let row = sqlx::query(
        "SELECT g.`id`, g.`user_id`, u.`name` AS `user_name`, g.`work_type`, g.`work_date`,
                g.`worked_minutes`, CAST(g.`multiplier` AS DOUBLE) AS `multiplier_f64`,
                g.`granted_minutes`, g.`remaining_minutes`, g.`reserved_minutes`, g.`expires_at`,
                g.`reason`, g.`created_by`, DATE_FORMAT(g.`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`
         FROM `leave_comp_grants` g
         LEFT JOIN `user` u ON u.`id` = g.`user_id`
         WHERE g.`id` = ? LIMIT 1",
    )
    .bind(&id)
    .fetch_one(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(LeaveCompGrantDto {
            id: row.try_get("id").unwrap_or_default(),
            user_id: row.try_get("user_id").unwrap_or_default(),
            user_name: row.try_get("user_name").ok().flatten(),
            work_type: row.try_get("work_type").unwrap_or_default(),
            work_date: row
                .try_get::<chrono::NaiveDate, _>("work_date")
                .map(|d| d.format("%Y-%m-%d").to_string())
                .unwrap_or_default(),
            worked_minutes: row.try_get("worked_minutes").unwrap_or(0),
            multiplier: row.try_get("multiplier_f64").unwrap_or(1.5),
            granted_minutes: row.try_get("granted_minutes").unwrap_or(0),
            remaining_minutes: row.try_get("remaining_minutes").unwrap_or(0),
            reserved_minutes: row.try_get("reserved_minutes").unwrap_or(0),
            expires_at: row
                .try_get::<Option<chrono::NaiveDate>, _>("expires_at")
                .ok()
                .flatten()
                .map(|d| d.format("%Y-%m-%d").to_string()),
            reason: row.try_get("reason").unwrap_or_default(),
            created_by: row.try_get("created_by").unwrap_or_default(),
            created_at: row.try_get("created_at_iso").unwrap_or_default(),
        }),
    ))
}

#[utoipa::path(
    get,
    path = "/api/admin/leave/comp-grants",
    tag = "Leave",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "대체휴가 부여 이력 조회", body = Vec<LeaveCompGrantDto>))
)]
pub async fn list_comp_grants(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<Vec<LeaveCompGrantDto>>, AppError> {
    let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT g.`id`, g.`user_id`, u.`name` AS `user_name`, g.`work_type`, g.`work_date`,
                g.`worked_minutes`, CAST(g.`multiplier` AS DOUBLE) AS `multiplier_f64`,
                g.`granted_minutes`, g.`remaining_minutes`, g.`reserved_minutes`, g.`expires_at`,
                g.`reason`, g.`created_by`, DATE_FORMAT(g.`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`
         FROM `leave_comp_grants` g
         LEFT JOIN `user` u ON u.`id` = g.`user_id`
         WHERE g.`tenant_id` = ",
    );
    qb.push_bind(&admin.tenant_id);
    if let Some(uid) = q.get("userId").filter(|s| !s.trim().is_empty()) {
        qb.push(" AND g.`user_id` = ");
        qb.push_bind(uid.trim());
    }
    qb.push(" ORDER BY g.`created_at` DESC LIMIT 200");

    let rows = qb.build().fetch_all(&state.db).await?;
    let items = rows
        .into_iter()
        .map(|row| LeaveCompGrantDto {
            id: row.try_get("id").unwrap_or_default(),
            user_id: row.try_get("user_id").unwrap_or_default(),
            user_name: row.try_get("user_name").ok().flatten(),
            work_type: row.try_get("work_type").unwrap_or_default(),
            work_date: row
                .try_get::<chrono::NaiveDate, _>("work_date")
                .map(|d| d.format("%Y-%m-%d").to_string())
                .unwrap_or_default(),
            worked_minutes: row.try_get("worked_minutes").unwrap_or(0),
            multiplier: row.try_get("multiplier_f64").unwrap_or(1.5),
            granted_minutes: row.try_get("granted_minutes").unwrap_or(0),
            remaining_minutes: row.try_get("remaining_minutes").unwrap_or(0),
            reserved_minutes: row.try_get("reserved_minutes").unwrap_or(0),
            expires_at: row
                .try_get::<Option<chrono::NaiveDate>, _>("expires_at")
                .ok()
                .flatten()
                .map(|d| d.format("%Y-%m-%d").to_string()),
            reason: row.try_get("reason").unwrap_or_default(),
            created_by: row.try_get("created_by").unwrap_or_default(),
            created_at: row.try_get("created_at_iso").unwrap_or_default(),
        })
        .collect();
    Ok(Json(items))
}

// ============================================================
// Integration & Usage APIs (Balance, Preview, Reserve/Confirm/Cancel)
// ============================================================

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LeaveUsagePreviewRequestDto {
    pub user_id: String,
    pub leave_type_id: String,
    pub start_date: String,
    pub end_date: String,
    pub override_minutes: Option<i32>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LeaveUsagePreviewResponseDto {
    pub leave_type_id: String,
    pub pay_type: String,
    pub deduct_pool: String,
    pub calculated_minutes: i32,
    pub work_days_count: i32,
    pub excluded_holiday_dates: Vec<String>,
    pub has_overlap: bool,
    pub overlapping_usage_ids: Vec<String>,
    pub sufficient_balance: bool,
    pub available_minutes: i32,
    pub shortfall_minutes: i32,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateLeaveUsageDto {
    pub user_id: String,
    pub leave_type_id: String,
    pub start_date: String,
    pub end_date: String,
    pub override_minutes: Option<i32>,
    pub status: Option<String>,
    pub source_type: Option<String>,
    pub external_ref_id: Option<String>,
    pub reason: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CancelLeaveUsageDto {
    pub reason: Option<String>,
    pub source_type: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LeaveUsageDto {
    pub id: String,
    pub user_id: String,
    pub user_name: Option<String>,
    pub department_name: Option<String>,
    pub leave_type_id: String,
    pub leave_type_name: Option<String>,
    pub leave_year: i32,
    pub pay_type: String,
    pub deduct_pool: String,
    pub start_date: String,
    pub end_date: String,
    pub minutes: i32,
    pub status: String,
    pub source_type: String,
    pub external_ref_id: Option<String>,
    pub reason: Option<String>,
    pub created_by: String,
    pub confirmed_at: Option<String>,
    pub cancelled_by: Option<String>,
    pub cancelled_at: Option<String>,
    pub cancel_reason: Option<String>,
    pub created_at: String,
}

fn row_to_leave_usage(r: &sqlx::mysql::MySqlRow) -> LeaveUsageDto {
    LeaveUsageDto {
        id: r.try_get("id").unwrap_or_default(),
        user_id: r.try_get("user_id").unwrap_or_default(),
        user_name: r.try_get("user_name").ok().flatten(),
        department_name: r.try_get("department_name").ok().flatten(),
        leave_type_id: r.try_get("leave_type_id").unwrap_or_default(),
        leave_type_name: r.try_get("leave_type_name").ok().flatten(),
        leave_year: r.try_get("leave_year").unwrap_or(0),
        pay_type: r.try_get("pay_type").unwrap_or_default(),
        deduct_pool: r.try_get("deduct_pool").unwrap_or_default(),
        start_date: r
            .try_get::<chrono::NaiveDate, _>("start_date")
            .map(|d| d.format("%Y-%m-%d").to_string())
            .unwrap_or_default(),
        end_date: r
            .try_get::<chrono::NaiveDate, _>("end_date")
            .map(|d| d.format("%Y-%m-%d").to_string())
            .unwrap_or_default(),
        minutes: r.try_get("minutes").unwrap_or(0),
        status: r.try_get("status").unwrap_or_default(),
        source_type: r.try_get("source_type").unwrap_or_default(),
        external_ref_id: r.try_get("external_ref_id").ok().flatten(),
        reason: r.try_get("reason").ok().flatten(),
        created_by: r.try_get("created_by").unwrap_or_default(),
        confirmed_at: r.try_get("confirmed_at_iso").ok().flatten(),
        cancelled_by: r.try_get("cancelled_by").ok().flatten(),
        cancelled_at: r.try_get("cancelled_at_iso").ok().flatten(),
        cancel_reason: r.try_get("cancel_reason").ok().flatten(),
        created_at: r.try_get("created_at_iso").unwrap_or_default(),
    }
}

async fn fetch_leave_usage_by_id(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
    usage_id: &str,
) -> Result<Option<LeaveUsageDto>, AppError> {
    let row = sqlx::query(
        "SELECT lu.`id`, lu.`user_id`, u.`name` AS `user_name`, d.`name` AS `department_name`,
                lu.`leave_type_id`, lt.`name` AS `leave_type_name`, lu.`leave_year`,
                lu.`pay_type`, lu.`deduct_pool`, lu.`start_date`, lu.`end_date`, lu.`minutes`,
                lu.`status`, lu.`source_type`, lu.`external_ref_id`, lu.`reason`, lu.`created_by`,
                DATE_FORMAT(lu.`confirmed_at`, '%Y-%m-%dT%H:%i:%sZ') AS `confirmed_at_iso`,
                lu.`cancelled_by`,
                DATE_FORMAT(lu.`cancelled_at`, '%Y-%m-%dT%H:%i:%sZ') AS `cancelled_at_iso`,
                lu.`cancel_reason`,
                DATE_FORMAT(lu.`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`
         FROM `leave_usages` lu
         LEFT JOIN `user` u ON u.`id` = lu.`user_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         LEFT JOIN `leave_types` lt ON lt.`id` = lu.`leave_type_id`
         WHERE lu.`id` = ? AND lu.`tenant_id` = ?
         LIMIT 1",
    )
    .bind(usage_id)
    .bind(tenant_id)
    .fetch_optional(pool)
    .await?;

    Ok(row.as_ref().map(row_to_leave_usage))
}

async fn compute_preview_internal(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
    dto: &LeaveUsagePreviewRequestDto,
) -> Result<LeaveUsagePreviewResponseDto, AppError> {
    let start_date = chrono::NaiveDate::parse_from_str(dto.start_date.trim(), "%Y-%m-%d")
        .map_err(|_| AppError::BadRequest("startDate는 YYYY-MM-DD 형식이어야 합니다.".to_string()))?;
    let end_date = chrono::NaiveDate::parse_from_str(dto.end_date.trim(), "%Y-%m-%d")
        .map_err(|_| AppError::BadRequest("endDate는 YYYY-MM-DD 형식이어야 합니다.".to_string()))?;
    if end_date < start_date {
        return Err(AppError::BadRequest(
            "종료일은 시작일보다 빠를 수 없습니다.".to_string(),
        ));
    }

    let lt_row = sqlx::query(
        "SELECT `id`, `pay_type`, `deduct_pool`, `unit_type`, `default_minutes`, `exclude_holidays`, `is_active`
         FROM `leave_types` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&dto.leave_type_id)
    .bind(tenant_id)
    .fetch_optional(pool)
    .await?;

    let Some(lt) = lt_row else {
        return Err(AppError::NotFound("휴가 유형을 찾을 수 없습니다.".to_string()));
    };
    if !lt.try_get::<bool, _>("is_active").unwrap_or(true) {
        return Err(AppError::BadRequest("비활성화된 휴가 유형입니다.".to_string()));
    }

    let pay_type: String = lt.try_get("pay_type").unwrap_or_default();
    let deduct_pool: String = lt.try_get("deduct_pool").unwrap_or_default();
    let unit_type: String = lt.try_get("unit_type").unwrap_or_default();
    let default_minutes: i32 = lt.try_get("default_minutes").unwrap_or(480);
    let exclude_holidays: bool = lt.try_get("exclude_holidays").unwrap_or(true);

    let (_, work_days, daily_work_minutes) = get_company_work_config(pool, tenant_id).await;

    let holiday_rows: Vec<String> = if exclude_holidays {
        sqlx::query_scalar(
            "SELECT DATE_FORMAT(`holiday_date`, '%Y-%m-%d') FROM `system_holiday`
             WHERE `tenant_id` = ? AND `is_active` = TRUE AND `holiday_date` BETWEEN ? AND ?",
        )
        .bind(tenant_id)
        .bind(start_date)
        .bind(end_date)
        .fetch_all(pool)
        .await
        .unwrap_or_default()
    } else {
        Vec::new()
    };
    let holiday_set: std::collections::HashSet<String> = holiday_rows.into_iter().collect();

    let dur = crate::services::leave_calc::calculate_leave_duration(
        start_date,
        end_date,
        &work_days,
        daily_work_minutes,
        &unit_type,
        default_minutes,
        exclude_holidays,
        &holiday_set,
        dto.override_minutes,
    );

    let overlap_ids: Vec<String> = sqlx::query_scalar(
        "SELECT `id` FROM `leave_usages`
         WHERE `tenant_id` = ? AND `user_id` = ? AND `status` IN ('RESERVED', 'CONFIRMED')
           AND `start_date` <= ? AND `end_date` >= ?",
    )
    .bind(tenant_id)
    .bind(&dto.user_id)
    .bind(end_date)
    .bind(start_date)
    .fetch_all(pool)
    .await?;

    let leave_year = chrono::Datelike::year(&start_date);
    let bal = compute_user_balance(pool, tenant_id, &dto.user_id, leave_year, daily_work_minutes)
        .await?
        .ok_or_else(|| AppError::NotFound("대상 사용자를 찾을 수 없습니다.".to_string()))?;

    let available_minutes = match deduct_pool.as_str() {
        "ANNUAL" => bal.annual.remaining_minutes,
        "COMPENSATORY" => bal.compensatory.remaining_minutes,
        _ => i32::MAX,
    };

    let sufficient_balance = if deduct_pool == "NONE" {
        true
    } else {
        available_minutes >= dur.calculated_minutes
    };
    let shortfall_minutes = if sufficient_balance {
        0
    } else {
        (dur.calculated_minutes - available_minutes).max(0)
    };

    Ok(LeaveUsagePreviewResponseDto {
        leave_type_id: dto.leave_type_id.clone(),
        pay_type,
        deduct_pool: deduct_pool.clone(),
        calculated_minutes: dur.calculated_minutes,
        work_days_count: dur.work_days_count,
        excluded_holiday_dates: dur.excluded_holiday_dates,
        has_overlap: !overlap_ids.is_empty(),
        overlapping_usage_ids: overlap_ids,
        sufficient_balance,
        available_minutes: if deduct_pool == "NONE" { 0 } else { available_minutes },
        shortfall_minutes,
    })
}

#[utoipa::path(
    get,
    path = "/api/leave/users/{userId}/balance",
    tag = "Leave",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사용자별 연차·대체휴가 잔여 현황 조회", body = UserLeaveBalanceDto))
)]
pub async fn get_user_leave_balance(
    user: AuthUser,
    State(state): State<AppState>,
    Path(user_id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<UserLeaveBalanceDto>, AppError> {
    if user.id != user_id && user.role != "SYSTEM_ADMIN" && user.role != "TENANT_ADMIN" {
        return Err(AppError::Forbidden(
            "본인 또는 관리자만 연차 잔여 현황을 조회할 수 있습니다.".to_string(),
        ));
    }
    let year = q
        .get("year")
        .and_then(|v| v.parse::<i32>().ok())
        .unwrap_or_else(|| chrono::Datelike::year(&chrono::Local::now().date_naive()));
    let (_, _, daily_minutes) = get_company_work_config(&state.db, &user.tenant_id).await;

    let bal = compute_user_balance(&state.db, &user.tenant_id, &user_id, year, daily_minutes)
        .await?
        .ok_or_else(|| AppError::NotFound("사용자를 찾을 수 없습니다.".to_string()))?;

    Ok(Json(bal))
}

#[utoipa::path(
    get,
    path = "/api/leave/usages",
    tag = "Leave",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연차·대체휴가 사용 내역 목록 조회", body = Vec<LeaveUsageDto>))
)]
pub async fn list_leave_usages(
    user: AuthUser,
    State(state): State<AppState>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<Vec<LeaveUsageDto>>, AppError> {
    let is_admin = user.role == "SYSTEM_ADMIN" || user.role == "TENANT_ADMIN";
    let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT lu.`id`, lu.`user_id`, u.`name` AS `user_name`, d.`name` AS `department_name`,
                lu.`leave_type_id`, lt.`name` AS `leave_type_name`, lu.`leave_year`,
                lu.`pay_type`, lu.`deduct_pool`, lu.`start_date`, lu.`end_date`, lu.`minutes`,
                lu.`status`, lu.`source_type`, lu.`external_ref_id`, lu.`reason`, lu.`created_by`,
                DATE_FORMAT(lu.`confirmed_at`, '%Y-%m-%dT%H:%i:%sZ') AS `confirmed_at_iso`,
                lu.`cancelled_by`,
                DATE_FORMAT(lu.`cancelled_at`, '%Y-%m-%dT%H:%i:%sZ') AS `cancelled_at_iso`,
                lu.`cancel_reason`,
                DATE_FORMAT(lu.`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`
         FROM `leave_usages` lu
         LEFT JOIN `user` u ON u.`id` = lu.`user_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         LEFT JOIN `leave_types` lt ON lt.`id` = lu.`leave_type_id`
         WHERE lu.`tenant_id` = ",
    );
    qb.push_bind(&user.tenant_id);

    if !is_admin {
        qb.push(" AND lu.`user_id` = ");
        qb.push_bind(&user.id);
    } else if let Some(uid) = q.get("userId").filter(|s| !s.trim().is_empty()) {
        qb.push(" AND lu.`user_id` = ");
        qb.push_bind(uid.trim());
    }

    if let Some(dept) = q.get("departmentId").filter(|s| !s.trim().is_empty()) {
        qb.push(" AND u.`department_id` = ");
        qb.push_bind(dept.trim());
    }
    if let Some(yr) = q.get("year").and_then(|v| v.parse::<i32>().ok()) {
        qb.push(" AND lu.`leave_year` = ");
        qb.push_bind(yr);
    }
    if let Some(st) = q.get("status").filter(|s| !s.trim().is_empty()) {
        qb.push(" AND lu.`status` = ");
        qb.push_bind(st.trim());
    }
    if let Some(pt) = q.get("payType").filter(|s| !s.trim().is_empty()) {
        qb.push(" AND lu.`pay_type` = ");
        qb.push_bind(pt.trim());
    }
    if let Some(dp) = q.get("deductPool").filter(|s| !s.trim().is_empty()) {
        qb.push(" AND lu.`deduct_pool` = ");
        qb.push_bind(dp.trim());
    }
    if let Some(src) = q.get("sourceType").filter(|s| !s.trim().is_empty()) {
        qb.push(" AND lu.`source_type` = ");
        qb.push_bind(src.trim());
    }
    if let Some(ext) = q.get("externalRefId").filter(|s| !s.trim().is_empty()) {
        qb.push(" AND lu.`external_ref_id` = ");
        qb.push_bind(ext.trim());
    }
    qb.push(" ORDER BY lu.`start_date` DESC, lu.`created_at` DESC LIMIT 500");

    let rows = qb.build().fetch_all(&state.db).await?;
    Ok(Json(rows.iter().map(row_to_leave_usage).collect()))
}

#[utoipa::path(
    post,
    path = "/api/leave/usages/preview",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = LeaveUsagePreviewRequestDto,
    responses((status = 200, description = "휴가 사용 실차감 및 잔여/중복 사전 검증", body = LeaveUsagePreviewResponseDto))
)]
pub async fn preview_leave_usage(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<LeaveUsagePreviewRequestDto>,
) -> Result<Json<LeaveUsagePreviewResponseDto>, AppError> {
    let res = compute_preview_internal(&state.db, &user.tenant_id, &dto).await?;
    Ok(Json(res))
}

#[utoipa::path(
    post,
    path = "/api/leave/usages",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = CreateLeaveUsageDto,
    responses((status = 201, description = "연차·대체휴가 사용 등록 (또는 결재 가차감 RESERVED)", body = LeaveUsageDto))
)]
pub async fn create_leave_usage(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateLeaveUsageDto>,
) -> Result<(StatusCode, Json<LeaveUsageDto>), AppError> {
    let is_admin = user.role == "SYSTEM_ADMIN" || user.role == "TENANT_ADMIN";
    if !is_admin && user.id != dto.user_id {
        return Err(AppError::Forbidden(
            "타인의 휴가를 등록할 권한이 없습니다.".to_string(),
        ));
    }
    create_leave_usage_internal(&state.db, &user.tenant_id, &user.id, &dto).await
}

async fn create_leave_usage_internal(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
    actor_user_id: &str,
    dto: &CreateLeaveUsageDto,
) -> Result<(StatusCode, Json<LeaveUsageDto>), AppError> {

    let source_type = match dto.source_type.as_deref().unwrap_or("ADMIN_MANUAL").trim() {
        "ADMIN_MANUAL" => "ADMIN_MANUAL",
        "APPROVAL" => "APPROVAL",
        "EXTERNAL" => "EXTERNAL",
        _ => {
            return Err(AppError::BadRequest(
                "sourceType은 ADMIN_MANUAL, APPROVAL, EXTERNAL 중 하나여야 합니다.".to_string(),
            ));
        }
    };
    let status = match dto.status.as_deref().unwrap_or("CONFIRMED").trim() {
        "RESERVED" => "RESERVED",
        "CONFIRMED" => "CONFIRMED",
        _ => {
            return Err(AppError::BadRequest(
                "status는 RESERVED 또는 CONFIRMED여야 합니다.".to_string(),
            ));
        }
    };
    let external_ref_id = dto
        .external_ref_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    // 멱등성 체크: 동일 source_type + external_ref_id가 이미 존재하면 기존 레코드 반환
    if let Some(ref ext_id) = external_ref_id {
        let existing_id: Option<String> = sqlx::query_scalar(
            "SELECT `id` FROM `leave_usages`
             WHERE `tenant_id` = ? AND `source_type` = ? AND `external_ref_id` = ? LIMIT 1",
        )
        .bind(tenant_id)
        .bind(source_type)
        .bind(ext_id)
        .fetch_optional(pool)
        .await?;

        if let Some(eid) = existing_id {
            if let Some(existing) = fetch_leave_usage_by_id(pool, tenant_id, &eid).await? {
                return Ok((StatusCode::OK, Json(existing)));
            }
        }
    }

    let preview_req = LeaveUsagePreviewRequestDto {
        user_id: dto.user_id.clone(),
        leave_type_id: dto.leave_type_id.clone(),
        start_date: dto.start_date.clone(),
        end_date: dto.end_date.clone(),
        override_minutes: dto.override_minutes,
    };
    let preview = compute_preview_internal(pool, tenant_id, &preview_req).await?;

    if preview.calculated_minutes <= 0 {
        return Err(AppError::BadRequest(
            "선택한 기간의 실차감 시간이 0분입니다. (공휴일/주말 제외 확인)".to_string(),
        ));
    }
    if preview.has_overlap {
        return Err(AppError::Conflict(
            "해당 기간에 이미 등록/예약된 휴가 내역이 있습니다.".to_string(),
        ));
    }
    if !preview.sufficient_balance {
        return Err(AppError::BadRequest(format!(
            "잔여 {} 일수가 부족합니다. (부족: {}분)",
            if preview.deduct_pool == "COMPENSATORY" {
                "대체휴가"
            } else {
                "연차"
            },
            preview.shortfall_minutes
        )));
    }

    let start_date = chrono::NaiveDate::parse_from_str(dto.start_date.trim(), "%Y-%m-%d").unwrap();
    let end_date = chrono::NaiveDate::parse_from_str(dto.end_date.trim(), "%Y-%m-%d").unwrap();
    let leave_year = chrono::Datelike::year(&start_date);
    let usage_id = uuid::Uuid::new_v4().to_string();
    let reason = dto
        .reason
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string);

    let mut tx = pool.begin().await?;

    // 대체휴가(COMPENSATORY)인 경우 만료일 임박 순(FIFO) 선점/차감
    if preview.deduct_pool == "COMPENSATORY" && preview.calculated_minutes > 0 {
        let grants = sqlx::query(
            "SELECT `id`, `remaining_minutes` FROM `leave_comp_grants`
             WHERE `tenant_id` = ? AND `user_id` = ? AND `remaining_minutes` > 0
               AND (`expires_at` IS NULL OR `expires_at` >= CURDATE())
             ORDER BY CASE WHEN `expires_at` IS NULL THEN 1 ELSE 0 END ASC, `expires_at` ASC, `created_at` ASC
             FOR UPDATE",
        )
        .bind(tenant_id)
        .bind(&dto.user_id)
        .fetch_all(&mut *tx)
        .await?;

        let mut needed = preview.calculated_minutes;
        for g in grants {
            if needed <= 0 {
                break;
            }
            let gid: String = g.try_get("id").unwrap_or_default();
            let rem: i32 = g.try_get("remaining_minutes").unwrap_or(0);
            let take = needed.min(rem);
            if take <= 0 {
                continue;
            }

            if status == "RESERVED" {
                sqlx::query(
                    "UPDATE `leave_comp_grants`
                     SET `remaining_minutes` = `remaining_minutes` - ?,
                         `reserved_minutes` = `reserved_minutes` + ?
                     WHERE `id` = ?",
                )
                .bind(take)
                .bind(take)
                .bind(&gid)
                .execute(&mut *tx)
                .await?;
            } else {
                sqlx::query(
                    "UPDATE `leave_comp_grants`
                     SET `remaining_minutes` = `remaining_minutes` - ?
                     WHERE `id` = ?",
                )
                .bind(take)
                .bind(&gid)
                .execute(&mut *tx)
                .await?;
            }

            let alloc_id = uuid::Uuid::new_v4().to_string();
            sqlx::query(
                "INSERT INTO `leave_usage_allocations`
                 (`id`, `tenant_id`, `usage_id`, `comp_grant_id`, `allocated_minutes`, `status`)
                 VALUES (?, ?, ?, ?, ?, ?)",
            )
            .bind(&alloc_id)
            .bind(tenant_id)
            .bind(&usage_id)
            .bind(&gid)
            .bind(take)
            .bind(status)
            .execute(&mut *tx)
            .await?;

            needed -= take;
        }

        if needed > 0 {
            tx.rollback().await.ok();
            return Err(AppError::BadRequest(
                "사용 가능한 대체휴가 잔여 시간이 부족합니다.".to_string(),
            ));
        }
    }

    sqlx::query(
        "INSERT INTO `leave_usages`
         (`id`, `tenant_id`, `user_id`, `leave_type_id`, `leave_year`, `pay_type`, `deduct_pool`,
          `start_date`, `end_date`, `minutes`, `status`, `source_type`, `external_ref_id`, `reason`,
          `created_by`, `confirmed_at`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, IF(? = 'CONFIRMED', NOW(), NULL))",
    )
    .bind(&usage_id)
    .bind(tenant_id)
    .bind(&dto.user_id)
    .bind(&dto.leave_type_id)
    .bind(leave_year)
    .bind(&preview.pay_type)
    .bind(&preview.deduct_pool)
    .bind(start_date)
    .bind(end_date)
    .bind(preview.calculated_minutes)
    .bind(status)
    .bind(source_type)
    .bind(&external_ref_id)
    .bind(&reason)
    .bind(actor_user_id)
    .bind(status)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    let created = fetch_leave_usage_by_id(pool, tenant_id, &usage_id)
        .await?
        .ok_or_else(|| AppError::Internal("휴가 사용 내역 조회 실패".to_string()))?;
    Ok((StatusCode::CREATED, Json(created)))
}

async fn confirm_usage_internal(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
    usage_id: &str,
) -> Result<LeaveUsageDto, AppError> {
    let mut tx = pool.begin().await?;
    let row = sqlx::query(
        "SELECT `status`, `deduct_pool` FROM `leave_usages` WHERE `id` = ? AND `tenant_id` = ? FOR UPDATE",
    )
    .bind(usage_id)
    .bind(tenant_id)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("휴가 사용 내역을 찾을 수 없습니다.".to_string()));
    };
    let status: String = r.try_get("status").unwrap_or_default();
    let deduct_pool: String = r.try_get("deduct_pool").unwrap_or_default();

    if status == "CANCELLED" {
        return Err(AppError::Conflict(
            "이미 취소된 휴가 내역은 확정할 수 없습니다.".to_string(),
        ));
    }
    if status == "RESERVED" {
        sqlx::query(
            "UPDATE `leave_usages` SET `status` = 'CONFIRMED', `confirmed_at` = NOW() WHERE `id` = ?",
        )
        .bind(usage_id)
        .execute(&mut *tx)
        .await?;

        if deduct_pool == "COMPENSATORY" {
            let allocs = sqlx::query(
                "SELECT `id`, `comp_grant_id`, `allocated_minutes` FROM `leave_usage_allocations`
                 WHERE `usage_id` = ? AND `status` = 'RESERVED' FOR UPDATE",
            )
            .bind(usage_id)
            .fetch_all(&mut *tx)
            .await?;

            for a in allocs {
                let aid: String = a.try_get("id").unwrap_or_default();
                let gid: String = a.try_get("comp_grant_id").unwrap_or_default();
                let mins: i32 = a.try_get("allocated_minutes").unwrap_or(0);

                sqlx::query(
                    "UPDATE `leave_comp_grants`
                     SET `reserved_minutes` = GREATEST(0, `reserved_minutes` - ?)
                     WHERE `id` = ?",
                )
                .bind(mins)
                .bind(&gid)
                .execute(&mut *tx)
                .await?;

                sqlx::query(
                    "UPDATE `leave_usage_allocations` SET `status` = 'CONFIRMED' WHERE `id` = ?",
                )
                .bind(&aid)
                .execute(&mut *tx)
                .await?;
            }
        }
    }

    tx.commit().await?;
    fetch_leave_usage_by_id(pool, tenant_id, usage_id)
        .await?
        .ok_or_else(|| AppError::NotFound("휴가 사용 내역을 찾을 수 없습니다.".to_string()))
}

async fn cancel_usage_internal(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
    usage_id: &str,
    actor_id: &str,
    reason: Option<String>,
) -> Result<LeaveUsageDto, AppError> {
    let policy = fetch_leave_policy(pool, tenant_id).await?;
    let mut tx = pool.begin().await?;

    let row = sqlx::query(
        "SELECT `status`, `deduct_pool` FROM `leave_usages` WHERE `id` = ? AND `tenant_id` = ? FOR UPDATE",
    )
    .bind(usage_id)
    .bind(tenant_id)
    .fetch_optional(&mut *tx)
    .await?;

    let Some(r) = row else {
        return Err(AppError::NotFound("휴가 사용 내역을 찾을 수 없습니다.".to_string()));
    };
    let status: String = r.try_get("status").unwrap_or_default();
    let deduct_pool: String = r.try_get("deduct_pool").unwrap_or_default();

    if status != "CANCELLED" {
        sqlx::query(
            "UPDATE `leave_usages`
             SET `status` = 'CANCELLED', `cancelled_by` = ?, `cancelled_at` = NOW(), `cancel_reason` = ?
             WHERE `id` = ?",
        )
        .bind(actor_id)
        .bind(&reason)
        .bind(usage_id)
        .execute(&mut *tx)
        .await?;

        if deduct_pool == "COMPENSATORY" {
            let allocs = sqlx::query(
                "SELECT `id`, `comp_grant_id`, `allocated_minutes`, `status`
                 FROM `leave_usage_allocations`
                 WHERE `usage_id` = ? AND `status` IN ('RESERVED', 'CONFIRMED') FOR UPDATE",
            )
            .bind(usage_id)
            .fetch_all(&mut *tx)
            .await?;

            for a in allocs {
                let aid: String = a.try_get("id").unwrap_or_default();
                let gid: String = a.try_get("comp_grant_id").unwrap_or_default();
                let mins: i32 = a.try_get("allocated_minutes").unwrap_or(0);
                let a_status: String = a.try_get("status").unwrap_or_default();

                if a_status == "RESERVED" {
                    sqlx::query(
                        "UPDATE `leave_comp_grants`
                         SET `remaining_minutes` = `remaining_minutes` + ?,
                             `reserved_minutes` = GREATEST(0, `reserved_minutes` - ?)
                         WHERE `id` = ?",
                    )
                    .bind(mins)
                    .bind(mins)
                    .bind(&gid)
                    .execute(&mut *tx)
                    .await?;
                } else {
                    sqlx::query(
                        "UPDATE `leave_comp_grants`
                         SET `remaining_minutes` = `remaining_minutes` + ?
                         WHERE `id` = ?",
                    )
                    .bind(mins)
                    .bind(&gid)
                    .execute(&mut *tx)
                    .await?;
                }

                if policy.comp_cancel_expired_policy == "EXTEND_GRACE_DAYS"
                    && policy.comp_cancel_grace_days > 0
                {
                    sqlx::query(
                        "UPDATE `leave_comp_grants`
                         SET `expires_at` = DATE_ADD(CURDATE(), INTERVAL ? DAY)
                         WHERE `id` = ? AND `expires_at` IS NOT NULL AND `expires_at` < CURDATE()",
                    )
                    .bind(policy.comp_cancel_grace_days)
                    .bind(&gid)
                    .execute(&mut *tx)
                    .await?;
                }

                sqlx::query(
                    "UPDATE `leave_usage_allocations` SET `status` = 'RELEASED' WHERE `id` = ?",
                )
                .bind(&aid)
                .execute(&mut *tx)
                .await?;
            }
        }
    }

    tx.commit().await?;
    fetch_leave_usage_by_id(pool, tenant_id, usage_id)
        .await?
        .ok_or_else(|| AppError::NotFound("휴가 사용 내역을 찾을 수 없습니다.".to_string()))
}

#[utoipa::path(
    post,
    path = "/api/leave/usages/{id}/confirm",
    tag = "Leave",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "예약(가차감) 휴가 사용 확정", body = LeaveUsageDto))
)]
pub async fn confirm_leave_usage(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<LeaveUsageDto>, AppError> {
    let dto = confirm_usage_internal(&state.db, &user.tenant_id, &id).await?;
    Ok(Json(dto))
}

#[utoipa::path(
    post,
    path = "/api/leave/usages/by-ref/{externalRefId}/confirm",
    tag = "Leave",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "외부 참조ID(결재문서ID) 기준 휴가 사용 확정", body = LeaveUsageDto))
)]
pub async fn confirm_leave_usage_by_ref(
    user: AuthUser,
    State(state): State<AppState>,
    Path(external_ref_id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<LeaveUsageDto>, AppError> {
    let source_type = q.get("sourceType").map(String::as_str).unwrap_or("APPROVAL");
    let usage_id: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `leave_usages` WHERE `tenant_id` = ? AND `source_type` = ? AND `external_ref_id` = ? LIMIT 1",
    )
    .bind(&user.tenant_id)
    .bind(source_type)
    .bind(external_ref_id.trim())
    .fetch_optional(&state.db)
    .await?;

    let Some(id) = usage_id else {
        return Err(AppError::NotFound(
            "해당 외부 참조 ID의 휴가 내역을 찾을 수 없습니다.".to_string(),
        ));
    };
    let dto = confirm_usage_internal(&state.db, &user.tenant_id, &id).await?;
    Ok(Json(dto))
}

#[utoipa::path(
    post,
    path = "/api/leave/usages/{id}/cancel",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = CancelLeaveUsageDto,
    responses((status = 200, description = "휴가 사용 취소 및 잔여 일수 원복", body = LeaveUsageDto))
)]
pub async fn cancel_leave_usage(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    body: Option<Json<CancelLeaveUsageDto>>,
) -> Result<Json<LeaveUsageDto>, AppError> {
    let reason = body.and_then(|b| b.0.reason);
    let dto = cancel_usage_internal(&state.db, &user.tenant_id, &id, &user.id, reason).await?;
    Ok(Json(dto))
}

#[utoipa::path(
    post,
    path = "/api/leave/usages/by-ref/{externalRefId}/cancel",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = CancelLeaveUsageDto,
    responses((status = 200, description = "외부 참조ID(결재문서ID) 기준 휴가 사용 취소 및 원복", body = LeaveUsageDto))
)]
pub async fn cancel_leave_usage_by_ref(
    user: AuthUser,
    State(state): State<AppState>,
    Path(external_ref_id): Path<String>,
    body: Option<Json<CancelLeaveUsageDto>>,
) -> Result<Json<LeaveUsageDto>, AppError> {
    let (source_type, reason) = match body {
        Some(Json(b)) => (
            b.source_type.unwrap_or_else(|| "APPROVAL".to_string()),
            b.reason,
        ),
        None => ("APPROVAL".to_string(), None),
    };
    let usage_id: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `leave_usages` WHERE `tenant_id` = ? AND `source_type` = ? AND `external_ref_id` = ? LIMIT 1",
    )
    .bind(&user.tenant_id)
    .bind(source_type.trim())
    .bind(external_ref_id.trim())
    .fetch_optional(&state.db)
    .await?;

    let Some(id) = usage_id else {
        return Err(AppError::NotFound(
            "해당 외부 참조 ID의 휴가 내역을 찾을 수 없습니다.".to_string(),
        ));
    };
    let dto = cancel_usage_internal(&state.db, &user.tenant_id, &id, &user.id, reason).await?;
    Ok(Json(dto))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BatchLeaveAdjustDto {
    pub mode: String,
    pub user_ids: Option<Vec<String>>,
    pub department_id: Option<String>,
    pub leave_year: Option<i32>,
    pub delta_minutes: Option<i32>,
    pub work_type: Option<String>,
    pub work_date: Option<String>,
    pub worked_minutes: Option<i32>,
    pub multiplier: Option<f64>,
    pub granted_minutes: Option<i32>,
    pub expires_at: Option<String>,
    pub no_expiry: Option<bool>,
    pub leave_type_id: Option<String>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub override_minutes: Option<i32>,
    pub reason: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BatchLeaveAdjustErrorItemDto {
    pub user_id: String,
    pub user_name: String,
    pub reason: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BatchLeaveAdjustResultDto {
    pub total_targets: i32,
    pub succeeded_count: i32,
    pub skipped_count: i32,
    pub errors: Vec<BatchLeaveAdjustErrorItemDto>,
}

#[utoipa::path(
    post,
    path = "/api/admin/leave/batch-adjust",
    tag = "Leave",
    security(("bearerAuth" = [])),
    request_body = BatchLeaveAdjustDto,
    responses((status = 200, description = "연차·대체휴가 부여 및 사용 일괄 조정", body = BatchLeaveAdjustResultDto))
)]
pub async fn batch_adjust_leave(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<BatchLeaveAdjustDto>,
) -> Result<Json<BatchLeaveAdjustResultDto>, AppError> {
    let mode = match dto.mode.trim() {
        "ANNUAL_ADJUST" => "ANNUAL_ADJUST",
        "ANNUAL_USE" => "ANNUAL_USE",
        "COMP_GRANT" => "COMP_GRANT",
        "COMP_USE" => "COMP_USE",
        _ => {
            return Err(AppError::BadRequest(
                "mode는 ANNUAL_ADJUST, ANNUAL_USE, COMP_GRANT, COMP_USE 중 하나여야 합니다."
                    .to_string(),
            ));
        }
    };

    // 대상 직원 목록 조회 (userIds 우선, 없으면 부서/전체 기준)
    let explicit_ids: Vec<String> = dto
        .user_ids
        .clone()
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    let targets: Vec<(String, String)> = if !explicit_ids.is_empty() {
        let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
            "SELECT `id`, `name` FROM `user` WHERE `tenant_id` = ",
        );
        qb.push_bind(&admin.tenant_id);
        qb.push(" AND `id`");
        push_in_user_ids(&mut qb, &explicit_ids);
        qb.push(" ORDER BY `name` ASC");
        qb.build()
            .fetch_all(&state.db)
            .await?
            .into_iter()
            .map(|r| (r.try_get("id").unwrap_or_default(), r.try_get("name").unwrap_or_default()))
            .collect()
    } else {
        let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
            "SELECT u.`id`, u.`name` FROM `user` u WHERE 1=1",
        );
        push_balance_user_filters(
            &mut qb,
            &admin.tenant_id,
            dto.department_id.as_deref(),
            false,
            None,
        );
        qb.push(" ORDER BY u.`name` ASC");
        qb.build()
            .fetch_all(&state.db)
            .await?
            .into_iter()
            .map(|r| (r.try_get("id").unwrap_or_default(), r.try_get("name").unwrap_or_default()))
            .collect()
    };

    if targets.is_empty() {
        return Err(AppError::BadRequest("일괄 조정 대상 직원이 없습니다.".to_string()));
    }

    let total_targets = targets.len() as i32;
    let mut succeeded_count = 0i32;
    let mut errors: Vec<BatchLeaveAdjustErrorItemDto> = Vec::new();

    match mode {
        "ANNUAL_ADJUST" => {
            let delta = dto.delta_minutes.unwrap_or(0);
            if delta == 0 {
                return Err(AppError::BadRequest("조정 분(deltaMinutes)은 0이 될 수 없습니다.".to_string()));
            }
            let reason = dto.reason.as_deref().unwrap_or("").trim().to_string();
            if reason.is_empty() {
                return Err(AppError::BadRequest("조정 사유는 필수입니다.".to_string()));
            }
            let leave_year = dto
                .leave_year
                .unwrap_or_else(|| chrono::Datelike::year(&chrono::Utc::now().date_naive()));

            for (uid, uname) in targets {
                let id = uuid::Uuid::new_v4().to_string();
                let res = sqlx::query(
                    "INSERT INTO `leave_adjustments`
                     (`id`, `tenant_id`, `user_id`, `leave_year`, `delta_minutes`, `reason`, `actor_user_id`)
                     VALUES (?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(&id)
                .bind(&admin.tenant_id)
                .bind(&uid)
                .bind(leave_year)
                .bind(delta)
                .bind(&reason)
                .bind(&admin.id)
                .execute(&state.db)
                .await;

                match res {
                    Ok(_) => succeeded_count += 1,
                    Err(e) => errors.push(BatchLeaveAdjustErrorItemDto {
                        user_id: uid,
                        user_name: uname,
                        reason: e.to_string(),
                    }),
                }
            }
        }
        "COMP_GRANT" => {
            let work_type = match dto.work_type.as_deref().unwrap_or("OVERTIME").trim() {
                "OVERTIME" => "OVERTIME",
                "HOLIDAY_WORK" => "HOLIDAY_WORK",
                "NIGHT_WORK" => "NIGHT_WORK",
                "OTHER" => "OTHER",
                _ => {
                    return Err(AppError::BadRequest(
                        "workType은 OVERTIME, HOLIDAY_WORK, NIGHT_WORK, OTHER 중 하나여야 합니다."
                            .to_string(),
                    ));
                }
            };
            let work_date_str = dto.work_date.as_deref().unwrap_or("").trim();
            let work_date = chrono::NaiveDate::parse_from_str(work_date_str, "%Y-%m-%d")
                .map_err(|_| AppError::BadRequest("workDate는 YYYY-MM-DD 형식이어야 합니다.".to_string()))?;
            let worked_minutes = dto.worked_minutes.unwrap_or(0);
            let granted_minutes = dto.granted_minutes.unwrap_or(0);
            let multiplier = dto.multiplier.unwrap_or(1.5);
            if worked_minutes <= 0 || granted_minutes <= 0 {
                return Err(AppError::BadRequest("근무 시간과 보상 시간은 0보다 커야 합니다.".to_string()));
            }
            let reason = dto.reason.as_deref().unwrap_or("").trim().to_string();
            if reason.is_empty() {
                return Err(AppError::BadRequest("부여 사유는 필수입니다.".to_string()));
            }
            let expires_at: Option<chrono::NaiveDate> = if dto.no_expiry.unwrap_or(false) {
                None
            } else if let Some(ref raw_exp) = dto.expires_at.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                Some(
                    chrono::NaiveDate::parse_from_str(raw_exp, "%Y-%m-%d")
                        .map_err(|_| AppError::BadRequest("expiresAt은 YYYY-MM-DD 형식이어야 합니다.".to_string()))?,
                )
            } else {
                let policy = fetch_leave_policy(&state.db, &admin.tenant_id).await?;
                policy
                    .comp_default_expiry_months
                    .and_then(|m| work_date.checked_add_months(chrono::Months::new(m as u32)))
            };

            for (uid, uname) in targets {
                let id = uuid::Uuid::new_v4().to_string();
                let res = sqlx::query(
                    "INSERT INTO `leave_comp_grants`
                     (`id`, `tenant_id`, `user_id`, `work_type`, `work_date`, `worked_minutes`, `multiplier`,
                      `granted_minutes`, `remaining_minutes`, `reserved_minutes`, `expires_at`, `reason`, `created_by`)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)",
                )
                .bind(&id)
                .bind(&admin.tenant_id)
                .bind(&uid)
                .bind(work_type)
                .bind(work_date)
                .bind(worked_minutes)
                .bind(multiplier)
                .bind(granted_minutes)
                .bind(granted_minutes)
                .bind(expires_at)
                .bind(&reason)
                .bind(&admin.id)
                .execute(&state.db)
                .await;

                match res {
                    Ok(_) => succeeded_count += 1,
                    Err(e) => errors.push(BatchLeaveAdjustErrorItemDto {
                        user_id: uid,
                        user_name: uname,
                        reason: e.to_string(),
                    }),
                }
            }
        }
        "ANNUAL_USE" | "COMP_USE" => {
            let leave_type_id = dto
                .leave_type_id
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| AppError::BadRequest("휴가 유형(leaveTypeId)은 필수입니다.".to_string()))?
                .to_string();
            let start_date = dto
                .start_date
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| AppError::BadRequest("시작일(startDate)은 필수입니다.".to_string()))?
                .to_string();
            let end_date = dto
                .end_date
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| AppError::BadRequest("종료일(endDate)은 필수입니다.".to_string()))?
                .to_string();

            for (uid, uname) in targets {
                let usage_dto = CreateLeaveUsageDto {
                    user_id: uid.clone(),
                    leave_type_id: leave_type_id.clone(),
                    start_date: start_date.clone(),
                    end_date: end_date.clone(),
                    override_minutes: dto.override_minutes,
                    status: Some("CONFIRMED".to_string()),
                    source_type: Some("ADMIN_MANUAL".to_string()),
                    external_ref_id: None,
                    reason: dto.reason.clone(),
                };
                match create_leave_usage_internal(&state.db, &admin.tenant_id, &admin.id, &usage_dto).await {
                    Ok(_) => succeeded_count += 1,
                    Err(e) => errors.push(BatchLeaveAdjustErrorItemDto {
                        user_id: uid,
                        user_name: uname,
                        reason: match e {
                            AppError::BadRequest(m)
                            | AppError::Conflict(m)
                            | AppError::NotFound(m)
                            | AppError::Forbidden(m)
                            | AppError::Internal(m) => m,
                            other => format!("{:?}", other),
                        },
                    }),
                }
            }
        }
        _ => unreachable!(),
    }

    let skipped_count = errors.len() as i32;
    Ok(Json(BatchLeaveAdjustResultDto {
        total_targets,
        succeeded_count,
        skipped_count,
        errors,
    }))
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LeaveAnnualGrantLogDto {
    pub id: String,
    pub user_id: String,
    pub leave_year: i32,
    pub source: String,
    pub action: String,
    pub period_start: String,
    pub period_end: String,
    pub base_minutes: i32,
    pub monthly_minutes: i32,
    pub carry_over_minutes: i32,
    pub granted_minutes: i32,
    pub actor_user_id: Option<String>,
    pub actor_name: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UserLeaveGrantHistoryDto {
    pub annual_grant_logs: Vec<LeaveAnnualGrantLogDto>,
    pub adjustments: Vec<LeaveAdjustmentDto>,
    pub comp_grants: Vec<LeaveCompGrantDto>,
}

#[utoipa::path(
    get,
    path = "/api/admin/leave/users/{userId}/grant-history",
    tag = "Leave",
    security(("bearerAuth" = [])),
    params(("userId" = String, Path, description = "대상 사용자 ID")),
    responses((status = 200, description = "사용자별 연차 일괄생성·조정·대체휴가 부여 이력 조회", body = UserLeaveGrantHistoryDto))
)]
pub async fn get_user_grant_history(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(user_id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<UserLeaveGrantHistoryDto>, AppError> {
    let year_filter = q.get("year").and_then(|v| v.parse::<i32>().ok());
    let dto = fetch_user_grant_history_internal(&state.db, &admin.tenant_id, &user_id, year_filter).await?;
    Ok(Json(dto))
}

#[utoipa::path(
    get,
    path = "/api/leave/users/{userId}/grant-history",
    tag = "Leave",
    security(("bearerAuth" = [])),
    params(("userId" = String, Path, description = "대상 사용자 ID")),
    responses((status = 200, description = "본인(또는 관리자) 연차 일괄생성·조정·대체휴가 부여 이력 조회", body = UserLeaveGrantHistoryDto))
)]
pub async fn get_my_or_user_grant_history(
    user: AuthUser,
    State(state): State<AppState>,
    Path(user_id): Path<String>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<UserLeaveGrantHistoryDto>, AppError> {
    let is_admin = user.role == "SYSTEM_ADMIN" || user.role == "TENANT_ADMIN";
    if !is_admin && user.id != user_id {
        return Err(AppError::Forbidden(
            "본인 또는 관리자만 부여·조정 이력을 조회할 수 있습니다.".to_string(),
        ));
    }
    let year_filter = q.get("year").and_then(|v| v.parse::<i32>().ok());
    let dto = fetch_user_grant_history_internal(&state.db, &user.tenant_id, &user_id, year_filter).await?;
    Ok(Json(dto))
}

async fn fetch_user_grant_history_internal(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
    user_id: &str,
    year_filter: Option<i32>,
) -> Result<UserLeaveGrantHistoryDto, AppError> {

    let mut log_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT l.`id`, l.`user_id`, l.`leave_year`, l.`source`, l.`action`,
                l.`period_start`, l.`period_end`,
                l.`base_minutes`, l.`monthly_minutes`, l.`carry_over_minutes`, l.`granted_minutes`,
                l.`actor_user_id`, actor.`name` AS `actor_name`,
                DATE_FORMAT(l.`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`
         FROM `leave_annual_grant_logs` l
         LEFT JOIN `user` actor ON actor.`id` = l.`actor_user_id`
         WHERE l.`tenant_id` = ",
    );
    log_qb.push_bind(tenant_id);
    log_qb.push(" AND l.`user_id` = ");
    log_qb.push_bind(user_id);
    if let Some(yr) = year_filter {
        log_qb.push(" AND l.`leave_year` = ");
        log_qb.push_bind(yr);
    }
    log_qb.push(" ORDER BY l.`created_at` DESC LIMIT 100");
    let annual_grant_logs = log_qb
        .build()
        .fetch_all(pool)
        .await?
        .into_iter()
        .map(|r| LeaveAnnualGrantLogDto {
            id: r.try_get("id").unwrap_or_default(),
            user_id: r.try_get("user_id").unwrap_or_default(),
            leave_year: r.try_get("leave_year").unwrap_or(0),
            source: r.try_get("source").unwrap_or_default(),
            action: r.try_get("action").unwrap_or_default(),
            period_start: r
                .try_get::<chrono::NaiveDate, _>("period_start")
                .map(|d| d.format("%Y-%m-%d").to_string())
                .unwrap_or_default(),
            period_end: r
                .try_get::<chrono::NaiveDate, _>("period_end")
                .map(|d| d.format("%Y-%m-%d").to_string())
                .unwrap_or_default(),
            base_minutes: r.try_get("base_minutes").unwrap_or(0),
            monthly_minutes: r.try_get("monthly_minutes").unwrap_or(0),
            carry_over_minutes: r.try_get("carry_over_minutes").unwrap_or(0),
            granted_minutes: r.try_get("granted_minutes").unwrap_or(0),
            actor_user_id: r.try_get("actor_user_id").ok().flatten(),
            actor_name: r.try_get("actor_name").ok().flatten(),
            created_at: r.try_get("created_at_iso").unwrap_or_default(),
        })
        .collect();

    let mut adj_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT a.`id`, a.`user_id`, u.`name` AS `user_name`, a.`leave_year`, a.`delta_minutes`,
                a.`reason`, a.`actor_user_id`, DATE_FORMAT(a.`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`
         FROM `leave_adjustments` a
         LEFT JOIN `user` u ON u.`id` = a.`user_id`
         WHERE a.`tenant_id` = ",
    );
    adj_qb.push_bind(tenant_id);
    adj_qb.push(" AND a.`user_id` = ");
    adj_qb.push_bind(user_id);
    if let Some(yr) = year_filter {
        adj_qb.push(" AND a.`leave_year` = ");
        adj_qb.push_bind(yr);
    }
    adj_qb.push(" ORDER BY a.`created_at` DESC LIMIT 100");
    let adjustments = adj_qb
        .build()
        .fetch_all(pool)
        .await?
        .into_iter()
        .map(|r| LeaveAdjustmentDto {
            id: r.try_get("id").unwrap_or_default(),
            user_id: r.try_get("user_id").unwrap_or_default(),
            user_name: r.try_get("user_name").ok().flatten(),
            leave_year: r.try_get("leave_year").unwrap_or(0),
            delta_minutes: r.try_get("delta_minutes").unwrap_or(0),
            reason: r.try_get("reason").unwrap_or_default(),
            actor_user_id: r.try_get("actor_user_id").unwrap_or_default(),
            created_at: r.try_get("created_at_iso").unwrap_or_default(),
        })
        .collect();

    let mut comp_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT g.`id`, g.`user_id`, u.`name` AS `user_name`, g.`work_type`, g.`work_date`,
                g.`worked_minutes`, CAST(g.`multiplier` AS DOUBLE) AS `multiplier_f64`,
                g.`granted_minutes`, g.`remaining_minutes`, g.`reserved_minutes`, g.`expires_at`,
                g.`reason`, g.`created_by`, DATE_FORMAT(g.`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`
         FROM `leave_comp_grants` g
         LEFT JOIN `user` u ON u.`id` = g.`user_id`
         WHERE g.`tenant_id` = ",
    );
    comp_qb.push_bind(tenant_id);
    comp_qb.push(" AND g.`user_id` = ");
    comp_qb.push_bind(user_id);
    if let Some(yr) = year_filter {
        comp_qb.push(" AND YEAR(g.`work_date`) = ");
        comp_qb.push_bind(yr);
    }
    comp_qb.push(" ORDER BY g.`created_at` DESC LIMIT 100");
    let comp_grants = comp_qb
        .build()
        .fetch_all(pool)
        .await?
        .into_iter()
        .map(|r| LeaveCompGrantDto {
            id: r.try_get("id").unwrap_or_default(),
            user_id: r.try_get("user_id").unwrap_or_default(),
            user_name: r.try_get("user_name").ok().flatten(),
            work_type: r.try_get("work_type").unwrap_or_default(),
            work_date: r
                .try_get::<chrono::NaiveDate, _>("work_date")
                .map(|d| d.format("%Y-%m-%d").to_string())
                .unwrap_or_default(),
            worked_minutes: r.try_get("worked_minutes").unwrap_or(0),
            multiplier: r.try_get("multiplier_f64").unwrap_or(1.5),
            granted_minutes: r.try_get("granted_minutes").unwrap_or(0),
            remaining_minutes: r.try_get("remaining_minutes").unwrap_or(0),
            reserved_minutes: r.try_get("reserved_minutes").unwrap_or(0),
            expires_at: r
                .try_get::<Option<chrono::NaiveDate>, _>("expires_at")
                .ok()
                .flatten()
                .map(|d| d.format("%Y-%m-%d").to_string()),
            reason: r.try_get("reason").unwrap_or_default(),
            created_by: r.try_get("created_by").unwrap_or_default(),
            created_at: r.try_get("created_at_iso").unwrap_or_default(),
        })
        .collect();

    Ok(UserLeaveGrantHistoryDto {
        annual_grant_logs,
        adjustments,
        comp_grants,
    })
}


