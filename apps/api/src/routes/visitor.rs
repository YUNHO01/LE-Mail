use crate::error::AppError;
use crate::middleware::auth::{is_tenant_admin_role, AuthUser};
use crate::routes::visitor_admin::{VisitorAuditLogDto, VisitorSiteDto, VisitorZoneDto};
use crate::services::visitor_policy::{
    compute_approval_next_status, compute_initial_status, resolve_effective_policy,
    validate_transition, VisitorApprovalPolicy, VisitorStatus,
};
use crate::state::AppState;
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{DateTime, Duration, NaiveDateTime, Utc};
use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::Row;
use utoipa::{IntoParams, ToSchema};

#[derive(Debug, Serialize, Deserialize)]
pub struct VisitorPassClaims {
    pub jti: String,
    pub rid: String,
    pub tid: String,
    pub purpose: String,
    pub exp: usize,
}

fn visitor_pass_signing_key(jwt_secret: &str) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(jwt_secret.as_bytes());
    hasher.update(b":visitor-pass-v1");
    hasher.finalize().into()
}

pub fn issue_visitor_pass_token(
    jwt_secret: &str,
    request_id: &str,
    tenant_id: &str,
    qr_token_id: &str,
    planned_end: NaiveDateTime,
) -> Result<String, AppError> {
    let exp_dt = DateTime::<Utc>::from_naive_utc_and_offset(planned_end, Utc) + Duration::hours(24);
    let claims = VisitorPassClaims {
        jti: qr_token_id.to_string(),
        rid: request_id.to_string(),
        tid: tenant_id.to_string(),
        purpose: "visitor_pass".to_string(),
        exp: exp_dt.timestamp().max(0) as usize,
    };
    let key = visitor_pass_signing_key(jwt_secret);
    encode(&Header::default(), &claims, &EncodingKey::from_secret(&key))
        .map_err(|e| AppError::Internal(format!("방문 패스 토큰 발급 실패: {e}")))
}

pub fn verify_visitor_pass_token(
    jwt_secret: &str,
    token: &str,
) -> Result<VisitorPassClaims, AppError> {
    let key = visitor_pass_signing_key(jwt_secret);
    let decoded = decode::<VisitorPassClaims>(
        token,
        &DecodingKey::from_secret(&key),
        &Validation::default(),
    )
    .map_err(|_| AppError::Unauthorized("유효하지 않거나 만료된 방문 패스 링크입니다.".to_string()))?;

    if decoded.claims.purpose != "visitor_pass" {
        return Err(AppError::Unauthorized("잘못된 방문 패스 토큰입니다.".to_string()));
    }
    Ok(decoded.claims)
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorDeviceItem {
    pub name: String,
    pub serial_number: Option<String>,
    pub quantity: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorCompanionItem {
    pub name: String,
    pub company: Option<String>,
    pub position: Option<String>,
    pub phone: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct WalkInSiteClaims {
    pub sid: String,
    pub tid: String,
    pub purpose: String,
    pub exp: usize,
}

pub fn issue_walk_in_site_token(
    jwt_secret: &str,
    tenant_id: &str,
    site_id: &str,
) -> Result<String, AppError> {
    let exp_dt = Utc::now() + Duration::days(365 * 5);
    let claims = WalkInSiteClaims {
        sid: site_id.to_string(),
        tid: tenant_id.to_string(),
        purpose: "visitor_walk_in".to_string(),
        exp: exp_dt.timestamp().max(0) as usize,
    };
    let key = visitor_pass_signing_key(jwt_secret);
    encode(&Header::default(), &claims, &EncodingKey::from_secret(&key))
        .map_err(|e| AppError::Internal(format!("현장 방문 QR 토큰 발급 실패: {e}")))
}

pub fn verify_walk_in_site_token(
    jwt_secret: &str,
    token: &str,
) -> Result<WalkInSiteClaims, AppError> {
    let key = visitor_pass_signing_key(jwt_secret);
    let decoded = decode::<WalkInSiteClaims>(
        token,
        &DecodingKey::from_secret(&key),
        &Validation::default(),
    )
    .map_err(|_| AppError::Unauthorized("유효하지 않은 현장 방문 등록 QR 링크입니다.".to_string()))?;

    if decoded.claims.purpose != "visitor_walk_in" {
        return Err(AppError::Unauthorized("잘못된 현장 방문 등록 토큰입니다.".to_string()));
    }
    Ok(decoded.claims)
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorMetaResponse {
    pub sites: Vec<VisitorSiteDto>,
    pub zones: Vec<VisitorZoneDto>,
    pub is_security_approver: bool,
    pub is_receptionist: bool,
    pub pending_approval_count: i64,
    pub require_device_declaration: bool,
    pub allow_vehicle_registration: bool,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorRequestDto {
    pub id: String,
    pub tenant_id: String,
    pub site_id: String,
    pub site_name: String,
    pub zone_id: String,
    pub zone_name: String,
    pub host_user_id: String,
    pub host_name: String,
    pub host_email: String,
    pub requested_host_name: Option<String>,
    pub reservation_code: String,
    pub visit_type: String,
    pub status: String,
    pub approval_policy_snapshot: String,
    pub host_approved_at: Option<String>,
    pub security_approved_at: Option<String>,
    pub visitor_name: String,
    pub visitor_company: Option<String>,
    pub visitor_position: Option<String>,
    pub visitor_email: String,
    pub visitor_phone: String,
    pub purpose: String,
    pub visit_title: Option<String>,
    pub memo: Option<String>,
    pub companion_count: i32,
    pub companions: Vec<VisitorCompanionItem>,
    pub vehicle_number: Option<String>,
    pub devices: Vec<VisitorDeviceItem>,
    pub planned_start_at: String,
    pub planned_end_at: String,
    pub pass_badge_number: Option<String>,
    pub id_verified: bool,
    pub devices_verified: bool,
    pub checked_in_at: Option<String>,
    pub checked_out_at: Option<String>,
    pub terminated_reason: Option<String>,
    pub pii_masked_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorConsentDto {
    pub id: String,
    pub term_id: String,
    pub term_type: String,
    pub term_version: String,
    pub agreed: bool,
    pub signature_name: Option<String>,
    pub agreed_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorRequestDetailDto {
    #[serde(flatten)]
    pub request: VisitorRequestDto,
    pub qr_pass_url: Option<String>,
    pub consents: Vec<VisitorConsentDto>,
    pub audit_logs: Vec<VisitorAuditLogDto>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateVisitorInviteRequest {
    pub site_id: String,
    pub zone_id: String,
    pub host_user_id: Option<String>,
    pub visitor_name: String,
    pub visitor_company: Option<String>,
    pub visitor_email: String,
    pub visitor_phone: String,
    pub purpose: String,
    pub visit_title: Option<String>,
    pub memo: Option<String>,
    pub vehicle_number: Option<String>,
    pub devices: Option<Vec<VisitorDeviceItem>>,
    pub planned_start_at: String,
    pub planned_end_at: String,
    pub book_facility: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateVisitorInviteRequest {
    pub visitor_name: Option<String>,
    pub visitor_company: Option<String>,
    pub visitor_email: Option<String>,
    pub visitor_phone: Option<String>,
    pub purpose: Option<String>,
    pub visit_title: Option<String>,
    pub memo: Option<String>,
    pub vehicle_number: Option<String>,
    pub devices: Option<Vec<VisitorDeviceItem>>,
    pub planned_start_at: Option<String>,
    pub planned_end_at: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorReasonBody {
    pub reason: String,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct MyVisitorListQuery {
    pub status: Option<String>,
    pub search: Option<String>,
}

fn fmt_dt(row: &sqlx::mysql::MySqlRow, col: &str) -> String {
    row.try_get::<NaiveDateTime, _>(col)
        .map(|d| d.format("%Y-%m-%dT%H:%M:%SZ").to_string())
        .unwrap_or_default()
}

fn fmt_opt_dt(row: &sqlx::mysql::MySqlRow, col: &str) -> Option<String> {
    row.try_get::<Option<NaiveDateTime>, _>(col)
        .ok()
        .flatten()
        .map(|d| d.format("%Y-%m-%dT%H:%M:%SZ").to_string())
}

fn parse_rfc3339_naive(s: &str) -> Result<NaiveDateTime, AppError> {
    DateTime::parse_from_rfc3339(s.trim())
        .map(|d| d.naive_utc())
        .map_err(|_| AppError::BadRequest(format!("올바른 날짜 형식이 아닙니다: {s}")))
}

fn map_request_row(r: &sqlx::mysql::MySqlRow) -> VisitorRequestDto {
    let devices_json: Option<String> = r.try_get("devices_json").ok().flatten();
    let devices = devices_json
        .as_deref()
        .and_then(|s| serde_json::from_str::<Vec<VisitorDeviceItem>>(s).ok())
        .unwrap_or_default();
    let companions_json: Option<String> = r.try_get("companions_json").ok().flatten();
    let companions = companions_json
        .as_deref()
        .and_then(|s| serde_json::from_str::<Vec<VisitorCompanionItem>>(s).ok())
        .unwrap_or_default();

    VisitorRequestDto {
        id: r.try_get("id").unwrap_or_default(),
        tenant_id: r.try_get("tenant_id").unwrap_or_default(),
        site_id: r.try_get("site_id").unwrap_or_default(),
        site_name: r.try_get("site_name").unwrap_or_default(),
        zone_id: r.try_get::<Option<String>, _>("zone_id").ok().flatten().unwrap_or_default(),
        zone_name: r.try_get::<Option<String>, _>("zone_name").ok().flatten().unwrap_or_default(),
        host_user_id: r.try_get::<Option<String>, _>("host_user_id").ok().flatten().unwrap_or_default(),
        host_name: r.try_get("host_name").unwrap_or_default(),
        host_email: r.try_get("host_email").unwrap_or_default(),
        requested_host_name: r.try_get("requested_host_name").ok().flatten(),
        reservation_code: r.try_get("reservation_code").unwrap_or_default(),
        visit_type: r.try_get("visit_type").unwrap_or_default(),
        status: r.try_get("status").unwrap_or_default(),
        approval_policy_snapshot: r.try_get("approval_policy_snapshot").unwrap_or_default(),
        host_approved_at: fmt_opt_dt(r, "host_approved_at"),
        security_approved_at: fmt_opt_dt(r, "security_approved_at"),
        visitor_name: r.try_get("visitor_name").unwrap_or_default(),
        visitor_company: r.try_get("visitor_company").ok().flatten(),
        visitor_position: r.try_get("visitor_position").ok().flatten(),
        visitor_email: r.try_get("visitor_email").unwrap_or_default(),
        visitor_phone: r.try_get("visitor_phone").unwrap_or_default(),
        purpose: r.try_get("purpose").unwrap_or_default(),
        visit_title: r.try_get("visit_title").ok().flatten(),
        memo: r.try_get("memo").ok().flatten(),
        companion_count: r.try_get("companion_count").unwrap_or(0),
        companions,
        vehicle_number: r.try_get("vehicle_number").ok().flatten(),
        devices,
        planned_start_at: fmt_dt(r, "planned_start_at"),
        planned_end_at: fmt_dt(r, "planned_end_at"),
        pass_badge_number: r.try_get("pass_badge_number").ok().flatten(),
        id_verified: r.try_get("id_verified").unwrap_or(false),
        devices_verified: r.try_get("devices_verified").unwrap_or(false),
        checked_in_at: fmt_opt_dt(r, "checked_in_at"),
        checked_out_at: fmt_opt_dt(r, "checked_out_at"),
        terminated_reason: r.try_get("terminated_reason").ok().flatten(),
        pii_masked_at: fmt_opt_dt(r, "pii_masked_at"),
        created_at: fmt_dt(r, "created_at"),
        updated_at: fmt_dt(r, "updated_at"),
    }
}

async fn has_staff_role(pool: &sqlx::MySqlPool, tenant_id: &str, user_id: &str, role_type: &str) -> bool {
    sqlx::query(
        "SELECT 1 FROM `visitor_staff_roles` WHERE `tenant_id` = ? AND `user_id` = ? AND `role_type` = ? LIMIT 1",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(role_type)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()
    .is_some()
}

async fn ensure_default_calendar_id(pool: &sqlx::MySqlPool, user_id: &str) -> Result<String, AppError> {
    if let Some(row) = sqlx::query(
        "SELECT `id` FROM `calendar` WHERE `user_id` = ? ORDER BY `is_default` DESC, `sort_order` ASC LIMIT 1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    {
        return Ok(row.try_get("id").unwrap_or_default());
    }
    let cal_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `calendar` (`id`, `user_id`, `name`, `color`, `type`, `is_default`, `is_visible`, `sort_order`)
         VALUES (?, ?, '내 일정', '#0284c7', 'PERSONAL', TRUE, TRUE, 0)",
    )
    .bind(&cal_id)
    .bind(user_id)
    .execute(pool)
    .await?;
    Ok(cal_id)
}

async fn sync_visitor_calendar_event(
    pool: &sqlx::MySqlPool,
    tenant_id: &str,
    request_id: &str,
    host_user_id: &str,
    site_id: &str,
    zone_id: &str,
    reservation_code: &str,
    visitor_name: &str,
    visitor_company: Option<&str>,
    visit_title: Option<&str>,
    purpose: &str,
    start_at: NaiveDateTime,
    end_at: NaiveDateTime,
) {
    let Ok(cal_id) = ensure_default_calendar_id(pool, host_user_id).await else {
        return;
    };
    let loc_row = sqlx::query(
        "SELECT s.`name` AS `site_name`, z.`name` AS `zone_name`
         FROM `facility_groups` s
         INNER JOIN `facilities` z ON z.`group_id` = s.`id`
         WHERE s.`id` = ? AND z.`id` = ? LIMIT 1",
    )
    .bind(site_id)
    .bind(zone_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();
    let location = loc_row
        .map(|r| {
            let s: String = r.try_get("site_name").unwrap_or_default();
            let z: String = r.try_get("zone_name").unwrap_or_default();
            format!("{s} / {z}")
        })
        .unwrap_or_default();

    let title = visit_title
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| match visitor_company.filter(|c| !c.trim().is_empty()) {
            Some(c) => format!("[방문] {visitor_name} ({c})"),
            None => format!("[방문] {visitor_name}"),
        });
    let description = format!("예약번호: {reservation_code}\n방문목적: {purpose}");

    let existing_ev: Option<String> = sqlx::query(
        "SELECT `calendar_event_id` FROM `visitor_requests` WHERE `id` = ? LIMIT 1",
    )
    .bind(request_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()
    .and_then(|r| r.try_get::<Option<String>, _>("calendar_event_id").ok().flatten());

    if let Some(ev_id) = existing_ev {
        let _ = sqlx::query(
            "UPDATE `calendar_event` SET `title` = ?, `description` = ?, `location` = ?, `start_at` = ?, `end_at` = ? WHERE `id` = ?",
        )
        .bind(&title)
        .bind(&description)
        .bind(&location)
        .bind(start_at)
        .bind(end_at)
        .bind(&ev_id)
        .execute(pool)
        .await;
    } else {
        let reminder_channel: String = sqlx::query_scalar::<_, Option<String>>(
            "SELECT `calendar_notify_channel` FROM `user` WHERE `id` = ? LIMIT 1",
        )
        .bind(host_user_id)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten()
        .flatten()
        .filter(|s| matches!(s.as_str(), "EMAIL" | "PUSH" | "BOTH"))
        .unwrap_or_else(|| "BOTH".to_string());

        let ev_id = uuid::Uuid::new_v4().to_string();
        if sqlx::query(
            "INSERT INTO `calendar_event` (`id`, `tenant_id`, `calendar_id`, `user_id`, `title`, `description`, `location`, `start_at`, `end_at`, `is_all_day`, `timezone`, `reminder_minutes_before`, `reminder_channel`)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, 'Asia/Seoul', 30, ?)",
        )
        .bind(&ev_id)
        .bind(tenant_id)
        .bind(&cal_id)
        .bind(host_user_id)
        .bind(&title)
        .bind(&description)
        .bind(&location)
        .bind(start_at)
        .bind(end_at)
        .bind(&reminder_channel)
        .execute(pool)
        .await
        .is_ok()
        {
            let _ = sqlx::query("UPDATE `visitor_requests` SET `calendar_event_id` = ? WHERE `id` = ?")
                .bind(&ev_id)
                .bind(request_id)
                .execute(pool)
                .await;
        }
    }
}

pub async fn delete_visitor_calendar_event(pool: &sqlx::MySqlPool, request_id: &str) {
    if let Ok(Some(row)) = sqlx::query(
        "SELECT `calendar_event_id` FROM `visitor_requests` WHERE `id` = ? LIMIT 1",
    )
    .bind(request_id)
    .fetch_optional(pool)
    .await
    {
        if let Ok(Some(ev_id)) = row.try_get::<Option<String>, _>("calendar_event_id") {
            let _ = sqlx::query("DELETE FROM `calendar_event` WHERE `id` = ?")
                .bind(&ev_id)
                .execute(pool)
                .await;
            let _ = sqlx::query("UPDATE `visitor_requests` SET `calendar_event_id` = NULL WHERE `id` = ?")
                .bind(request_id)
                .execute(pool)
                .await;
        }
    }
}

pub fn generate_reservation_code() -> String {
    let date_part = Utc::now().format("%Y%m%d").to_string();
    let suffix = &uuid::Uuid::new_v4().simple().to_string()[..4].to_uppercase();
    format!("VIS-{date_part}-{suffix}")
}

#[utoipa::path(
    get,
    path = "/api/desk/visitors/meta",
    tag = "DeskVisitor",
    responses((status = 200, description = "방문관리 메타 정보", body = VisitorMetaResponse)),
    security(("bearerAuth" = []))
)]
pub async fn desk_get_visitor_meta(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<VisitorMetaResponse>, AppError> {
    let site_rows = sqlx::query(
        "SELECT `id`, `tenant_id`, `name`, `description`, `is_active`, `sort_order`, `created_at`, `updated_at`
         FROM `facility_groups`
         WHERE `tenant_id` = ? AND `is_active` = TRUE AND `allow_visitor_management` = TRUE
         ORDER BY `sort_order` ASC",
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;
    let sites = site_rows
        .into_iter()
        .map(|r| VisitorSiteDto {
            id: r.try_get("id").unwrap_or_default(),
            tenant_id: r.try_get("tenant_id").unwrap_or_default(),
            name: r.try_get("name").unwrap_or_default(),
            code: None,
            address: None,
            description: r.try_get("description").ok().flatten(),
            is_active: r.try_get("is_active").unwrap_or(true),
            sort_order: r.try_get("sort_order").unwrap_or(0),
            created_at: fmt_dt(&r, "created_at"),
            updated_at: fmt_dt(&r, "updated_at"),
        })
        .collect();

    let zone_rows = sqlx::query(
        "SELECT z.`id`, z.`tenant_id`, z.`group_id` AS `site_id`, s.`name` AS `site_name`,
                z.`name`, z.`code`, z.`description`, (z.`status` = 'ACTIVE') AS `is_active`,
                z.`sort_order`, z.`created_at`, z.`updated_at`
         FROM `facilities` z
         INNER JOIN `facility_groups` s ON s.`id` = z.`group_id`
         WHERE z.`tenant_id` = ? AND z.`status` = 'ACTIVE' AND s.`is_active` = TRUE AND s.`allow_visitor_management` = TRUE
         ORDER BY s.`sort_order` ASC, z.`sort_order` ASC",
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;
    let zones = zone_rows
        .into_iter()
        .map(|r| VisitorZoneDto {
            id: r.try_get("id").unwrap_or_default(),
            tenant_id: r.try_get("tenant_id").unwrap_or_default(),
            site_id: r.try_get("site_id").unwrap_or_default(),
            site_name: r.try_get("site_name").ok().flatten(),
            name: r.try_get("name").unwrap_or_default(),
            code: r.try_get("code").ok().flatten(),
            security_level: "GENERAL".to_string(),
            description: r.try_get("description").ok().flatten(),
            is_active: r.try_get("is_active").unwrap_or(true),
            sort_order: r.try_get("sort_order").unwrap_or(0),
            created_at: fmt_dt(&r, "created_at"),
            updated_at: fmt_dt(&r, "updated_at"),
        })
        .collect();

    let is_admin = is_tenant_admin_role(&user.role);
    let is_security_approver =
        is_admin || has_staff_role(&state.db, &user.tenant_id, &user.id, "SECURITY_APPROVER").await;
    let is_receptionist =
        is_admin || has_staff_role(&state.db, &user.tenant_id, &user.id, "RECEPTIONIST").await;

    let pending_approval_count: i64 = sqlx::query(
        "SELECT COUNT(*) AS `cnt` FROM `visitor_requests`
         WHERE `tenant_id` = ? AND `status` = 'REQUESTED'
           AND (
             (`visit_type` = 'WALK_IN' AND `host_approved_at` IS NULL AND `host_user_id` = ?)
             OR (`visit_type` = 'WALK_IN' AND `host_approved_at` IS NOT NULL AND `approval_policy_snapshot` IN ('SECURITY_ONLY', 'HOST_AND_SECURITY') AND ? AND `security_approved_at` IS NULL)
             OR (`visit_type` <> 'WALK_IN' AND `approval_policy_snapshot` IN ('SECURITY_ONLY', 'HOST_AND_SECURITY') AND ? AND `security_approved_at` IS NULL)
             OR (`visit_type` <> 'WALK_IN' AND `approval_policy_snapshot` IN ('HOST_ONLY', 'AUTO') AND `host_user_id` = ? AND `host_approved_at` IS NULL)
           )",
    )
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(is_security_approver)
    .bind(is_security_approver)
    .bind(&user.id)
    .fetch_one(&state.db)
    .await?
    .try_get("cnt")
    .unwrap_or(0);

    let (require_device_declaration, allow_vehicle_registration, _) =
        crate::services::visitor_policy::resolve_global_visitor_settings(&state.db, &user.tenant_id)
            .await
            .unwrap_or((false, true, 180));

    Ok(Json(VisitorMetaResponse {
        sites,
        zones,
        is_security_approver,
        is_receptionist,
        pending_approval_count,
        require_device_declaration,
        allow_vehicle_registration,
    }))
}

#[utoipa::path(
    get,
    path = "/api/desk/visitors/requests",
    tag = "DeskVisitor",
    params(MyVisitorListQuery),
    responses((status = 200, description = "내 방문 초청/접견 목록", body = Vec<VisitorRequestDto>)),
    security(("bearerAuth" = []))
)]
pub async fn desk_list_my_visitors(
    user: AuthUser,
    State(state): State<AppState>,
    Query(q): Query<MyVisitorListQuery>,
) -> Result<Json<Vec<VisitorRequestDto>>, AppError> {
    let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT r.*, s.`name` AS `site_name`, z.`name` AS `zone_name`,
                COALESCE(u.`name`, '') AS `host_name`, COALESCE(u.`email`, '') AS `host_email`
         FROM `visitor_requests` r
         INNER JOIN `facility_groups` s ON s.`id` = r.`site_id`
         LEFT JOIN `facilities` z ON z.`id` = r.`zone_id`
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`
         WHERE r.`tenant_id` = ",
    );
    qb.push_bind(&user.tenant_id)
        .push(" AND (r.`host_user_id` = ")
        .push_bind(&user.id)
        .push(" OR r.`created_by` = ")
        .push_bind(&user.id)
        .push(")");

    if let Some(status) = q.status.as_deref().filter(|s| !s.is_empty() && *s != "ALL") {
        qb.push(" AND r.`status` = ").push_bind(status);
    }
    if let Some(search) = q.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let like = format!("%{search}%");
        qb.push(" AND (r.`visitor_name` LIKE ")
            .push_bind(like.clone())
            .push(" OR r.`visitor_company` LIKE ")
            .push_bind(like.clone())
            .push(" OR r.`reservation_code` LIKE ")
            .push_bind(like)
            .push(")");
    }
    qb.push(" ORDER BY r.`planned_start_at` DESC LIMIT 200");

    let rows = qb.build().fetch_all(&state.db).await?;
    Ok(Json(rows.iter().map(map_request_row).collect()))
}

#[utoipa::path(
    post,
    path = "/api/desk/visitors/requests",
    tag = "DeskVisitor",
    request_body = CreateVisitorInviteRequest,
    responses((status = 201, description = "방문 초청 등록", body = VisitorRequestDetailDto)),
    security(("bearerAuth" = []))
)]
pub async fn desk_create_visitor_request(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<CreateVisitorInviteRequest>,
) -> Result<(StatusCode, Json<VisitorRequestDetailDto>), AppError> {
    if body.visitor_name.trim().is_empty()
        || body.visitor_email.trim().is_empty()
        || body.visitor_phone.trim().is_empty()
        || body.purpose.trim().is_empty()
    {
        return Err(AppError::BadRequest("방문자 이름, 이메일, 연락처, 방문 목적은 필수입니다.".to_string()));
    }

    let start_at = parse_rfc3339_naive(&body.planned_start_at)?;
    let end_at = parse_rfc3339_naive(&body.planned_end_at)?;
    if end_at <= start_at {
        return Err(AppError::BadRequest("방문 종료 시각은 시작 시각보다 뒤여야 합니다.".to_string()));
    }

    let blacklisted = sqlx::query(
        "SELECT `reason` FROM `visitor_blacklist`
         WHERE `tenant_id` = ? AND `is_active` = TRUE
           AND (`visitor_email` = ? OR `visitor_phone` = ?)
         LIMIT 1",
    )
    .bind(&user.tenant_id)
    .bind(body.visitor_email.trim())
    .bind(body.visitor_phone.trim())
    .fetch_optional(&state.db)
    .await?;
    if blacklisted.is_some() {
        return Err(AppError::Forbidden("방문 제한 대상자(블랙리스트)로 등록되어 초청할 수 없습니다.".to_string()));
    }

    let valid_facility: Option<String> = sqlx::query_scalar(
        "SELECT f.`id`
         FROM `facilities` f
         INNER JOIN `facility_groups` fg ON fg.`id` = f.`group_id`
         WHERE f.`id` = ? AND f.`group_id` = ? AND f.`tenant_id` = ?
           AND f.`status` = 'ACTIVE' AND fg.`is_active` = TRUE AND fg.`allow_visitor_management` = TRUE
         LIMIT 1",
    )
    .bind(&body.zone_id)
    .bind(&body.site_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    if valid_facility.is_none() {
        return Err(AppError::BadRequest(
            "방문관리가 활성화된 그룹 및 운영 중인 시설만 선택할 수 있습니다.".to_string(),
        ));
    }

    let policy = resolve_effective_policy(&state.db, &user.tenant_id, &body.zone_id, "DEFAULT").await?;
    let devices = body.devices.unwrap_or_default();

    let initial_status = compute_initial_status(policy.approval_policy);
    let host_user_id = body
        .host_user_id
        .as_deref()
        .filter(|s| !s.is_empty())
        .unwrap_or(&user.id);
    let valid_facility: Option<String> = sqlx::query_scalar(
        "SELECT f.`id`
         FROM `facilities` f
         INNER JOIN `facility_groups` fg ON fg.`id` = f.`group_id`
         WHERE f.`id` = ? AND f.`group_id` = ? AND f.`tenant_id` = ?
           AND f.`status` = 'ACTIVE' AND fg.`is_active` = TRUE AND fg.`allow_visitor_management` = TRUE
         LIMIT 1",
    )
    .bind(&body.zone_id)
    .bind(&body.site_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    if valid_facility.is_none() {
        return Err(AppError::BadRequest(
            "방문관리가 활성화된 그룹 및 운영 중인 시설만 선택할 수 있습니다.".to_string(),
        ));
    }

    let id = uuid::Uuid::new_v4().to_string();
    let qr_token_id = uuid::Uuid::new_v4().simple().to_string();
    let reservation_code = generate_reservation_code();
    let devices_json = if devices.is_empty() {
        None
    } else {
        Some(serde_json::to_string(&devices).unwrap_or_default())
    };
    let vehicle = if policy.allow_vehicle_registration {
        body.vehicle_number.as_deref().map(str::trim).filter(|s| !s.is_empty())
    } else {
        None
    };

    let visit_title = body
        .visit_title
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let linked_booking_title = visit_title
        .map(str::to_string)
        .unwrap_or_else(|| match body.visitor_company.as_deref().map(str::trim).filter(|c| !c.is_empty()) {
            Some(c) => format!("[방문] {} ({c})", body.visitor_name.trim()),
            None => format!("[방문] {}", body.visitor_name.trim()),
        });

    let memo = body
        .memo
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let linked_booking_purpose = match memo {
        Some(m) => format!("{}\n{}", body.purpose.trim(), m),
        None => body.purpose.trim().to_string(),
    };

    let facility_booking_id = if body.book_facility.unwrap_or(false) {
        let (bid, _) = crate::services::cross_sync::create_facility_booking_linked(
            &state.db,
            &user.tenant_id,
            &body.zone_id,
            host_user_id,
            &linked_booking_title,
            Some(&linked_booking_purpose),
            start_at,
            end_at,
            None,
        )
        .await?;
        Some(bid)
    } else {
        None
    };

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "INSERT INTO `visitor_requests` (
            `id`, `tenant_id`, `site_id`, `zone_id`, `host_user_id`, `created_by`,
            `reservation_code`, `visit_type`, `status`, `approval_policy_snapshot`,
            `visitor_name`, `visitor_company`, `visitor_email`, `visitor_phone`,
            `purpose`, `visit_title`, `memo`, `vehicle_number`, `devices_json`, `planned_start_at`, `planned_end_at`, `qr_token_id`, `facility_booking_id`
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'INVITED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&body.site_id)
    .bind(&body.zone_id)
    .bind(host_user_id)
    .bind(&user.id)
    .bind(&reservation_code)
    .bind(initial_status.as_str())
    .bind(policy.approval_policy.as_str())
    .bind(body.visitor_name.trim())
    .bind(body.visitor_company.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.visitor_email.trim())
    .bind(body.visitor_phone.trim())
    .bind(body.purpose.trim())
    .bind(visit_title)
    .bind(memo)
    .bind(vehicle)
    .bind(&devices_json)
    .bind(start_at)
    .bind(end_at)
    .bind(&qr_token_id)
    .bind(&facility_booking_id)
    .execute(&mut *tx)
    .await?;

    let log_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_id`, `actor_role`, `action`, `to_status`)
         VALUES (?, ?, ?, ?, 'HOST', 'CREATED', ?)",
    )
    .bind(&log_id)
    .bind(&user.tenant_id)
    .bind(&id)
    .bind(&user.id)
    .bind(initial_status.as_str())
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    sync_visitor_calendar_event(
        &state.db,
        &user.tenant_id,
        &id,
        host_user_id,
        &body.site_id,
        &body.zone_id,
        &reservation_code,
        body.visitor_name.trim(),
        body.visitor_company.as_deref(),
        visit_title,
        body.purpose.trim(),
        start_at,
        end_at,
    )
    .await;

    let detail = fetch_visitor_detail(&state, &user.tenant_id, &id).await?;
    let pass_url = detail.qr_pass_url.clone();
    let st_notif = state.clone();
    let req_id_notif = id.clone();
    tokio::spawn(async move {
        if initial_status == VisitorStatus::Approved {
            crate::services::visitor_notifier::notify_visitor_approved(st_notif, req_id_notif, pass_url).await;
        } else {
            crate::services::visitor_notifier::notify_visitor_invited(st_notif, req_id_notif, pass_url).await;
        }
    });
    Ok((StatusCode::CREATED, Json(detail)))
}

async fn fetch_visitor_detail(
    state: &AppState,
    tenant_id: &str,
    id: &str,
) -> Result<VisitorRequestDetailDto, AppError> {
    let row = sqlx::query(
        "SELECT r.*, s.`name` AS `site_name`, z.`name` AS `zone_name`,
                COALESCE(u.`name`, '') AS `host_name`, COALESCE(u.`email`, '') AS `host_email`
         FROM `visitor_requests` r
         INNER JOIN `facility_groups` s ON s.`id` = r.`site_id`
         LEFT JOIN `facilities` z ON z.`id` = r.`zone_id`
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`
         WHERE r.`id` = ? AND r.`tenant_id` = ? LIMIT 1",
    )
    .bind(id)
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("방문 예약을 찾을 수 없습니다.".to_string()))?;

    let qr_token_id: Option<String> = row.try_get("qr_token_id").ok().flatten();
    let planned_end: NaiveDateTime = row.try_get("planned_end_at").unwrap_or_else(|_| Utc::now().naive_utc());
    let qr_pass_url = qr_token_id.and_then(|jti| {
        issue_visitor_pass_token(&state.config.auth.jwt_secret, id, tenant_id, &jti, planned_end)
            .ok()
            .map(|t| format!("/visitor/pass/{t}"))
    });

    let consent_rows = sqlx::query(
        "SELECT * FROM `visitor_consents` WHERE `request_id` = ? ORDER BY `agreed_at` ASC",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let consents = consent_rows
        .into_iter()
        .map(|c| VisitorConsentDto {
            id: c.try_get("id").unwrap_or_default(),
            term_id: c.try_get("term_id").unwrap_or_default(),
            term_type: c.try_get("term_type").unwrap_or_default(),
            term_version: c.try_get("term_version").unwrap_or_default(),
            agreed: c.try_get("agreed").unwrap_or(true),
            signature_name: c.try_get("signature_name").ok().flatten(),
            agreed_at: fmt_dt(&c, "agreed_at"),
        })
        .collect();

    let log_rows = sqlx::query(
        "SELECT l.*, u.`name` AS `actor_name`
         FROM `visitor_audit_logs` l
         LEFT JOIN `user` u ON u.`id` = l.`actor_id`
         WHERE l.`request_id` = ? ORDER BY l.`created_at` ASC",
    )
    .bind(id)
    .fetch_all(&state.db)
    .await?;
    let audit_logs = log_rows
        .into_iter()
        .map(|l| VisitorAuditLogDto {
            id: l.try_get("id").unwrap_or_default(),
            request_id: l.try_get("request_id").unwrap_or_default(),
            actor_id: l.try_get("actor_id").ok().flatten(),
            actor_name: l.try_get("actor_name").ok().flatten(),
            actor_role: l.try_get("actor_role").unwrap_or_default(),
            action: l.try_get("action").unwrap_or_default(),
            from_status: l.try_get("from_status").ok().flatten(),
            to_status: l.try_get("to_status").ok().flatten(),
            reason: l.try_get("reason").ok().flatten(),
            created_at: fmt_dt(&l, "created_at"),
        })
        .collect();

    Ok(VisitorRequestDetailDto {
        request: map_request_row(&row),
        qr_pass_url,
        consents,
        audit_logs,
    })
}

#[utoipa::path(
    get,
    path = "/api/desk/visitors/requests/{id}",
    tag = "DeskVisitor",
    params(("id" = String, Path, description = "방문 예약 ID")),
    responses((status = 200, description = "방문 예약 상세", body = VisitorRequestDetailDto)),
    security(("bearerAuth" = []))
)]
pub async fn desk_get_visitor_request(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<VisitorRequestDetailDto>, AppError> {
    let detail = fetch_visitor_detail(&state, &user.tenant_id, &id).await?;
    let st_notif = state.clone();
    let req_id_notif = id.clone();
    tokio::spawn(async move {
        crate::services::visitor_notifier::notify_host_walk_in_request(st_notif, req_id_notif).await;
    });
    Ok(Json(detail))
}

#[utoipa::path(
    patch,
    path = "/api/desk/visitors/requests/{id}",
    tag = "DeskVisitor",
    params(("id" = String, Path, description = "방문 예약 ID")),
    request_body = UpdateVisitorInviteRequest,
    responses((status = 200, description = "방문 예약 수정", body = VisitorRequestDetailDto)),
    security(("bearerAuth" = []))
)]
pub async fn desk_update_visitor_request(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<UpdateVisitorInviteRequest>,
) -> Result<Json<VisitorRequestDetailDto>, AppError> {
    let row = sqlx::query(
        "SELECT `host_user_id`, `created_by`, `status`, `facility_booking_id` FROM `visitor_requests` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("방문 예약을 찾을 수 없습니다.".to_string()))?;

    let host_id: String = row.try_get("host_user_id").unwrap_or_default();
    let created_by: Option<String> = row.try_get("created_by").ok().flatten();
    if host_id != user.id && created_by.as_deref() != Some(user.id.as_str()) && !is_tenant_admin_role(&user.role) {
        return Err(AppError::Forbidden("본인의 방문 초청만 수정할 수 있습니다.".to_string()));
    }
    let status: String = row.try_get("status").unwrap_or_default();
    if status != "REQUESTED" && status != "APPROVED" {
        return Err(AppError::Conflict("체크인 처리되었거나 종료된 방문은 수정할 수 없습니다.".to_string()));
    }

    let start_at = body.planned_start_at.as_deref().map(parse_rfc3339_naive).transpose()?;
    let end_at = body.planned_end_at.as_deref().map(parse_rfc3339_naive).transpose()?;
    let devices_json = body
        .devices
        .map(|d| serde_json::to_string(&d).unwrap_or_default());

    sqlx::query(
        "UPDATE `visitor_requests`
         SET `visitor_name` = COALESCE(?, `visitor_name`),
             `visitor_company` = COALESCE(?, `visitor_company`),
             `visitor_email` = COALESCE(?, `visitor_email`),
             `visitor_phone` = COALESCE(?, `visitor_phone`),
             `purpose` = COALESCE(?, `purpose`),
             `visit_title` = COALESCE(?, `visit_title`),
             `memo` = COALESCE(?, `memo`),
             `vehicle_number` = COALESCE(?, `vehicle_number`),
             `devices_json` = COALESCE(?, `devices_json`),
             `planned_start_at` = COALESCE(?, `planned_start_at`),
             `planned_end_at` = COALESCE(?, `planned_end_at`)
         WHERE `id` = ?",
    )
    .bind(body.visitor_name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.visitor_company.as_deref().map(str::trim))
    .bind(body.visitor_email.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.visitor_phone.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.purpose.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.visit_title.as_deref().map(str::trim))
    .bind(body.memo.as_deref().map(str::trim))
    .bind(body.vehicle_number.as_deref().map(str::trim))
    .bind(devices_json)
    .bind(start_at)
    .bind(end_at)
    .bind(&id)
    .execute(&state.db)
    .await?;

    let detail = fetch_visitor_detail(&state, &user.tenant_id, &id).await?;
    if let (Ok(s_dt), Ok(e_dt)) = (
        parse_rfc3339_naive(&detail.request.planned_start_at),
        parse_rfc3339_naive(&detail.request.planned_end_at),
    ) {
        sync_visitor_calendar_event(
            &state.db,
            &user.tenant_id,
            &id,
            &detail.request.host_user_id,
            &detail.request.site_id,
            &detail.request.zone_id,
            &detail.request.reservation_code,
            &detail.request.visitor_name,
            detail.request.visitor_company.as_deref(),
            detail.request.visit_title.as_deref(),
            &detail.request.purpose,
            s_dt,
            e_dt,
        )
        .await;
    }

    Ok(Json(detail))
}

#[utoipa::path(
    post,
    path = "/api/desk/visitors/requests/{id}/cancel",
    tag = "DeskVisitor",
    params(("id" = String, Path, description = "방문 예약 ID")),
    request_body = VisitorReasonBody,
    responses((status = 200, description = "방문 취소")),
    security(("bearerAuth" = []))
)]
pub async fn desk_cancel_visitor_request(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<VisitorReasonBody>,
) -> Result<Json<serde_json::Value>, AppError> {
    let reason = body.reason.trim();
    if reason.is_empty() {
        return Err(AppError::BadRequest("취소 사유를 반드시 입력해 주세요.".to_string()));
    }

    let row = sqlx::query(
        "SELECT `host_user_id`, `created_by`, `status`, `facility_booking_id` FROM `visitor_requests` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("방문 예약을 찾을 수 없습니다.".to_string()))?;

    let host_id: String = row.try_get("host_user_id").unwrap_or_default();
    let created_by: Option<String> = row.try_get("created_by").ok().flatten();
    if host_id != user.id && created_by.as_deref() != Some(user.id.as_str()) && !is_tenant_admin_role(&user.role) {
        return Err(AppError::Forbidden("본인의 방문 초청만 취소할 수 있습니다.".to_string()));
    }

    let current_str: String = row.try_get("status").unwrap_or_default();
    let current = VisitorStatus::parse(&current_str)
        .ok_or_else(|| AppError::Internal("알 수 없는 방문 상태입니다.".to_string()))?;
    validate_transition(current, VisitorStatus::Cancelled)?;

    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE `visitor_requests` SET `status` = 'CANCELLED', `terminated_reason` = ? WHERE `id` = ?")
        .bind(reason)
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_id`, `actor_role`, `action`, `from_status`, `to_status`, `reason`)
         VALUES (?, ?, ?, ?, 'HOST', 'CANCELLED', ?, 'CANCELLED', ?)",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(&user.tenant_id)
    .bind(&id)
    .bind(&user.id)
    .bind(current.as_str())
    .bind(reason)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    if let Some(fb_id) = row.try_get::<Option<String>, _>("facility_booking_id").ok().flatten() {
        crate::services::cross_sync::cancel_linked_facility_from_visitor(
            &state.db,
            &user.tenant_id,
            &user.id,
            &fb_id,
            &format!("연동된 방문 초청 취소 ({reason})"),
        )
        .await;
    }

    delete_visitor_calendar_event(&state.db, &id).await;

    let st_notif = state.clone();
    let req_id_notif = id.clone();
    let reason_notif = reason.to_string();
    tokio::spawn(async move {
        crate::services::visitor_notifier::notify_visitor_terminated(st_notif, req_id_notif, "취소", reason_notif).await;
    });

    Ok(Json(serde_json::json!({ "ok": true, "status": "CANCELLED" })))
}

#[utoipa::path(
    get,
    path = "/api/desk/visitors/approvals",
    tag = "DeskVisitor",
    responses((status = 200, description = "승인 대기 목록", body = Vec<VisitorRequestDto>)),
    security(("bearerAuth" = []))
)]
pub async fn desk_list_pending_visitor_approvals(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<VisitorRequestDto>>, AppError> {
    let is_sec = is_tenant_admin_role(&user.role)
        || has_staff_role(&state.db, &user.tenant_id, &user.id, "SECURITY_APPROVER").await;

    let rows = sqlx::query(
        "SELECT r.*, s.`name` AS `site_name`, z.`name` AS `zone_name`,
                COALESCE(u.`name`, '') AS `host_name`, COALESCE(u.`email`, '') AS `host_email`
         FROM `visitor_requests` r
         INNER JOIN `facility_groups` s ON s.`id` = r.`site_id`
         LEFT JOIN `facilities` z ON z.`id` = r.`zone_id`
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`
         WHERE r.`tenant_id` = ? AND r.`status` = 'REQUESTED'
           AND (
             (r.`visit_type` = 'WALK_IN' AND r.`host_approved_at` IS NULL AND r.`host_user_id` = ?)
             OR (r.`visit_type` = 'WALK_IN' AND r.`host_approved_at` IS NOT NULL AND r.`approval_policy_snapshot` IN ('SECURITY_ONLY', 'HOST_AND_SECURITY') AND ? AND r.`security_approved_at` IS NULL)
             OR (r.`visit_type` <> 'WALK_IN' AND r.`approval_policy_snapshot` IN ('SECURITY_ONLY', 'HOST_AND_SECURITY') AND ? AND r.`security_approved_at` IS NULL)
             OR (r.`visit_type` <> 'WALK_IN' AND r.`approval_policy_snapshot` IN ('HOST_ONLY', 'AUTO') AND r.`host_user_id` = ? AND r.`host_approved_at` IS NULL)
           )
         ORDER BY r.`planned_start_at` ASC",
    )
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(is_sec)
    .bind(is_sec)
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;

    Ok(Json(rows.iter().map(map_request_row).collect()))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorApproveBody {
    pub site_id: Option<String>,
    pub zone_id: Option<String>,
}

#[utoipa::path(
    post,
    path = "/api/desk/visitors/requests/{id}/approve",
    tag = "DeskVisitor",
    params(("id" = String, Path, description = "방문 예약 ID")),
    request_body = Option<VisitorApproveBody>,
    responses((status = 200, description = "방문 승인")),
    security(("bearerAuth" = []))
)]
pub async fn desk_approve_visitor_request(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    body: Option<Json<VisitorApproveBody>>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query(
        "SELECT `visit_type`, `status`, `host_user_id`, `site_id`, `zone_id`, `approval_policy_snapshot`, `host_approved_at`, `security_approved_at`
         FROM `visitor_requests` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("방문 예약을 찾을 수 없습니다.".to_string()))?;

    let current_str: String = row.try_get("status").unwrap_or_default();
    let current = VisitorStatus::parse(&current_str)
        .ok_or_else(|| AppError::Internal("알 수 없는 방문 상태입니다.".to_string()))?;
    if current != VisitorStatus::Requested {
        return Err(AppError::Conflict("승인 대기(REQUESTED) 상태의 방문만 승인할 수 있습니다.".to_string()));
    }

    let host_user_id: String = row
        .try_get::<Option<String>, _>("host_user_id")
        .ok()
        .flatten()
        .unwrap_or_default();
    let current_site_id: String = row.try_get("site_id").unwrap_or_default();
    let mut assigned_site_id = current_site_id.clone();
    let mut assigned_zone_id: Option<String> = row.try_get("zone_id").ok().flatten();
    let mut zone_updated = false;

    if let Some(Json(ref approve_body)) = body {
        if let Some(z_id) = approve_body.zone_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            let fac_site_id: Option<String> = sqlx::query_scalar(
                "SELECT f.`group_id`
                 FROM `facilities` f
                 INNER JOIN `facility_groups` fg ON fg.`id` = f.`group_id`
                 WHERE f.`id` = ? AND f.`tenant_id` = ?
                   AND f.`status` = 'ACTIVE' AND fg.`is_active` = TRUE AND fg.`allow_visitor_management` = TRUE
                 LIMIT 1",
            )
            .bind(z_id)
            .bind(&user.tenant_id)
            .fetch_optional(&state.db)
            .await?;

            let Some(resolved_site_id) = fac_site_id else {
                return Err(AppError::BadRequest(
                    "방문관리가 활성화된 그룹 및 운영 중인 접견 시설만 지정할 수 있습니다.".to_string(),
                ));
            };
            if let Some(req_site_id) = approve_body.site_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
                if req_site_id != resolved_site_id {
                    return Err(AppError::BadRequest("선택한 사업장과 접견 시설이 일치하지 않습니다.".to_string()));
                }
            }
            assigned_site_id = resolved_site_id;
            assigned_zone_id = Some(z_id.to_string());
            zone_updated = true;
        }
    }
    let visit_type: String = row.try_get("visit_type").unwrap_or_else(|_| "INVITED".to_string());
    let policy_str: String = row.try_get("approval_policy_snapshot").unwrap_or_default();
    let policy = VisitorApprovalPolicy::parse(&policy_str).unwrap_or(VisitorApprovalPolicy::Auto);
    let mut host_approved = row.try_get::<Option<NaiveDateTime>, _>("host_approved_at").ok().flatten().is_some();
    let mut sec_approved = row.try_get::<Option<NaiveDateTime>, _>("security_approved_at").ok().flatten().is_some();

    let is_sec = is_tenant_admin_role(&user.role)
        || has_staff_role(&state.db, &user.tenant_id, &user.id, "SECURITY_APPROVER").await;
    let is_host = host_user_id == user.id || is_tenant_admin_role(&user.role);

    let mut actor_role = "SECURITY";
    let mut action = "SECURITY_APPROVED";
    let mut set_host = false;
    let mut set_sec = false;
    let mut updated_policy_snapshot: Option<&'static str> = None;

    let next_status = if visit_type == "WALK_IN" {
        if !host_approved {
            if !is_host {
                return Err(AppError::Forbidden("현장 방문은 지정된 접견인이 먼저 승인해야 합니다.".to_string()));
            }
            set_host = true;
            actor_role = "HOST";
            action = "HOST_APPROVED";

            let eff = crate::services::visitor_policy::resolve_effective_policy(
                &state.db,
                &user.tenant_id,
                assigned_zone_id.as_deref().unwrap_or(""),
                "DEFAULT",
            )
            .await
            .unwrap_or_default();
            if matches!(
                eff.approval_policy,
                VisitorApprovalPolicy::SecurityOnly | VisitorApprovalPolicy::HostAndSecurity
            ) {
                updated_policy_snapshot = Some("SECURITY_ONLY");
                VisitorStatus::Requested
            } else {
                updated_policy_snapshot = Some("HOST_ONLY");
                VisitorStatus::Approved
            }
        } else if is_sec && !sec_approved {
            set_sec = true;
            VisitorStatus::Approved
        } else {
            return Err(AppError::Forbidden("보안담당자 승인 권한이 없거나 이미 승인 처리되었습니다.".to_string()));
        }
    } else {
        if matches!(policy, VisitorApprovalPolicy::SecurityOnly | VisitorApprovalPolicy::HostAndSecurity) {
            if is_sec && !sec_approved {
                sec_approved = true;
                set_sec = true;
            } else {
                return Err(AppError::Forbidden("보안담당자 승인 권한이 없거나 이미 승인 처리되었습니다.".to_string()));
            }
        } else if is_host && !host_approved {
            host_approved = true;
            set_host = true;
            actor_role = "HOST";
            action = "HOST_APPROVED";
        } else if is_sec && !sec_approved {
            sec_approved = true;
            set_sec = true;
        } else {
            return Err(AppError::Forbidden("방문 승인 권한이 없거나 이미 승인 처리되었습니다.".to_string()));
        }
        compute_approval_next_status(policy, host_approved, sec_approved)
    };

    let mut tx = state.db.begin().await?;
    if let Some(new_pol) = updated_policy_snapshot {
        sqlx::query("UPDATE `visitor_requests` SET `approval_policy_snapshot` = ? WHERE `id` = ?")
            .bind(new_pol)
            .bind(&id)
            .execute(&mut *tx)
            .await?;
    }
    if zone_updated {
        sqlx::query("UPDATE `visitor_requests` SET `site_id` = ?, `zone_id` = ? WHERE `id` = ?")
            .bind(&assigned_site_id)
            .bind(&assigned_zone_id)
            .bind(&id)
            .execute(&mut *tx)
            .await?;
    }
    if set_host {
        sqlx::query(
            "UPDATE `visitor_requests` SET `host_approved_by` = ?, `host_approved_at` = NOW(6), `status` = ? WHERE `id` = ?",
        )
        .bind(&user.id)
        .bind(next_status.as_str())
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    }
    if set_sec {
        sqlx::query(
            "UPDATE `visitor_requests` SET `security_approved_by` = ?, `security_approved_at` = NOW(6), `status` = ? WHERE `id` = ?",
        )
        .bind(&user.id)
        .bind(next_status.as_str())
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    }

    sqlx::query(
        "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_id`, `actor_role`, `action`, `from_status`, `to_status`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(&user.tenant_id)
    .bind(&id)
    .bind(&user.id)
    .bind(actor_role)
    .bind(action)
    .bind(current.as_str())
    .bind(next_status.as_str())
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    if next_status == VisitorStatus::Approved {
        if let Ok(detail) = fetch_visitor_detail(&state, &user.tenant_id, &id).await {
            if let (Some(z_id), Ok(s_dt), Ok(e_dt)) = (
                assigned_zone_id.as_deref().filter(|s| !s.is_empty()),
                parse_rfc3339_naive(&detail.request.planned_start_at),
                parse_rfc3339_naive(&detail.request.planned_end_at),
            ) {
                sync_visitor_calendar_event(
                    &state.db,
                    &user.tenant_id,
                    &id,
                    &detail.request.host_user_id,
                    &assigned_site_id,
                    z_id,
                    &detail.request.reservation_code,
                    &detail.request.visitor_name,
                    detail.request.visitor_company.as_deref(),
                    detail.request.visit_title.as_deref(),
                    &detail.request.purpose,
                    s_dt,
                    e_dt,
                )
                .await;
            }
            let st_notif = state.clone();
            let req_id_notif = id.clone();
            let pass_url = detail.qr_pass_url;
            let is_walk_in = detail.request.visit_type == "WALK_IN";
            tokio::spawn(async move {
                crate::services::visitor_notifier::notify_visitor_approved(st_notif.clone(), req_id_notif.clone(), pass_url).await;
                if is_walk_in {
                    crate::services::visitor_notifier::notify_reception_decision(st_notif, req_id_notif, true, None).await;
                }
            });
        }
    }

    Ok(Json(serde_json::json!({ "ok": true, "status": next_status.as_str() })))
}

#[utoipa::path(
    post,
    path = "/api/desk/visitors/requests/{id}/reject",
    tag = "DeskVisitor",
    params(("id" = String, Path, description = "방문 예약 ID")),
    request_body = VisitorReasonBody,
    responses((status = 200, description = "방문 반려")),
    security(("bearerAuth" = []))
)]
pub async fn desk_reject_visitor_request(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<VisitorReasonBody>,
) -> Result<Json<serde_json::Value>, AppError> {
    let reason = body.reason.trim();
    if reason.is_empty() {
        return Err(AppError::BadRequest("반려 사유를 반드시 입력해 주세요.".to_string()));
    }

    let row = sqlx::query(
        "SELECT `status`, `host_user_id` FROM `visitor_requests` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("방문 예약을 찾을 수 없습니다.".to_string()))?;

    let host_user_id: String = row
        .try_get::<Option<String>, _>("host_user_id")
        .ok()
        .flatten()
        .unwrap_or_default();
    let is_sec = is_tenant_admin_role(&user.role)
        || has_staff_role(&state.db, &user.tenant_id, &user.id, "SECURITY_APPROVER").await;
    if host_user_id != user.id && !is_sec {
        return Err(AppError::Forbidden("방문 반려 권한이 없습니다.".to_string()));
    }

    let current_str: String = row.try_get("status").unwrap_or_default();
    let current = VisitorStatus::parse(&current_str)
        .ok_or_else(|| AppError::Internal("알 수 없는 방문 상태입니다.".to_string()))?;
    validate_transition(current, VisitorStatus::Rejected)?;

    let actor_role = if host_user_id == user.id { "HOST" } else { "SECURITY" };

    let mut tx = state.db.begin().await?;
    sqlx::query("UPDATE `visitor_requests` SET `status` = 'REJECTED', `terminated_reason` = ? WHERE `id` = ?")
        .bind(reason)
        .bind(&id)
        .execute(&mut *tx)
        .await?;
    sqlx::query(
        "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_id`, `actor_role`, `action`, `from_status`, `to_status`, `reason`)
         VALUES (?, ?, ?, ?, ?, 'REJECTED', ?, 'REJECTED', ?)",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(&user.tenant_id)
    .bind(&id)
    .bind(&user.id)
    .bind(actor_role)
    .bind(current.as_str())
    .bind(reason)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    if let Some(fb_id) = row.try_get::<Option<String>, _>("facility_booking_id").ok().flatten() {
        crate::services::cross_sync::cancel_linked_facility_from_visitor(
            &state.db,
            &user.tenant_id,
            &user.id,
            &fb_id,
            &format!("연동된 방문 초청 취소 ({reason})"),
        )
        .await;
    }

    delete_visitor_calendar_event(&state.db, &id).await;

    let st_notif = state.clone();
    let req_id_notif = id.clone();
    let reason_notif = reason.to_string();
    tokio::spawn(async move {
        crate::services::visitor_notifier::notify_visitor_terminated(st_notif.clone(), req_id_notif.clone(), "반려", reason_notif.clone()).await;
        crate::services::visitor_notifier::notify_reception_decision(st_notif, req_id_notif, false, Some(reason_notif)).await;
    });

    Ok(Json(serde_json::json!({ "ok": true, "status": "REJECTED" })))
}


// ==========================================
// 2. 안내데스크(리셉션) 입·퇴실 및 Walk-in (VIS-8)
// ==========================================

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct ReceptionDashboardQuery {
    pub date: Option<String>,
    pub site_id: Option<String>,
    pub status: Option<String>,
    pub search: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReceptionDashboardSummaryDto {
    pub date: String,
    pub expected_count: i64,
    pub checked_in_count: i64,
    pub checked_out_count: i64,
    pub no_show_count: i64,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReceptionDashboardResponse {
    pub summary: ReceptionDashboardSummaryDto,
    pub items: Vec<VisitorRequestDto>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorCheckInBody {
    pub pass_badge_number: Option<String>,
    pub id_verified: bool,
    pub devices_verified: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkInCreateBody {
    pub site_id: String,
    pub zone_id: String,
    pub host_user_id: String,
    pub visitor_name: String,
    pub visitor_company: Option<String>,
    pub visitor_email: String,
    pub visitor_phone: String,
    pub purpose: String,
    pub vehicle_number: Option<String>,
    pub devices: Option<Vec<VisitorDeviceItem>>,
    pub pass_badge_number: Option<String>,
    pub id_verified: bool,
    pub devices_verified: bool,
}

#[utoipa::path(
    get,
    path = "/api/desk/visitors/reception/dashboard",
    tag = "DeskVisitor",
    params(ReceptionDashboardQuery),
    responses((status = 200, description = "안내데스크 당일 방문 현황", body = ReceptionDashboardResponse)),
    security(("bearerAuth" = []))
)]
pub async fn reception_dashboard(
    crate::middleware::auth::VisitorReceptionUser(user): crate::middleware::auth::VisitorReceptionUser,
    State(state): State<AppState>,
    Query(q): Query<ReceptionDashboardQuery>,
) -> Result<Json<ReceptionDashboardResponse>, AppError> {
    let target_date = q
        .date
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            let kst = chrono::FixedOffset::east_opt(9 * 3600).unwrap();
            Utc::now().with_timezone(&kst).format("%Y-%m-%d").to_string()
        });

    let mut sum_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT
            CAST(COALESCE(SUM(CASE WHEN `status` IN ('REQUESTED', 'APPROVED') THEN 1 ELSE 0 END), 0) AS SIGNED) AS `expected_cnt`,
            CAST(COALESCE(SUM(CASE WHEN `status` = 'CHECKED_IN' THEN 1 ELSE 0 END), 0) AS SIGNED) AS `checked_in_cnt`,
            CAST(COALESCE(SUM(CASE WHEN `status` = 'CHECKED_OUT' THEN 1 ELSE 0 END), 0) AS SIGNED) AS `checked_out_cnt`,
            CAST(COALESCE(SUM(CASE WHEN `status` = 'NO_SHOW' THEN 1 ELSE 0 END), 0) AS SIGNED) AS `no_show_cnt`
         FROM `visitor_requests`
         WHERE `tenant_id` = ",
    );
    sum_qb
        .push_bind(&user.tenant_id)
        .push(" AND DATE(CONVERT_TZ(`planned_start_at`, '+00:00', '+09:00')) = ")
        .push_bind(&target_date);
    if let Some(site_id) = q.site_id.as_deref().filter(|s| !s.is_empty()) {
        sum_qb.push(" AND `site_id` = ").push_bind(site_id);
    }
    let sum_row = sum_qb.build().fetch_one(&state.db).await?;
    let summary = ReceptionDashboardSummaryDto {
        date: target_date.clone(),
        expected_count: sum_row.try_get::<i64, _>("expected_cnt").unwrap_or(0),
        checked_in_count: sum_row.try_get::<i64, _>("checked_in_cnt").unwrap_or(0),
        checked_out_count: sum_row.try_get::<i64, _>("checked_out_cnt").unwrap_or(0),
        no_show_count: sum_row.try_get::<i64, _>("no_show_cnt").unwrap_or(0),
    };

    let mut list_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT r.*, s.`name` AS `site_name`, z.`name` AS `zone_name`,
                COALESCE(u.`name`, '') AS `host_name`, COALESCE(u.`email`, '') AS `host_email`
         FROM `visitor_requests` r
         INNER JOIN `facility_groups` s ON s.`id` = r.`site_id`
         LEFT JOIN `facilities` z ON z.`id` = r.`zone_id`
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`
         WHERE r.`tenant_id` = ",
    );
    list_qb
        .push_bind(&user.tenant_id)
        .push(" AND DATE(CONVERT_TZ(r.`planned_start_at`, '+00:00', '+09:00')) = ")
        .push_bind(&target_date);
    if let Some(site_id) = q.site_id.as_deref().filter(|s| !s.is_empty()) {
        list_qb.push(" AND r.`site_id` = ").push_bind(site_id);
    }
    if let Some(status) = q.status.as_deref().filter(|s| !s.is_empty() && *s != "ALL") {
        list_qb.push(" AND r.`status` = ").push_bind(status);
    }
    if let Some(search) = q.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let like = format!("%{search}%");
        list_qb
            .push(" AND (r.`visitor_name` LIKE ")
            .push_bind(like.clone())
            .push(" OR r.`reservation_code` LIKE ")
            .push_bind(like.clone())
            .push(" OR r.`visitor_company` LIKE ")
            .push_bind(like)
            .push(")");
    }
    list_qb.push(" ORDER BY r.`planned_start_at` ASC LIMIT 300");

    let rows = list_qb.build().fetch_all(&state.db).await?;
    let items = rows.iter().map(map_request_row).collect();
    Ok(Json(ReceptionDashboardResponse { summary, items }))
}

#[utoipa::path(
    post,
    path = "/api/desk/visitors/reception/{id}/check-in",
    tag = "DeskVisitor",
    params(("id" = String, Path, description = "방문 예약 ID")),
    request_body = VisitorCheckInBody,
    responses((status = 200, description = "체크인 처리")),
    security(("bearerAuth" = []))
)]
pub async fn reception_check_in(
    crate::middleware::auth::VisitorReceptionUser(user): crate::middleware::auth::VisitorReceptionUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<VisitorCheckInBody>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query(
        "SELECT `status` FROM `visitor_requests` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("방문 예약을 찾을 수 없습니다.".to_string()))?;

    let current_str: String = row.try_get("status").unwrap_or_default();
    let current = VisitorStatus::parse(&current_str)
        .ok_or_else(|| AppError::Internal("알 수 없는 방문 상태입니다.".to_string()))?;
    validate_transition(current, VisitorStatus::CheckedIn)?;

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "UPDATE `visitor_requests`
         SET `status` = 'CHECKED_IN', `pass_badge_number` = ?, `id_verified` = ?, `devices_verified` = ?,
             `checked_in_at` = NOW(6), `checked_in_by` = ?
         WHERE `id` = ?",
    )
    .bind(body.pass_badge_number.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.id_verified)
    .bind(body.devices_verified)
    .bind(&user.id)
    .bind(&id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_id`, `actor_role`, `action`, `from_status`, `to_status`)
         VALUES (?, ?, ?, ?, 'RECEPTION', 'CHECKED_IN', ?, 'CHECKED_IN')",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(&user.tenant_id)
    .bind(&id)
    .bind(&user.id)
    .bind(current.as_str())
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    let st_notif = state.clone();
    let req_id_notif = id.clone();
    tokio::spawn(async move {
        crate::services::visitor_notifier::notify_host_visitor_arrived(st_notif, req_id_notif).await;
    });

    Ok(Json(serde_json::json!({ "ok": true, "status": "CHECKED_IN" })))
}

#[utoipa::path(
    post,
    path = "/api/desk/visitors/reception/{id}/check-out",
    tag = "DeskVisitor",
    params(("id" = String, Path, description = "방문 예약 ID")),
    responses((status = 200, description = "체크아웃 처리")),
    security(("bearerAuth" = []))
)]
pub async fn reception_check_out(
    crate::middleware::auth::VisitorReceptionUser(user): crate::middleware::auth::VisitorReceptionUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query(
        "SELECT `status` FROM `visitor_requests` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("방문 예약을 찾을 수 없습니다.".to_string()))?;

    let current_str: String = row.try_get("status").unwrap_or_default();
    let current = VisitorStatus::parse(&current_str)
        .ok_or_else(|| AppError::Internal("알 수 없는 방문 상태입니다.".to_string()))?;
    validate_transition(current, VisitorStatus::CheckedOut)?;

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "UPDATE `visitor_requests` SET `status` = 'CHECKED_OUT', `checked_out_at` = NOW(6), `checked_out_by` = ? WHERE `id` = ?",
    )
    .bind(&user.id)
    .bind(&id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_id`, `actor_role`, `action`, `from_status`, `to_status`)
         VALUES (?, ?, ?, ?, 'RECEPTION', 'CHECKED_OUT', 'CHECKED_IN', 'CHECKED_OUT')",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(&user.tenant_id)
    .bind(&id)
    .bind(&user.id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Json(serde_json::json!({ "ok": true, "status": "CHECKED_OUT" })))
}

#[utoipa::path(
    post,
    path = "/api/desk/visitors/reception/walk-in",
    tag = "DeskVisitor",
    request_body = WalkInCreateBody,
    responses((status = 201, description = "현장 방문(Walk-in) 등록 및 즉시 입실", body = VisitorRequestDetailDto)),
    security(("bearerAuth" = []))
)]
pub async fn reception_create_walk_in(
    crate::middleware::auth::VisitorReceptionUser(user): crate::middleware::auth::VisitorReceptionUser,
    State(state): State<AppState>,
    Json(body): Json<WalkInCreateBody>,
) -> Result<(StatusCode, Json<VisitorRequestDetailDto>), AppError> {
    if body.visitor_name.trim().is_empty()
        || body.visitor_phone.trim().is_empty()
        || body.purpose.trim().is_empty()
    {
        return Err(AppError::BadRequest("방문자 이름, 연락처, 방문 목적은 필수입니다.".to_string()));
    }

    let blacklisted = sqlx::query(
        "SELECT 1 FROM `visitor_blacklist`
         WHERE `tenant_id` = ? AND `is_active` = TRUE
           AND (`visitor_email` = ? OR `visitor_phone` = ?)
         LIMIT 1",
    )
    .bind(&user.tenant_id)
    .bind(body.visitor_email.trim())
    .bind(body.visitor_phone.trim())
    .fetch_optional(&state.db)
    .await?;
    if blacklisted.is_some() {
        return Err(AppError::Forbidden("방문 제한 대상자(블랙리스트)로 등록된 방문객입니다.".to_string()));
    }

    let valid_facility: Option<String> = sqlx::query_scalar(
        "SELECT f.`id`
         FROM `facilities` f
         INNER JOIN `facility_groups` fg ON fg.`id` = f.`group_id`
         WHERE f.`id` = ? AND f.`group_id` = ? AND f.`tenant_id` = ?
           AND f.`status` = 'ACTIVE' AND fg.`is_active` = TRUE AND fg.`allow_visitor_management` = TRUE
         LIMIT 1",
    )
    .bind(&body.zone_id)
    .bind(&body.site_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    if valid_facility.is_none() {
        return Err(AppError::BadRequest(
            "방문관리가 활성화된 그룹 및 운영 중인 시설만 선택할 수 있습니다.".to_string(),
        ));
    }

    let id = uuid::Uuid::new_v4().to_string();
    let qr_token_id = uuid::Uuid::new_v4().simple().to_string();
    let reservation_code = generate_reservation_code();
    let now = Utc::now().naive_utc();
    let end = now + Duration::hours(4);
    let devices_json = body
        .devices
        .filter(|d| !d.is_empty())
        .map(|d| serde_json::to_string(&d).unwrap_or_default());

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "INSERT INTO `visitor_requests` (
            `id`, `tenant_id`, `site_id`, `zone_id`, `host_user_id`, `created_by`,
            `reservation_code`, `visit_type`, `status`, `approval_policy_snapshot`,
            `visitor_name`, `visitor_company`, `visitor_email`, `visitor_phone`,
            `purpose`, `vehicle_number`, `devices_json`, `planned_start_at`, `planned_end_at`,
            `qr_token_id`, `pass_badge_number`, `id_verified`, `devices_verified`, `checked_in_at`, `checked_in_by`
         ) VALUES (?, ?, ?, ?, ?, ?, ?, 'WALK_IN', 'CHECKED_IN', 'AUTO', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW(6), ?)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&body.site_id)
    .bind(&body.zone_id)
    .bind(&body.host_user_id)
    .bind(&user.id)
    .bind(&reservation_code)
    .bind(body.visitor_name.trim())
    .bind(body.visitor_company.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.visitor_email.trim())
    .bind(body.visitor_phone.trim())
    .bind(body.purpose.trim())
    .bind(body.vehicle_number.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(&devices_json)
    .bind(now)
    .bind(end)
    .bind(&qr_token_id)
    .bind(body.pass_badge_number.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.id_verified)
    .bind(body.devices_verified)
    .bind(&user.id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_id`, `actor_role`, `action`, `to_status`)
         VALUES (?, ?, ?, ?, 'RECEPTION', 'CHECKED_IN', 'CHECKED_IN')",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(&user.tenant_id)
    .bind(&id)
    .bind(&user.id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    sync_visitor_calendar_event(
        &state.db,
        &user.tenant_id,
        &id,
        &body.host_user_id,
        &body.site_id,
        &body.zone_id,
        &reservation_code,
        body.visitor_name.trim(),
        body.visitor_company.as_deref(),
        None,
        body.purpose.trim(),
        now,
        end,
    )
    .await;

    let detail = fetch_visitor_detail(&state, &user.tenant_id, &id).await?;
    let st_notif = state.clone();
    let req_id_notif = id.clone();
    tokio::spawn(async move {
        crate::services::visitor_notifier::notify_host_visitor_arrived(st_notif, req_id_notif).await;
    });
    Ok((StatusCode::CREATED, Json(detail)))
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct WalkInQrInfoDto {
    pub site_id: String,
    pub site_name: String,
    pub token: String,
    pub walk_in_url: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReceptionDispatchWalkInBody {
    pub host_user_id: String,
    pub visitor_name: Option<String>,
    pub visitor_company: Option<String>,
    pub visitor_position: Option<String>,
    pub visitor_email: Option<String>,
    pub visitor_phone: Option<String>,
    pub purpose: Option<String>,
    pub companion_count: Option<i32>,
    pub companions: Option<Vec<VisitorCompanionItem>>,
    pub site_id: Option<String>,
    pub zone_id: Option<String>,
}

#[utoipa::path(
    get,
    path = "/api/desk/visitors/reception/walk-in-qr/{siteId}",
    tag = "DeskVisitor",
    params(("siteId" = String, Path, description = "사업장(시설 그룹) ID")),
    responses((status = 200, description = "안내데스크 현장 등록 QR 토큰 조회", body = WalkInQrInfoDto)),
    security(("bearerAuth" = []))
)]
pub async fn reception_get_walk_in_qr(
    crate::middleware::auth::VisitorReceptionUser(user): crate::middleware::auth::VisitorReceptionUser,
    State(state): State<AppState>,
    Path(site_id): Path<String>,
) -> Result<Json<WalkInQrInfoDto>, AppError> {
    let site_name: String = sqlx::query_scalar(
        "SELECT `name` FROM `facility_groups`
         WHERE `id` = ? AND `tenant_id` = ? AND `is_active` = TRUE AND `allow_visitor_management` = TRUE
         LIMIT 1",
    )
    .bind(&site_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("방문관리가 활성화된 사업장을 찾을 수 없습니다.".to_string()))?;

    let token = issue_walk_in_site_token(&state.config.auth.jwt_secret, &user.tenant_id, &site_id)?;
    let walk_in_url = format!("/visitor/walk-in/{token}");
    Ok(Json(WalkInQrInfoDto {
        site_id,
        site_name,
        token,
        walk_in_url,
    }))
}

#[utoipa::path(
    post,
    path = "/api/desk/visitors/reception/requests/{id}/dispatch",
    tag = "DeskVisitor",
    params(("id" = String, Path, description = "방문 요청 ID")),
    request_body = ReceptionDispatchWalkInBody,
    responses((status = 200, description = "안내데스크 담당자 지정 및 승인 요청 전송", body = VisitorRequestDetailDto)),
    security(("bearerAuth" = []))
)]
pub async fn reception_dispatch_walk_in(
    crate::middleware::auth::VisitorReceptionUser(user): crate::middleware::auth::VisitorReceptionUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<ReceptionDispatchWalkInBody>,
) -> Result<Json<VisitorRequestDetailDto>, AppError> {
    if body.host_user_id.trim().is_empty() {
        return Err(AppError::BadRequest("사내 담당자를 선택해 주세요.".to_string()));
    }

    let row = sqlx::query(
        "SELECT `status`, `site_id`, `zone_id` FROM `visitor_requests` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("방문 요청을 찾을 수 없습니다.".to_string()))?;

    let current_str: String = row.try_get("status").unwrap_or_default();
    let current = VisitorStatus::parse(&current_str)
        .ok_or_else(|| AppError::Internal("알 수 없는 방문 상태입니다.".to_string()))?;
    if current != VisitorStatus::ReceptionPending && current != VisitorStatus::Requested {
        return Err(AppError::Conflict(
            "확인 대기 또는 승인 대기 상태의 요청만 담당자에게 전송할 수 있습니다.".to_string(),
        ));
    }

    let host_exists: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `user` WHERE `id` = ? AND `tenant_id` = ? AND `is_active` = TRUE LIMIT 1",
    )
    .bind(body.host_user_id.trim())
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    if host_exists.is_none() {
        return Err(AppError::BadRequest("선택한 담당자를 찾을 수 없습니다.".to_string()));
    }

    let mut target_site_id: String = row.try_get("site_id").unwrap_or_default();
    let mut target_zone_id: Option<String> = row.try_get("zone_id").ok().flatten();
    if let Some(z_id) = body.zone_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let resolved_site: Option<String> = sqlx::query_scalar(
            "SELECT f.`group_id`
             FROM `facilities` f
             INNER JOIN `facility_groups` fg ON fg.`id` = f.`group_id`
             WHERE f.`id` = ? AND f.`tenant_id` = ? AND f.`status` = 'ACTIVE' AND fg.`is_active` = TRUE AND fg.`allow_visitor_management` = TRUE
             LIMIT 1",
        )
        .bind(z_id)
        .bind(&user.tenant_id)
        .fetch_optional(&state.db)
        .await?;
        let Some(s_id) = resolved_site else {
            return Err(AppError::BadRequest("유효한 접견 시설만 선택할 수 있습니다.".to_string()));
        };
        target_site_id = s_id;
        target_zone_id = Some(z_id.to_string());
    } else if let Some(s_id) = body.site_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        target_site_id = s_id.to_string();
    }

    let companions_json = body.companions.as_ref().map(|list| {
        let filtered: Vec<&VisitorCompanionItem> = list.iter().filter(|c| !c.name.trim().is_empty()).collect();
        serde_json::to_string(&filtered).unwrap_or_default()
    });

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "UPDATE `visitor_requests`
         SET `host_user_id` = ?,
             `site_id` = ?,
             `zone_id` = ?,
             `visitor_name` = COALESCE(?, `visitor_name`),
             `visitor_company` = COALESCE(?, `visitor_company`),
             `visitor_position` = COALESCE(?, `visitor_position`),
             `visitor_email` = COALESCE(?, `visitor_email`),
             `visitor_phone` = COALESCE(?, `visitor_phone`),
             `purpose` = COALESCE(?, `purpose`),
             `companion_count` = COALESCE(?, `companion_count`),
             `companions_json` = COALESCE(?, `companions_json`),
             `status` = 'REQUESTED'
         WHERE `id` = ?",
    )
    .bind(body.host_user_id.trim())
    .bind(&target_site_id)
    .bind(&target_zone_id)
    .bind(body.visitor_name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.visitor_company.as_deref().map(str::trim))
    .bind(body.visitor_position.as_deref().map(str::trim))
    .bind(body.visitor_email.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.visitor_phone.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.purpose.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.companion_count)
    .bind(&companions_json)
    .bind(&id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_id`, `actor_role`, `action`, `from_status`, `to_status`)
         VALUES (?, ?, ?, ?, 'RECEPTION', 'DISPATCHED_TO_HOST', ?, 'REQUESTED')",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(&user.tenant_id)
    .bind(&id)
    .bind(&user.id)
    .bind(current.as_str())
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    let detail = fetch_visitor_detail(&state, &user.tenant_id, &id).await?;
    let st_notif = state.clone();
    let req_id_notif = id.clone();
    tokio::spawn(async move {
        crate::services::visitor_notifier::notify_host_walk_in_request(st_notif, req_id_notif).await;
    });
    Ok(Json(detail))
}
