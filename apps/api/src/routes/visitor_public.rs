use crate::error::AppError;
use crate::routes::visitor::{
    verify_visitor_pass_token, verify_walk_in_site_token, VisitorCompanionItem, VisitorConsentDto,
    VisitorDeviceItem,
};
use crate::routes::visitor_admin::VisitorTermDto;
use crate::services::visitor_policy::{
    mask_email, mask_phone, mask_vehicle_number, resolve_effective_policy,
};
use crate::state::AppState;
use axum::{
    extract::{Path, State},
    http::{HeaderMap, StatusCode},
    Json,
};
use chrono::{Duration, NaiveDateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::HashSet;
use utoipa::ToSchema;

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PublicVisitorPassDto {
    pub reservation_code: String,
    pub status: String,
    pub site_name: String,
    pub zone_name: String,
    pub host_name: String,
    pub visitor_name: String,
    pub visitor_company: Option<String>,
    pub visitor_email_masked: String,
    pub visitor_phone_masked: String,
    pub purpose: String,
    pub vehicle_number: Option<String>,
    pub devices: Vec<VisitorDeviceItem>,
    pub planned_start_at: String,
    pub planned_end_at: String,
    pub require_device_declaration: bool,
    pub allow_vehicle_registration: bool,
    pub active_terms: Vec<VisitorTermDto>,
    pub consents: Vec<VisitorConsentDto>,
    pub qr_payload: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PublicConsentInput {
    pub term_id: String,
    pub agreed: bool,
    pub signature_name: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PublicVisitorPreRegisterRequest {
    pub visitor_name: Option<String>,
    pub visitor_company: Option<String>,
    pub visitor_phone: Option<String>,
    pub vehicle_number: Option<String>,
    pub devices: Option<Vec<VisitorDeviceItem>>,
    pub no_devices: Option<bool>,
    pub consents: Vec<PublicConsentInput>,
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

#[utoipa::path(
    get,
    path = "/api/public/visitors/pass/{token}",
    tag = "PublicVisitor",
    params(("token" = String, Path, description = "서명된 방문 패스 토큰")),
    responses((status = 200, description = "외부 방문객 패스 정보 조회", body = PublicVisitorPassDto))
)]
pub async fn public_get_visitor_pass(
    State(state): State<AppState>,
    Path(token): Path<String>,
) -> Result<Json<PublicVisitorPassDto>, AppError> {
    let claims = verify_visitor_pass_token(&state.config.auth.jwt_secret, &token)?;

    let row = sqlx::query(
        "SELECT r.*, s.`name` AS `site_name`, z.`name` AS `zone_name`, COALESCE(u.`name`, '') AS `host_name`
         FROM `visitor_requests` r
         INNER JOIN `facility_groups` s ON s.`id` = r.`site_id`
         INNER JOIN `facilities` z ON z.`id` = r.`zone_id`
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`
         WHERE r.`id` = ? AND r.`tenant_id` = ? AND r.`qr_token_id` = ?
         LIMIT 1",
    )
    .bind(&claims.rid)
    .bind(&claims.tid)
    .bind(&claims.jti)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("방문 패스를 찾을 수 없습니다.".to_string()))?;

    let status: String = row.try_get("status").unwrap_or_default();
    let pii_masked_at: Option<NaiveDateTime> = row.try_get("pii_masked_at").ok().flatten();
    if pii_masked_at.is_some() {
        return Err(AppError::NotFound(
            "보관 기간 만료로 개인정보가 파기된 방문 패스입니다.".to_string(),
        ));
    }
    if status == "CANCELLED" || status == "REJECTED" {
        return Err(AppError::Conflict(
            "취소 또는 반려된 방문 예약입니다.".to_string(),
        ));
    }

    let zone_id: String = row.try_get("zone_id").unwrap_or_default();
    let policy = resolve_effective_policy(&state.db, &claims.tid, &zone_id, "DEFAULT").await?;

    let term_rows = sqlx::query(
        "SELECT * FROM `visitor_terms` WHERE `tenant_id` = ? AND `is_active` = TRUE ORDER BY `term_type` ASC",
    )
    .bind(&claims.tid)
    .fetch_all(&state.db)
    .await?;
    let active_terms: Vec<VisitorTermDto> = term_rows
        .into_iter()
        .map(|t| VisitorTermDto {
            id: t.try_get("id").unwrap_or_default(),
            tenant_id: t.try_get("tenant_id").unwrap_or_default(),
            term_type: t.try_get("term_type").unwrap_or_default(),
            version: t.try_get("version").unwrap_or_default(),
            title: t.try_get("title").unwrap_or_default(),
            content_html: t.try_get("content_html").unwrap_or_default(),
            is_required: t.try_get("is_required").unwrap_or(true),
            is_active: t.try_get("is_active").unwrap_or(true),
            published_at: fmt_opt_dt(&t, "published_at"),
            created_at: fmt_dt(&t, "created_at"),
            updated_at: fmt_dt(&t, "updated_at"),
        })
        .collect();

    let consent_rows = sqlx::query(
        "SELECT * FROM `visitor_consents` WHERE `request_id` = ? ORDER BY `agreed_at` ASC",
    )
    .bind(&claims.rid)
    .fetch_all(&state.db)
    .await?;
    let consents: Vec<VisitorConsentDto> = consent_rows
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

    let agreed_ids: HashSet<&str> = consents
        .iter()
        .filter(|c| c.agreed)
        .map(|c| c.term_id.as_str())
        .collect();
    let all_required_agreed = active_terms
        .iter()
        .filter(|t| t.is_required)
        .all(|t| agreed_ids.contains(t.id.as_str()));

    let reservation_code: String = row.try_get("reservation_code").unwrap_or_default();
    let qr_payload = if (status == "APPROVED" || status == "CHECKED_IN") && all_required_agreed {
        Some(format!("VISITOR:{reservation_code}:{}", claims.jti))
    } else {
        None
    };

    let email: String = row.try_get("visitor_email").unwrap_or_default();
    let phone: String = row.try_get("visitor_phone").unwrap_or_default();
    let devices_json: Option<String> = row.try_get("devices_json").ok().flatten();
    let devices = devices_json
        .as_deref()
        .and_then(|s| serde_json::from_str::<Vec<VisitorDeviceItem>>(s).ok())
        .unwrap_or_default();

    let vehicle_number = row
        .try_get::<Option<String>, _>("vehicle_number")
        .ok()
        .flatten()
        .map(|v| mask_vehicle_number(&v));

    Ok(Json(PublicVisitorPassDto {
        reservation_code,
        status,
        site_name: row.try_get("site_name").unwrap_or_default(),
        zone_name: row.try_get("zone_name").unwrap_or_default(),
        host_name: row.try_get("host_name").unwrap_or_default(),
        visitor_name: row.try_get("visitor_name").unwrap_or_default(),
        visitor_company: row.try_get("visitor_company").ok().flatten(),
        visitor_email_masked: mask_email(&email),
        visitor_phone_masked: mask_phone(&phone),
        purpose: row.try_get("purpose").unwrap_or_default(),
        vehicle_number,
        devices,
        planned_start_at: fmt_dt(&row, "planned_start_at"),
        planned_end_at: fmt_dt(&row, "planned_end_at"),
        require_device_declaration: policy.require_device_declaration,
        allow_vehicle_registration: policy.allow_vehicle_registration,
        active_terms,
        consents,
        qr_payload,
    }))
}

fn extract_client_ip(headers: &HeaderMap) -> Option<String> {
    let raw = headers
        .get("x-forwarded-for")
        .or_else(|| headers.get("x-real-ip"))
        .or_else(|| headers.get("cf-connecting-ip"))
        .and_then(|v| v.to_str().ok())?;
    let first = raw.split(',').next()?.trim();
    if first.is_empty() {
        None
    } else {
        Some(first.chars().take(64).collect())
    }
}

#[utoipa::path(
    post,
    path = "/api/public/visitors/pass/{token}",
    tag = "PublicVisitor",
    params(("token" = String, Path, description = "서명된 방문 패스 토큰")),
    request_body = PublicVisitorPreRegisterRequest,
    responses((status = 200, description = "사전 등록 및 약관 동의 완료", body = PublicVisitorPassDto))
)]
pub async fn public_submit_visitor_pass(
    State(state): State<AppState>,
    Path(token): Path<String>,
    headers: HeaderMap,
    Json(body): Json<PublicVisitorPreRegisterRequest>,
) -> Result<Json<PublicVisitorPassDto>, AppError> {
    let claims = verify_visitor_pass_token(&state.config.auth.jwt_secret, &token)?;
    let client_ip = extract_client_ip(&headers);

    let row = sqlx::query(
        "SELECT `status`, `zone_id` FROM `visitor_requests` WHERE `id` = ? AND `tenant_id` = ? AND `qr_token_id` = ? LIMIT 1",
    )
    .bind(&claims.rid)
    .bind(&claims.tid)
    .bind(&claims.jti)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("방문 패스를 찾을 수 없습니다.".to_string()))?;

    let status: String = row.try_get("status").unwrap_or_default();
    if status != "REQUESTED" && status != "APPROVED" {
        return Err(AppError::Conflict("종료되었거나 취소된 방문 예약에는 사전 등록할 수 없습니다.".to_string()));
    }

    let zone_id: String = row.try_get("zone_id").unwrap_or_default();
    let policy = resolve_effective_policy(&state.db, &claims.tid, &zone_id, "DEFAULT").await?;
    if !policy.allow_vehicle_registration
        && body
            .vehicle_number
            .as_deref()
            .map(str::trim)
            .is_some_and(|v| !v.is_empty())
    {
        return Err(AppError::BadRequest(
            "해당 출입구역 정책상 차량 등록이 허용되지 않습니다.".to_string(),
        ));
    }

    let term_rows = sqlx::query(
        "SELECT `id`, `term_type`, `version`, `is_required` FROM `visitor_terms` WHERE `tenant_id` = ? AND `is_active` = TRUE",
    )
    .bind(&claims.tid)
    .fetch_all(&state.db)
    .await?;

    let agreed_map: std::collections::HashMap<&str, &PublicConsentInput> = body
        .consents
        .iter()
        .filter(|c| c.agreed)
        .map(|c| (c.term_id.as_str(), c))
        .collect();

    for t in &term_rows {
        let tid: String = t.try_get("id").unwrap_or_default();
        let req: bool = t.try_get("is_required").unwrap_or(true);
        if req && !agreed_map.contains_key(tid.as_str()) {
            return Err(AppError::BadRequest("필수 약관 및 보안서약서에 모두 동의해 주세요.".to_string()));
        }
    }

    let valid_devices: Vec<VisitorDeviceItem> = body
        .devices
        .unwrap_or_default()
        .into_iter()
        .filter(|d| !d.name.trim().is_empty())
        .collect();
    if policy.require_device_declaration && valid_devices.is_empty() && !body.no_devices.unwrap_or(false) {
        return Err(AppError::BadRequest(
            "반입 물품을 1개 이상 입력하거나 '반입 물품 없음'을 선택해 주세요.".to_string(),
        ));
    }
    let devices_json = if valid_devices.is_empty() {
        None
    } else {
        Some(serde_json::to_string(&valid_devices).unwrap_or_default())
    };

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "UPDATE `visitor_requests`
         SET `visitor_name` = COALESCE(?, `visitor_name`),
             `visitor_company` = COALESCE(?, `visitor_company`),
             `visitor_phone` = COALESCE(?, `visitor_phone`),
             `vehicle_number` = COALESCE(?, `vehicle_number`),
             `devices_json` = COALESCE(?, `devices_json`)
         WHERE `id` = ?",
    )
    .bind(body.visitor_name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.visitor_company.as_deref().map(str::trim))
    .bind(body.visitor_phone.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.vehicle_number.as_deref().map(str::trim))
    .bind(devices_json)
    .bind(&claims.rid)
    .execute(&mut *tx)
    .await?;

    for t in &term_rows {
        let tid: String = t.try_get("id").unwrap_or_default();
        if let Some(c) = agreed_map.get(tid.as_str()) {
            let term_type: String = t.try_get("term_type").unwrap_or_default();
            let term_version: String = t.try_get("version").unwrap_or_default();
            sqlx::query(
                "INSERT INTO `visitor_consents` (`id`, `tenant_id`, `request_id`, `term_id`, `term_type`, `term_version`, `agreed`, `signature_name`, `ip_address`)
                 VALUES (?, ?, ?, ?, ?, ?, TRUE, ?, ?)
                 ON DUPLICATE KEY UPDATE `agreed` = TRUE, `signature_name` = VALUES(`signature_name`), `ip_address` = VALUES(`ip_address`), `agreed_at` = NOW(6)",
            )
            .bind(uuid::Uuid::new_v4().to_string())
            .bind(&claims.tid)
            .bind(&claims.rid)
            .bind(&tid)
            .bind(&term_type)
            .bind(&term_version)
            .bind(c.signature_name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
            .bind(&client_ip)
            .execute(&mut *tx)
            .await?;
        }
    }

    sqlx::query(
        "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_role`, `action`, `from_status`, `to_status`)
         VALUES (?, ?, ?, 'VISITOR', 'CONSENT_SIGNED', ?, ?)",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(&claims.tid)
    .bind(&claims.rid)
    .bind(&status)
    .bind(&status)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    public_get_visitor_pass(State(state), Path(token)).await
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PublicWalkInSiteInfoDto {
    pub site_id: String,
    pub site_name: String,
    pub active_terms: Vec<VisitorTermDto>,
    pub allow_vehicle_registration: bool,
    pub require_device_declaration: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PublicWalkInRegisterRequest {
    pub visitor_name: String,
    pub visitor_company: Option<String>,
    pub visitor_position: Option<String>,
    pub visitor_email: String,
    pub visitor_phone: String,
    pub requested_host_name: String,
    pub purpose: String,
    pub companion_count: Option<i32>,
    pub companions: Option<Vec<VisitorCompanionItem>>,
    pub vehicle_number: Option<String>,
    pub devices: Option<Vec<VisitorDeviceItem>>,
    pub no_devices: Option<bool>,
    pub consents: Vec<PublicConsentInput>,
}

#[utoipa::path(
    get,
    path = "/api/public/visitors/walk-in/{siteToken}",
    tag = "PublicVisitor",
    params(("siteToken" = String, Path, description = "사업장 현장 등록 QR 토큰")),
    responses((status = 200, description = "현장 방문 등록 사업장 정보 및 약관 조회", body = PublicWalkInSiteInfoDto))
)]
pub async fn public_get_walk_in_site(
    State(state): State<AppState>,
    Path(site_token): Path<String>,
) -> Result<Json<PublicWalkInSiteInfoDto>, AppError> {
    let claims = verify_walk_in_site_token(&state.config.auth.jwt_secret, &site_token)?;

    let site_name: String = sqlx::query_scalar(
        "SELECT `name` FROM `facility_groups`
         WHERE `id` = ? AND `tenant_id` = ? AND `is_active` = TRUE AND `allow_visitor_management` = TRUE
         LIMIT 1",
    )
    .bind(&claims.sid)
    .bind(&claims.tid)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("유효한 방문관리 사업장을 찾을 수 없습니다.".to_string()))?;

    let policy = resolve_effective_policy(&state.db, &claims.tid, "", "DEFAULT")
        .await
        .unwrap_or_default();

    let term_rows = sqlx::query(
        "SELECT * FROM `visitor_terms` WHERE `tenant_id` = ? AND `is_active` = TRUE ORDER BY `term_type` ASC",
    )
    .bind(&claims.tid)
    .fetch_all(&state.db)
    .await?;

    let active_terms = term_rows
        .iter()
        .map(|t| VisitorTermDto {
            id: t.try_get("id").unwrap_or_default(),
            tenant_id: t.try_get("tenant_id").unwrap_or_default(),
            term_type: t.try_get("term_type").unwrap_or_default(),
            version: t.try_get("version").unwrap_or_default(),
            title: t.try_get("title").unwrap_or_default(),
            content_html: t.try_get("content_html").unwrap_or_default(),
            is_required: t.try_get("is_required").unwrap_or(true),
            is_active: t.try_get("is_active").unwrap_or(true),
            published_at: fmt_opt_dt(t, "published_at"),
            created_at: fmt_dt(t, "created_at"),
            updated_at: fmt_dt(t, "updated_at"),
        })
        .collect();

    Ok(Json(PublicWalkInSiteInfoDto {
        site_id: claims.sid,
        site_name,
        active_terms,
        allow_vehicle_registration: policy.allow_vehicle_registration,
        require_device_declaration: policy.require_device_declaration,
    }))
}

#[utoipa::path(
    post,
    path = "/api/public/visitors/walk-in/{siteToken}",
    tag = "PublicVisitor",
    params(("siteToken" = String, Path, description = "사업장 현장 등록 QR 토큰")),
    request_body = PublicWalkInRegisterRequest,
    responses((status = 201, description = "외부 방문객 현장 직접 등록 완료"))
)]
pub async fn public_submit_walk_in(
    State(state): State<AppState>,
    Path(site_token): Path<String>,
    headers: HeaderMap,
    Json(body): Json<PublicWalkInRegisterRequest>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    let claims = verify_walk_in_site_token(&state.config.auth.jwt_secret, &site_token)?;

    if body.visitor_name.trim().is_empty()
        || body.visitor_email.trim().is_empty()
        || body.visitor_phone.trim().is_empty()
        || body.requested_host_name.trim().is_empty()
        || body.purpose.trim().is_empty()
    {
        return Err(AppError::BadRequest(
            "방문자 이름, 이메일, 연락처, 담당자, 방문 목적은 필수입니다.".to_string(),
        ));
    }

    let valid_site: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `facility_groups`
         WHERE `id` = ? AND `tenant_id` = ? AND `is_active` = TRUE AND `allow_visitor_management` = TRUE
         LIMIT 1",
    )
    .bind(&claims.sid)
    .bind(&claims.tid)
    .fetch_optional(&state.db)
    .await?;
    if valid_site.is_none() {
        return Err(AppError::NotFound("유효한 방문관리 사업장을 찾을 수 없습니다.".to_string()));
    }

    let blacklisted: Option<i32> = sqlx::query_scalar(
        "SELECT 1 FROM `visitor_blacklist`
         WHERE `tenant_id` = ? AND `is_active` = TRUE
           AND (`visitor_email` = ? OR `visitor_phone` = ?)
         LIMIT 1",
    )
    .bind(&claims.tid)
    .bind(body.visitor_email.trim())
    .bind(body.visitor_phone.trim())
    .fetch_optional(&state.db)
    .await?;
    if blacklisted.is_some() {
        return Err(AppError::Forbidden(
            "방문 제한 대상자(블랙리스트)로 등록되어 방문을 신청할 수 없습니다.".to_string(),
        ));
    }

    let term_rows = sqlx::query(
        "SELECT `id`, `term_type`, `version`, `is_required` FROM `visitor_terms`
         WHERE `tenant_id` = ? AND `is_active` = TRUE",
    )
    .bind(&claims.tid)
    .fetch_all(&state.db)
    .await?;

    let agreed_map: std::collections::HashMap<&str, &PublicConsentInput> = body
        .consents
        .iter()
        .filter(|c| c.agreed)
        .map(|c| (c.term_id.as_str(), c))
        .collect();

    for t in &term_rows {
        let tid: String = t.try_get("id").unwrap_or_default();
        let req: bool = t.try_get("is_required").unwrap_or(true);
        if req && !agreed_map.contains_key(tid.as_str()) {
            return Err(AppError::BadRequest(
                "필수 개인정보 수집·이용 및 보안서약서 동의가 필요합니다.".to_string(),
            ));
        }
    }

    let id = uuid::Uuid::new_v4().to_string();
    let qr_token_id = uuid::Uuid::new_v4().simple().to_string();
    let short = &uuid::Uuid::new_v4().simple().to_string()[..6].to_uppercase();
    let reservation_code = format!("VIS-{}-{short}", Utc::now().format("%Y%m%d"));
    let now = Utc::now().naive_utc();
    let end = now + Duration::hours(4);

    let companions: Vec<VisitorCompanionItem> = body
        .companions
        .unwrap_or_default()
        .into_iter()
        .filter(|c| !c.name.trim().is_empty())
        .collect();
    let companion_count = body
        .companion_count
        .unwrap_or(companions.len() as i32)
        .max(companions.len() as i32)
        .max(0);
    let companions_json = if companions.is_empty() {
        None
    } else {
        Some(serde_json::to_string(&companions).unwrap_or_default())
    };
    let client_ip = headers
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(',').next().unwrap_or("").trim().to_string())
        .filter(|s| !s.is_empty());

    let policy = resolve_effective_policy(&state.db, &claims.tid, "", "DEFAULT")
        .await
        .unwrap_or_default();
    let valid_devices: Vec<VisitorDeviceItem> = body
        .devices
        .unwrap_or_default()
        .into_iter()
        .filter(|d| !d.name.trim().is_empty())
        .collect();
    if policy.require_device_declaration && valid_devices.is_empty() && !body.no_devices.unwrap_or(false) {
        return Err(AppError::BadRequest(
            "반입 물품을 1개 이상 입력하거나 '반입 물품 없음'을 선택해 주세요.".to_string(),
        ));
    }
    let devices_json = if valid_devices.is_empty() {
        None
    } else {
        Some(serde_json::to_string(&valid_devices).unwrap_or_default())
    };
    let vehicle_number = if policy.allow_vehicle_registration {
        body.vehicle_number
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    } else {
        None
    };

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "INSERT INTO `visitor_requests` (
            `id`, `tenant_id`, `site_id`, `zone_id`, `host_user_id`, `requested_host_name`,
            `reservation_code`, `visit_type`, `status`, `approval_policy_snapshot`,
            `visitor_name`, `visitor_company`, `visitor_position`, `visitor_email`, `visitor_phone`,
            `purpose`, `companion_count`, `companions_json`, `vehicle_number`, `devices_json`,
            `planned_start_at`, `planned_end_at`, `qr_token_id`
         ) VALUES (?, ?, ?, NULL, NULL, ?, ?, 'WALK_IN', 'RECEPTION_PENDING', 'AUTO', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&claims.tid)
    .bind(&claims.sid)
    .bind(body.requested_host_name.trim())
    .bind(&reservation_code)
    .bind(body.visitor_name.trim())
    .bind(body.visitor_company.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.visitor_position.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.visitor_email.trim())
    .bind(body.visitor_phone.trim())
    .bind(body.purpose.trim())
    .bind(companion_count)
    .bind(&companions_json)
    .bind(&vehicle_number)
    .bind(&devices_json)
    .bind(now)
    .bind(end)
    .bind(&qr_token_id)
    .execute(&mut *tx)
    .await?;

    for t in &term_rows {
        let tid: String = t.try_get("id").unwrap_or_default();
        if let Some(c) = agreed_map.get(tid.as_str()) {
            let term_type: String = t.try_get("term_type").unwrap_or_default();
            let term_version: String = t.try_get("version").unwrap_or_default();
            sqlx::query(
                "INSERT INTO `visitor_consents` (`id`, `tenant_id`, `request_id`, `term_id`, `term_type`, `term_version`, `agreed`, `signature_name`, `ip_address`)
                 VALUES (?, ?, ?, ?, ?, ?, TRUE, ?, ?)",
            )
            .bind(uuid::Uuid::new_v4().to_string())
            .bind(&claims.tid)
            .bind(&id)
            .bind(&tid)
            .bind(&term_type)
            .bind(&term_version)
            .bind(c.signature_name.as_deref().map(str::trim).filter(|s| !s.is_empty()))
            .bind(&client_ip)
            .execute(&mut *tx)
            .await?;
        }
    }

    sqlx::query(
        "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_role`, `action`, `to_status`)
         VALUES (?, ?, ?, 'VISITOR', 'WALK_IN_REGISTERED', 'RECEPTION_PENDING')",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(&claims.tid)
    .bind(&id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "ok": true,
            "id": id,
            "reservationCode": reservation_code,
            "status": "RECEPTION_PENDING",
        })),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::routes::visitor::issue_visitor_pass_token;
    use chrono::{Duration, Utc};

    #[test]
    fn test_visitor_pass_token_issue_and_verify() {
        let secret = "test-secret-key-123";
        let end = Utc::now().naive_utc() + Duration::hours(2);
        let token = issue_visitor_pass_token(secret, "req-1", "ten-1", "jti-1", end).unwrap();
        let claims = verify_visitor_pass_token(secret, &token).unwrap();
        assert_eq!(claims.rid, "req-1");
        assert_eq!(claims.tid, "ten-1");
        assert_eq!(claims.jti, "jti-1");

        // Wrong secret rejected
        assert!(verify_visitor_pass_token("wrong-secret", &token).is_err());

        // Expired token (>24h past planned_end) rejected
        let past_end = Utc::now().naive_utc() - Duration::hours(48);
        let expired = issue_visitor_pass_token(secret, "req-1", "ten-1", "jti-1", past_end).unwrap();
        assert!(verify_visitor_pass_token(secret, &expired).is_err());
    }
}
