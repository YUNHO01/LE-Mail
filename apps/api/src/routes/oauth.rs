use crate::error::AppError;
use crate::middleware::auth::{AuthUser, JwtClaims};
use crate::state::AppState;
use axum::extract::{Path, Query, Request, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Redirect, Response};
use axum::Json;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use chrono::{Duration, Utc};
use jsonwebtoken::{encode, EncodingKey, Header};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use sqlx::Row;
use std::collections::HashMap;

pub fn resolve_public_base_url(headers: &HeaderMap, state: &AppState) -> String {
    let proto = headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(',').next().unwrap_or("https").trim())
        .filter(|s| !s.is_empty())
        .unwrap_or("https");

    if let Some(host) = headers
        .get("x-forwarded-host")
        .or_else(|| headers.get(header::HOST))
        .and_then(|v| v.to_str().ok())
        .map(|s| s.split(',').next().unwrap_or("").trim())
        .filter(|s| !s.is_empty())
    {
        return format!("{proto}://{host}");
    }

    if let Ok(configured) = std::env::var("PUBLIC_BASE_URL") {
        let trimmed = configured.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            return trimmed.to_string();
        }
    }
    format!("http://localhost:{}", state.config.port)
}

fn resolve_frontend_base_url(headers: &HeaderMap, state: &AppState) -> String {
    if let Ok(configured) = std::env::var("FRONTEND_URL") {
        let first = configured.split(',').next().unwrap_or("").trim().trim_end_matches('/');
        if !first.is_empty() {
            return first.to_string();
        }
    }
    resolve_public_base_url(headers, state)
}

pub fn is_valid_redirect_uri(uri: &str) -> bool {
    let trimmed = uri.trim();
    if trimmed.is_empty() || trimmed.contains('*') || trimmed.len() > 500 {
        return false;
    }
    if trimmed.starts_with("https://") {
        return trimmed.len() > "https://".len();
    }
    trimmed.starts_with("http://localhost")
        || trimmed.starts_with("http://127.0.0.1")
}

fn url_encode_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.as_bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

fn url_decode_component(input: &str) -> String {
    let bytes = input.replace('+', " ").into_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

pub fn parse_form_urlencoded(raw: &[u8]) -> HashMap<String, String> {
    let text = String::from_utf8_lossy(raw);
    let mut map = HashMap::new();
    for pair in text.split('&') {
        if pair.is_empty() {
            continue;
        }
        if let Some((k, v)) = pair.split_once('=') {
            map.insert(url_decode_component(k), url_decode_component(v));
        } else {
            map.insert(url_decode_component(pair), String::new());
        }
    }
    map
}

pub fn verify_pkce_s256(code_verifier: &str, code_challenge: &str) -> bool {
    if code_verifier.len() < 43 || code_verifier.len() > 128 {
        return false;
    }
    let digest = Sha256::digest(code_verifier.as_bytes());
    let computed = URL_SAFE_NO_PAD.encode(digest);
    computed == code_challenge.trim()
}

fn parse_allowed_scopes(raw: Option<&str>) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(s) = raw {
        for part in s.split_whitespace() {
            if matches!(part, "mcp:read" | "mcp:write") && !out.iter().any(|x| x == part) {
                out.push(part.to_string());
            }
        }
    }
    if out.is_empty() {
        out.push("mcp:read".to_string());
        out.push("mcp:write".to_string());
    }
    out
}

fn parse_json_string_array(raw: &str) -> Vec<String> {
    serde_json::from_str::<Vec<String>>(raw).unwrap_or_default()
}

fn parse_jwt_ttl_seconds(expr: &str) -> i64 {
    let t = expr.trim();
    if let Some(num) = t.strip_suffix('d').and_then(|s| s.parse::<i64>().ok()) {
        return num * 86400;
    }
    if let Some(num) = t.strip_suffix('h').and_then(|s| s.parse::<i64>().ok()) {
        return num * 3600;
    }
    if let Some(num) = t.strip_suffix('m').and_then(|s| s.parse::<i64>().ok()) {
        return num * 60;
    }
    t.parse::<i64>().unwrap_or(86400 * 7)
}

#[utoipa::path(
    get,
    path = "/.well-known/oauth-protected-resource",
    tag = "OAuth",
    responses((status = 200, description = "OAuth 2.0 Protected Resource Metadata (RFC 9728)"))
)]
pub async fn oauth_protected_resource(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Json<serde_json::Value> {
    let base = resolve_public_base_url(&headers, &state);
    Json(serde_json::json!({
        "resource": format!("{base}/api/mcp"),
        "authorization_servers": [base],
        "bearer_methods_supported": ["header"],
        "scopes_supported": ["mcp:read", "mcp:write"],
        "resource_name": "LEMail MCP Server"
    }))
}

#[utoipa::path(
    get,
    path = "/.well-known/oauth-authorization-server",
    tag = "OAuth",
    responses((status = 200, description = "OAuth 2.0 Authorization Server Metadata (RFC 8414)"))
)]
pub async fn oauth_authorization_server(
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Json<serde_json::Value> {
    let base = resolve_public_base_url(&headers, &state);
    Json(serde_json::json!({
        "issuer": base,
        "authorization_endpoint": format!("{base}/api/oauth/authorize"),
        "token_endpoint": format!("{base}/api/oauth/token"),
        "registration_endpoint": format!("{base}/api/oauth/register"),
        "scopes_supported": ["mcp:read", "mcp:write"],
        "response_types_supported": ["code"],
        "grant_types_supported": ["authorization_code", "refresh_token"],
        "token_endpoint_auth_methods_supported": ["none", "client_secret_post", "client_secret_basic"],
        "code_challenge_methods_supported": ["S256"]
    }))
}

#[derive(Debug, Deserialize, utoipa::ToSchema)]
pub struct DynamicClientRegisterRequest {
    pub client_name: Option<String>,
    pub redirect_uris: Vec<String>,
    pub grant_types: Option<Vec<String>>,
    pub response_types: Option<Vec<String>>,
    pub token_endpoint_auth_method: Option<String>,
}

#[utoipa::path(
    post,
    path = "/api/oauth/register",
    tag = "OAuth",
    responses(
        (status = 201, description = "Dynamic Client Registration (RFC 7591)"),
        (status = 400, description = "잘못된 클라이언트 등록 요청")
    )
)]
pub async fn oauth_register_client(
    State(state): State<AppState>,
    Json(req): Json<DynamicClientRegisterRequest>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    if req.redirect_uris.is_empty() {
        return Err(AppError::BadRequest(
            "최소 1개 이상의 redirect_uris가 필요합니다.".to_string(),
        ));
    }

    let mut clean_uris = Vec::new();
    for uri in &req.redirect_uris {
        let t = uri.trim().to_string();
        if !is_valid_redirect_uri(&t) {
            return Err(AppError::BadRequest(format!(
                "허용되지 않는 redirect_uri입니다: {t}"
            )));
        }
        if !clean_uris.contains(&t) {
            clean_uris.push(t);
        }
    }

    let client_name = req
        .client_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("MCP Client")
        .chars()
        .take(200)
        .collect::<String>();

    let auth_method = req
        .token_endpoint_auth_method
        .as_deref()
        .map(str::trim)
        .filter(|s| matches!(*s, "none" | "client_secret_post" | "client_secret_basic"))
        .unwrap_or("none")
        .to_string();

    let grant_types = req.grant_types.unwrap_or_else(|| {
        vec![
            "authorization_code".to_string(),
            "refresh_token".to_string(),
        ]
    });
    let response_types = req
        .response_types
        .unwrap_or_else(|| vec!["code".to_string()]);

    let id = uuid::Uuid::new_v4().to_string();
    let client_id = format!("lemail_oauth_{}", uuid::Uuid::new_v4().simple());
    let (plain_secret, secret_hash): (Option<String>, Option<String>) = if auth_method == "none" {
        (None, None)
    } else {
        let raw = format!(
            "lemsec_{}{}",
            uuid::Uuid::new_v4().simple(),
            uuid::Uuid::new_v4().simple()
        );
        let h = hex::encode(Sha256::digest(raw.as_bytes()));
        (Some(raw), Some(h))
    };

    sqlx::query(
        "INSERT INTO `oauth_clients`
         (`id`, `client_id`, `client_secret_hash`, `client_name`, `redirect_uris`, `grant_types`, `response_types`, `token_endpoint_auth_method`, `is_dynamic`, `is_active`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, TRUE, TRUE)",
    )
    .bind(&id)
    .bind(&client_id)
    .bind(secret_hash.as_deref())
    .bind(&client_name)
    .bind(serde_json::to_string(&clean_uris).unwrap_or_else(|_| "[]".to_string()))
    .bind(serde_json::to_string(&grant_types).unwrap_or_else(|_| "[]".to_string()))
    .bind(serde_json::to_string(&response_types).unwrap_or_else(|_| "[]".to_string()))
    .bind(&auth_method)
    .execute(&state.db)
    .await?;

    let mut payload = serde_json::json!({
        "client_id": client_id,
        "client_name": client_name,
        "redirect_uris": clean_uris,
        "grant_types": grant_types,
        "response_types": response_types,
        "token_endpoint_auth_method": auth_method,
        "client_id_issued_at": Utc::now().timestamp()
    });
    if let Some(sec) = plain_secret {
        payload["client_secret"] = serde_json::Value::String(sec);
        payload["client_secret_expires_at"] = serde_json::json!(0);
    }

    Ok((StatusCode::CREATED, Json(payload)))
}

#[derive(Debug, Deserialize)]
pub struct AuthorizeQuery {
    pub client_id: String,
    pub redirect_uri: String,
    pub response_type: String,
    pub code_challenge: String,
    pub code_challenge_method: Option<String>,
    pub scope: Option<String>,
    pub state: Option<String>,
}

async fn validate_oauth_client_and_redirect(
    db: &sqlx::MySqlPool,
    client_id: &str,
    redirect_uri: &str,
) -> Result<String, AppError> {
    let row = sqlx::query(
        "SELECT `client_name`, CAST(`redirect_uris` AS CHAR) AS `redirect_uris`, `is_active`
         FROM `oauth_clients` WHERE `client_id` = ? LIMIT 1",
    )
    .bind(client_id)
    .fetch_optional(db)
    .await?
    .ok_or_else(|| AppError::BadRequest("등록되지 않은 client_id입니다.".to_string()))?;

    let is_active: bool = row.try_get("is_active").unwrap_or(false);
    if !is_active {
        return Err(AppError::Forbidden("비활성화된 OAuth 클라이언트입니다.".to_string()));
    }

    let uris_raw: String = row.try_get("redirect_uris").unwrap_or_default();
    let allowed = parse_json_string_array(&uris_raw);
    if !allowed.iter().any(|u| u == redirect_uri) {
        return Err(AppError::BadRequest(
            "등록된 redirect_uri와 일치하지 않습니다.".to_string(),
        ));
    }

    Ok(row.try_get("client_name").unwrap_or_else(|_| "MCP Client".to_string()))
}

#[utoipa::path(
    get,
    path = "/api/oauth/authorize",
    tag = "OAuth",
    responses((status = 302, description = "프론트엔드 OAuth 동의 화면으로 리다이렉트"))
)]
pub async fn oauth_authorize(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<AuthorizeQuery>,
) -> Result<Response, AppError> {
    if q.response_type.trim() != "code" {
        return Err(AppError::BadRequest("지원하지 않는 response_type입니다 (code만 지원).".to_string()));
    }
    let method = q.code_challenge_method.as_deref().unwrap_or("S256");
    if method != "S256" || q.code_challenge.trim().is_empty() {
        return Err(AppError::BadRequest("PKCE S256 code_challenge가 필요합니다.".to_string()));
    }
    validate_oauth_client_and_redirect(&state.db, q.client_id.trim(), q.redirect_uri.trim()).await?;

    let scopes = parse_allowed_scopes(q.scope.as_deref()).join(" ");
    let fe_base = resolve_frontend_base_url(&headers, &state);
    let consent_url = format!(
        "{fe_base}/oauth/consent?client_id={}&redirect_uri={}&code_challenge={}&code_challenge_method=S256&scope={}&state={}",
        url_encode_component(q.client_id.trim()),
        url_encode_component(q.redirect_uri.trim()),
        url_encode_component(q.code_challenge.trim()),
        url_encode_component(&scopes),
        url_encode_component(q.state.as_deref().unwrap_or("")),
    );
    Ok(Redirect::temporary(&consent_url).into_response())
}

#[derive(Debug, Deserialize)]
pub struct AuthorizeInfoQuery {
    pub client_id: String,
    pub redirect_uri: String,
    pub scope: Option<String>,
}

#[utoipa::path(
    get,
    path = "/api/oauth/authorize/info",
    tag = "OAuth",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "OAuth 동의 화면용 클라이언트 정보 조회"))
)]
pub async fn oauth_authorize_info(
    _user: AuthUser,
    State(state): State<AppState>,
    Query(q): Query<AuthorizeInfoQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let client_name =
        validate_oauth_client_and_redirect(&state.db, q.client_id.trim(), q.redirect_uri.trim())
            .await?;
    let scopes = parse_allowed_scopes(q.scope.as_deref());
    Ok(Json(serde_json::json!({
        "clientId": q.client_id.trim(),
        "clientName": client_name,
        "redirectUri": q.redirect_uri.trim(),
        "scopes": scopes
    })))
}

#[derive(Debug, Deserialize, utoipa::ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AuthorizeApproveRequest {
    pub client_id: String,
    pub redirect_uri: String,
    pub code_challenge: String,
    pub scopes: Option<Vec<String>>,
    pub state: Option<String>,
    pub approved: bool,
}

#[utoipa::path(
    post,
    path = "/api/oauth/authorize/approve",
    tag = "OAuth",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "OAuth 동의 승인/거부 및 Authorization Code 발급"))
)]
pub async fn oauth_authorize_approve(
    user: AuthUser,
    State(state): State<AppState>,
    Json(req): Json<AuthorizeApproveRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    validate_oauth_client_and_redirect(&state.db, req.client_id.trim(), req.redirect_uri.trim())
        .await?;

    let sep = if req.redirect_uri.contains('?') { '&' } else { '?' };
    let state_param = req
        .state
        .as_deref()
        .filter(|s| !s.is_empty())
        .map(|s| format!("&state={}", url_encode_component(s)))
        .unwrap_or_default();

    if !req.approved {
        let redirect_url = format!("{}{}error=access_denied{}", req.redirect_uri, sep, state_param);
        return Ok(Json(serde_json::json!({ "redirectUrl": redirect_url })));
    }

    let scopes: Vec<String> = req
        .scopes
        .unwrap_or_default()
        .into_iter()
        .filter(|s| matches!(s.as_str(), "mcp:read" | "mcp:write"))
        .collect();
    let final_scopes = if scopes.is_empty() {
        vec!["mcp:read".to_string()]
    } else {
        scopes
    };

    let raw_code = format!(
        "lemcode_{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let code_hash = hex::encode(Sha256::digest(raw_code.as_bytes()));
    let expires_at = (Utc::now() + Duration::minutes(5)).naive_utc();

    sqlx::query(
        "INSERT INTO `oauth_authorization_codes`
         (`code_hash`, `client_id`, `user_id`, `tenant_id`, `redirect_uri`, `scopes`, `code_challenge`, `code_challenge_method`, `expires_at`)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'S256', ?)",
    )
    .bind(&code_hash)
    .bind(req.client_id.trim())
    .bind(&user.id)
    .bind(&user.tenant_id)
    .bind(req.redirect_uri.trim())
    .bind(serde_json::to_string(&final_scopes).unwrap_or_else(|_| "[\"mcp:read\"]".to_string()))
    .bind(req.code_challenge.trim())
    .bind(expires_at)
    .execute(&state.db)
    .await?;

    let redirect_url = format!(
        "{}{}code={}{}",
        req.redirect_uri,
        sep,
        url_encode_component(&raw_code),
        state_param
    );
    Ok(Json(serde_json::json!({ "redirectUrl": redirect_url })))
}

async fn issue_oauth_tokens(
    state: &AppState,
    user_id: &str,
    client_id: &str,
    scopes: &[String],
) -> Result<serde_json::Value, AppError> {
    let user_row = sqlx::query(
        "SELECT `tenant_id`, `email`, `role`, `is_active` FROM `user` WHERE `id` = ? LIMIT 1",
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::Unauthorized("사용자를 찾을 수 없습니다.".to_string()))?;

    let is_active: bool = user_row.try_get("is_active").unwrap_or(false);
    if !is_active {
        return Err(AppError::Unauthorized("비활성화된 계정입니다.".to_string()));
    }
    let tenant_id: String = user_row.try_get("tenant_id").unwrap_or_default();
    let email: String = user_row.try_get("email").unwrap_or_default();
    let role: String = user_row.try_get("role").unwrap_or_else(|_| "USER".to_string());

    let ttl_secs = parse_jwt_ttl_seconds(&state.config.auth.jwt_expires_in);
    let claims = JwtClaims {
        sub: user_id.to_string(),
        tenant_id: tenant_id.clone(),
        email,
        role,
        exp: (Utc::now().timestamp() + ttl_secs) as usize,
        is_mcp: true,
        scopes: scopes.to_vec(),
        client_id: Some(client_id.to_string()),
    };
    let access_token = encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(state.config.auth.jwt_secret.as_bytes()),
    )
    .map_err(|e| AppError::Internal(format!("JWT sign failed: {e}")))?;

    let refresh_token = format!(
        "lemrt_{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );
    let rt_hash = hex::encode(Sha256::digest(refresh_token.as_bytes()));
    let rt_id = uuid::Uuid::new_v4().to_string();
    let rt_exp = (Utc::now() + Duration::days(30)).naive_utc();

    sqlx::query(
        "INSERT INTO `oauth_refresh_tokens`
         (`id`, `token_hash`, `client_id`, `user_id`, `tenant_id`, `scopes`, `expires_at`)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&rt_id)
    .bind(&rt_hash)
    .bind(client_id)
    .bind(user_id)
    .bind(&tenant_id)
    .bind(serde_json::to_string(scopes).unwrap_or_else(|_| "[\"mcp:read\"]".to_string()))
    .bind(rt_exp)
    .execute(&state.db)
    .await?;

    Ok(serde_json::json!({
        "access_token": access_token,
        "token_type": "Bearer",
        "expires_in": ttl_secs,
        "refresh_token": refresh_token,
        "scope": scopes.join(" ")
    }))
}

#[utoipa::path(
    post,
    path = "/api/oauth/token",
    tag = "OAuth",
    responses(
        (status = 200, description = "OAuth 2.1 Access Token 및 Refresh Token 발급"),
        (status = 400, description = "유효하지 않은 토큰 요청")
    )
)]
pub async fn oauth_token(
    State(state): State<AppState>,
    req: Request,
) -> Result<Json<serde_json::Value>, AppError> {
    let ct = req
        .headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .to_string();
    let body = axum::body::to_bytes(req.into_body(), 64 * 1024)
        .await
        .map_err(|_| AppError::BadRequest("요청 본문을 읽을 수 없습니다.".to_string()))?;
    let params: HashMap<String, String> = if ct.contains("application/json") {
        serde_json::from_slice::<HashMap<String, serde_json::Value>>(&body)
            .map(|m| {
                m.into_iter()
                    .filter_map(|(k, v)| v.as_str().map(|s| (k, s.to_string())))
                    .collect()
            })
            .unwrap_or_default()
    } else {
        parse_form_urlencoded(&body)
    };

    let grant_type = params.get("grant_type").map(String::as_str).unwrap_or("");
    match grant_type {
        "authorization_code" => {
            let code = params.get("code").map(String::as_str).unwrap_or("").trim();
            let redirect_uri = params.get("redirect_uri").map(String::as_str).unwrap_or("").trim();
            let code_verifier = params.get("code_verifier").map(String::as_str).unwrap_or("").trim();
            if code.is_empty() || code_verifier.is_empty() {
                return Err(AppError::BadRequest("code 및 code_verifier가 필요합니다.".to_string()));
            }

            let code_hash = hex::encode(Sha256::digest(code.as_bytes()));
            let row = sqlx::query(
                "SELECT `client_id`, `user_id`, `redirect_uri`, CAST(`scopes` AS CHAR) AS `scopes`, `code_challenge`, `expires_at`, `used_at`
                 FROM `oauth_authorization_codes` WHERE `code_hash` = ? LIMIT 1",
            )
            .bind(&code_hash)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::BadRequest("유효하지 않은 authorization_code입니다.".to_string()))?;

            let used_at: Option<chrono::NaiveDateTime> = row.try_get("used_at").ok().flatten();
            let expires_at: chrono::NaiveDateTime = row.try_get("expires_at")?;
            if used_at.is_some() || expires_at < Utc::now().naive_utc() {
                return Err(AppError::BadRequest("만료되었거나 이미 사용된 authorization_code입니다.".to_string()));
            }

            let saved_redirect: String = row.try_get("redirect_uri").unwrap_or_default();
            if !redirect_uri.is_empty() && saved_redirect != redirect_uri {
                return Err(AppError::BadRequest("redirect_uri가 일치하지 않습니다.".to_string()));
            }
            let code_challenge: String = row.try_get("code_challenge").unwrap_or_default();
            if !verify_pkce_s256(code_verifier, &code_challenge) {
                return Err(AppError::BadRequest("PKCE code_verifier 검증에 실패했습니다.".to_string()));
            }

            let client_id: String = row.try_get("client_id").unwrap_or_default();
            if let Some(req_cid) = params.get("client_id").map(|s| s.trim()).filter(|s| !s.is_empty()) {
                if req_cid != client_id {
                    return Err(AppError::BadRequest("client_id가 일치하지 않습니다.".to_string()));
                }
            }

            sqlx::query("UPDATE `oauth_authorization_codes` SET `used_at` = NOW() WHERE `code_hash` = ?")
                .bind(&code_hash)
                .execute(&state.db)
                .await?;

            let user_id: String = row.try_get("user_id").unwrap_or_default();
            let scopes = parse_json_string_array(&row.try_get::<String, _>("scopes").unwrap_or_default());
            let tokens = issue_oauth_tokens(&state, &user_id, &client_id, &scopes).await?;
            Ok(Json(tokens))
        }
        "refresh_token" => {
            let rt = params.get("refresh_token").map(String::as_str).unwrap_or("").trim();
            if rt.is_empty() {
                return Err(AppError::BadRequest("refresh_token이 필요합니다.".to_string()));
            }
            let rt_hash = hex::encode(Sha256::digest(rt.as_bytes()));
            let row = sqlx::query(
                "SELECT `id`, `client_id`, `user_id`, CAST(`scopes` AS CHAR) AS `scopes`, `expires_at`, `revoked_at`
                 FROM `oauth_refresh_tokens` WHERE `token_hash` = ? LIMIT 1",
            )
            .bind(&rt_hash)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::Unauthorized("유효하지 않은 refresh_token입니다.".to_string()))?;

            let revoked_at: Option<chrono::NaiveDateTime> = row.try_get("revoked_at").ok().flatten();
            let expires_at: chrono::NaiveDateTime = row.try_get("expires_at")?;
            if revoked_at.is_some() || expires_at < Utc::now().naive_utc() {
                return Err(AppError::Unauthorized("만료되었거나 해지된 refresh_token입니다.".to_string()));
            }

            let rt_id: String = row.try_get("id").unwrap_or_default();
            sqlx::query("UPDATE `oauth_refresh_tokens` SET `revoked_at` = NOW(), `last_used_at` = NOW() WHERE `id` = ?")
                .bind(&rt_id)
                .execute(&state.db)
                .await?;

            let client_id: String = row.try_get("client_id").unwrap_or_default();
            let user_id: String = row.try_get("user_id").unwrap_or_default();
            let scopes = parse_json_string_array(&row.try_get::<String, _>("scopes").unwrap_or_default());
            let tokens = issue_oauth_tokens(&state, &user_id, &client_id, &scopes).await?;
            Ok(Json(tokens))
        }
        _ => Err(AppError::BadRequest(format!(
            "지원하지 않는 grant_type입니다: {grant_type}"
        ))),
    }
}

#[utoipa::path(
    get,
    path = "/api/oauth/connections",
    tag = "OAuth",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연결된 OAuth AI 에이전트/앱 목록 조회"))
)]
pub async fn oauth_list_connections(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<serde_json::Value>>, AppError> {
    let rows = sqlx::query(
        "SELECT rt.`client_id`,
                COALESCE(c.`client_name`, rt.`client_id`) AS `client_name`,
                CAST(MAX(rt.`scopes`) AS CHAR) AS `scopes`,
                MIN(rt.`created_at`) AS `connected_at`,
                MAX(rt.`last_used_at`) AS `last_used_at`
         FROM `oauth_refresh_tokens` rt
         LEFT JOIN `oauth_clients` c ON c.`client_id` = rt.`client_id`
         WHERE rt.`user_id` = ? AND rt.`revoked_at` IS NULL AND rt.`expires_at` > NOW()
         GROUP BY rt.`client_id`, c.`client_name`
         ORDER BY `connected_at` DESC",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| {
            let scopes_raw: String = r.try_get("scopes").unwrap_or_default();
            let connected_at: Option<chrono::DateTime<Utc>> = r.try_get("connected_at").ok();
            let last_used_at: Option<chrono::DateTime<Utc>> = r.try_get("last_used_at").ok().flatten();
            serde_json::json!({
                "clientId": r.try_get::<String, _>("client_id").unwrap_or_default(),
                "clientName": r.try_get::<String, _>("client_name").unwrap_or_default(),
                "scopes": parse_json_string_array(&scopes_raw),
                "connectedAt": connected_at.map(|d| d.to_rfc3339()),
                "lastUsedAt": last_used_at.map(|d| d.to_rfc3339()),
            })
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    delete,
    path = "/api/oauth/connections/{clientId}",
    tag = "OAuth",
    security(("bearerAuth" = [])),
    params(("clientId" = String, Path, description = "연결 해제할 OAuth client_id")),
    responses((status = 200, description = "OAuth 연결 해제 및 토큰 무효화"))
)]
pub async fn oauth_revoke_connection(
    user: AuthUser,
    State(state): State<AppState>,
    Path(client_id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let res = sqlx::query(
        "UPDATE `oauth_refresh_tokens` SET `revoked_at` = NOW()
         WHERE `user_id` = ? AND `client_id` = ? AND `revoked_at` IS NULL",
    )
    .bind(&user.id)
    .bind(client_id.trim())
    .execute(&state.db)
    .await?;

    Ok(Json(serde_json::json!({
        "success": true,
        "revokedCount": res.rows_affected()
    })))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redirect_uri_validation_accepts_gemini_and_localhost() {
        assert!(is_valid_redirect_uri(
            "https://vertexaisearch.cloud.google.com/oauth-redirect"
        ));
        assert!(is_valid_redirect_uri("http://localhost:3000/callback"));
        assert!(is_valid_redirect_uri("http://127.0.0.1:8080/cb"));
        assert!(!is_valid_redirect_uri("https://example.com/*"));
        assert!(!is_valid_redirect_uri("javascript:alert(1)"));
        assert!(!is_valid_redirect_uri("http://evil.example.com/cb"));
    }

    #[test]
    fn pkce_s256_and_form_parser_work() {
        let verifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
        let digest = Sha256::digest(verifier.as_bytes());
        let challenge = URL_SAFE_NO_PAD.encode(digest);
        assert!(verify_pkce_s256(verifier, &challenge));
        assert!(!verify_pkce_s256("wrong_verifier_value_that_is_long_enough_1234567890", &challenge));
        assert!(!verify_pkce_s256("too_short", &challenge));

        let parsed = parse_form_urlencoded(
            b"grant_type=authorization_code&code=abc%2B123&redirect_uri=https%3A%2F%2Fvertexaisearch.cloud.google.com%2Foauth-redirect",
        );
        assert_eq!(parsed.get("grant_type").map(String::as_str), Some("authorization_code"));
        assert_eq!(parsed.get("code").map(String::as_str), Some("abc+123"));
        assert_eq!(
            parsed.get("redirect_uri").map(String::as_str),
            Some("https://vertexaisearch.cloud.google.com/oauth-redirect")
        );
    }
}
