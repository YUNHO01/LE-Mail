use axum::{
    extract::{Query, State},
    Json,
};
use chrono::NaiveDate;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::HashMap;
use utoipa::ToSchema;

use crate::error::AppError;
use crate::middleware::auth::AdminUser;
use crate::AppState;

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CompanySettingsDto {
    pub tenant_id: String,
    pub company_name: String,
    pub company_name_en: Option<String>,
    pub business_number: Option<String>,
    pub representative_name: Option<String>,
    pub contact_phone: Option<String>,
    pub contact_email: Option<String>,
    pub postal_code: Option<String>,
    pub address: Option<String>,
    pub detail_address: Option<String>,
    pub fiscal_start_mmdd: String,
    pub default_leave_basis: String,
    pub work_days: Vec<i32>,
    pub daily_work_minutes: i32,
    pub timezone: String,
    pub updated_by: Option<String>,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCompanySettingsDto {
    pub company_name: String,
    pub company_name_en: Option<String>,
    pub business_number: Option<String>,
    pub representative_name: Option<String>,
    pub contact_phone: Option<String>,
    pub contact_email: Option<String>,
    pub postal_code: Option<String>,
    pub address: Option<String>,
    pub detail_address: Option<String>,
    pub fiscal_start_mmdd: String,
    pub default_leave_basis: String,
    pub work_days: Vec<i32>,
    pub daily_work_minutes: i32,
    pub timezone: String,
    pub note: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CompanySettingsAuditLogDto {
    pub id: String,
    pub tenant_id: String,
    pub actor_user_id: String,
    pub actor_user_name: Option<String>,
    pub changed_fields: serde_json::Value,
    pub note: Option<String>,
    pub created_at: String,
}

fn opt_trimmed(v: &Option<String>) -> Option<String> {
    v.as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

fn validate_mmdd(mmdd: &str) -> Result<String, AppError> {
    let trimmed = mmdd.trim();
    let Some((m_str, d_str)) = trimmed.split_once('-') else {
        return Err(AppError::BadRequest(
            "회계연도 기산일은 MM-DD 형식이어야 합니다. (예: 01-01)".to_string(),
        ));
    };
    if m_str.len() != 2 || d_str.len() != 2 {
        return Err(AppError::BadRequest(
            "회계연도 기산일은 MM-DD 형식이어야 합니다. (예: 01-01)".to_string(),
        ));
    }
    let m: u32 = m_str
        .parse()
        .map_err(|_| AppError::BadRequest("유효하지 않은 월입니다.".to_string()))?;
    let d: u32 = d_str
        .parse()
        .map_err(|_| AppError::BadRequest("유효하지 않은 일입니다.".to_string()))?;

    if NaiveDate::from_ymd_opt(2024, m, d).is_none() {
        return Err(AppError::BadRequest(
            "유효하지 않은 회계연도 기산일입니다.".to_string(),
        ));
    }
    Ok(format!("{m:02}-{d:02}"))
}

fn parse_work_days(raw: &str) -> Vec<i32> {
    serde_json::from_str::<Vec<i32>>(raw)
        .ok()
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| vec![1, 2, 3, 4, 5])
}

async fn ensure_company_settings_row(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT IGNORE INTO `company_settings`
         (`tenant_id`, `company_name`, `fiscal_start_mmdd`, `default_leave_basis`, `work_days_json`, `daily_work_minutes`, `timezone`)
         VALUES (?, '', '01-01', 'FISCAL_YEAR', '[1,2,3,4,5]', 480, 'Asia/Seoul')",
    )
    .bind(tenant_id)
    .execute(pool)
    .await?;
    Ok(())
}

async fn fetch_company_settings(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
) -> Result<CompanySettingsDto, AppError> {
    ensure_company_settings_row(pool, tenant_id).await?;
    let row = sqlx::query(
        "SELECT `tenant_id`, `company_name`, `company_name_en`, `business_number`, `representative_name`,
                `contact_phone`, `contact_email`, `postal_code`, `address`, `detail_address`, `fiscal_start_mmdd`, `default_leave_basis`,
                CAST(`work_days_json` AS CHAR) AS `work_days_raw`, `daily_work_minutes`, `timezone`,
                `updated_by`, DATE_FORMAT(`updated_at`, '%Y-%m-%dT%H:%i:%sZ') AS `updated_at_iso`
         FROM `company_settings`
         WHERE `tenant_id` = ?
         LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_one(pool)
    .await?;

    let work_days_raw: String = row
        .try_get("work_days_raw")
        .unwrap_or_else(|_| "[1,2,3,4,5]".to_string());

    Ok(CompanySettingsDto {
        tenant_id: row.try_get("tenant_id").unwrap_or_default(),
        company_name: row.try_get("company_name").unwrap_or_default(),
        company_name_en: row.try_get("company_name_en").ok().flatten(),
        business_number: row.try_get("business_number").ok().flatten(),
        representative_name: row.try_get("representative_name").ok().flatten(),
        contact_phone: row.try_get("contact_phone").ok().flatten(),
        contact_email: row.try_get("contact_email").ok().flatten(),
        postal_code: row.try_get("postal_code").ok().flatten(),
        address: row.try_get("address").ok().flatten(),
        detail_address: row.try_get("detail_address").ok().flatten(),
        fiscal_start_mmdd: row
            .try_get("fiscal_start_mmdd")
            .unwrap_or_else(|_| "01-01".to_string()),
        default_leave_basis: row
            .try_get("default_leave_basis")
            .unwrap_or_else(|_| "FISCAL_YEAR".to_string()),
        work_days: parse_work_days(&work_days_raw),
        daily_work_minutes: row.try_get("daily_work_minutes").unwrap_or(480),
        timezone: row
            .try_get("timezone")
            .unwrap_or_else(|_| "Asia/Seoul".to_string()),
        updated_by: row.try_get("updated_by").ok().flatten(),
        updated_at: row.try_get("updated_at_iso").unwrap_or_default(),
    })
}

#[utoipa::path(
    get,
    path = "/api/admin/company-info",
    tag = "CompanyInfo",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "회사 기본정보 및 회계/근무 기준 조회", body = CompanySettingsDto))
)]
pub async fn get_company_info(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<CompanySettingsDto>, AppError> {
    let dto = fetch_company_settings(&state.db, &admin.tenant_id).await?;
    Ok(Json(dto))
}

#[utoipa::path(
    put,
    path = "/api/admin/company-info",
    tag = "CompanyInfo",
    security(("bearerAuth" = [])),
    request_body = UpdateCompanySettingsDto,
    responses((status = 200, description = "회사 기본정보 및 회계/근무 기준 저장", body = CompanySettingsDto))
)]
pub async fn update_company_info(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<UpdateCompanySettingsDto>,
) -> Result<Json<CompanySettingsDto>, AppError> {
    let fiscal_mmdd = validate_mmdd(&dto.fiscal_start_mmdd)?;
    let basis = dto.default_leave_basis.trim();
    if basis != "FISCAL_YEAR" && basis != "HIRE_DATE" {
        return Err(AppError::BadRequest(
            "defaultLeaveBasis는 FISCAL_YEAR 또는 HIRE_DATE여야 합니다.".to_string(),
        ));
    }
    if dto.daily_work_minutes < 1 || dto.daily_work_minutes > 1440 {
        return Err(AppError::BadRequest(
            "1일 소정 근로시간(분)은 1 ~ 1440 사이여야 합니다.".to_string(),
        ));
    }

    let mut work_days = dto.work_days.clone();
    work_days.sort_unstable();
    work_days.dedup();
    if work_days.is_empty() || work_days.iter().any(|&d| !(1..=7).contains(&d)) {
        return Err(AppError::BadRequest(
            "근무 요일은 1(월)~7(일) 범위의 값을 1개 이상 지정해야 합니다.".to_string(),
        ));
    }

    let tz = dto.timezone.trim();
    if tz.is_empty() {
        return Err(AppError::BadRequest("타임존은 필수입니다.".to_string()));
    }

    let before = fetch_company_settings(&state.db, &admin.tenant_id).await?;

    let company_name = dto.company_name.trim().to_string();
    let company_name_en = opt_trimmed(&dto.company_name_en);
    let business_number = opt_trimmed(&dto.business_number);
    let representative_name = opt_trimmed(&dto.representative_name);
    let contact_phone = opt_trimmed(&dto.contact_phone);
    let contact_email = opt_trimmed(&dto.contact_email);
    let postal_code = opt_trimmed(&dto.postal_code);
    let address = opt_trimmed(&dto.address);
    let detail_address = opt_trimmed(&dto.detail_address);
    let work_days_json = serde_json::to_string(&work_days)
        .map_err(|e| AppError::Internal(format!("Failed to serialize workDays: {e}")))?;

    sqlx::query(
        "UPDATE `company_settings`
         SET `company_name` = ?, `company_name_en` = ?, `business_number` = ?, `representative_name` = ?,
             `contact_phone` = ?, `contact_email` = ?, `postal_code` = ?, `address` = ?, `detail_address` = ?, `fiscal_start_mmdd` = ?,
             `default_leave_basis` = ?, `work_days_json` = ?, `daily_work_minutes` = ?,
             `timezone` = ?, `updated_by` = ?
         WHERE `tenant_id` = ?",
    )
    .bind(&company_name)
    .bind(&company_name_en)
    .bind(&business_number)
    .bind(&representative_name)
    .bind(&contact_phone)
    .bind(&contact_email)
    .bind(&postal_code)
    .bind(&address)
    .bind(&detail_address)
    .bind(&fiscal_mmdd)
    .bind(basis)
    .bind(&work_days_json)
    .bind(dto.daily_work_minutes)
    .bind(tz)
    .bind(&admin.id)
    .bind(&admin.tenant_id)
    .execute(&state.db)
    .await?;

    let mut diff = serde_json::Map::new();
    let mut record_diff = |field: &str, old_val: serde_json::Value, new_val: serde_json::Value| {
        if old_val != new_val {
            diff.insert(
                field.to_string(),
                serde_json::json!({ "old": old_val, "new": new_val }),
            );
        }
    };

    record_diff(
        "companyName",
        serde_json::json!(before.company_name),
        serde_json::json!(company_name),
    );
    record_diff(
        "companyNameEn",
        serde_json::json!(before.company_name_en),
        serde_json::json!(company_name_en),
    );
    record_diff(
        "businessNumber",
        serde_json::json!(before.business_number),
        serde_json::json!(business_number),
    );
    record_diff(
        "representativeName",
        serde_json::json!(before.representative_name),
        serde_json::json!(representative_name),
    );
    record_diff(
        "contactPhone",
        serde_json::json!(before.contact_phone),
        serde_json::json!(contact_phone),
    );
    record_diff(
        "contactEmail",
        serde_json::json!(before.contact_email),
        serde_json::json!(contact_email),
    );
    record_diff(
        "postalCode",
        serde_json::json!(before.postal_code),
        serde_json::json!(postal_code),
    );
    record_diff(
        "address",
        serde_json::json!(before.address),
        serde_json::json!(address),
    );
    record_diff(
        "detailAddress",
        serde_json::json!(before.detail_address),
        serde_json::json!(detail_address),
    );
    record_diff(
        "fiscalStartMmdd",
        serde_json::json!(before.fiscal_start_mmdd),
        serde_json::json!(fiscal_mmdd),
    );
    record_diff(
        "defaultLeaveBasis",
        serde_json::json!(before.default_leave_basis),
        serde_json::json!(basis),
    );
    record_diff(
        "workDays",
        serde_json::json!(before.work_days),
        serde_json::json!(work_days),
    );
    record_diff(
        "dailyWorkMinutes",
        serde_json::json!(before.daily_work_minutes),
        serde_json::json!(dto.daily_work_minutes),
    );
    record_diff(
        "timezone",
        serde_json::json!(before.timezone),
        serde_json::json!(tz),
    );

    let note = opt_trimmed(&dto.note);
    if !diff.is_empty() || note.is_some() {
        let log_id = uuid::Uuid::new_v4().to_string();
        let diff_json = serde_json::Value::Object(diff).to_string();
        sqlx::query(
            "INSERT INTO `company_settings_audit_logs`
             (`id`, `tenant_id`, `actor_user_id`, `changed_fields_json`, `note`)
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(&log_id)
        .bind(&admin.tenant_id)
        .bind(&admin.id)
        .bind(&diff_json)
        .bind(&note)
        .execute(&state.db)
        .await?;
    }

    let updated = fetch_company_settings(&state.db, &admin.tenant_id).await?;
    Ok(Json(updated))
}

#[utoipa::path(
    get,
    path = "/api/admin/company-info/audit-logs",
    tag = "CompanyInfo",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "회사 기본정보 변경 감사 로그 목록", body = Vec<CompanySettingsAuditLogDto>))
)]
pub async fn list_company_info_audit_logs(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<Vec<CompanySettingsAuditLogDto>>, AppError> {
    let limit = q
        .get("limit")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(50)
        .clamp(1, 200);

    let rows = sqlx::query(
        "SELECT l.`id`, l.`tenant_id`, l.`actor_user_id`, u.`name` AS `actor_user_name`,
                CAST(l.`changed_fields_json` AS CHAR) AS `changed_fields_raw`,
                l.`note`, DATE_FORMAT(l.`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`
         FROM `company_settings_audit_logs` l
         LEFT JOIN `user` u ON u.`id` = l.`actor_user_id`
         WHERE l.`tenant_id` = ?
         ORDER BY l.`created_at` DESC
         LIMIT ?",
    )
    .bind(&admin.tenant_id)
    .bind(limit)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| {
            let raw: String = r
                .try_get("changed_fields_raw")
                .unwrap_or_else(|_| "{}".to_string());
            let changed_fields =
                serde_json::from_str::<serde_json::Value>(&raw).unwrap_or_else(|_| serde_json::json!({}));
            CompanySettingsAuditLogDto {
                id: r.try_get("id").unwrap_or_default(),
                tenant_id: r.try_get("tenant_id").unwrap_or_default(),
                actor_user_id: r.try_get("actor_user_id").unwrap_or_default(),
                actor_user_name: r.try_get("actor_user_name").ok().flatten(),
                changed_fields,
                note: r.try_get("note").ok().flatten(),
                created_at: r.try_get("created_at_iso").unwrap_or_default(),
            }
        })
        .collect();

    Ok(Json(items))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_validate_mmdd() {
        assert_eq!(validate_mmdd("01-01").unwrap(), "01-01");
        assert_eq!(validate_mmdd(" 04-01 ").unwrap(), "04-01");
        assert_eq!(validate_mmdd("02-29").unwrap(), "02-29");
        assert!(validate_mmdd("13-01").is_err());
        assert!(validate_mmdd("04-31").is_err());
        assert!(validate_mmdd("1-1").is_err());
    }

    #[test]
    fn test_parse_work_days() {
        assert_eq!(parse_work_days("[1,2,3,4,5]"), vec![1, 2, 3, 4, 5]);
        assert_eq!(parse_work_days("invalid"), vec![1, 2, 3, 4, 5]);
        assert_eq!(parse_work_days("[]"), vec![1, 2, 3, 4, 5]);
    }
}
