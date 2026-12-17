use crate::db::DEFAULT_TENANT_ID;
use crate::error::AppError;
use crate::state::AppState;
use axum::extract::FromRequestParts;
use axum::http::request::Parts;
use axum::http::{header, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use jsonwebtoken::{decode, DecodingKey, Validation};
use serde::{Deserialize, Serialize};
use sqlx::Row;

pub const AUTH_COOKIE_NAME: &str = "lemail_token";

fn default_tenant_id() -> String {
    DEFAULT_TENANT_ID.to_string()
}

pub fn is_tenant_admin_role(role: &str) -> bool {
    matches!(role, "SYSTEM_ADMIN" | "TENANT_ADMIN" | "PLATFORM_ADMIN")
}

#[allow(dead_code)]
pub fn is_platform_admin_role(role: &str) -> bool {
    role == "PLATFORM_ADMIN"
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct JwtClaims {
    pub sub: String,
    #[serde(default = "default_tenant_id")]
    pub tenant_id: String,
    pub email: String,
    pub role: String,
    pub exp: usize,
    #[serde(default)]
    pub is_mcp: bool,
    #[serde(default)]
    pub scopes: Vec<String>,
    #[serde(default)]
    pub client_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthUser {
    pub id: String,
    pub tenant_id: String,
    pub email: String,
    pub name: String,
    pub role: String,
    pub is_active: bool,
    #[serde(skip_serializing)]
    pub is_mcp: bool,
    #[serde(skip_serializing)]
    pub scopes: Vec<String>,
    #[serde(skip_serializing)]
    #[allow(dead_code)]
    pub client_id: Option<String>,
}

impl AuthUser {
    pub fn has_mcp_scope(&self, required: &str) -> bool {
        if !self.is_mcp {
            return true;
        }
        if self.scopes.is_empty() {
            return required == "mcp:read";
        }
        self.scopes
            .iter()
            .any(|s| s == required || s == "*" || s == "mcp:*")
    }
}

#[derive(Debug, Clone)]
pub struct AdminUser(pub AuthUser);

#[allow(dead_code)]
#[derive(Debug, Clone)]
pub struct PlatformAdminUser(pub AuthUser);

fn extract_token_from_parts(parts: &Parts) -> Option<String> {
    if let Some(auth_hdr) = parts
        .headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
    {
        if let Some(token) = auth_hdr.strip_prefix("Bearer ").or_else(|| auth_hdr.strip_prefix("bearer ")) {
            let t = token.trim();
            if !t.is_empty() {
                return Some(t.to_string());
            }
        }
    }

    if let Some(cookie_hdr) = parts.headers.get(header::COOKIE).and_then(|v| v.to_str().ok()) {
        for pair in cookie_hdr.split(';') {
            if let Some((k, v)) = pair.split_once('=') {
                if k.trim() == AUTH_COOKIE_NAME {
                    let val = v.trim();
                    if !val.is_empty() {
                        return Some(val.to_string());
                    }
                }
            }
        }
    }

    None
}

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let token = extract_token_from_parts(parts)
            .ok_or_else(|| AppError::Unauthorized("인증 토큰이 필요합니다.".to_string()))?;

        let decoded = decode::<JwtClaims>(
            &token,
            &DecodingKey::from_secret(state.config.auth.jwt_secret.as_bytes()),
            &Validation::default(),
        )
        .map_err(|_| AppError::Unauthorized("인증 토큰이 만료되었거나 유효하지 않습니다.".to_string()))?;

        let row = sqlx::query(
            "SELECT u.`id`, u.`tenant_id`, u.`email`, u.`name`, u.`role`, u.`is_active`, t.`status` AS `tenant_status`
             FROM `user` u
             LEFT JOIN `tenants` t ON t.`id` = u.`tenant_id`
             WHERE u.`id` = ? LIMIT 1",
        )
        .bind(&decoded.claims.sub)
        .fetch_optional(&state.db)
        .await?;

        let Some(row) = row else {
            return Err(AppError::Unauthorized("계정이 존재하지 않거나 비활성화되었습니다.".to_string()));
        };

        let is_active: bool = row.try_get("is_active").unwrap_or(false);
        if !is_active {
            return Err(AppError::Unauthorized("계정이 존재하지 않거나 비활성화되었습니다.".to_string()));
        }

        let role: String = row.try_get("role").unwrap_or_else(|_| "USER".to_string());
        let tenant_status: Option<String> = row.try_get("tenant_status").ok().flatten();
        if role != "PLATFORM_ADMIN" && matches!(tenant_status.as_deref(), Some("SUSPENDED") | Some("DELETED")) {
            return Err(AppError::Forbidden("소속 조직(테넌트)이 정지되었거나 비활성화되었습니다.".to_string()));
        }

        let tenant_id = row
            .try_get::<String, _>("tenant_id")
            .unwrap_or_else(|_| DEFAULT_TENANT_ID.to_string());

        if let Some(ref cid) = decoded.claims.client_id {
            let active_conn = sqlx::query_scalar::<_, i64>(
                "SELECT 1 FROM `oauth_refresh_tokens`
                 WHERE `user_id` = ? AND `client_id` = ? AND `revoked_at` IS NULL AND `expires_at` > NOW()
                 LIMIT 1",
            )
            .bind(&decoded.claims.sub)
            .bind(cid)
            .fetch_optional(&state.db)
            .await?;
            if active_conn.is_none() {
                return Err(AppError::Unauthorized(
                    "연결이 해제되었거나 만료된 OAuth 토큰입니다.".to_string(),
                ));
            }
        }

        let path = parts.uri.path();
        let is_mcp_endpoint = path == "/mcp"
            || path == "/api/mcp"
            || path.starts_with("/mcp/")
            || path.starts_with("/api/mcp/");
        let has_mcp_client_header = parts
            .headers
            .get("x-mcp-client")
            .and_then(|v| v.to_str().ok())
            .map(|v| !v.trim().is_empty())
            .unwrap_or(false);

        if !is_mcp_endpoint && (decoded.claims.is_mcp || has_mcp_client_header) {
            let invocation_id = parts
                .headers
                .get("x-mcp-invocation-id")
                .and_then(|v| v.to_str().ok())
                .map(|v| v.trim())
                .filter(|v| !v.is_empty());
            crate::services::entitlement::consume_mcp_quota_with_dedup(
                state,
                &tenant_id,
                invocation_id,
            )
            .await?;
        }

        Ok(AuthUser {
            id: row.try_get("id").unwrap_or_default(),
            tenant_id,
            email: row.try_get("email").unwrap_or_default(),
            name: row.try_get("name").unwrap_or_default(),
            role,
            is_active,
            is_mcp: decoded.claims.is_mcp,
            scopes: decoded.claims.scopes,
            client_id: decoded.claims.client_id,
        })
    }
}

impl FromRequestParts<AppState> for AdminUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let user = AuthUser::from_request_parts(parts, state).await?;
        if !is_tenant_admin_role(&user.role) {
            return Err(AppError::Forbidden("관리자 권한이 필요합니다.".to_string()));
        }
        Ok(AdminUser(user))
    }
}

impl FromRequestParts<AppState> for PlatformAdminUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let user = AuthUser::from_request_parts(parts, state).await?;
        if !is_platform_admin_role(&user.role) {
            return Err(AppError::Forbidden("플랫폼 운영자 권한이 필요합니다.".to_string()));
        }
        Ok(PlatformAdminUser(user))
    }
}

#[derive(Debug, Clone)]
pub struct McpAuthUser(pub AuthUser);

impl FromRequestParts<AppState> for McpAuthUser {
    type Rejection = Response;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        match AuthUser::from_request_parts(parts, state).await {
            Ok(user) => Ok(McpAuthUser(user)),
            Err(AppError::Unauthorized(msg)) => {
                let proto = parts
                    .headers
                    .get("x-forwarded-proto")
                    .and_then(|v| v.to_str().ok())
                    .map(|s| s.split(',').next().unwrap_or("https").trim())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("https");
                let base = parts
                    .headers
                    .get("x-forwarded-host")
                    .or_else(|| parts.headers.get(header::HOST))
                    .and_then(|v| v.to_str().ok())
                    .map(|s| s.split(',').next().unwrap_or("").trim())
                    .filter(|s| !s.is_empty())
                    .map(|h| format!("{proto}://{h}"))
                    .unwrap_or_else(|| format!("http://localhost:{}", state.config.port));
                let www_auth = format!(
                    "Bearer resource_metadata=\"{base}/.well-known/oauth-protected-resource\""
                );
                let mut resp = (
                    StatusCode::UNAUTHORIZED,
                    axum::Json(serde_json::json!({ "error": msg })),
                )
                    .into_response();
                if let Ok(val) = HeaderValue::from_str(&www_auth) {
                    resp.headers_mut().insert(header::WWW_AUTHENTICATE, val);
                }
                Err(resp)
            }
            Err(err) => Err(err.into_response()),
        }
    }
}


#[derive(Debug, Clone)]
pub struct VisitorReceptionUser(pub AuthUser);

impl FromRequestParts<AppState> for VisitorReceptionUser {
    type Rejection = AppError;

    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        let user = AuthUser::from_request_parts(parts, state).await?;
        if is_tenant_admin_role(&user.role) {
            return Ok(VisitorReceptionUser(user));
        }

        let has_role = sqlx::query(
            "SELECT 1 FROM `visitor_staff_roles`
             WHERE `tenant_id` = ? AND `user_id` = ? AND `role_type` IN ('RECEPTIONIST', 'SECURITY_APPROVER')
             LIMIT 1",
        )
        .bind(&user.tenant_id)
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?
        .is_some();

        if !has_role {
            return Err(AppError::Forbidden(
                "안내데스크(리셉션/보안) 권한이 필요합니다.".to_string(),
            ));
        }
        Ok(VisitorReceptionUser(user))
    }
}
