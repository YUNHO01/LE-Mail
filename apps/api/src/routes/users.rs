use crate::error::AppError;
use crate::middleware::auth::{AdminUser, AuthUser};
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
pub struct UserQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub search: Option<String>,
    pub role: Option<String>,
    pub department_id: Option<String>,
    pub include_sub_departments: Option<String>,
    pub employment_status: Option<String>,
    pub is_active: Option<String>,
    pub sort_by: Option<String>,
    pub sort_order: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UserItemDto {
    pub id: String,
    pub email: String,
    pub name: String,
    pub role: String,
    pub is_active: bool,
    pub mailbox_quota_mb: i32,
    pub preferred_language: String,
    pub timezone: String,
    pub employee_id: Option<String>,
    pub department_id: Option<String>,
    pub department_name: Option<String>,
    pub position: Option<String>,
    pub job_title: Option<String>,
    pub phone: Option<String>,
    pub mobile: Option<String>,
    pub employment_status: String,
    pub hire_date: Option<String>,
    pub use_signature: bool,
    pub signature_html: Option<String>,
    pub last_login_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PaginatedUsersResponse {
    pub items: Vec<UserItemDto>,
    pub total: i64,
    pub page: i64,
    pub limit: i64,
    pub total_pages: i64,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateUserDto {
    pub email: String,
    pub password: String,
    pub name: String,
    pub role: Option<String>,
    pub mailbox_quota_mb: Option<i32>,
    pub preferred_language: Option<String>,
    pub timezone: Option<String>,
    pub employee_id: Option<String>,
    pub department_id: Option<String>,
    pub position: Option<String>,
    pub job_title: Option<String>,
    pub phone: Option<String>,
    pub mobile: Option<String>,
    pub employment_status: Option<String>,
    pub hire_date: Option<String>,
    pub send_welcome_mail: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateUserDto {
    pub name: Option<String>,
    pub password: Option<String>,
    pub role: Option<String>,
    pub is_active: Option<bool>,
    pub mailbox_quota_mb: Option<i32>,
    pub preferred_language: Option<String>,
    pub timezone: Option<String>,
    pub employee_id: Option<String>,
    pub department_id: Option<String>,
    pub position: Option<String>,
    pub job_title: Option<String>,
    pub phone: Option<String>,
    pub mobile: Option<String>,
    pub employment_status: Option<String>,
    pub hire_date: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BulkUpdateMailboxQuotaDto {
    pub user_ids: Option<Vec<String>>,
    pub apply_all: Option<bool>,
    pub mailbox_quota_mb: i32,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StorageUsageDto {
    pub quota_mb: i32,
    pub used_bytes: i64,
    pub used_mb: f64,
    pub free_mb: f64,
    pub usage_percent: f64,
    pub message_count: i64,
    pub tenant_used_bytes: i64,
    pub tenant_limit_bytes: Option<i64>,
    pub tenant_usage_percent: Option<f64>,
    pub tenant_storage_mode: String,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SignatureDto {
    pub use_signature: bool,
    pub signature_html: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ChangePasswordDto {
    pub current_password: String,
    pub new_password: String,
}

fn dt_to_iso(dt: Option<NaiveDateTime>) -> Option<String> {
    dt.map(|n| DateTime::<Utc>::from_naive_utc_and_offset(n, Utc).to_rfc3339())
}

fn row_to_user_dto(row: &sqlx::mysql::MySqlRow) -> UserItemDto {
    let now_str = Utc::now().to_rfc3339();
    UserItemDto {
        id: row.try_get("id").unwrap_or_default(),
        email: row.try_get("email").unwrap_or_default(),
        name: row.try_get("name").unwrap_or_default(),
        role: row.try_get("role").unwrap_or_else(|_| "USER".to_string()),
        is_active: row.try_get("is_active").unwrap_or(true),
        mailbox_quota_mb: row.try_get("mailbox_quota_mb").unwrap_or(512),
        preferred_language: row
            .try_get("preferred_language")
            .unwrap_or_else(|_| "ko".to_string()),
        timezone: row
            .try_get("timezone")
            .unwrap_or_else(|_| "Asia/Seoul".to_string()),
        employee_id: row.try_get("employee_id").ok().flatten(),
        department_id: row.try_get("department_id").ok().flatten(),
        department_name: row.try_get("department_name").ok().flatten(),
        position: row.try_get("position").ok().flatten(),
        job_title: row.try_get("job_title").ok().flatten(),
        phone: row.try_get("phone").ok().flatten(),
        mobile: row.try_get("mobile").ok().flatten(),
        employment_status: row
            .try_get("employment_status")
            .unwrap_or_else(|_| "ACTIVE".to_string()),
        hire_date: row
            .try_get::<Option<chrono::NaiveDate>, _>("hire_date")
            .ok()
            .flatten()
            .map(|d| d.format("%Y-%m-%d").to_string()),
        use_signature: row.try_get("use_signature").unwrap_or(false),
        signature_html: row.try_get("signature_html").ok().flatten(),
        last_login_at: dt_to_iso(row.try_get("last_login_at").ok().flatten()),
        created_at: dt_to_iso(row.try_get("created_at").ok().flatten()).unwrap_or_else(|| now_str.clone()),
        updated_at: dt_to_iso(row.try_get("updated_at").ok().flatten()).unwrap_or(now_str),
    }
}

pub async fn ensure_user_system_folders(
    pool: &sqlx::MySqlPool,
    user_id: &str,
) -> Result<(), AppError> {
    let tenant_id: String = sqlx::query_scalar("SELECT `tenant_id` FROM `user` WHERE `id` = ? LIMIT 1")
        .bind(user_id)
        .fetch_optional(pool)
        .await?
        .unwrap_or_else(|| crate::db::DEFAULT_TENANT_ID.to_string());

    let system_folders = [
        ("받은편지함", "INBOX", 1),
        ("보낸편지함", "SENT", 2),
        ("임시보관함", "DRAFTS", 3),
        ("스팸메일함", "SPAM", 4),
        ("휴지통", "TRASH", 5),
        ("개인편지함", "CUSTOM", 6),
    ];

    let existing_types: Vec<String> = sqlx::query_scalar(
        "SELECT `type` FROM `mail_folder` WHERE `user_id` = ? AND `is_system` = TRUE",
    )
    .bind(user_id)
    .fetch_all(pool)
    .await?;

    let uidvalidity = Utc::now().timestamp() as u32;
    for (name, ftype, order) in system_folders {
        if existing_types.iter().any(|t| t == ftype) {
            continue;
        }
        let fid = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO `mail_folder` (`id`, `tenant_id`, `user_id`, `name`, `type`, `sort_order`, `is_system`, `uidvalidity`, `uidnext`) VALUES (?, ?, ?, ?, ?, ?, TRUE, ?, 1)",
        )
        .bind(fid)
        .bind(&tenant_id)
        .bind(user_id)
        .bind(name)
        .bind(ftype)
        .bind(order)
        .bind(uidvalidity)
        .execute(pool)
        .await?;
    }
    Ok(())
}

fn push_user_filters<'a>(
    qb: &mut sqlx::QueryBuilder<'a, sqlx::MySql>,
    tenant_id: &'a str,
    search_pattern: &'a Option<String>,
    role_filter: &'a Option<String>,
    employment_status: &'a Option<String>,
    is_active: Option<bool>,
    only_unassigned: bool,
    target_dept_ids: &'a Option<Vec<String>>,
) {
    qb.push(" WHERE u.`tenant_id` = ");
    qb.push_bind(tenant_id);
    qb.push(" AND u.`role` <> 'PLATFORM_ADMIN'");
    if let Some(ref pat) = search_pattern {
        qb.push(" AND (u.`email` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR u.`name` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR u.`employee_id` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR d.`name` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR u.`position` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR u.`job_title` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR u.`phone` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR u.`mobile` LIKE ");
        qb.push_bind(pat);
        qb.push(")");
    }
    if let Some(ref r) = role_filter {
        qb.push(" AND u.`role` = ");
        qb.push_bind(r);
    }
    if let Some(ref status) = employment_status {
        qb.push(" AND u.`employment_status` = ");
        qb.push_bind(status);
    }
    if let Some(active) = is_active {
        qb.push(" AND u.`is_active` = ");
        qb.push_bind(active);
    }
    if only_unassigned {
        qb.push(" AND u.`department_id` IS NULL");
    } else if let Some(ref ids) = target_dept_ids {
        qb.push(" AND u.`department_id` IN (");
        let mut sep = qb.separated(", ");
        for id in ids {
            sep.push_bind(id);
        }
        sep.push_unseparated(")");
    }
}

#[utoipa::path(
    get,
    path = "/api/users",
    tag = "Users",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사용자 목록 조회", body = PaginatedUsersResponse))
)]
pub async fn list_users(
    admin: AdminUser,
    State(state): State<AppState>,
    Query(query): Query<UserQuery>,
) -> Result<Json<PaginatedUsersResponse>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let page = query.page.unwrap_or(1).max(1);
    let limit = query.limit.unwrap_or(20).clamp(1, 200);
    let offset = (page - 1) * limit;

    let search_pattern = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));
    let role_filter = query
        .role
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let employment_status = query
        .employment_status
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.to_uppercase());
    let is_active = query.is_active.as_deref().and_then(|v| match v.trim() {
        "true" | "1" => Some(true),
        "false" | "0" => Some(false),
        _ => None,
    });
    let dept_filter = query
        .department_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let include_sub = query
        .include_sub_departments
        .as_deref()
        .map(|v| v != "false" && v != "0")
        .unwrap_or(true);

    // Resolve department IDs using department.path prefix when possible
    let mut target_dept_ids: Option<Vec<String>> = None;
    let mut only_unassigned = false;

    if let Some(ref did) = dept_filter {
        if did == "unassigned" {
            only_unassigned = true;
        } else if include_sub {
            let dept_path: Option<String> = sqlx::query_scalar(
                "SELECT `path` FROM `department` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
            )
            .bind(did)
            .bind(tenant_id)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();

            if let Some(path) = dept_path.filter(|p| !p.is_empty()) {
                let prefix_pat = format!("{path}/%");
                let mut ids: Vec<String> = sqlx::query_scalar(
                    "SELECT `id` FROM `department` WHERE `tenant_id` = ? AND (`id` = ? OR `path` LIKE ?)",
                )
                .bind(tenant_id)
                .bind(did)
                .bind(&prefix_pat)
                .fetch_all(&state.db)
                .await
                .unwrap_or_default();
                if !ids.iter().any(|x| x == did) {
                    ids.push(did.clone());
                }
                target_dept_ids = Some(ids);
            } else {
                target_dept_ids = Some(vec![did.clone()]);
            }
        } else {
            target_dept_ids = Some(vec![did.clone()]);
        }
    }

    let mut count_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT COUNT(*) FROM `user` u LEFT JOIN `department` d ON d.`id` = u.`department_id`",
    );
    push_user_filters(
        &mut count_qb,
        tenant_id,
        &search_pattern,
        &role_filter,
        &employment_status,
        is_active,
        only_unassigned,
        &target_dept_ids,
    );
    let total: i64 = count_qb.build_query_scalar().fetch_one(&state.db).await?;

    let mut list_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT u.*, d.`name` AS department_name FROM `user` u LEFT JOIN `department` d ON d.`id` = u.`department_id`",
    );
    push_user_filters(
        &mut list_qb,
        tenant_id,
        &search_pattern,
        &role_filter,
        &employment_status,
        is_active,
        only_unassigned,
        &target_dept_ids,
    );

    let sort_col = match query.sort_by.as_deref() {
        Some("name") => "u.`name`",
        Some("email") => "u.`email`",
        Some("employeeId") => "u.`employee_id`",
        Some("departmentName") => "d.`name`",
        Some("position") => "u.`position`",
        _ => "u.`created_at`",
    };
    let sort_dir = match query.sort_order.as_deref().map(str::to_ascii_lowercase).as_deref() {
        Some("asc") => "ASC",
        _ => "DESC",
    };
    list_qb.push(format!(" ORDER BY {sort_col} {sort_dir} LIMIT "));
    list_qb.push_bind(limit);
    list_qb.push(" OFFSET ");
    list_qb.push_bind(offset);

    let rows = list_qb.build().fetch_all(&state.db).await?;

    let items = rows.iter().map(row_to_user_dto).collect();
    let total_pages = ((total as f64) / (limit as f64)).ceil() as i64;

    Ok(Json(PaginatedUsersResponse {
        items,
        total,
        page,
        limit,
        total_pages: total_pages.max(1),
    }))
}

#[utoipa::path(
    get,
    path = "/api/users/me/storage-usage",
    tag = "Users",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사서함 스토리지 사용량", body = StorageUsageDto))
)]
pub async fn get_my_storage_usage(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<StorageUsageDto>, AppError> {
    let quota_mb: i32 = sqlx::query_scalar("SELECT `mailbox_quota_mb` FROM `user` WHERE `id` = ?")
        .bind(&user.id)
        .fetch_one(&state.db)
        .await?;

    let message_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `user_mail` WHERE `user_id` = ?")
            .bind(&user.id)
            .fetch_one(&state.db)
            .await?;

    let att_bytes: i64 = sqlx::query_scalar(
        "SELECT COALESCE(SUM(a.`size_bytes`), 0)
         FROM `user_mail` um
         INNER JOIN `mail_attachment` a ON a.`message_id` = um.`message_id`
         WHERE um.`user_id` = ?",
    )
    .bind(&user.id)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    let eml_paths: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT mm.`raw_file_path`
         FROM `user_mail` um
         INNER JOIN `mail_message` mm ON mm.`id` = um.`message_id`
         WHERE um.`user_id` = ?",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let storage = state.storage_service().await;
    let mut eml_bytes: i64 = 0;
    for p in &eml_paths {
        eml_bytes += i64::try_from(storage.head_object_size(p).await).unwrap_or(0);
    }
    let used_bytes = att_bytes + eml_bytes;

    let used_mb = ((used_bytes as f64 / (1024.0 * 1024.0)) * 100.0).round() / 100.0;
    let free_mb = ((quota_mb as f64 - used_mb).max(0.0) * 100.0).round() / 100.0;
    let usage_percent = if quota_mb > 0 {
        ((used_mb / quota_mb as f64) * 1000.0).round() / 10.0
    } else {
        100.0
    }
    .min(100.0);

    let breakdown = crate::services::entitlement::get_tenant_storage_breakdown(&state, &user.tenant_id)
        .await
        .unwrap_or(crate::services::entitlement::TenantStorageBreakdownDto {
            tenant_id: user.tenant_id.clone(),
            limit_bytes: None,
            used_bytes: 0,
            mail_used_bytes: 0,
            non_mail_used_bytes: 0,
            mailbox_quota_total_bytes: 0,
            effective_allocated_bytes: 0,
            remaining_bytes: None,
            is_over_allocated: false,
            active_user_count: 0,
            storage_override_mode: "INHERIT".to_string(),
            storage_override_bytes: None,
            services: Vec::new(),
        });

    let tenant_usage_percent = breakdown
        .limit_bytes
        .filter(|&l| l > 0)
        .map(|l| (((breakdown.used_bytes as f64 / l as f64) * 1000.0).round() / 10.0).min(100.0));

    let tenant_storage_mode = if breakdown.limit_bytes.is_none() {
        "UNLIMITED".to_string()
    } else if breakdown.storage_override_mode == "PER_USER" {
        "PER_USER".to_string()
    } else {
        "TOTAL".to_string()
    };

    Ok(Json(StorageUsageDto {
        quota_mb,
        used_bytes,
        used_mb,
        free_mb,
        usage_percent,
        message_count,
        tenant_used_bytes: breakdown.used_bytes,
        tenant_limit_bytes: breakdown.limit_bytes,
        tenant_usage_percent,
        tenant_storage_mode,
    }))
}

#[utoipa::path(
    get,
    path = "/api/users/me/signature",
    tag = "Users",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "서명 설정 조회", body = SignatureDto))
)]
pub async fn get_my_signature(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<SignatureDto>, AppError> {
    let row = sqlx::query("SELECT `use_signature`, `signature_html` FROM `user` WHERE `id` = ?")
        .bind(&user.id)
        .fetch_one(&state.db)
        .await?;

    Ok(Json(SignatureDto {
        use_signature: row.try_get("use_signature").unwrap_or(false),
        signature_html: row.try_get("signature_html").ok().flatten(),
    }))
}

#[utoipa::path(
    put,
    path = "/api/users/me/signature",
    tag = "Users",
    security(("bearerAuth" = [])),
    request_body = SignatureDto,
    responses((status = 200, description = "서명 설정 저장", body = SignatureDto))
)]
pub async fn update_my_signature(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<SignatureDto>,
) -> Result<Json<SignatureDto>, AppError> {
    sqlx::query("UPDATE `user` SET `use_signature` = ?, `signature_html` = ? WHERE `id` = ?")
        .bind(dto.use_signature)
        .bind(&dto.signature_html)
        .bind(&user.id)
        .execute(&state.db)
        .await?;

    Ok(Json(dto))
}

#[utoipa::path(
    put,
    path = "/api/users/me/password",
    tag = "Users",
    security(("bearerAuth" = [])),
    request_body = ChangePasswordDto,
    responses((status = 200, description = "비밀번호 변경 성공"))
)]
pub async fn change_my_password(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<ChangePasswordDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let current_hash: String =
        sqlx::query_scalar("SELECT `password_hash` FROM `user` WHERE `id` = ?")
            .bind(&user.id)
            .fetch_one(&state.db)
            .await?;

    if !bcrypt::verify(&dto.current_password, &current_hash).unwrap_or(false) {
        return Err(AppError::BadRequest(
            "현재 비밀번호가 일치하지 않습니다.".to_string(),
        ));
    }

    if bcrypt::verify(&dto.new_password, &current_hash).unwrap_or(false) {
        return Err(AppError::BadRequest(
            "새 비밀번호는 현재 비밀번호와 다르게 설정해야 합니다.".to_string(),
        ));
    }

    if dto.new_password.len() < 8 {
        return Err(AppError::BadRequest(
            "새 비밀번호는 최소 8자 이상이어야 합니다.".to_string(),
        ));
    }

    let new_hash = bcrypt::hash(&dto.new_password, 10)
        .map_err(|e| AppError::Internal(format!("Password hash error: {e}")))?;

    sqlx::query("UPDATE `user` SET `password_hash` = ? WHERE `id` = ?")
        .bind(new_hash)
        .bind(&user.id)
        .execute(&state.db)
        .await?;

    Ok(Json(serde_json::json!({
        "success": true,
        "message": "비밀번호가 성공적으로 변경되었습니다."
    })))
}

#[utoipa::path(
    get,
    path = "/api/users/{id}",
    tag = "Users",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사용자 상세 조회", body = UserItemDto))
)]
pub async fn get_user(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<UserItemDto>, AppError> {
    let row = sqlx::query(
        "SELECT u.*, d.`name` AS department_name
         FROM `user` u
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         WHERE u.`id` = ? AND u.`tenant_id` = ? AND u.`role` <> 'PLATFORM_ADMIN' LIMIT 1",
    )
    .bind(&id)
    .bind(&admin.0.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("사용자를 찾을 수 없습니다.".to_string()))?;

    Ok(Json(row_to_user_dto(&row)))
}

#[utoipa::path(
    post,
    path = "/api/users",
    tag = "Users",
    security(("bearerAuth" = [])),
    request_body = CreateUserDto,
    responses((status = 201, description = "사용자 등록 성공", body = UserItemDto))
)]
pub async fn create_user(
    admin: AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateUserDto>,
) -> Result<(StatusCode, Json<UserItemDto>), AppError> {
    let tenant_id = &admin.0.tenant_id;
    crate::services::entitlement::check_seat_quota(&state, tenant_id).await?;
    let email = dto.email.trim().to_lowercase();
    let Some((_, email_domain)) = email.split_once('@') else {
        return Err(AppError::BadRequest("유효한 이메일 주소를 입력해 주세요.".to_string()));
    };

    let domain_active: Option<bool> = sqlx::query_scalar(
        "SELECT `is_active` FROM `domain` WHERE LOWER(`name`) = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(email_domain)
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?;
    match domain_active {
        None => {
            return Err(AppError::BadRequest(format!(
                "등록되지 않은 도메인({email_domain})입니다."
            )));
        }
        Some(false) => {
            return Err(AppError::BadRequest(format!(
                "비활성화된 도메인({email_domain})입니다."
            )));
        }
        Some(true) => {}
    }

    let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `user` WHERE `email` = ?")
        .bind(&email)
        .fetch_one(&state.db)
        .await?;
    if exists > 0 {
        return Err(AppError::Conflict("이미 등록된 이메일 계정입니다.".to_string()));
    }

    if let Some(emp_id) = dto.employee_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let emp_exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `user` WHERE `tenant_id` = ? AND `employee_id` = ?")
            .bind(tenant_id)
            .bind(emp_id)
            .fetch_one(&state.db)
            .await?;
        if emp_exists > 0 {
            return Err(AppError::Conflict("이미 등록된 사번입니다.".to_string()));
        }
    }

    let password_hash = bcrypt::hash(&dto.password, 10)
        .map_err(|e| AppError::Internal(format!("Password hash error: {e}")))?;

    let user_id = uuid::Uuid::new_v4().to_string();
    let role = dto.role.unwrap_or_else(|| "USER".to_string());
    let quota = dto.mailbox_quota_mb.unwrap_or(512);
    if quota < 1 {
        return Err(AppError::BadRequest("메일함 용량은 최소 1 MB 이상이어야 합니다.".to_string()));
    }
    let current_quota_mb: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`mailbox_quota_mb`), 0) AS SIGNED) FROM `user` WHERE `tenant_id` = ? AND `is_active` = TRUE",
    )
    .bind(tenant_id)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);
    let projected_mailbox_bytes = (current_quota_mb + quota as i64).saturating_mul(1024 * 1024);
    crate::services::entitlement::check_mailbox_quota_allocation(&state, tenant_id, projected_mailbox_bytes).await?;
    let lang = dto.preferred_language.unwrap_or_else(|| "ko".to_string());
    let tz = dto.timezone.unwrap_or_else(|| "Asia/Seoul".to_string());

    let send_welcome = dto.send_welcome_mail.unwrap_or(true);
    let user_name_val = dto.name.trim().to_string();
    let employment_status = dto
        .employment_status
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or("ACTIVE");
    let hire_date = match dto.hire_date.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => Some(
            chrono::NaiveDate::parse_from_str(raw, "%Y-%m-%d")
                .map_err(|_| AppError::BadRequest("입사일(hireDate)은 YYYY-MM-DD 형식이어야 합니다.".to_string()))?,
        ),
        None => None,
    };

    sqlx::query(
        "INSERT INTO `user` (`id`, `tenant_id`, `email`, `password_hash`, `name`, `role`, `is_active`, `mailbox_quota_mb`, `preferred_language`, `timezone`, `employee_id`, `department_id`, `position`, `job_title`, `phone`, `mobile`, `employment_status`, `hire_date`)
         VALUES (?, ?, ?, ?, ?, ?, TRUE, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&user_id)
    .bind(tenant_id)
    .bind(&email)
    .bind(&password_hash)
    .bind(&user_name_val)
    .bind(&role)
    .bind(quota)
    .bind(&lang)
    .bind(&tz)
    .bind(dto.employee_id.as_deref().filter(|s| !s.trim().is_empty()))
    .bind(&dto.department_id)
    .bind(&dto.position)
    .bind(&dto.job_title)
    .bind(&dto.phone)
    .bind(&dto.mobile)
    .bind(employment_status)
    .bind(hire_date)
    .execute(&state.db)
    .await?;

    // Ensure mailbox & system folders (reactivate if inactive)
    if let Some((_, domain)) = email.split_once('@') {
        let mb_exists: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM `mailbox` WHERE `email` = ?")
                .bind(&email)
                .fetch_one(&state.db)
                .await?;
        if mb_exists == 0 {
            let mb_id = uuid::Uuid::new_v4().to_string();
            let _ = sqlx::query(
                "INSERT INTO `mailbox` (`id`, `tenant_id`, `email`, `domain`, `is_active`) VALUES (?, ?, ?, ?, TRUE)",
            )
            .bind(mb_id)
            .bind(tenant_id)
            .bind(&email)
            .bind(domain)
            .execute(&state.db)
            .await;
        } else {
            let _ = sqlx::query("UPDATE `mailbox` SET `is_active` = TRUE WHERE `email` = ? AND `tenant_id` = ?")
                .bind(&email)
                .bind(tenant_id)
                .execute(&state.db)
                .await;
        }
    }

    ensure_user_system_folders(&state.db, &user_id).await?;

    if send_welcome {
        if let Err(e) = send_welcome_mail(&state, &user_id, &email, &user_name_val, quota).await {
            tracing::warn!("Failed to send welcome mail to {}: {}", email, e);
        }
    }

    let row = sqlx::query(
        "SELECT u.*, d.`name` AS department_name FROM `user` u LEFT JOIN `department` d ON d.`id` = u.`department_id` WHERE u.`id` = ?",
    )
    .bind(&user_id)
    .fetch_one(&state.db)
    .await?;

    Ok((StatusCode::CREATED, Json(row_to_user_dto(&row))))
}

async fn send_welcome_mail(
    state: &AppState,
    user_id: &str,
    email: &str,
    name: &str,
    quota_mb: i32,
) -> Result<(), String> {
    use chrono::Datelike;
    use lettre::message::{header::ContentType, Mailbox, MultiPart, SinglePart};
    use lettre::Message;
    use std::fs;
    use std::path::PathBuf;

    let domain = email.split_once('@').map(|(_, d)| d).unwrap_or("lemail.local");
    let sender_addr = format!("noreply@{domain}");
    let from_mb: Mailbox = format!("LEMail 시스템 <{sender_addr}>")
        .parse()
        .map_err(|e| format!("Invalid sender: {e}"))?;
    let to_mb: Mailbox = format!("{name} <{email}>")
        .parse()
        .or_else(|_| email.parse())
        .map_err(|e| format!("Invalid recipient: {e}"))?;

    let subject = "[LEMail] 메일 계정 생성을 환영합니다";
    let text_body = format!(
        "{name}님, 안녕하세요.\n\nLEMail 메일 계정이 생성되었습니다.\n- 이메일: {email}\n- 할당 용량: {quota_mb} MB\n\n웹메일에서 메일, 주소록, 캘린더 기능을 바로 이용하실 수 있습니다.\n감사합니다."
    );
    let html_body = format!(
        r#"<div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
  <h2 style="color: #0284c7; margin-top: 0;">LEMail 계정 생성을 환영합니다</h2>
  <p><strong>{name}</strong>님, 안녕하세요.</p>
  <p>LEMail 메일 시스템 계정이 정상적으로 발급되었습니다.</p>
  <div style="background: #f8fafc; padding: 16px; border-radius: 8px; margin: 16px 0;">
    <p style="margin: 4px 0;"><strong>이메일 계정:</strong> {email}</p>
    <p style="margin: 4px 0;"><strong>사서함 용량:</strong> {quota_mb} MB</p>
  </div>
  <p style="color: #64748b; font-size: 13px;">웹메일에 로그인하여 메일, 주소록, 캘린더 기능을 바로 이용하실 수 있습니다.</p>
</div>"#
    );

    let msg = Message::builder()
        .from(from_mb)
        .to(to_mb)
        .subject(subject)
        .multipart(
            MultiPart::alternative()
                .singlepart(SinglePart::builder().header(ContentType::TEXT_PLAIN).body(text_body))
                .singlepart(SinglePart::builder().header(ContentType::TEXT_HTML).body(html_body)),
        )
        .map_err(|e| format!("Failed to build welcome mail: {e}"))?;

    let eml_bytes = msg.formatted();
    let mail_id = uuid::Uuid::new_v4().to_string();
    let now = Utc::now();
    let archive_dir = PathBuf::from(&state.config.smtp.archive_dir)
        .join(format!("{:04}", now.year()))
        .join(format!("{:02}", now.month()))
        .join(format!("{:02}", now.day()));
    fs::create_dir_all(&archive_dir).map_err(|e| format!("Archive mkdir failed: {e}"))?;
    let eml_path = archive_dir.join(format!("{mail_id}.eml"));
    fs::write(&eml_path, &eml_bytes).map_err(|e| format!("Archive write failed: {e}"))?;

    let rfc_id = format!("<welcome-{mail_id}@{domain}>");
    sqlx::query(
        "INSERT INTO `mail_message` (`id`, `direction`, `message_id`, `sender`, `subject`, `raw_file_path`, `status`)
         VALUES (?, 'INBOUND', ?, ?, ?, ?, 'PROCESSED')",
    )
    .bind(&mail_id)
    .bind(&rfc_id)
    .bind(&sender_addr)
    .bind(subject)
    .bind(eml_path.to_string_lossy().to_string())
    .execute(&state.db)
    .await
    .map_err(|e| format!("Insert mail_message failed: {e}"))?;

    let _ = sqlx::query(
        "INSERT INTO `mail_recipient` (`message_id`, `type`, `address`) VALUES (?, 'TO', ?)",
    )
    .bind(&mail_id)
    .bind(email)
    .execute(&state.db)
    .await;

    if let Ok(Some(inbox_row)) = sqlx::query(
        "SELECT `id`, `uidnext` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'INBOX' LIMIT 1",
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await
    {
        let folder_id: String = inbox_row.try_get("id").unwrap_or_default();
        let uidnext: u32 = inbox_row.try_get("uidnext").unwrap_or(1);
        let um_id = uuid::Uuid::new_v4().to_string();
        let _ = sqlx::query(
            "INSERT INTO `user_mail` (`id`, `user_id`, `folder_id`, `message_id`, `uid`) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(um_id)
        .bind(user_id)
        .bind(&folder_id)
        .bind(&mail_id)
        .bind(uidnext)
        .execute(&state.db)
        .await;
        let _ = sqlx::query("UPDATE `mail_folder` SET `uidnext` = `uidnext` + 1 WHERE `id` = ?")
            .bind(&folder_id)
            .execute(&state.db)
            .await;
    }

    Ok(())
}

#[utoipa::path(
    patch,
    path = "/api/users/{id}",
    tag = "Users",
    security(("bearerAuth" = [])),
    request_body = UpdateUserDto,
    responses((status = 200, description = "사용자 수정 성공", body = UserItemDto))
)]
pub async fn update_user(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateUserDto>,
) -> Result<Json<UserItemDto>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let existing_row = sqlx::query("SELECT `email`, `employee_id`, `resigned_at`, `is_active`, `mailbox_quota_mb` FROM `user` WHERE `id` = ? AND `tenant_id` = ? AND `role` <> 'PLATFORM_ADMIN' LIMIT 1")
        .bind(&id)
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("사용자를 찾을 수 없습니다.".to_string()))?;
    let user_email: String = existing_row.try_get("email").unwrap_or_default();
    let was_active: bool = existing_row.try_get("is_active").unwrap_or(true);
    let old_quota_mb: i32 = existing_row.try_get("mailbox_quota_mb").unwrap_or(512);

    if dto.is_active == Some(true) && !was_active {
        crate::services::entitlement::check_seat_quota(&state, tenant_id).await?;
    }

    let will_be_active = dto.is_active.unwrap_or(was_active);
    let target_quota_mb = dto.mailbox_quota_mb.unwrap_or(old_quota_mb);
    if target_quota_mb < 1 {
        return Err(AppError::BadRequest("메일함 용량은 최소 1 MB 이상이어야 합니다.".to_string()));
    }
    let delta_mb: i64 = if !was_active && will_be_active {
        target_quota_mb as i64
    } else if was_active && !will_be_active {
        -(old_quota_mb as i64)
    } else if will_be_active {
        (target_quota_mb - old_quota_mb) as i64
    } else {
        0
    };
    if delta_mb > 0 {
        let current_quota_mb: i64 = sqlx::query_scalar(
            "SELECT CAST(COALESCE(SUM(`mailbox_quota_mb`), 0) AS SIGNED) FROM `user` WHERE `tenant_id` = ? AND `is_active` = TRUE",
        )
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
        let projected_bytes = (current_quota_mb + delta_mb).saturating_mul(1024 * 1024);
        crate::services::entitlement::check_mailbox_quota_allocation(&state, tenant_id, projected_bytes).await?;
    }

    if let Some(emp_id) = dto.employee_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        let emp_conflict: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM `user` WHERE `tenant_id` = ? AND `employee_id` = ? AND `id` <> ?",
        )
        .bind(tenant_id)
        .bind(emp_id)
        .bind(&id)
        .fetch_one(&state.db)
        .await?;
        if emp_conflict > 0 {
            return Err(AppError::Conflict("이미 등록된 사번입니다.".to_string()));
        }
    }

    if let Some(pw) = &dto.password {
        if !pw.is_empty() {
            let hash = bcrypt::hash(pw, 10)
                .map_err(|e| AppError::Internal(format!("Password hash error: {e}")))?;
            sqlx::query("UPDATE `user` SET `password_hash` = ? WHERE `id` = ?")
                .bind(hash)
                .bind(&id)
                .execute(&state.db)
                .await?;
        }
    }

    sqlx::query(
        "UPDATE `user` SET
            `name` = COALESCE(?, `name`),
            `role` = COALESCE(?, `role`),
            `is_active` = COALESCE(?, `is_active`),
            `mailbox_quota_mb` = COALESCE(?, `mailbox_quota_mb`),
            `preferred_language` = COALESCE(?, `preferred_language`),
            `timezone` = COALESCE(?, `timezone`),
            `employee_id` = COALESCE(?, `employee_id`),
            `department_id` = COALESCE(?, `department_id`),
            `position` = COALESCE(?, `position`),
            `job_title` = COALESCE(?, `job_title`),
            `phone` = COALESCE(?, `phone`),
            `mobile` = COALESCE(?, `mobile`),
            `employment_status` = COALESCE(?, `employment_status`)
         WHERE `id` = ?",
    )
    .bind(&dto.name)
    .bind(&dto.role)
    .bind(dto.is_active)
    .bind(dto.mailbox_quota_mb)
    .bind(&dto.preferred_language)
    .bind(&dto.timezone)
    .bind(&dto.employee_id)
    .bind(&dto.department_id)
    .bind(&dto.position)
    .bind(&dto.job_title)
    .bind(&dto.phone)
    .bind(&dto.mobile)
    .bind(&dto.employment_status)
    .bind(&id)
    .execute(&state.db)
    .await?;

    if let Some(ref raw_hire_date) = dto.hire_date {
        let trimmed = raw_hire_date.trim();
        let parsed_hire_date: Option<chrono::NaiveDate> = if trimmed.is_empty() {
            None
        } else {
            Some(
                chrono::NaiveDate::parse_from_str(trimmed, "%Y-%m-%d")
                    .map_err(|_| AppError::BadRequest("입사일(hireDate)은 YYYY-MM-DD 형식이어야 합니다.".to_string()))?,
            )
        };
        sqlx::query("UPDATE `user` SET `hire_date` = ? WHERE `id` = ?")
            .bind(parsed_hire_date)
            .bind(&id)
            .execute(&state.db)
            .await?;
    }

    if let Some(active) = dto.is_active {
        let _ = sqlx::query("UPDATE `mailbox` SET `is_active` = ? WHERE `email` = ?")
            .bind(active)
            .bind(&user_email)
            .execute(&state.db)
            .await;
    }

    if let Some(ref emp_status) = dto.employment_status {
        if emp_status == "ACTIVE" {
            let _ = sqlx::query("UPDATE `user` SET `resigned_at` = NULL WHERE `id` = ?")
                .bind(&id)
                .execute(&state.db)
                .await;
        } else {
            let _ = sqlx::query(
                "UPDATE `user` SET `resigned_at` = COALESCE(`resigned_at`, NOW()) WHERE `id` = ?",
            )
            .bind(&id)
            .execute(&state.db)
            .await;
        }
    }

    let row = sqlx::query(
        "SELECT u.*, d.`name` AS department_name FROM `user` u LEFT JOIN `department` d ON d.`id` = u.`department_id` WHERE u.`id` = ?",
    )
    .bind(&id)
    .fetch_one(&state.db)
    .await?;

    Ok(Json(row_to_user_dto(&row)))
}

#[utoipa::path(
    delete,
    path = "/api/users/{id}",
    tag = "Users",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사용자 삭제 성공"))
)]
pub async fn delete_user(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    if admin.id == id {
        return Err(AppError::BadRequest(
            "자기 자신의 계정은 삭제할 수 없습니다.".to_string(),
        ));
    }

    let row = sqlx::query("SELECT `email`, `role` FROM `user` WHERE `id` = ? AND `tenant_id` = ? AND `role` <> 'PLATFORM_ADMIN'")
        .bind(&id)
        .bind(&admin.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("사용자를 찾을 수 없습니다.".to_string()))?;

    let role: String = row.try_get("role").unwrap_or_default();
    let email: String = row.try_get("email").unwrap_or_default();

    if matches!(role.as_str(), "SYSTEM_ADMIN" | "TENANT_ADMIN") {
        let admin_count: i64 =
            sqlx::query_scalar("SELECT COUNT(*) FROM `user` WHERE `tenant_id` = ? AND `role` IN ('SYSTEM_ADMIN', 'TENANT_ADMIN')")
                .bind(&admin.tenant_id)
                .fetch_one(&state.db)
                .await?;
        if admin_count <= 1 {
            return Err(AppError::Forbidden(
                "마지막 시스템 관리자는 삭제할 수 없습니다.".to_string(),
            ));
        }
    }

    sqlx::query("DELETE FROM `user` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&admin.tenant_id)
        .execute(&state.db)
        .await?;

    let _ = sqlx::query("UPDATE `mailbox` SET `is_active` = FALSE WHERE `email` = ? AND `tenant_id` = ?")
        .bind(&email)
        .bind(&admin.tenant_id)
        .execute(&state.db)
        .await;

    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(
    patch,
    path = "/api/users/bulk-quota",
    tag = "Users",
    security(("bearerAuth" = [])),
    request_body = BulkUpdateMailboxQuotaDto,
    responses((status = 200, description = "사용자 메일함 용량 일괄 변경"))
)]
pub async fn bulk_update_mailbox_quota(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<BulkUpdateMailboxQuotaDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    if dto.mailbox_quota_mb < 1 {
        return Err(AppError::BadRequest(
            "메일함 용량은 최소 1 MB 이상이어야 합니다.".to_string(),
        ));
    }

    let tenant_id = &admin.tenant_id;
    let apply_all = dto.apply_all.unwrap_or(false);
    let ids: Vec<String> = dto
        .user_ids
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();

    if !apply_all && ids.is_empty() {
        return Err(AppError::BadRequest(
            "대상 사용자를 선택하거나 전체 적용을 지정해 주세요.".to_string(),
        ));
    }

    let projected_total_mb: i64 = if apply_all {
        let active_cnt: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM `user` WHERE `tenant_id` = ? AND `is_active` = TRUE",
        )
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;
        active_cnt.saturating_mul(dto.mailbox_quota_mb as i64)
    } else {
        let placeholders = vec!["?"; ids.len()].join(", ");
        let sql_other = format!(
            "SELECT CAST(COALESCE(SUM(`mailbox_quota_mb`), 0) AS SIGNED)
             FROM `user` WHERE `tenant_id` = ? AND `is_active` = TRUE AND `id` NOT IN ({placeholders})"
        );
        let mut q_other = sqlx::query_scalar::<_, i64>(&sql_other).bind(tenant_id);
        for id in &ids {
            q_other = q_other.bind(id);
        }
        let other_mb = q_other.fetch_one(&state.db).await.unwrap_or(0);

        let sql_target = format!(
            "SELECT COUNT(*) FROM `user` WHERE `tenant_id` = ? AND `is_active` = TRUE AND `id` IN ({placeholders})"
        );
        let mut q_target = sqlx::query_scalar::<_, i64>(&sql_target).bind(tenant_id);
        for id in &ids {
            q_target = q_target.bind(id);
        }
        let target_active_cnt = q_target.fetch_one(&state.db).await.unwrap_or(0);
        other_mb.saturating_add(target_active_cnt.saturating_mul(dto.mailbox_quota_mb as i64))
    };

    let projected_bytes = projected_total_mb.saturating_mul(1024 * 1024);
    crate::services::entitlement::check_mailbox_quota_allocation(&state, tenant_id, projected_bytes).await?;

    let updated_count: u64 = if apply_all {
        sqlx::query("UPDATE `user` SET `mailbox_quota_mb` = ? WHERE `tenant_id` = ? AND `is_active` = TRUE")
            .bind(dto.mailbox_quota_mb)
            .bind(tenant_id)
            .execute(&state.db)
            .await?
            .rows_affected()
    } else {
        let placeholders = vec!["?"; ids.len()].join(", ");
        let sql_upd = format!(
            "UPDATE `user` SET `mailbox_quota_mb` = ? WHERE `tenant_id` = ? AND `id` IN ({placeholders})"
        );
        let mut q_upd = sqlx::query(&sql_upd).bind(dto.mailbox_quota_mb).bind(tenant_id);
        for id in &ids {
            q_upd = q_upd.bind(id);
        }
        q_upd.execute(&state.db).await?.rows_affected()
    };

    Ok(Json(serde_json::json!({
        "success": true,
        "updatedCount": updated_count,
        "mailboxQuotaMb": dto.mailbox_quota_mb,
    })))
}
