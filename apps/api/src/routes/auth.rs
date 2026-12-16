use crate::db::DEFAULT_TENANT_ID;
use crate::error::AppError;
use crate::middleware::auth::{is_tenant_admin_role, AuthUser, JwtClaims, AUTH_COOKIE_NAME};
use crate::services::license::get_license_status;
use crate::state::AppState;
use axum::extract::State;
use axum::http::header::{self, HeaderMap, HeaderValue};
use axum::response::IntoResponse;
use axum::Json;
use chrono::{DateTime, NaiveDateTime, Utc};
use jsonwebtoken::{encode, EncodingKey, Header};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::Row;
use utoipa::ToSchema;

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LoginDto {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ExchangeApiKeyDto {
    pub api_key: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UserDto {
    pub id: String,
    pub tenant_id: String,
    pub email: String,
    pub name: String,
    pub role: String,
    pub is_active: bool,
    pub mailbox_quota_mb: i32,
    pub used_bytes: i64,
    pub used_mb: f64,
    pub usage_percent: f64,
    pub message_count: i64,
    pub preferred_language: String,
    pub timezone: String,
    pub employee_id: Option<String>,
    pub last_login_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LoginResponseDto {
    pub access_token: String,
    pub user: UserDto,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct LogoutResponse {
    pub success: bool,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ExchangeApiKeyResponse {
    pub access_token: String,
    pub expires_in: i64,
    pub scopes: serde_json::Value,
    pub user_id: String,
    pub user: serde_json::Value,
}

fn parse_jwt_ttl_seconds(spec: &str) -> usize {
    let s = spec.trim();
    if let Some(d) = s.strip_suffix('d') {
        if let Ok(n) = d.parse::<usize>() {
            return n * 86400;
        }
    } else if let Some(h) = s.strip_suffix('h') {
        if let Ok(n) = h.parse::<usize>() {
            return n * 3600;
        }
    } else if let Some(m) = s.strip_suffix('m') {
        if let Ok(n) = m.parse::<usize>() {
            return n * 60;
        }
    } else if let Ok(n) = s.parse::<usize>() {
        return n;
    }
    86400
}

fn is_https(headers: &HeaderMap) -> bool {
    headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(|s| s.trim().eq_ignore_ascii_case("https"))
        .unwrap_or(false)
}

fn build_auth_cookie(token: &str, secure: bool) -> String {
    let secure_attr = if secure { "; Secure" } else { "" };
    format!(
        "{AUTH_COOKIE_NAME}={token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800{secure_attr}"
    )
}

fn dt_to_iso(dt: Option<NaiveDateTime>) -> Option<String> {
    dt.map(|n| DateTime::<Utc>::from_naive_utc_and_offset(n, Utc).to_rfc3339())
}

fn row_naive_dt(row: &sqlx::mysql::MySqlRow, col: &str) -> Option<NaiveDateTime> {
    if let Ok(Some(dt)) = row.try_get::<Option<DateTime<Utc>>, _>(col) {
        return Some(dt.naive_utc());
    }
    row.try_get::<Option<NaiveDateTime>, _>(col).ok().flatten()
}

fn row_dt_to_iso(row: &sqlx::mysql::MySqlRow, col: &str) -> Option<String> {
    if let Ok(Some(dt)) = row.try_get::<Option<DateTime<Utc>>, _>(col) {
        return Some(dt.to_rfc3339());
    }
    dt_to_iso(row.try_get::<Option<NaiveDateTime>, _>(col).ok().flatten())
}

fn parse_scopes_from_row(row: &sqlx::mysql::MySqlRow, col: &str) -> serde_json::Value {
    let raw_str = row
        .try_get::<String, _>(col)
        .ok()
        .or_else(|| {
            row.try_get::<Vec<u8>, _>(col)
                .ok()
                .map(|bytes| String::from_utf8_lossy(&bytes).into_owned())
        });

    if let Some(s) = raw_str {
        let trimmed = s.trim();
        if trimmed.is_empty() {
            return serde_json::json!([]);
        }
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(trimmed) {
            match parsed {
                serde_json::Value::Array(_) => return parsed,
                serde_json::Value::String(inner) => {
                    if let Ok(inner_parsed) = serde_json::from_str::<serde_json::Value>(&inner) {
                        if inner_parsed.is_array() {
                            return inner_parsed;
                        }
                    }
                }
                _ => {}
            }
        }
        let arr: Vec<String> = trimmed
            .split(',')
            .map(|p| p.trim().to_string())
            .filter(|p| !p.is_empty())
            .collect();
        return serde_json::json!(arr);
    }
    serde_json::json!([])
}

async fn authenticate_and_issue(
    state: &AppState,
    dto: &LoginDto,
    require_admin: bool,
) -> Result<LoginResponseDto, AppError> {
    let row = sqlx::query(
        "SELECT `id`, `tenant_id`, `email`, `password_hash`, `name`, `role`, `is_active`, `mailbox_quota_mb`, `preferred_language`, `timezone`, `employee_id`, `created_at`, `updated_at`
         FROM `user` WHERE `email` = ? LIMIT 1",
    )
    .bind(dto.email.trim())
    .fetch_optional(&state.db)
    .await?;

    let Some(row) = row else {
        return Err(AppError::Unauthorized(
            "이메일 또는 비밀번호가 올바르지 않습니다.".to_string(),
        ));
    };

    let is_active: bool = row.try_get("is_active").unwrap_or(false);
    if !is_active {
        return Err(AppError::Unauthorized(
            "계정이 비활성화되었습니다. 관리자에게 문의하세요.".to_string(),
        ));
    }

    let password_hash: String = row.try_get("password_hash").unwrap_or_default();
    let valid_pw = bcrypt::verify(&dto.password, &password_hash).unwrap_or(false);
    if !valid_pw {
        return Err(AppError::Unauthorized(
            "이메일 또는 비밀번호가 올바르지 않습니다.".to_string(),
        ));
    }

    let role: String = row.try_get("role").unwrap_or_else(|_| "USER".to_string());
    if require_admin && !is_tenant_admin_role(&role) {
        return Err(AppError::Forbidden(
            "관리자 권한이 있는 계정만 로그인할 수 있습니다.".to_string(),
        ));
    }

    if !is_tenant_admin_role(&role) {
        let lic = get_license_status(&state.db).await?;
        if !lic.is_valid {
            return Err(AppError::Forbidden(lic.message));
        }
    }

    let id: String = row.try_get("id").unwrap_or_default();
    let tenant_id: String = row
        .try_get::<String, _>("tenant_id")
        .unwrap_or_else(|_| DEFAULT_TENANT_ID.to_string());
    let email: String = row.try_get("email").unwrap_or_default();
    let name: String = row.try_get("name").unwrap_or_default();
    let quota: i32 = row.try_get("mailbox_quota_mb").unwrap_or(512);
    let lang: String = row.try_get("preferred_language").unwrap_or_else(|_| "ko".to_string());
    let tz: String = row.try_get("timezone").unwrap_or_else(|_| "Asia/Seoul".to_string());
    let employee_id: Option<String> = row.try_get("employee_id").ok().flatten();
    let created_at: Option<NaiveDateTime> = row.try_get("created_at").ok().flatten();
    let updated_at: Option<NaiveDateTime> = row.try_get("updated_at").ok().flatten();

    let now = Utc::now();
    let _ = sqlx::query("UPDATE `user` SET `last_login_at` = ? WHERE `id` = ?")
        .bind(now.naive_utc())
        .bind(&id)
        .execute(&state.db)
        .await;

    let ttl_secs = parse_jwt_ttl_seconds(&state.config.auth.jwt_expires_in);
    let claims = JwtClaims {
        sub: id.clone(),
        tenant_id: tenant_id.clone(),
        email: email.clone(),
        role: role.clone(),
        exp: (now.timestamp() as usize) + ttl_secs,
        is_mcp: false,
        scopes: Vec::new(),
        client_id: None,
    };

    let access_token = encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(state.config.auth.jwt_secret.as_bytes()),
    )
    .map_err(|e| AppError::Internal(format!("JWT sign failed: {e}")))?;

    Ok(LoginResponseDto {
        access_token,
        user: UserDto {
            id,
            tenant_id,
            email,
            name,
            role,
            is_active,
            mailbox_quota_mb: quota,
            used_bytes: 0,
            used_mb: 0.0,
            usage_percent: 0.0,
            message_count: 0,
            preferred_language: lang,
            timezone: tz,
            employee_id,
            last_login_at: Some(now.to_rfc3339()),
            created_at: dt_to_iso(created_at).unwrap_or_else(|| now.to_rfc3339()),
            updated_at: dt_to_iso(updated_at).unwrap_or_else(|| now.to_rfc3339()),
        },
    })
}

#[utoipa::path(
    post,
    path = "/api/auth/login",
    tag = "Auth",
    request_body = LoginDto,
    responses((status = 200, description = "로그인 성공", body = LoginResponseDto))
)]
pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(dto): Json<LoginDto>,
) -> Result<impl IntoResponse, AppError> {
    let resp = authenticate_and_issue(&state, &dto, false).await?;
    let cookie = build_auth_cookie(&resp.access_token, is_https(&headers));
    let mut res_headers = HeaderMap::new();
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        res_headers.insert(header::SET_COOKIE, val);
    }
    Ok((res_headers, Json(resp)))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SaasRegisterDto {
    pub company_name: String,
    pub slug: String,
    pub admin_local_part: String,
    pub admin_name: Option<String>,
    pub password: String,
}

#[utoipa::path(
    post,
    path = "/api/auth/platform/login",
    tag = "Auth",
    request_body = LoginDto,
    responses((status = 200, description = "플랫폼 운영자 로그인 성공", body = LoginResponseDto))
)]
pub async fn platform_login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(dto): Json<LoginDto>,
) -> Result<impl IntoResponse, AppError> {
    let resp = authenticate_and_issue(&state, &dto, true).await?;
    if resp.user.role != "PLATFORM_ADMIN" {
        return Err(AppError::Forbidden(
            "플랫폼 운영자(PLATFORM_ADMIN) 권한이 있는 계정만 로그인할 수 있습니다.".to_string(),
        ));
    }
    let cookie = build_auth_cookie(&resp.access_token, is_https(&headers));
    let mut res_headers = HeaderMap::new();
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        res_headers.insert(header::SET_COOKIE, val);
    }
    Ok((res_headers, Json(resp)))
}

#[utoipa::path(
    post,
    path = "/api/auth/saas/register",
    tag = "Auth",
    request_body = SaasRegisterDto,
    responses((status = 201, description = "SaaS 셀프 회원가입 (테넌트 및 무료 서브도메인 자동 생성)", body = LoginResponseDto))
)]
pub async fn saas_register(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(dto): Json<SaasRegisterDto>,
) -> Result<impl IntoResponse, AppError> {
    if state.config.deployment_mode != crate::config::DeploymentMode::Saas {
        return Err(AppError::Forbidden(
            "셀프 회원가입은 SaaS 모드에서만 지원됩니다.".to_string(),
        ));
    }

    let slug = dto
        .slug
        .trim()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-')
        .collect::<String>();
    let company_name = dto.company_name.trim();
    let local_part = dto
        .admin_local_part
        .trim()
        .to_lowercase()
        .split('@')
        .next()
        .unwrap_or("")
        .to_string();

    if slug.len() < 2 || company_name.is_empty() || local_part.is_empty() || dto.password.len() < 6 {
        return Err(AppError::BadRequest(
            "유효한 팀 식별자(slug 2자 이상), 회사명, 아이디, 비밀번호(6자 이상)를 입력해 주세요.".to_string(),
        ));
    }

    let slug_exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `tenants` WHERE `slug` = ?")
        .bind(&slug)
        .fetch_one(&state.db)
        .await?;
    if slug_exists > 0 {
        return Err(AppError::Conflict("이미 사용 중인 팀 식별자(slug)입니다.".to_string()));
    }

    // 신규 테넌트 및 소유자 1명 생성 전 전역 시스템 라이선스 정원 검증
    crate::services::entitlement::check_global_license_seat_quota(&state).await?;

    let domain_name = format!("{slug}.{}", state.config.saas_base_mail_domain.trim().to_lowercase());
    let admin_email = format!("{local_part}@{domain_name}");
    let pw_hash = bcrypt::hash(&dto.password, 10)
        .map_err(|e| AppError::Internal(format!("비밀번호 해시 오류: {e}")))?;

    let tenant_id = uuid::Uuid::new_v4().to_string();
    let user_id = uuid::Uuid::new_v4().to_string();
    let dom_id = uuid::Uuid::new_v4().to_string();
    let mb_id = uuid::Uuid::new_v4().to_string();
    let sub_id = uuid::Uuid::new_v4().to_string();
    let free_plan_id: String = sqlx::query_scalar("SELECT `id` FROM `plans` WHERE `code` = 'FREE' LIMIT 1")
        .fetch_optional(&state.db)
        .await?
        .unwrap_or_else(|| "00000000-0000-0000-0000-000000000101".to_string());

    let mut tx = state.db.begin().await?;
    sqlx::query(
        "INSERT INTO `tenants` (`id`, `slug`, `name`, `status`, `deployment_mode`, `owner_user_id`) VALUES (?, ?, ?, 'ACTIVE', 'SAAS', ?)",
    )
    .bind(&tenant_id)
    .bind(&slug)
    .bind(company_name)
    .bind(&user_id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `domain` (`id`, `tenant_id`, `name`, `is_active`, `is_default`, `description`) VALUES (?, ?, ?, TRUE, TRUE, 'SaaS 무료 기본 도메인')",
    )
    .bind(&dom_id)
    .bind(&tenant_id)
    .bind(&domain_name)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `user` (`id`, `tenant_id`, `email`, `password_hash`, `name`, `role`, `is_active`, `mailbox_quota_mb`)
         VALUES (?, ?, ?, ?, ?, 'TENANT_ADMIN', TRUE, 1024)",
    )
    .bind(&user_id)
    .bind(&tenant_id)
    .bind(&admin_email)
    .bind(&pw_hash)
    .bind(dto.admin_name.as_deref().unwrap_or("관리자"))
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `mailbox` (`id`, `tenant_id`, `email`, `domain`, `is_active`) VALUES (?, ?, ?, ?, TRUE)",
    )
    .bind(&mb_id)
    .bind(&tenant_id)
    .bind(&admin_email)
    .bind(&domain_name)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `tenant_subscriptions` (`id`, `tenant_id`, `plan_id`, `status`, `billing_cycle`, `seat_count`, `started_at`)
         VALUES (?, ?, ?, 'ACTIVE', 'FREE', 10, NOW())",
    )
    .bind(&sub_id)
    .bind(&tenant_id)
    .bind(&free_plan_id)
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

    let login_resp = authenticate_and_issue(
        &state,
        &LoginDto {
            email: admin_email,
            password: dto.password,
        },
        true,
    )
    .await?;
    let cookie = build_auth_cookie(&login_resp.access_token, is_https(&headers));
    let mut res_headers = HeaderMap::new();
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        res_headers.insert(header::SET_COOKIE, val);
    }
    Ok((axum::http::StatusCode::CREATED, res_headers, Json(login_resp)))
}

#[utoipa::path(
    post,
    path = "/api/auth/admin/login",
    tag = "Auth",
    request_body = LoginDto,
    responses((status = 200, description = "관리자 로그인 성공", body = LoginResponseDto))
)]
pub async fn admin_login(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(dto): Json<LoginDto>,
) -> Result<impl IntoResponse, AppError> {
    let resp = authenticate_and_issue(&state, &dto, true).await?;
    let cookie = build_auth_cookie(&resp.access_token, is_https(&headers));
    let mut res_headers = HeaderMap::new();
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        res_headers.insert(header::SET_COOKIE, val);
    }
    Ok((res_headers, Json(resp)))
}

#[utoipa::path(
    post,
    path = "/api/auth/logout",
    tag = "Auth",
    responses((status = 200, description = "로그아웃 성공", body = LogoutResponse))
)]
pub async fn logout(headers: HeaderMap) -> impl IntoResponse {
    let secure_attr = if is_https(&headers) { "; Secure" } else { "" };
    let cookie = format!("{AUTH_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0{secure_attr}");
    let mut res_headers = HeaderMap::new();
    if let Ok(val) = HeaderValue::from_str(&cookie) {
        res_headers.insert(header::SET_COOKIE, val);
    }
    (res_headers, Json(LogoutResponse { success: true }))
}

#[utoipa::path(
    get,
    path = "/api/auth/profile",
    tag = "Auth",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "현재 사용자 프로필"))
)]
pub async fn get_profile(user: AuthUser) -> Json<AuthUser> {
    Json(user)
}

#[utoipa::path(
    post,
    path = "/api/auth/exchange-api-key",
    tag = "Auth",
    request_body = ExchangeApiKeyDto,
    responses((status = 200, description = "JWT 토큰 교환 성공", body = ExchangeApiKeyResponse))
)]
pub async fn exchange_api_key(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(dto): Json<ExchangeApiKeyDto>,
) -> Result<Json<ExchangeApiKeyResponse>, AppError> {
    let raw_key = dto
        .api_key
        .as_deref()
        .or_else(|| headers.get("x-api-key").and_then(|v| v.to_str().ok()))
        .unwrap_or("")
        .trim();

    if raw_key.is_empty() {
        return Err(AppError::Unauthorized("API Key가 제공되지 않았습니다.".to_string()));
    }

    let key_hash = hex::encode(Sha256::digest(raw_key.as_bytes()));
    let row = sqlx::query(
        "SELECT k.`id`, k.`user_id`, CAST(k.`scopes` AS CHAR) AS `scopes`, k.`is_active`, k.`expires_at`, u.`tenant_id`, u.`email`, u.`name`, u.`role`, u.`is_active` AS user_active
         FROM `integration_api_key` k
         INNER JOIN `user` u ON u.`id` = k.`user_id`
         WHERE k.`key_hash` = ? LIMIT 1",
    )
    .bind(&key_hash)
    .fetch_optional(&state.db)
    .await?;

    let Some(row) = row else {
        return Err(AppError::Unauthorized("유효하지 않은 API Key입니다.".to_string()));
    };

    let key_active: bool = row.try_get("is_active").unwrap_or(false);
    let user_active: bool = row.try_get("user_active").unwrap_or(false);
    if !key_active || !user_active {
        return Err(AppError::Unauthorized("비활성화된 API Key 또는 사용자입니다.".to_string()));
    }

    let expires_at: Option<NaiveDateTime> = row_naive_dt(&row, "expires_at");
    if let Some(exp) = expires_at {
        if exp < Utc::now().naive_utc() {
            return Err(AppError::Unauthorized("만료된 API Key입니다.".to_string()));
        }
    }

    let key_id: String = row.try_get("id").unwrap_or_default();
    let user_id: String = row.try_get("user_id").unwrap_or_default();
    let tenant_id: String = row
        .try_get::<String, _>("tenant_id")
        .unwrap_or_else(|_| DEFAULT_TENANT_ID.to_string());
    let email: String = row.try_get("email").unwrap_or_default();
    let name: String = row.try_get("name").unwrap_or_default();
    let role: String = row.try_get("role").unwrap_or_else(|_| "USER".to_string());
    let scopes: serde_json::Value = parse_scopes_from_row(&row, "scopes");

    let _ = sqlx::query("UPDATE `integration_api_key` SET `last_used_at` = NOW() WHERE `id` = ?")
        .bind(&key_id)
        .execute(&state.db)
        .await;

    let scope_list: Vec<String> = scopes
        .as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect()
        })
        .unwrap_or_else(|| vec!["mcp:read".to_string()]);
    let expires_in: i64 = parse_jwt_ttl_seconds(&state.config.auth.jwt_expires_in) as i64;
    let claims = JwtClaims {
        sub: user_id.clone(),
        tenant_id,
        email: email.clone(),
        role: role.clone(),
        exp: (Utc::now().timestamp() + expires_in) as usize,
        is_mcp: true,
        scopes: scope_list,
        client_id: None,
    };
    let access_token = encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(state.config.auth.jwt_secret.as_bytes()),
    )
    .map_err(|e| AppError::Internal(format!("JWT sign failed: {e}")))?;

    Ok(Json(ExchangeApiKeyResponse {
        access_token,
        expires_in,
        scopes,
        user_id: user_id.clone(),
        user: serde_json::json!({
            "id": user_id,
            "email": email,
            "name": name,
            "role": role,
        }),
    }))
}

#[utoipa::path(get, path = "/api/auth/api-keys", tag = "Auth", security(("bearerAuth" = [])), responses((status = 200, description = "API Key 목록")))]
pub async fn list_api_keys(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<serde_json::Value>>, AppError> {
    let rows = sqlx::query(
        "SELECT `id`, `name`, `description`, `key_prefix`, CAST(`scopes` AS CHAR) AS `scopes`, `is_active`, `expires_at`, `last_used_at`, `created_at`
         FROM `integration_api_key` WHERE `user_id` = ? ORDER BY `created_at` DESC",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| {
            let scopes = parse_scopes_from_row(&r, "scopes");
            serde_json::json!({
                "id": r.try_get::<String, _>("id").unwrap_or_default(),
                "name": r.try_get::<String, _>("name").unwrap_or_default(),
                "description": r.try_get::<Option<String>, _>("description").ok().flatten(),
                "keyPrefix": r.try_get::<String, _>("key_prefix").unwrap_or_default(),
                "scopes": scopes,
                "isActive": r.try_get::<bool, _>("is_active").unwrap_or(true),
                "expiresAt": row_dt_to_iso(&r, "expires_at"),
                "lastUsedAt": row_dt_to_iso(&r, "last_used_at"),
                "createdAt": row_dt_to_iso(&r, "created_at"),
            })
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(post, path = "/api/auth/api-keys", tag = "Auth", security(("bearerAuth" = [])), responses((status = 201, description = "API Key 발급")))]
pub async fn create_api_key(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<(axum::http::StatusCode, Json<serde_json::Value>), AppError> {
    let name = body.get("name").and_then(|v| v.as_str()).unwrap_or("API Key").trim().to_string();
    let description = body.get("description").and_then(|v| v.as_str()).map(|s| s.to_string());
    let mut scope_vec: Vec<String> = body
        .get("scopes")
        .and_then(|v| v.as_array())
        .map(|arr| {
            let mut out = Vec::new();
            for item in arr {
                if let Some(s) = item.as_str() {
                    let t = s.trim().to_string();
                    if !t.is_empty() && !out.contains(&t) {
                        out.push(t);
                    }
                }
            }
            out
        })
        .unwrap_or_default();
    if scope_vec.is_empty() {
        scope_vec.push("mcp:read".to_string());
    }
    let scopes = serde_json::json!(scope_vec);

    let expires_at: Option<NaiveDateTime> = match body.get("expiresAt").and_then(|v| v.as_str()) {
        Some(s) if !s.trim().is_empty() => {
            let dt = chrono::DateTime::parse_from_rfc3339(s.trim())
                .map_err(|_| AppError::BadRequest("유효한 expiresAt(ISO8601) 형식이 아닙니다.".to_string()))?
                .naive_utc();
            if dt <= Utc::now().naive_utc() {
                return Err(AppError::BadRequest("만료 일시는 현재 시각 이후여야 합니다.".to_string()));
            }
            Some(dt)
        }
        _ => None,
    };

    let raw_key = format!(
        "lem_{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let key_prefix = raw_key.chars().take(12).collect::<String>();
    let key_hash = hex::encode(Sha256::digest(raw_key.as_bytes()));
    let id = uuid::Uuid::new_v4().to_string();

    sqlx::query(
        "INSERT INTO `integration_api_key` (`id`, `user_id`, `name`, `description`, `key_prefix`, `key_hash`, `scopes`, `expires_at`, `is_active`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE)",
    )
    .bind(&id)
    .bind(&user.id)
    .bind(&name)
    .bind(&description)
    .bind(&key_prefix)
    .bind(&key_hash)
    .bind(serde_json::to_string(&scopes).unwrap_or_else(|_| "[]".to_string()))
    .bind(expires_at)
    .execute(&state.db)
    .await?;

    Ok((
        axum::http::StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id,
            "userId": user.id,
            "name": name,
            "description": description,
            "keyPrefix": key_prefix,
            "rawKey": raw_key,
            "apiKey": raw_key,
            "scopes": scopes,
            "expiresAt": expires_at.map(|d| chrono::DateTime::<Utc>::from_naive_utc_and_offset(d, Utc).to_rfc3339()),
            "isActive": true,
        })),
    ))
}

#[utoipa::path(patch, path = "/api/auth/api-keys/{id}/toggle", tag = "Auth", security(("bearerAuth" = [])), responses((status = 200, description = "API Key 활성 토글")))]
pub async fn toggle_api_key(
    user: AuthUser,
    State(state): State<AppState>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let res = sqlx::query("UPDATE `integration_api_key` SET `is_active` = NOT `is_active` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("API Key를 찾을 수 없습니다.".to_string()));
    }
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(delete, path = "/api/auth/api-keys/{id}", tag = "Auth", security(("bearerAuth" = [])), responses((status = 200, description = "API Key 삭제")))]
pub async fn delete_api_key(
    user: AuthUser,
    State(state): State<AppState>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let res = sqlx::query("DELETE FROM `integration_api_key` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("API Key를 찾을 수 없습니다.".to_string()));
    }
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

fn resolve_rp_id(headers: &HeaderMap) -> String {
    if let Some(origin) = headers.get("origin").and_then(|v| v.to_str().ok()) {
        if let Some(host_part) = origin.split("://").nth(1) {
            let host = host_part.split('/').next().unwrap_or("");
            let domain = host.split(':').next().unwrap_or("");
            if !domain.is_empty() {
                return domain.to_string();
            }
        }
    }
    if let Some(host) = headers
        .get("x-forwarded-host")
        .or_else(|| headers.get("host"))
        .and_then(|v| v.to_str().ok())
    {
        let domain = host.split(',').next().unwrap_or("").trim().split(':').next().unwrap_or("");
        if !domain.is_empty() {
            return domain.to_string();
        }
    }
    "localhost".to_string()
}

fn generate_challenge_b64url() -> String {
    use base64::Engine as _;
    let mut bytes = [0u8; 32];
    rand::RngCore::fill_bytes(&mut rand::thread_rng(), &mut bytes);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

#[utoipa::path(post, path = "/api/auth/webauthn/register/options", tag = "Auth", security(("bearerAuth" = [])), responses((status = 200, description = "Passkey 등록 옵션")))]
pub async fn webauthn_register_options(
    user: AuthUser,
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Json<serde_json::Value> {
    use base64::Engine as _;
    let challenge = generate_challenge_b64url();
    let rp_id = resolve_rp_id(&headers);
    if let Some(ref redis_client) = state.redis {
        let mut conn = redis_client.clone();
        let _: Result<(), _> = redis::cmd("SET")
            .arg(format!("webauthn:reg:{}", user.id))
            .arg(&challenge)
            .arg("EX")
            .arg(300)
            .query_async(&mut conn)
            .await;
    }
    let existing_creds: Vec<String> = sqlx::query_scalar(
        "SELECT `credential_id` FROM `user_passkey` WHERE `user_id` = ?",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let exclude_credentials: Vec<serde_json::Value> = existing_creds
        .into_iter()
        .map(|cid| serde_json::json!({ "type": "public-key", "id": cid }))
        .collect();
    let user_id_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(user.id.as_bytes());
    Json(serde_json::json!({
        "challenge": challenge,
        "rp": { "name": "LEMail", "id": rp_id },
        "user": { "id": user_id_b64, "name": user.email, "displayName": user.name },
        "pubKeyCredParams": [
            { "type": "public-key", "alg": -7 },
            { "type": "public-key", "alg": -257 }
        ],
        "authenticatorSelection": {
            "residentKey": "preferred",
            "userVerification": "preferred"
        },
        "attestation": "none",
        "excludeCredentials": exclude_credentials,
        "timeout": 60000,
    }))
}

#[utoipa::path(post, path = "/api/auth/webauthn/register/verify", tag = "Auth", security(("bearerAuth" = [])), responses((status = 200, description = "Passkey 등록 검증")))]
pub async fn webauthn_register_verify(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    use base64::Engine as _;
    let cred_id = body.get("id").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    let device_name = body.get("deviceName").and_then(|v| v.as_str()).unwrap_or("모바일 기기").to_string();
    if cred_id.is_empty() {
        return Err(AppError::BadRequest("credential id가 필요합니다.".to_string()));
    }

    if let Some(client_data_b64) = body
        .get("response")
        .and_then(|r| r.get("clientDataJSON"))
        .and_then(|v| v.as_str())
    {
        if let Ok(cd_bytes) = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(client_data_b64) {
            if let Ok(cd_json) = serde_json::from_slice::<serde_json::Value>(&cd_bytes) {
                let cd_type = cd_json.get("type").and_then(|v| v.as_str()).unwrap_or("");
                let cd_chal = cd_json.get("challenge").and_then(|v| v.as_str()).unwrap_or("");
                if cd_type != "webauthn.create" {
                    return Err(AppError::BadRequest("유효하지 않은 WebAuthn clientData type입니다.".to_string()));
                }
                if let Some(ref redis_client) = state.redis {
                    let mut conn = redis_client.clone();
                    if let Ok(Some(expected)) = redis::cmd("GET")
                        .arg(format!("webauthn:reg:{}", user.id))
                        .query_async::<Option<String>>(&mut conn)
                        .await
                    {
                        if expected != cd_chal {
                            return Err(AppError::BadRequest("WebAuthn challenge가 일치하지 않습니다.".to_string()));
                        }
                        let _: Result<(), _> = redis::cmd("DEL")
                            .arg(format!("webauthn:reg:{}", user.id))
                            .query_async(&mut conn)
                            .await;
                    }
                }
            }
        }
    }

    let dup: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `user_passkey` WHERE `credential_id` = ?")
        .bind(&cred_id)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    if dup > 0 {
        return Err(AppError::Conflict("이미 등록된 Passkey입니다.".to_string()));
    }

    let transports = body
        .get("response")
        .and_then(|r| r.get("transports"))
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|x| x.as_str())
                .collect::<Vec<_>>()
                .join(",")
        });

    let (pub_key_pem, alg, counter) = if let Some(att_b64) = body
        .get("response")
        .and_then(|r| r.get("attestationObject"))
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
    {
        let parsed = crate::services::webauthn::parse_attestation_object(att_b64)
            .map_err(AppError::BadRequest)?;
        (parsed.public_key_pem, parsed.algorithm, parsed.counter)
    } else {
        let raw_pk = body
            .get("response")
            .and_then(|r| r.get("publicKey"))
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        (raw_pk, -7, 0)
    };

    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `user_passkey` (`id`, `user_id`, `credential_id`, `public_key_pem`, `algorithm`, `counter`, `transports`, `device_name`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.id)
    .bind(&cred_id)
    .bind(&pub_key_pem)
    .bind(alg)
    .bind(counter)
    .bind(transports)
    .bind(&device_name)
    .execute(&state.db)
    .await?;
    Ok(Json(serde_json::json!({ "verified": true, "id": id })))
}

#[utoipa::path(get, path = "/api/auth/webauthn/credentials", tag = "Auth", security(("bearerAuth" = [])), responses((status = 200, description = "Passkey 목록")))]
pub async fn webauthn_list_credentials(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<serde_json::Value>>, AppError> {
    let rows = sqlx::query(
        "SELECT `id`, `credential_id`, `device_name`, `last_used_at`, `created_at` FROM `user_passkey` WHERE `user_id` = ? ORDER BY `created_at` DESC",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;
    let items = rows
        .into_iter()
        .map(|r| serde_json::json!({
            "id": r.try_get::<String, _>("id").unwrap_or_default(),
            "credentialId": r.try_get::<String, _>("credential_id").unwrap_or_default(),
            "deviceName": r.try_get::<String, _>("device_name").unwrap_or_default(),
            "lastUsedAt": dt_to_iso(r.try_get("last_used_at").ok().flatten()),
            "createdAt": dt_to_iso(r.try_get("created_at").ok().flatten()),
        }))
        .collect();
    Ok(Json(items))
}

#[utoipa::path(delete, path = "/api/auth/webauthn/credentials/{id}", tag = "Auth", security(("bearerAuth" = [])), responses((status = 200, description = "Passkey 삭제")))]
pub async fn webauthn_delete_credential(
    user: AuthUser,
    State(state): State<AppState>,
    axum::extract::Path(id): axum::extract::Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let res = sqlx::query("DELETE FROM `user_passkey` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("Passkey를 찾을 수 없습니다.".to_string()));
    }
    Ok(Json(serde_json::json!({ "success": true, "deleted": true, "id": id })))
}

#[utoipa::path(post, path = "/api/auth/webauthn/login/options", tag = "Auth", responses((status = 200, description = "Passkey 로그인 옵션")))]
pub async fn webauthn_login_options(
    State(state): State<AppState>,
    headers: HeaderMap,
    raw_body: String,
) -> Json<serde_json::Value> {
    let body = serde_json::from_str::<serde_json::Value>(&raw_body).ok();
    let email = body
        .as_ref()
        .and_then(|b| b.get("email"))
        .and_then(|v| v.as_str())
        .map(|s| s.trim().to_lowercase());
    let challenge = generate_challenge_b64url();
    let rp_id = resolve_rp_id(&headers);

    if let Some(ref redis_client) = state.redis {
        let mut conn = redis_client.clone();
        let _: Result<(), _> = redis::cmd("SET")
            .arg(format!("webauthn:login:{challenge}"))
            .arg("1")
            .arg("EX")
            .arg(300)
            .query_async(&mut conn)
            .await;
    }

    let mut allow_credentials: Vec<serde_json::Value> = Vec::new();
    if let Some(em) = email.filter(|s| !s.is_empty()) {
        if let Ok(creds) = sqlx::query_scalar::<_, String>(
            "SELECT p.`credential_id` FROM `user_passkey` p INNER JOIN `user` u ON u.`id` = p.`user_id` WHERE LOWER(u.`email`) = ? AND u.`is_active` = TRUE",
        )
        .bind(em)
        .fetch_all(&state.db)
        .await
        {
            allow_credentials = creds
                .into_iter()
                .map(|cid| serde_json::json!({ "type": "public-key", "id": cid }))
                .collect();
        }
    }

    let chal_claims = JwtClaims {
        sub: challenge.clone(),
        tenant_id: DEFAULT_TENANT_ID.to_string(),
        email: "webauthn-challenge".to_string(),
        role: "CHALLENGE".to_string(),
        exp: (Utc::now().timestamp() as usize) + 300,
        is_mcp: false,
        scopes: Vec::new(),
        client_id: None,
    };
    let challenge_token = encode(
        &Header::default(),
        &chal_claims,
        &EncodingKey::from_secret(state.config.auth.jwt_secret.as_bytes()),
    )
    .unwrap_or_default();

    Json(serde_json::json!({
        "challenge": challenge,
        "challengeToken": challenge_token,
        "timeout": 60000,
        "rpId": rp_id,
        "userVerification": "preferred",
        "allowCredentials": allow_credentials,
    }))
}

#[utoipa::path(post, path = "/api/auth/webauthn/login/verify", tag = "Auth", responses((status = 200, description = "Passkey 로그인 검증")))]
pub async fn webauthn_login_verify(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(body): Json<serde_json::Value>,
) -> Result<impl IntoResponse, AppError> {
    use base64::Engine as _;
    if let Some(ctok) = body.get("challengeToken").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
        let decoded = jsonwebtoken::decode::<JwtClaims>(
            ctok,
            &jsonwebtoken::DecodingKey::from_secret(state.config.auth.jwt_secret.as_bytes()),
            &jsonwebtoken::Validation::default(),
        )
        .map_err(|_| AppError::Unauthorized("만료되었거나 유효하지 않은 Passkey 챌린지입니다.".to_string()))?;

        if let Some(client_data_b64) = body
            .get("response")
            .and_then(|r| r.get("clientDataJSON"))
            .and_then(|v| v.as_str())
        {
            if let Ok(cd_bytes) = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(client_data_b64) {
                if let Ok(cd_json) = serde_json::from_slice::<serde_json::Value>(&cd_bytes) {
                    let cd_type = cd_json.get("type").and_then(|v| v.as_str()).unwrap_or("");
                    let cd_chal = cd_json.get("challenge").and_then(|v| v.as_str()).unwrap_or("");
                    if cd_type != "webauthn.get" || cd_chal != decoded.claims.sub {
                        return Err(AppError::Unauthorized("Passkey 챌린지 검증에 실패했습니다.".to_string()));
                    }
                }
            }
        }
    }

    let cred_id = body.get("id").and_then(|v| v.as_str()).unwrap_or("");
    let row = sqlx::query(
        "SELECT p.`id` AS pk_id, p.`public_key_pem`, p.`algorithm`, p.`counter`, u.`id`, u.`tenant_id`, u.`email`, u.`name`, u.`role`
         FROM `user_passkey` p
         INNER JOIN `user` u ON u.`id` = p.`user_id`
         WHERE p.`credential_id` = ? AND u.`is_active` = TRUE LIMIT 1",
    )
    .bind(cred_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::Unauthorized("등록된 Passkey를 찾을 수 없습니다.".to_string()))?;

    let pk_id: String = row.try_get("pk_id").unwrap_or_default();
    let pub_key_pem: String = row.try_get("public_key_pem").unwrap_or_default();
    let alg: i32 = row.try_get("algorithm").unwrap_or(-7);
    let stored_counter: u32 = row.try_get::<i64, _>("counter").unwrap_or(0).max(0) as u32;

    if !pub_key_pem.trim().is_empty() {
        let auth_data_b64 = body
            .get("response")
            .and_then(|r| r.get("authenticatorData"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| AppError::Unauthorized("authenticatorData가 누락되었습니다.".to_string()))?;
        let client_data_b64 = body
            .get("response")
            .and_then(|r| r.get("clientDataJSON"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| AppError::Unauthorized("clientDataJSON이 누락되었습니다.".to_string()))?;
        let sig_b64 = body
            .get("response")
            .and_then(|r| r.get("signature"))
            .and_then(|v| v.as_str())
            .ok_or_else(|| AppError::Unauthorized("Passkey 서명이 누락되었습니다.".to_string()))?;

        let new_counter = crate::services::webauthn::verify_assertion(
            &pub_key_pem,
            alg,
            stored_counter,
            auth_data_b64,
            client_data_b64,
            sig_b64,
        )
        .map_err(AppError::Unauthorized)?;

        let _ = sqlx::query("UPDATE `user_passkey` SET `counter` = ? WHERE `id` = ?")
            .bind(new_counter)
            .bind(&pk_id)
            .execute(&state.db)
            .await;
    }
    let uid: String = row.try_get("id").unwrap_or_default();
    let tenant_id: String = row
        .try_get::<String, _>("tenant_id")
        .unwrap_or_else(|_| DEFAULT_TENANT_ID.to_string());
    let email: String = row.try_get("email").unwrap_or_default();
    let name: String = row.try_get("name").unwrap_or_default();
    let role: String = row.try_get("role").unwrap_or_else(|_| "USER".to_string());

    if !is_tenant_admin_role(&role) {
        let lic = get_license_status(&state.db).await?;
        if !lic.is_valid {
            return Err(AppError::Forbidden(lic.message));
        }
    }

    let _ = sqlx::query("UPDATE `user_passkey` SET `last_used_at` = NOW() WHERE `id` = ?")
        .bind(&pk_id)
        .execute(&state.db)
        .await;
    let _ = sqlx::query("UPDATE `user` SET `last_login_at` = NOW() WHERE `id` = ?")
        .bind(&uid)
        .execute(&state.db)
        .await;

    let ttl_secs = parse_jwt_ttl_seconds(&state.config.auth.jwt_expires_in);
    let claims = JwtClaims {
        sub: uid.clone(),
        tenant_id,
        email: email.clone(),
        role: role.clone(),
        exp: (Utc::now().timestamp() as usize) + ttl_secs,
        is_mcp: false,
        scopes: Vec::new(),
        client_id: None,
    };
    let access_token = encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(state.config.auth.jwt_secret.as_bytes()),
    )
    .map_err(|e| AppError::Internal(format!("JWT sign failed: {e}")))?;

    let secure_flag = if is_https(&headers) { "; Secure" } else { "" };
    let cookie = format!(
        "lemail_token={access_token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=604800{secure_flag}"
    );
    let mut resp_headers = HeaderMap::new();
    if let Ok(hv) = HeaderValue::from_str(&cookie) {
        resp_headers.insert(axum::http::header::SET_COOKIE, hv);
    }

    Ok((
        resp_headers,
        Json(serde_json::json!({
            "verified": true,
            "accessToken": access_token,
            "user": { "id": uid, "email": email, "name": name, "role": role }
        })),
    ))
}
