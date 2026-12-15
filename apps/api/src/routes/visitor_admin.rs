use crate::error::AppError;
use crate::middleware::auth::AdminUser;
use crate::state::AppState;
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::NaiveDateTime;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use utoipa::{IntoParams, ToSchema};

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorSiteDto {
    pub id: String,
    pub tenant_id: String,
    pub name: String,
    pub code: Option<String>,
    pub address: Option<String>,
    pub description: Option<String>,
    pub is_active: bool,
    pub sort_order: i32,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorZoneDto {
    pub id: String,
    pub tenant_id: String,
    pub site_id: String,
    pub site_name: Option<String>,
    pub name: String,
    pub code: Option<String>,
    pub security_level: String,
    pub description: Option<String>,
    pub is_active: bool,
    pub sort_order: i32,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorPolicyDto {
    pub id: String,
    pub tenant_id: String,
    pub zone_id: Option<String>,
    pub zone_name: Option<String>,
    pub visit_purpose_type: String,
    pub approval_policy: String,
    pub require_device_declaration: bool,
    pub allow_vehicle_registration: bool,
    pub retention_days: u32,
    pub is_active: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpsertVisitorPolicyRequest {
    pub zone_id: Option<String>,
    pub visit_purpose_type: Option<String>,
    pub approval_policy: String,
    pub require_device_declaration: bool,
    pub allow_vehicle_registration: bool,
    pub retention_days: u32,
    pub is_active: Option<bool>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorTermDto {
    pub id: String,
    pub tenant_id: String,
    pub term_type: String,
    pub version: String,
    pub title: String,
    pub content_html: String,
    pub is_required: bool,
    pub is_active: bool,
    pub published_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateVisitorTermRequest {
    pub term_type: String,
    pub version: String,
    pub title: String,
    pub content_html: String,
    pub is_required: Option<bool>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorBlacklistDto {
    pub id: String,
    pub tenant_id: String,
    pub visitor_name: String,
    pub visitor_email: Option<String>,
    pub visitor_phone: Option<String>,
    pub reason: String,
    pub is_active: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateVisitorBlacklistRequest {
    pub visitor_name: String,
    pub visitor_email: Option<String>,
    pub visitor_phone: Option<String>,
    pub reason: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ToggleBlacklistRequest {
    pub is_active: bool,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorStaffRoleDto {
    pub id: String,
    pub tenant_id: String,
    pub user_id: String,
    pub user_name: Option<String>,
    pub user_email: Option<String>,
    pub role_type: String,
    pub site_id: Option<String>,
    pub site_name: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateVisitorStaffRoleRequest {
    pub user_id: String,
    pub role_type: String,
    pub site_id: Option<String>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct ZoneListQuery {
    pub site_id: Option<String>,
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

// ==========================================
// 1. 사업장 (Sites)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/admin/visitors/sites",
    tag = "AdminVisitor",
    responses((status = 200, description = "사업장 목록", body = Vec<VisitorSiteDto>)),
    security(("bearerAuth" = []))
)]
pub async fn admin_list_visitor_sites(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<VisitorSiteDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT `id`, `tenant_id`, `name`, `description`, `is_active`, `sort_order`, `created_at`, `updated_at`
         FROM `facility_groups`
         WHERE `tenant_id` = ? AND `allow_visitor_management` = TRUE
         ORDER BY `sort_order` ASC, `created_at` ASC",
    )
    .bind(&admin.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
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
    Ok(Json(items))
}

// ==========================================
// 2. 출입구역 (Zones)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/admin/visitors/zones",
    tag = "AdminVisitor",
    params(ZoneListQuery),
    responses((status = 200, description = "출입구역 목록", body = Vec<VisitorZoneDto>)),
    security(("bearerAuth" = []))
)]
pub async fn admin_list_visitor_zones(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<ZoneListQuery>,
) -> Result<Json<Vec<VisitorZoneDto>>, AppError> {
    let rows = if let Some(site_id) = q.site_id.as_deref().filter(|s| !s.is_empty()) {
        sqlx::query(
            "SELECT f.`id`, f.`tenant_id`, f.`group_id` AS `site_id`, fg.`name` AS `site_name`,
                    f.`name`, f.`code`, f.`description`, (f.`status` = 'ACTIVE') AS `is_active`,
                    f.`sort_order`, f.`created_at`, f.`updated_at`
             FROM `facilities` f
             INNER JOIN `facility_groups` fg ON fg.`id` = f.`group_id`
             WHERE f.`tenant_id` = ? AND f.`group_id` = ? AND fg.`allow_visitor_management` = TRUE
             ORDER BY f.`sort_order` ASC, f.`created_at` ASC",
        )
        .bind(&admin.tenant_id)
        .bind(site_id)
        .fetch_all(&state.db)
        .await?
    } else {
        sqlx::query(
            "SELECT f.`id`, f.`tenant_id`, f.`group_id` AS `site_id`, fg.`name` AS `site_name`,
                    f.`name`, f.`code`, f.`description`, (f.`status` = 'ACTIVE') AS `is_active`,
                    f.`sort_order`, f.`created_at`, f.`updated_at`
             FROM `facilities` f
             INNER JOIN `facility_groups` fg ON fg.`id` = f.`group_id`
             WHERE f.`tenant_id` = ? AND fg.`allow_visitor_management` = TRUE
             ORDER BY fg.`sort_order` ASC, f.`sort_order` ASC",
        )
        .bind(&admin.tenant_id)
        .fetch_all(&state.db)
        .await?
    };

    let items = rows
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
    Ok(Json(items))
}

// ==========================================
// 3. 방문 정책 (Policies)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/admin/visitors/policies",
    tag = "AdminVisitor",
    responses((status = 200, description = "방문 정책 목록", body = Vec<VisitorPolicyDto>)),
    security(("bearerAuth" = []))
)]
pub async fn admin_list_visitor_policies(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<VisitorPolicyDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT p.*, f.`name` AS `zone_name`
         FROM `visitor_policies` p
         LEFT JOIN `facilities` f ON f.`id` = p.`zone_id`
         LEFT JOIN `facility_groups` fg ON fg.`id` = f.`group_id`
         WHERE p.`tenant_id` = ? AND (p.`zone_id` IS NULL OR fg.`allow_visitor_management` = TRUE)
         ORDER BY (p.`zone_id` IS NULL) DESC, p.`created_at` ASC",
    )
    .bind(&admin.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| VisitorPolicyDto {
            id: r.try_get("id").unwrap_or_default(),
            tenant_id: r.try_get("tenant_id").unwrap_or_default(),
            zone_id: r.try_get("zone_id").ok().flatten(),
            zone_name: r.try_get("zone_name").ok().flatten(),
            visit_purpose_type: r
                .try_get("visit_purpose_type")
                .unwrap_or_else(|_| "DEFAULT".to_string()),
            approval_policy: r
                .try_get("approval_policy")
                .unwrap_or_else(|_| "AUTO".to_string()),
            require_device_declaration: r.try_get("require_device_declaration").unwrap_or(false),
            allow_vehicle_registration: r.try_get("allow_vehicle_registration").unwrap_or(true),
            retention_days: r.try_get("retention_days").unwrap_or(180),
            is_active: r.try_get("is_active").unwrap_or(true),
            created_at: fmt_dt(&r, "created_at"),
            updated_at: fmt_dt(&r, "updated_at"),
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    put,
    path = "/api/admin/visitors/policies",
    tag = "AdminVisitor",
    request_body = UpsertVisitorPolicyRequest,
    responses((status = 200, description = "방문 정책 저장", body = VisitorPolicyDto)),
    security(("bearerAuth" = []))
)]
pub async fn admin_upsert_visitor_policy(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<UpsertVisitorPolicyRequest>,
) -> Result<Json<VisitorPolicyDto>, AppError> {
    let approval_policy = match body.approval_policy.trim().to_uppercase().as_str() {
        "HOST_ONLY" => "HOST_ONLY",
        "HOST_AND_SECURITY" => "HOST_AND_SECURITY",
        "SECURITY_ONLY" => "SECURITY_ONLY",
        "AUTO" => "AUTO",
        _ => return Err(AppError::BadRequest("유효하지 않은 승인 정책입니다.".to_string())),
    };
    let visit_purpose_type = body
        .visit_purpose_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("DEFAULT");
    let zone_id = body.zone_id.as_deref().filter(|s| !s.is_empty());
    if let Some(zid) = zone_id {
        let valid_facility: Option<String> = sqlx::query_scalar(
            "SELECT f.`id`
             FROM `facilities` f
             INNER JOIN `facility_groups` fg ON fg.`id` = f.`group_id`
             WHERE f.`id` = ? AND f.`tenant_id` = ? AND fg.`allow_visitor_management` = TRUE
             LIMIT 1",
        )
        .bind(zid)
        .bind(&admin.tenant_id)
        .fetch_optional(&state.db)
        .await?;
        if valid_facility.is_none() {
            return Err(AppError::BadRequest(
                "방문관리가 활성화된 시설 그룹의 시설만 정책 대상으로 지정할 수 있습니다.".to_string(),
            ));
        }
    }
    let is_active = body.is_active.unwrap_or(true);

    let existing = if let Some(zid) = zone_id {
        sqlx::query(
            "SELECT `id` FROM `visitor_policies` WHERE `tenant_id` = ? AND `zone_id` = ? AND `visit_purpose_type` = ?",
        )
        .bind(&admin.tenant_id)
        .bind(zid)
        .bind(visit_purpose_type)
        .fetch_optional(&state.db)
        .await?
    } else {
        sqlx::query(
            "SELECT `id` FROM `visitor_policies` WHERE `tenant_id` = ? AND `zone_id` IS NULL AND `visit_purpose_type` = ?",
        )
        .bind(&admin.tenant_id)
        .bind(visit_purpose_type)
        .fetch_optional(&state.db)
        .await?
    };

    let (effective_require_device, effective_allow_vehicle, effective_retention_days) =
        if zone_id.is_none() {
            (
                body.require_device_declaration,
                body.allow_vehicle_registration,
                body.retention_days.max(1),
            )
        } else {
            crate::services::visitor_policy::resolve_global_visitor_settings(
                &state.db,
                &admin.tenant_id,
            )
            .await?
        };

    let policy_id = if let Some(row) = existing {
        let id: String = row.try_get("id").unwrap_or_default();
        sqlx::query(
            "UPDATE `visitor_policies`
             SET `approval_policy` = ?, `require_device_declaration` = ?, `allow_vehicle_registration` = ?, `retention_days` = ?, `is_active` = ?
             WHERE `id` = ?",
        )
        .bind(approval_policy)
        .bind(effective_require_device)
        .bind(effective_allow_vehicle)
        .bind(effective_retention_days)
        .bind(is_active)
        .bind(&id)
        .execute(&state.db)
        .await?;
        id
    } else {
        let id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO `visitor_policies` (`id`, `tenant_id`, `zone_id`, `visit_purpose_type`, `approval_policy`, `require_device_declaration`, `allow_vehicle_registration`, `retention_days`, `is_active`)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&id)
        .bind(&admin.tenant_id)
        .bind(zone_id)
        .bind(visit_purpose_type)
        .bind(approval_policy)
        .bind(effective_require_device)
        .bind(effective_allow_vehicle)
        .bind(effective_retention_days)
        .bind(is_active)
        .execute(&state.db)
        .await?;
        id
    };

    if zone_id.is_none() {
        let _ = sqlx::query(
            "UPDATE `visitor_policies`
             SET `require_device_declaration` = ?, `allow_vehicle_registration` = ?, `retention_days` = ?
             WHERE `tenant_id` = ? AND `zone_id` IS NOT NULL",
        )
        .bind(effective_require_device)
        .bind(effective_allow_vehicle)
        .bind(effective_retention_days)
        .bind(&admin.tenant_id)
        .execute(&state.db)
        .await;
    }

    let row = sqlx::query(
        "SELECT p.*, z.`name` AS `zone_name` FROM `visitor_policies` p LEFT JOIN `facilities` z ON z.`id` = p.`zone_id` WHERE p.`id` = ?",
    )
    .bind(&policy_id)
    .fetch_one(&state.db)
    .await?;

    Ok(Json(VisitorPolicyDto {
        id: row.try_get("id").unwrap_or_default(),
        tenant_id: row.try_get("tenant_id").unwrap_or_default(),
        zone_id: row.try_get("zone_id").ok().flatten(),
        zone_name: row.try_get("zone_name").ok().flatten(),
        visit_purpose_type: row
            .try_get("visit_purpose_type")
            .unwrap_or_else(|_| "DEFAULT".to_string()),
        approval_policy: row
            .try_get("approval_policy")
            .unwrap_or_else(|_| "AUTO".to_string()),
        require_device_declaration: row.try_get("require_device_declaration").unwrap_or(false),
        allow_vehicle_registration: row.try_get("allow_vehicle_registration").unwrap_or(true),
        retention_days: row.try_get("retention_days").unwrap_or(180),
        is_active: row.try_get("is_active").unwrap_or(true),
        created_at: fmt_dt(&row, "created_at"),
        updated_at: fmt_dt(&row, "updated_at"),
    }))
}

// ==========================================
// 4. 약관 및 보안서약서 (Terms / NDA)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/admin/visitors/terms",
    tag = "AdminVisitor",
    responses((status = 200, description = "약관 및 보안서약서 목록", body = Vec<VisitorTermDto>)),
    security(("bearerAuth" = []))
)]
pub async fn admin_list_visitor_terms(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<VisitorTermDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT * FROM `visitor_terms` WHERE `tenant_id` = ? ORDER BY `term_type` ASC, `created_at` DESC",
    )
    .bind(&admin.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| VisitorTermDto {
            id: r.try_get("id").unwrap_or_default(),
            tenant_id: r.try_get("tenant_id").unwrap_or_default(),
            term_type: r.try_get("term_type").unwrap_or_default(),
            version: r.try_get("version").unwrap_or_default(),
            title: r.try_get("title").unwrap_or_default(),
            content_html: r.try_get("content_html").unwrap_or_default(),
            is_required: r.try_get("is_required").unwrap_or(true),
            is_active: r.try_get("is_active").unwrap_or(false),
            published_at: fmt_opt_dt(&r, "published_at"),
            created_at: fmt_dt(&r, "created_at"),
            updated_at: fmt_dt(&r, "updated_at"),
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/admin/visitors/terms",
    tag = "AdminVisitor",
    request_body = CreateVisitorTermRequest,
    responses((status = 201, description = "약관/NDA 등록", body = VisitorTermDto)),
    security(("bearerAuth" = []))
)]
pub async fn admin_create_visitor_term(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<CreateVisitorTermRequest>,
) -> Result<(StatusCode, Json<VisitorTermDto>), AppError> {
    let term_type = match body.term_type.trim().to_uppercase().as_str() {
        "PRIVACY" => "PRIVACY",
        "NDA" => "NDA",
        _ => return Err(AppError::BadRequest("termType은 PRIVACY 또는 NDA여야 합니다.".to_string())),
    };
    let version = body.version.trim();
    let title = body.title.trim();
    if version.is_empty() || title.is_empty() || body.content_html.trim().is_empty() {
        return Err(AppError::BadRequest("버전, 제목, 본문을 모두 입력해 주세요.".to_string()));
    }

    let id = uuid::Uuid::new_v4().to_string();
    let is_active = body.is_active.unwrap_or(false);
    let is_required = body.is_required.unwrap_or(true);

    let mut tx = state.db.begin().await?;
    if is_active {
        sqlx::query(
            "UPDATE `visitor_terms` SET `is_active` = FALSE WHERE `tenant_id` = ? AND `term_type` = ?",
        )
        .bind(&admin.tenant_id)
        .bind(term_type)
        .execute(&mut *tx)
        .await?;
    }

    sqlx::query(
        "INSERT INTO `visitor_terms` (`id`, `tenant_id`, `term_type`, `version`, `title`, `content_html`, `is_required`, `is_active`, `published_at`, `created_by`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, IF(?, NOW(6), NULL), ?)",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .bind(term_type)
    .bind(version)
    .bind(title)
    .bind(&body.content_html)
    .bind(is_required)
    .bind(is_active)
    .bind(is_active)
    .bind(&admin.id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    let row = sqlx::query("SELECT * FROM `visitor_terms` WHERE `id` = ?")
        .bind(&id)
        .fetch_one(&state.db)
        .await?;

    Ok((
        StatusCode::CREATED,
        Json(VisitorTermDto {
            id: row.try_get("id").unwrap_or_default(),
            tenant_id: row.try_get("tenant_id").unwrap_or_default(),
            term_type: row.try_get("term_type").unwrap_or_default(),
            version: row.try_get("version").unwrap_or_default(),
            title: row.try_get("title").unwrap_or_default(),
            content_html: row.try_get("content_html").unwrap_or_default(),
            is_required: row.try_get("is_required").unwrap_or(true),
            is_active: row.try_get("is_active").unwrap_or(false),
            published_at: fmt_opt_dt(&row, "published_at"),
            created_at: fmt_dt(&row, "created_at"),
            updated_at: fmt_dt(&row, "updated_at"),
        }),
    ))
}

#[utoipa::path(
    post,
    path = "/api/admin/visitors/terms/{id}/activate",
    tag = "AdminVisitor",
    params(("id" = String, Path, description = "약관 ID")),
    responses((status = 200, description = "약관 활성화", body = VisitorTermDto)),
    security(("bearerAuth" = []))
)]
pub async fn admin_activate_visitor_term(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<VisitorTermDto>, AppError> {
    let row = sqlx::query(
        "SELECT `term_type` FROM `visitor_terms` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    let Some(row) = row else {
        return Err(AppError::NotFound("약관 문서를 찾을 수 없습니다.".to_string()));
    };
    let term_type: String = row.try_get("term_type").unwrap_or_default();

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "UPDATE `visitor_terms` SET `is_active` = FALSE WHERE `tenant_id` = ? AND `term_type` = ?",
    )
    .bind(&admin.tenant_id)
    .bind(&term_type)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "UPDATE `visitor_terms` SET `is_active` = TRUE, `published_at` = COALESCE(`published_at`, NOW(6)) WHERE `id` = ?",
    )
    .bind(&id)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    let updated = sqlx::query("SELECT * FROM `visitor_terms` WHERE `id` = ?")
        .bind(&id)
        .fetch_one(&state.db)
        .await?;

    Ok(Json(VisitorTermDto {
        id: updated.try_get("id").unwrap_or_default(),
        tenant_id: updated.try_get("tenant_id").unwrap_or_default(),
        term_type: updated.try_get("term_type").unwrap_or_default(),
        version: updated.try_get("version").unwrap_or_default(),
        title: updated.try_get("title").unwrap_or_default(),
        content_html: updated.try_get("content_html").unwrap_or_default(),
        is_required: updated.try_get("is_required").unwrap_or(true),
        is_active: updated.try_get("is_active").unwrap_or(true),
        published_at: fmt_opt_dt(&updated, "published_at"),
        created_at: fmt_dt(&updated, "created_at"),
        updated_at: fmt_dt(&updated, "updated_at"),
    }))
}

// ==========================================
// 5. 방문 제한자 (Blacklist)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/admin/visitors/blacklist",
    tag = "AdminVisitor",
    responses((status = 200, description = "블랙리스트 목록", body = Vec<VisitorBlacklistDto>)),
    security(("bearerAuth" = []))
)]
pub async fn admin_list_visitor_blacklist(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<VisitorBlacklistDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT * FROM `visitor_blacklist` WHERE `tenant_id` = ? ORDER BY `created_at` DESC",
    )
    .bind(&admin.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| VisitorBlacklistDto {
            id: r.try_get("id").unwrap_or_default(),
            tenant_id: r.try_get("tenant_id").unwrap_or_default(),
            visitor_name: r.try_get("visitor_name").unwrap_or_default(),
            visitor_email: r.try_get("visitor_email").ok().flatten(),
            visitor_phone: r.try_get("visitor_phone").ok().flatten(),
            reason: r.try_get("reason").unwrap_or_default(),
            is_active: r.try_get("is_active").unwrap_or(true),
            created_at: fmt_dt(&r, "created_at"),
            updated_at: fmt_dt(&r, "updated_at"),
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/admin/visitors/blacklist",
    tag = "AdminVisitor",
    request_body = CreateVisitorBlacklistRequest,
    responses((status = 201, description = "블랙리스트 등록", body = VisitorBlacklistDto)),
    security(("bearerAuth" = []))
)]
pub async fn admin_create_visitor_blacklist(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<CreateVisitorBlacklistRequest>,
) -> Result<(StatusCode, Json<VisitorBlacklistDto>), AppError> {
    if body.visitor_name.trim().is_empty() || body.reason.trim().is_empty() {
        return Err(AppError::BadRequest("이름과 제한 사유를 입력해 주세요.".to_string()));
    }
    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `visitor_blacklist` (`id`, `tenant_id`, `visitor_name`, `visitor_email`, `visitor_phone`, `reason`, `created_by`)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .bind(body.visitor_name.trim())
    .bind(body.visitor_email.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.visitor_phone.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(body.reason.trim())
    .bind(&admin.id)
    .execute(&state.db)
    .await?;

    let row = sqlx::query("SELECT * FROM `visitor_blacklist` WHERE `id` = ?")
        .bind(&id)
        .fetch_one(&state.db)
        .await?;

    Ok((
        StatusCode::CREATED,
        Json(VisitorBlacklistDto {
            id: row.try_get("id").unwrap_or_default(),
            tenant_id: row.try_get("tenant_id").unwrap_or_default(),
            visitor_name: row.try_get("visitor_name").unwrap_or_default(),
            visitor_email: row.try_get("visitor_email").ok().flatten(),
            visitor_phone: row.try_get("visitor_phone").ok().flatten(),
            reason: row.try_get("reason").unwrap_or_default(),
            is_active: row.try_get("is_active").unwrap_or(true),
            created_at: fmt_dt(&row, "created_at"),
            updated_at: fmt_dt(&row, "updated_at"),
        }),
    ))
}

#[utoipa::path(
    patch,
    path = "/api/admin/visitors/blacklist/{id}",
    tag = "AdminVisitor",
    params(("id" = String, Path, description = "블랙리스트 ID")),
    request_body = ToggleBlacklistRequest,
    responses((status = 200, description = "블랙리스트 상태 변경", body = VisitorBlacklistDto)),
    security(("bearerAuth" = []))
)]
pub async fn admin_toggle_visitor_blacklist(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<ToggleBlacklistRequest>,
) -> Result<Json<VisitorBlacklistDto>, AppError> {
    let res = sqlx::query(
        "UPDATE `visitor_blacklist` SET `is_active` = ? WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(body.is_active)
    .bind(&id)
    .bind(&admin.tenant_id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("블랙리스트 항목을 찾을 수 없습니다.".to_string()));
    }

    let row = sqlx::query("SELECT * FROM `visitor_blacklist` WHERE `id` = ?")
        .bind(&id)
        .fetch_one(&state.db)
        .await?;

    Ok(Json(VisitorBlacklistDto {
        id: row.try_get("id").unwrap_or_default(),
        tenant_id: row.try_get("tenant_id").unwrap_or_default(),
        visitor_name: row.try_get("visitor_name").unwrap_or_default(),
        visitor_email: row.try_get("visitor_email").ok().flatten(),
        visitor_phone: row.try_get("visitor_phone").ok().flatten(),
        reason: row.try_get("reason").unwrap_or_default(),
        is_active: row.try_get("is_active").unwrap_or(true),
        created_at: fmt_dt(&row, "created_at"),
        updated_at: fmt_dt(&row, "updated_at"),
    }))
}

#[utoipa::path(
    delete,
    path = "/api/admin/visitors/blacklist/{id}",
    tag = "AdminVisitor",
    params(("id" = String, Path, description = "블랙리스트 ID")),
    responses((status = 204, description = "블랙리스트 삭제")),
    security(("bearerAuth" = []))
)]
pub async fn admin_delete_visitor_blacklist(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, AppError> {
    let res = sqlx::query("DELETE FROM `visitor_blacklist` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&admin.tenant_id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("블랙리스트 항목을 찾을 수 없습니다.".to_string()));
    }
    Ok(StatusCode::NO_CONTENT)
}

// ==========================================
// 6. 보안/리셉션 담당자 권한 (Staff Roles)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/admin/visitors/staff-roles",
    tag = "AdminVisitor",
    responses((status = 200, description = "담당자 권한 목록", body = Vec<VisitorStaffRoleDto>)),
    security(("bearerAuth" = []))
)]
pub async fn admin_list_visitor_staff_roles(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<VisitorStaffRoleDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT r.*, u.`name` AS `user_name`, u.`email` AS `user_email`, s.`name` AS `site_name`
         FROM `visitor_staff_roles` r
         LEFT JOIN `user` u ON u.`id` = r.`user_id`
         LEFT JOIN `facility_groups` s ON s.`id` = r.`site_id`
         WHERE r.`tenant_id` = ?
         ORDER BY r.`created_at` DESC",
    )
    .bind(&admin.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| VisitorStaffRoleDto {
            id: r.try_get("id").unwrap_or_default(),
            tenant_id: r.try_get("tenant_id").unwrap_or_default(),
            user_id: r.try_get("user_id").unwrap_or_default(),
            user_name: r.try_get("user_name").ok().flatten(),
            user_email: r.try_get("user_email").ok().flatten(),
            role_type: r.try_get("role_type").unwrap_or_default(),
            site_id: r.try_get("site_id").ok().flatten(),
            site_name: r.try_get("site_name").ok().flatten(),
            created_at: fmt_dt(&r, "created_at"),
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/admin/visitors/staff-roles",
    tag = "AdminVisitor",
    request_body = CreateVisitorStaffRoleRequest,
    responses((status = 201, description = "담당자 권한 등록", body = VisitorStaffRoleDto)),
    security(("bearerAuth" = []))
)]
pub async fn admin_create_visitor_staff_role(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<CreateVisitorStaffRoleRequest>,
) -> Result<(StatusCode, Json<VisitorStaffRoleDto>), AppError> {
    let role_type = match body.role_type.trim().to_uppercase().as_str() {
        "SECURITY_APPROVER" => "SECURITY_APPROVER",
        "RECEPTIONIST" => "RECEPTIONIST",
        _ => return Err(AppError::BadRequest("유효하지 않은 담당자 유형입니다.".to_string())),
    };
    let site_id = body.site_id.as_deref().filter(|s| !s.is_empty());
    if let Some(sid) = site_id {
        let valid_group: Option<String> = sqlx::query_scalar(
            "SELECT `id` FROM `facility_groups`
             WHERE `id` = ? AND `tenant_id` = ? AND `allow_visitor_management` = TRUE
             LIMIT 1",
        )
        .bind(sid)
        .bind(&admin.tenant_id)
        .fetch_optional(&state.db)
        .await?;
        if valid_group.is_none() {
            return Err(AppError::BadRequest(
                "방문관리가 활성화된 시설 그룹만 담당 범위로 지정할 수 있습니다.".to_string(),
            ));
        }
    }
    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `visitor_staff_roles` (`id`, `tenant_id`, `user_id`, `role_type`, `site_id`)
         VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .bind(&body.user_id)
    .bind(role_type)
    .bind(site_id)
    .execute(&state.db)
    .await?;

    let row = sqlx::query(
        "SELECT r.*, u.`name` AS `user_name`, u.`email` AS `user_email`, s.`name` AS `site_name`
         FROM `visitor_staff_roles` r
         LEFT JOIN `user` u ON u.`id` = r.`user_id`
         LEFT JOIN `facility_groups` s ON s.`id` = r.`site_id`
         WHERE r.`id` = ?",
    )
    .bind(&id)
    .fetch_one(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(VisitorStaffRoleDto {
            id: row.try_get("id").unwrap_or_default(),
            tenant_id: row.try_get("tenant_id").unwrap_or_default(),
            user_id: row.try_get("user_id").unwrap_or_default(),
            user_name: row.try_get("user_name").ok().flatten(),
            user_email: row.try_get("user_email").ok().flatten(),
            role_type: row.try_get("role_type").unwrap_or_default(),
            site_id: row.try_get("site_id").ok().flatten(),
            site_name: row.try_get("site_name").ok().flatten(),
            created_at: fmt_dt(&row, "created_at"),
        }),
    ))
}

#[utoipa::path(
    delete,
    path = "/api/admin/visitors/staff-roles/{id}",
    tag = "AdminVisitor",
    params(("id" = String, Path, description = "권한 ID")),
    responses((status = 204, description = "담당자 권한 삭제")),
    security(("bearerAuth" = []))
)]
pub async fn admin_delete_visitor_staff_role(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, AppError> {
    let res = sqlx::query("DELETE FROM `visitor_staff_roles` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&admin.tenant_id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("담당자 권한을 찾을 수 없습니다.".to_string()));
    }
    Ok(StatusCode::NO_CONTENT)
}


// ==========================================
// 7. 출입 대장 조회, CSV 내보내기, 직권 취소 (VIS-6)
// ==========================================

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct VisitorLedgerQuery {
    pub site_id: Option<String>,
    pub zone_id: Option<String>,
    pub status: Option<String>,
    pub start_from: Option<String>,
    pub end_to: Option<String>,
    pub search: Option<String>,
    pub page: Option<u64>,
    pub page_size: Option<u64>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorLedgerItemDto {
    pub id: String,
    pub reservation_code: String,
    pub visit_type: String,
    pub status: String,
    pub site_id: String,
    pub site_name: String,
    pub zone_id: String,
    pub zone_name: String,
    pub host_user_id: String,
    pub host_name: String,
    pub visitor_name: String,
    pub visitor_company: Option<String>,
    pub visitor_email: String,
    pub visitor_phone: String,
    pub purpose: String,
    pub vehicle_number: Option<String>,
    pub planned_start_at: String,
    pub planned_end_at: String,
    pub pass_badge_number: Option<String>,
    pub checked_in_at: Option<String>,
    pub checked_out_at: Option<String>,
    pub terminated_reason: Option<String>,
    pub pii_masked_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorLedgerListResponse {
    pub items: Vec<VisitorLedgerItemDto>,
    pub total: i64,
    pub page: u64,
    pub page_size: u64,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorAuditLogDto {
    pub id: String,
    pub request_id: String,
    pub actor_id: Option<String>,
    pub actor_name: Option<String>,
    pub actor_role: String,
    pub action: String,
    pub from_status: Option<String>,
    pub to_status: Option<String>,
    pub reason: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct VisitorForceCancelRequest {
    pub reason: String,
}

fn push_ledger_filters<'a>(
    qb: &mut sqlx::QueryBuilder<'a, sqlx::MySql>,
    tenant_id: &'a str,
    q: &'a VisitorLedgerQuery,
) {
    qb.push(" WHERE r.`tenant_id` = ").push_bind(tenant_id);
    if let Some(site_id) = q.site_id.as_deref().filter(|s| !s.is_empty()) {
        qb.push(" AND r.`site_id` = ").push_bind(site_id);
    }
    if let Some(zone_id) = q.zone_id.as_deref().filter(|s| !s.is_empty()) {
        qb.push(" AND r.`zone_id` = ").push_bind(zone_id);
    }
    if let Some(status) = q.status.as_deref().filter(|s| !s.is_empty() && *s != "ALL") {
        qb.push(" AND r.`status` = ").push_bind(status);
    }
    if let Some(start_from) = q.start_from.as_deref().filter(|s| !s.is_empty()) {
        if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(start_from) {
            qb.push(" AND r.`planned_start_at` >= ")
                .push_bind(dt.naive_utc());
        }
    }
    if let Some(end_to) = q.end_to.as_deref().filter(|s| !s.is_empty()) {
        if let Ok(dt) = chrono::DateTime::parse_from_rfc3339(end_to) {
            qb.push(" AND r.`planned_start_at` <= ")
                .push_bind(dt.naive_utc());
        }
    }
    if let Some(search) = q.search.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let like = format!("%{search}%");
        qb.push(" AND (r.`visitor_name` LIKE ")
            .push_bind(like.clone())
            .push(" OR r.`visitor_company` LIKE ")
            .push_bind(like.clone())
            .push(" OR r.`reservation_code` LIKE ")
            .push_bind(like.clone())
            .push(" OR u.`name` LIKE ")
            .push_bind(like)
            .push(")");
    }
}

fn map_ledger_row(r: sqlx::mysql::MySqlRow) -> VisitorLedgerItemDto {
    VisitorLedgerItemDto {
        id: r.try_get("id").unwrap_or_default(),
        reservation_code: r.try_get("reservation_code").unwrap_or_default(),
        visit_type: r.try_get("visit_type").unwrap_or_default(),
        status: r.try_get("status").unwrap_or_default(),
        site_id: r.try_get("site_id").unwrap_or_default(),
        site_name: r.try_get("site_name").unwrap_or_default(),
        zone_id: r.try_get("zone_id").unwrap_or_default(),
        zone_name: r.try_get("zone_name").unwrap_or_default(),
        host_user_id: r.try_get("host_user_id").unwrap_or_default(),
        host_name: r.try_get("host_name").unwrap_or_default(),
        visitor_name: r.try_get("visitor_name").unwrap_or_default(),
        visitor_company: r.try_get("visitor_company").ok().flatten(),
        visitor_email: r.try_get("visitor_email").unwrap_or_default(),
        visitor_phone: r.try_get("visitor_phone").unwrap_or_default(),
        purpose: r.try_get("purpose").unwrap_or_default(),
        vehicle_number: r.try_get("vehicle_number").ok().flatten(),
        planned_start_at: fmt_dt(&r, "planned_start_at"),
        planned_end_at: fmt_dt(&r, "planned_end_at"),
        pass_badge_number: r.try_get("pass_badge_number").ok().flatten(),
        checked_in_at: fmt_opt_dt(&r, "checked_in_at"),
        checked_out_at: fmt_opt_dt(&r, "checked_out_at"),
        terminated_reason: r.try_get("terminated_reason").ok().flatten(),
        pii_masked_at: fmt_opt_dt(&r, "pii_masked_at"),
        created_at: fmt_dt(&r, "created_at"),
    }
}

#[utoipa::path(
    get,
    path = "/api/admin/visitors/requests",
    tag = "AdminVisitor",
    params(VisitorLedgerQuery),
    responses((status = 200, description = "방문 출입 대장 목록", body = VisitorLedgerListResponse)),
    security(("bearerAuth" = []))
)]
pub async fn admin_list_visitor_requests(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<VisitorLedgerQuery>,
) -> Result<Json<VisitorLedgerListResponse>, AppError> {
    let page = q.page.unwrap_or(1).max(1);
    let page_size = q.page_size.unwrap_or(20).clamp(1, 100);
    let offset = (page - 1) * page_size;

    let mut count_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT COUNT(*) AS `cnt`
         FROM `visitor_requests` r
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`",
    );
    push_ledger_filters(&mut count_qb, &admin.tenant_id, &q);
    let total: i64 = count_qb
        .build()
        .fetch_one(&state.db)
        .await?
        .try_get("cnt")
        .unwrap_or(0);

    let mut list_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT r.*, s.`name` AS `site_name`, z.`name` AS `zone_name`, COALESCE(u.`name`, '') AS `host_name`
         FROM `visitor_requests` r
         INNER JOIN `facility_groups` s ON s.`id` = r.`site_id`
         LEFT JOIN `facilities` z ON z.`id` = r.`zone_id`
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`",
    );
    push_ledger_filters(&mut list_qb, &admin.tenant_id, &q);
    list_qb
        .push(" ORDER BY r.`planned_start_at` DESC, r.`created_at` DESC LIMIT ")
        .push_bind(page_size as i64)
        .push(" OFFSET ")
        .push_bind(offset as i64);

    let rows = list_qb.build().fetch_all(&state.db).await?;
    let items = rows.into_iter().map(map_ledger_row).collect();

    Ok(Json(VisitorLedgerListResponse {
        items,
        total,
        page,
        page_size,
    }))
}

fn csv_escape(val: &str) -> String {
    if val.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", val.replace('"', "\"\""))
    } else {
        val.to_string()
    }
}

#[utoipa::path(
    get,
    path = "/api/admin/visitors/requests/export.csv",
    tag = "AdminVisitor",
    params(VisitorLedgerQuery),
    responses((status = 200, description = "출입 대장 CSV 다운로드")),
    security(("bearerAuth" = []))
)]
pub async fn admin_export_visitor_requests_csv(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<VisitorLedgerQuery>,
) -> Result<impl axum::response::IntoResponse, AppError> {
    let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT r.*, s.`name` AS `site_name`, z.`name` AS `zone_name`, COALESCE(u.`name`, '') AS `host_name`
         FROM `visitor_requests` r
         INNER JOIN `facility_groups` s ON s.`id` = r.`site_id`
         LEFT JOIN `facilities` z ON z.`id` = r.`zone_id`
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`",
    );
    push_ledger_filters(&mut qb, &admin.tenant_id, &q);
    qb.push(" ORDER BY r.`planned_start_at` DESC LIMIT 5000");

    let rows = qb.build().fetch_all(&state.db).await?;
    let mut out = String::from("\u{FEFF}예약번호,상태,방문시설,방문자명,소속,이메일,연락처,접견인,방문목적,차량번호,예정시작,예정종료,방문증번호,체크인시각,체크아웃시각,취소/반려사유\r\n");

    for r in rows {
        let item = map_ledger_row(r);
        let cols = [
            item.reservation_code,
            item.status,
            item.zone_name,
            item.visitor_name,
            item.visitor_company.unwrap_or_default(),
            item.visitor_email,
            item.visitor_phone,
            item.host_name,
            item.purpose,
            item.vehicle_number.unwrap_or_default(),
            item.planned_start_at,
            item.planned_end_at,
            item.pass_badge_number.unwrap_or_default(),
            item.checked_in_at.unwrap_or_default(),
            item.checked_out_at.unwrap_or_default(),
            item.terminated_reason.unwrap_or_default(),
        ];
        let line = cols
            .iter()
            .map(|c| csv_escape(c))
            .collect::<Vec<_>>()
            .join(",");
        out.push_str(&line);
        out.push_str("\r\n");
    }

    Ok((
        [
            (axum::http::header::CONTENT_TYPE, "text/csv; charset=utf-8"),
            (
                axum::http::header::CONTENT_DISPOSITION,
                "attachment; filename=\"visitor-ledger.csv\"",
            ),
        ],
        out,
    ))
}

#[utoipa::path(
    get,
    path = "/api/admin/visitors/requests/{id}/audit-logs",
    tag = "AdminVisitor",
    params(("id" = String, Path, description = "방문 예약 ID")),
    responses((status = 200, description = "방문 감사 이력", body = Vec<VisitorAuditLogDto>)),
    security(("bearerAuth" = []))
)]
pub async fn admin_get_visitor_audit_logs(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Vec<VisitorAuditLogDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT l.*, u.`name` AS `actor_name`
         FROM `visitor_audit_logs` l
         LEFT JOIN `user` u ON u.`id` = l.`actor_id`
         WHERE l.`tenant_id` = ? AND l.`request_id` = ?
         ORDER BY l.`created_at` ASC",
    )
    .bind(&admin.tenant_id)
    .bind(&id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| VisitorAuditLogDto {
            id: r.try_get("id").unwrap_or_default(),
            request_id: r.try_get("request_id").unwrap_or_default(),
            actor_id: r.try_get("actor_id").ok().flatten(),
            actor_name: r.try_get("actor_name").ok().flatten(),
            actor_role: r.try_get("actor_role").unwrap_or_default(),
            action: r.try_get("action").unwrap_or_default(),
            from_status: r.try_get("from_status").ok().flatten(),
            to_status: r.try_get("to_status").ok().flatten(),
            reason: r.try_get("reason").ok().flatten(),
            created_at: fmt_dt(&r, "created_at"),
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/admin/visitors/requests/{id}/cancel",
    tag = "AdminVisitor",
    params(("id" = String, Path, description = "방문 예약 ID")),
    request_body = VisitorForceCancelRequest,
    responses((status = 200, description = "관리자 직권 취소")),
    security(("bearerAuth" = []))
)]
pub async fn admin_force_cancel_visitor_request(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<VisitorForceCancelRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    let reason = body.reason.trim();
    if reason.is_empty() {
        return Err(AppError::BadRequest("직권 취소 사유를 반드시 입력해 주세요.".to_string()));
    }

    let row = sqlx::query(
        "SELECT `status` FROM `visitor_requests` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    let Some(row) = row else {
        return Err(AppError::NotFound("방문 예약을 찾을 수 없습니다.".to_string()));
    };

    let current_str: String = row.try_get("status").unwrap_or_default();
    let current = crate::services::visitor_policy::VisitorStatus::parse(&current_str)
        .ok_or_else(|| AppError::Internal("알 수 없는 방문 상태입니다.".to_string()))?;
    crate::services::visitor_policy::validate_transition(
        current,
        crate::services::visitor_policy::VisitorStatus::Cancelled,
    )?;

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "UPDATE `visitor_requests` SET `status` = 'CANCELLED', `terminated_reason` = ? WHERE `id` = ?",
    )
    .bind(reason)
    .bind(&id)
    .execute(&mut *tx)
    .await?;

    let log_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_id`, `actor_role`, `action`, `from_status`, `to_status`, `reason`)
         VALUES (?, ?, ?, ?, 'ADMIN', 'CANCELLED', ?, 'CANCELLED', ?)",
    )
    .bind(&log_id)
    .bind(&admin.tenant_id)
    .bind(&id)
    .bind(&admin.id)
    .bind(current.as_str())
    .bind(reason)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    crate::routes::visitor::delete_visitor_calendar_event(&state.db, &id).await;

    let st_notif = state.clone();
    let req_id_notif = id.clone();
    let reason_notif = reason.to_string();
    tokio::spawn(async move {
        crate::services::visitor_notifier::notify_visitor_terminated(st_notif, req_id_notif, "직권 취소", reason_notif).await;
    });

    Ok(Json(serde_json::json!({ "ok": true, "status": "CANCELLED" })))
}
