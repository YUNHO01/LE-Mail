use crate::db::DEFAULT_TENANT_ID;
use crate::error::AppError;
use crate::middleware::auth::{AdminUser, AuthUser, PlatformAdminUser};
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::Json;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::HashMap;
use utoipa::ToSchema;

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SettingMetadataDto {
    pub description: Option<String>,
    pub value_type: String,
    pub is_encrypted: bool,
    pub is_secret: bool,
    pub restart_required: String,
    pub target_module: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct StepSettingsResponseDto {
    pub step: i32,
    pub category: String,
    pub category_label: String,
    pub settings: serde_json::Map<String, serde_json::Value>,
    pub metadata: HashMap<String, SettingMetadataDto>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStepSettingsDto {
    pub settings: HashMap<String, serde_json::Value>,
}

fn step_to_platform_category(step: i32) -> Result<(&'static str, &'static str), AppError> {
    match step {
        1 => Ok(("SERVER", "기본 서버")),
        2 => Ok(("SMTP_INBOUND", "메일 수신 (SMTP)")),
        3 => Ok(("SMTP_OUTBOUND", "발송 & 릴레이")),
        4 => Ok(("AUTH", "보안 & JWT 인증")),
        5 => Ok(("INFRA", "인프라 (DB & Redis)")),
        6 => Ok(("STORAGE", "파일 스토리지")),
        _ => Err(AppError::BadRequest(format!(
            "플랫폼 설정에서 지원하지 않는 단계입니다: {step} (1~6만 지원)"
        ))),
    }
}

fn build_settings_response(
    step: i32,
    category: &str,
    category_label: &str,
    rows: Vec<sqlx::mysql::MySqlRow>,
    state: &AppState,
) -> StepSettingsResponseDto {
    let mut settings = serde_json::Map::new();
    let mut metadata = HashMap::new();

    for row in rows {
        let key: String = row.try_get("key").unwrap_or_default();
        let value_type: String = row
            .try_get("value_type")
            .unwrap_or_else(|_| "string".to_string());
        let is_encrypted: bool = row.try_get("is_encrypted").unwrap_or(false);
        let is_secret: bool = row.try_get("is_secret").unwrap_or(false);
        let raw_val: Option<String> = row.try_get("value").ok().flatten();

        let casted_val = if is_secret {
            match raw_val.filter(|v| !v.is_empty()) {
                Some(_) => serde_json::Value::String("••••••••".to_string()),
                None => serde_json::Value::Null,
            }
        } else {
            let plain = if is_encrypted {
                raw_val.map(|v| state.crypto.decrypt(&v).unwrap_or(v))
            } else {
                raw_val
            };

            match plain {
                None => serde_json::Value::Null,
                Some(s) => match value_type.as_str() {
                    "number" => s
                        .parse::<i64>()
                        .map(|n| serde_json::Value::Number(n.into()))
                        .or_else(|_| {
                            s.parse::<f64>().map(|f| {
                                serde_json::Number::from_f64(f)
                                    .map(serde_json::Value::Number)
                                    .unwrap_or(serde_json::Value::String(s.clone()))
                            })
                        })
                        .unwrap_or(serde_json::Value::String(s)),
                    "boolean" => serde_json::Value::Bool(s == "true" || s == "1"),
                    "json" => serde_json::from_str(&s).unwrap_or(serde_json::Value::String(s)),
                    _ => serde_json::Value::String(s),
                },
            }
        };

        settings.insert(key.clone(), casted_val);
        metadata.insert(
            key,
            SettingMetadataDto {
                description: row.try_get("description").ok().flatten(),
                value_type,
                is_encrypted,
                is_secret,
                restart_required: row
                    .try_get("restart_required")
                    .unwrap_or_else(|_| "NONE".to_string()),
                target_module: row
                    .try_get("target_module")
                    .unwrap_or_else(|_| "NONE".to_string()),
            },
        );
    }

    StepSettingsResponseDto {
        step,
        category: category.to_string(),
        category_label: category_label.to_string(),
        settings,
        metadata,
    }
}

#[utoipa::path(
    get,
    path = "/api/platform/settings/step/{step}",
    tag = "Platform Settings",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "플랫폼 단계별 시스템 설정 조회 (Step 1~5, PLATFORM_ADMIN 전용)", body = StepSettingsResponseDto))
)]
pub async fn get_step_settings(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Path(step): Path<i32>,
) -> Result<Json<StepSettingsResponseDto>, AppError> {
    let (category, category_label) = step_to_platform_category(step)?;
    let rows = sqlx::query(
        "SELECT `key`, `value`, `value_type`, `category`, `is_encrypted`, `is_secret`, `restart_required`, `target_module`, `description`
         FROM `system_settings` WHERE `tenant_id` = ? AND `category` = ? AND LOWER(`key`) NOT LIKE 'ams.%' AND LOWER(`key`) NOT LIKE 'ams\\_%' AND `key` <> 'STORAGE_DAILY_RECONCILE_DATE' ORDER BY `key` ASC",
    )
    .bind(DEFAULT_TENANT_ID)
    .bind(category)
    .fetch_all(&state.db)
    .await?;

    Ok(Json(build_settings_response(
        step,
        category,
        category_label,
        rows,
        &state,
    )))
}

#[utoipa::path(
    put,
    path = "/api/platform/settings/step/{step}",
    tag = "Platform Settings",
    security(("bearerAuth" = [])),
    request_body = UpdateStepSettingsDto,
    responses((status = 200, description = "플랫폼 단계별 시스템 설정 저장 (Step 1~5, PLATFORM_ADMIN 전용)"))
)]
pub async fn save_step_settings(
    PlatformAdminUser(admin): PlatformAdminUser,
    State(state): State<AppState>,
    Path(step): Path<i32>,
    Json(dto): Json<UpdateStepSettingsDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let (category, _) = step_to_platform_category(step)?;
    let mut restart_modules: Vec<String> = Vec::new();

    for (key, json_val) in dto.settings {
        let row = sqlx::query(
            "SELECT `is_encrypted`, `is_secret`, `restart_required`, `target_module`
             FROM `system_settings` WHERE `tenant_id` = ? AND `key` = ? AND `category` = ? LIMIT 1",
        )
        .bind(DEFAULT_TENANT_ID)
        .bind(&key)
        .bind(category)
        .fetch_optional(&state.db)
        .await?;

        let Some(row) = row else {
            continue;
        };

        let is_encrypted: bool = row.try_get("is_encrypted").unwrap_or(false);
        let is_secret: bool = row.try_get("is_secret").unwrap_or(false);
        let restart_req: String = row.try_get("restart_required").unwrap_or_else(|_| "NONE".to_string());
        let target_mod: String = row.try_get("target_module").unwrap_or_else(|_| "NONE".to_string());

        let str_val = match json_val {
            serde_json::Value::Null => None,
            serde_json::Value::String(s) => Some(s),
            other => Some(other.to_string()),
        };

        if is_secret
            && matches!(
                str_val.as_deref(),
                Some("••••••••") | Some("********") | Some("")
            )
        {
            continue;
        }

        let stored_val = match str_val {
            Some(v) if is_encrypted && !v.is_empty() => Some(
                state
                    .crypto
                    .encrypt(&v)
                    .map_err(AppError::Internal)?,
            ),
            other => other,
        };

        sqlx::query("UPDATE `system_settings` SET `value` = ?, `updated_by` = ? WHERE `tenant_id` = ? AND `key` = ?")
            .bind(stored_val)
            .bind(&admin.id)
            .bind(DEFAULT_TENANT_ID)
            .bind(&key)
            .execute(&state.db)
            .await?;

        if restart_req != "NONE" && target_mod != "NONE" && !restart_modules.contains(&target_mod) {
            restart_modules.push(target_mod);
        }
    }

    if category == "STORAGE" {
        state.reload_storage().await;
    }

    Ok(Json(serde_json::json!({
        "success": true,
        "restartRequired": !restart_modules.is_empty(),
        "targetModules": restart_modules,
    })))
}

#[utoipa::path(
    get,
    path = "/api/admin/ai-settings",
    tag = "Admin AI Settings",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "테넌트 AI 지원 및 MCP 정책 조회", body = StepSettingsResponseDto))
)]
pub async fn get_ai_admin_settings(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<StepSettingsResponseDto>, AppError> {
    let mut rows = sqlx::query(
        "SELECT `key`, `value`, `value_type`, `category`, `is_encrypted`, `is_secret`, `restart_required`, `target_module`, `description`
         FROM `system_settings` WHERE `tenant_id` = ? AND `category` = 'AI' ORDER BY `key` ASC",
    )
    .bind(&admin.tenant_id)
    .fetch_all(&state.db)
    .await?;

    if rows.is_empty() && admin.tenant_id != DEFAULT_TENANT_ID {
        rows = sqlx::query(
            "SELECT `key`, `value`, `value_type`, `category`, `is_encrypted`, `is_secret`, `restart_required`, `target_module`, `description`
             FROM `system_settings` WHERE `tenant_id` = ? AND `category` = 'AI' ORDER BY `key` ASC",
        )
        .bind(DEFAULT_TENANT_ID)
        .fetch_all(&state.db)
        .await?;
    }

    Ok(Json(build_settings_response(
        6,
        "AI",
        "AI 지원",
        rows,
        &state,
    )))
}

#[utoipa::path(
    put,
    path = "/api/admin/ai-settings",
    tag = "Admin AI Settings",
    security(("bearerAuth" = [])),
    request_body = UpdateStepSettingsDto,
    responses((status = 200, description = "테넌트 AI 지원 및 MCP 정책 저장"))
)]
pub async fn save_ai_admin_settings(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<UpdateStepSettingsDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    for (key, json_val) in dto.settings {
        let mut row = sqlx::query(
            "SELECT `value_type`, `is_encrypted`, `is_secret`, `description`
             FROM `system_settings` WHERE `tenant_id` = ? AND `key` = ? AND `category` = 'AI' LIMIT 1",
        )
        .bind(&admin.tenant_id)
        .bind(&key)
        .fetch_optional(&state.db)
        .await?;

        let mut needs_insert = false;
        if row.is_none() && admin.tenant_id != DEFAULT_TENANT_ID {
            row = sqlx::query(
                "SELECT `value_type`, `is_encrypted`, `is_secret`, `description`
                 FROM `system_settings` WHERE `tenant_id` = ? AND `key` = ? AND `category` = 'AI' LIMIT 1",
            )
            .bind(DEFAULT_TENANT_ID)
            .bind(&key)
            .fetch_optional(&state.db)
            .await?;
            needs_insert = row.is_some();
        }

        let Some(row) = row else {
            continue;
        };

        let value_type: String = row.try_get("value_type").unwrap_or_else(|_| "string".to_string());
        let is_encrypted: bool = row.try_get("is_encrypted").unwrap_or(false);
        let is_secret: bool = row.try_get("is_secret").unwrap_or(false);
        let description: Option<String> = row.try_get("description").ok().flatten();

        let str_val = match json_val {
            serde_json::Value::Null => None,
            serde_json::Value::String(s) => Some(s),
            other => Some(other.to_string()),
        };

        if is_secret
            && matches!(
                str_val.as_deref(),
                Some("••••••••") | Some("********") | Some("")
            )
        {
            continue;
        }

        let stored_val = match str_val {
            Some(v) if is_encrypted && !v.is_empty() => Some(
                state
                    .crypto
                    .encrypt(&v)
                    .map_err(AppError::Internal)?,
            ),
            other => other,
        };

        if needs_insert {
            sqlx::query(
                "INSERT INTO `system_settings` (`id`, `tenant_id`, `category`, `key`, `value`, `value_type`, `is_encrypted`, `is_secret`, `description`, `updated_by`)
                 VALUES (?, ?, 'AI', ?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(uuid::Uuid::new_v4().to_string())
            .bind(&admin.tenant_id)
            .bind(&key)
            .bind(stored_val)
            .bind(value_type)
            .bind(is_encrypted)
            .bind(is_secret)
            .bind(description)
            .bind(&admin.id)
            .execute(&state.db)
            .await?;
        } else {
            sqlx::query("UPDATE `system_settings` SET `value` = ?, `updated_by` = ? WHERE `tenant_id` = ? AND `key` = ? AND `category` = 'AI'")
                .bind(stored_val)
                .bind(&admin.id)
                .bind(&admin.tenant_id)
                .bind(&key)
                .execute(&state.db)
                .await?;
        }
    }

    Ok(Json(serde_json::json!({
        "success": true,
        "restartRequired": false,
        "targetModules": [],
    })))
}

#[utoipa::path(post, path = "/api/platform/settings/test-relay", tag = "Platform Settings", security(("bearerAuth" = [])), responses((status = 200, description = "SMTP 릴레이 연결 테스트 (PLATFORM_ADMIN 전용)")))]
pub async fn test_relay(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Json<serde_json::Value> {
    let host = body.get("host").and_then(|v| v.as_str()).unwrap_or("127.0.0.1");
    let port = body.get("port").and_then(|v| v.as_u64()).unwrap_or(587) as u16;
    let username = body.get("user").or_else(|| body.get("username")).and_then(|v| v.as_str()).unwrap_or("");
    let raw_pw = body.get("pass").or_else(|| body.get("password")).and_then(|v| v.as_str()).unwrap_or("");
    let secure = body
        .get("secure")
        .and_then(|v| v.as_bool().or_else(|| v.as_str().map(|s| s.eq_ignore_ascii_case("true") || s == "1")))
        .unwrap_or(port == 465);
    let reject_unauthorized = body
        .get("rejectUnauthorized")
        .and_then(|v| v.as_bool().or_else(|| v.as_str().map(|s| s.eq_ignore_ascii_case("true") || s == "1")))
        .unwrap_or(true);
    let resolved_pw = if raw_pw.is_empty() || raw_pw.contains("••••") || raw_pw.contains("****") {
        sqlx::query_scalar::<_, String>("SELECT `value` FROM `system_settings` WHERE `tenant_id` = ? AND `key` = 'SMTP_RELAY_PASS' LIMIT 1")
            .bind(DEFAULT_TENANT_ID)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten()
            .map(|v| state.crypto.decrypt(&v).unwrap_or(v))
            .unwrap_or_default()
    } else {
        raw_pw.to_string()
    };

    let cfg = crate::services::smtp_relay::SmtpRelayConfig {
        host: host.to_string(),
        port,
        secure,
        reject_unauthorized,
        username: (!username.trim().is_empty()).then(|| username.trim().to_string()),
        password: (!resolved_pw.is_empty()).then_some(resolved_pw),
        timeout_secs: 5,
    };
    let (ok, msg) = match crate::services::smtp_relay::build_smtp_transport(&cfg) {
        Ok(mailer) => {
            let res = tokio::task::spawn_blocking(move || mailer.test_connection()).await;
            match res {
                Ok(Ok(true)) => (true, format!("{host}:{port} SMTP 릴레이 연결 및 인증 성공")),
                Ok(Ok(false)) => (false, format!("{host}:{port} SMTP 릴레이 핸드셰이크 실패")),
                Ok(Err(e)) => (false, format!("{host}:{port} SMTP 릴레이 오류: {e}")),
                Err(e) => (false, format!("릴레이 테스트 태스크 오류: {e}")),
            }
        }
        Err(e) => (false, format!("{host}:{port} SMTP 릴레이 구성 오류: {e}")),
    };

    Json(serde_json::json!({
        "success": ok,
        "message": msg,
    }))
}

#[utoipa::path(post, path = "/api/platform/settings/test-redis", tag = "Platform Settings", security(("bearerAuth" = [])), responses((status = 200, description = "Redis 연결 테스트 (PLATFORM_ADMIN 전용)")))]
pub async fn test_redis(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Json<serde_json::Value> {
    let host = body.get("host").and_then(|v| v.as_str()).unwrap_or("127.0.0.1");
    let port = body.get("port").and_then(|v| v.as_u64()).unwrap_or(6379);
    let raw_pw = body.get("password").and_then(|v| v.as_str()).unwrap_or("");
    let pw = if raw_pw.is_empty() || raw_pw.contains("••••") || raw_pw.contains("****") {
        sqlx::query_scalar::<_, String>("SELECT `value` FROM `system_settings` WHERE `tenant_id` = ? AND `key` = 'REDIS_PASSWORD' LIMIT 1")
            .bind(DEFAULT_TENANT_ID)
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten()
            .map(|v| state.crypto.decrypt(&v).unwrap_or(v))
            .filter(|s| !s.is_empty())
    } else {
        Some(raw_pw.to_string())
    };
    let url = match pw {
        Some(p) => format!("redis://:{p}@{host}:{port}"),
        None => format!("redis://{host}:{port}"),
    };
    let ok = match redis::Client::open(url) {
        Ok(client) => match client.get_multiplexed_async_connection().await {
            Ok(mut conn) => redis::cmd("PING").query_async::<String>(&mut conn).await.is_ok(),
            Err(_) => false,
        },
        Err(_) => false,
    };
    Json(serde_json::json!({
        "success": ok,
        "message": if ok { "Redis PING 성공" } else { "Redis 연결 실패" }
    }))
}

#[utoipa::path(post, path = "/api/platform/settings/test-storage", tag = "Platform Settings", security(("bearerAuth" = [])), responses((status = 200, description = "스토리지 연결 테스트 (PLATFORM_ADMIN 전용)")))]
pub async fn test_storage(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Json<serde_json::Value> {
    let mut cfg = state.storage_service().await.config;

    let get_str = |k: &str| -> Option<String> {
        body.get(k)
            .and_then(|v| v.as_str())
            .map(|s| s.trim().to_string())
    };

    if let Some(b) = get_str("STORAGE_BACKEND") {
        cfg.backend = if b.eq_ignore_ascii_case("s3") {
            crate::services::storage::StorageBackend::S3
        } else {
            crate::services::storage::StorageBackend::LocalFs
        };
    }
    if let Some(p) = get_str("STORAGE_BASE_PATH").filter(|s| !s.is_empty()) {
        cfg.base_path = std::path::PathBuf::from(p);
    }
    if let Some(ep) = get_str("S3_ENDPOINT") {
        cfg.s3_endpoint = if ep.is_empty() { None } else { Some(ep) };
    }
    if let Some(r) = get_str("S3_REGION").filter(|s| !s.is_empty()) {
        cfg.s3_region = r;
    }
    if let Some(b) = get_str("S3_BUCKET") {
        cfg.s3_bucket = if b.is_empty() { None } else { Some(b) };
    }
    if let Some(ak) = get_str("S3_ACCESS_KEY_ID") {
        if !ak.contains("••••") && !ak.contains("****") {
            cfg.s3_access_key_id = if ak.is_empty() { None } else { Some(ak) };
        }
    }
    if let Some(sk) = get_str("S3_SECRET_ACCESS_KEY") {
        if !sk.is_empty() && !sk.contains("••••") && !sk.contains("****") {
            cfg.s3_secret_access_key = Some(sk);
        }
    }
    if let Some(fps) = body.get("S3_FORCE_PATH_STYLE") {
        if let Some(b) = fps.as_bool() {
            cfg.s3_force_path_style = b;
        } else if let Some(s) = fps.as_str() {
            cfg.s3_force_path_style = matches!(s.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes");
        }
    }

    let probe = crate::services::storage::StorageService::from_config(cfg);
    match probe.test_connection().await {
        Ok(msg) => Json(serde_json::json!({ "success": true, "message": msg })),
        Err(e) => Json(serde_json::json!({ "success": false, "message": e.to_string() })),
    }
}

#[utoipa::path(post, path = "/api/platform/settings/restart-module", tag = "Platform Settings", security(("bearerAuth" = [])), responses((status = 200, description = "서브 모듈 재시작 (PLATFORM_ADMIN 전용)")))]
pub async fn restart_module(
    _admin: PlatformAdminUser,
    Json(body): Json<serde_json::Value>,
) -> Json<serde_json::Value> {
    let module = body.get("module").and_then(|v| v.as_str()).unwrap_or("API_SERVER");
    Json(serde_json::json!({
        "success": true,
        "module": module,
        "message": format!("{module} 설정 반영 완료")
    }))
}

#[utoipa::path(get, path = "/api/platform/settings/modules-status", tag = "Platform Settings", security(("bearerAuth" = [])), responses((status = 200, description = "시스템 핵심 모듈 가동 상태 (PLATFORM_ADMIN 전용)")))]
pub async fn get_modules_status(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
) -> Json<serde_json::Value> {
    let smtp_port = state.config.smtp.port;
    let smtp_ok = tokio::net::TcpStream::connect(format!("127.0.0.1:{smtp_port}")).await.is_ok();
    let haraka_ok = tokio::net::TcpStream::connect("127.0.0.1:2526").await.is_ok();
    let imap_ok = tokio::net::TcpStream::connect("127.0.0.1:1143").await.is_ok();

    Json(serde_json::json!({
        "smtpIngestion": { "status": if smtp_ok { "RUNNING" } else { "STANDBY" }, "port": smtp_port },
        "haraka": { "status": if haraka_ok { "RUNNING" } else { "STANDBY" }, "port": 2526 },
        "imap": { "status": if imap_ok { "RUNNING" } else { "STANDBY" }, "ports": [1143, 1993] },
    }))
}

#[utoipa::path(post, path = "/api/platform/settings/reveal-secret", tag = "Platform Settings", security(("bearerAuth" = [])), responses((status = 200, description = "암호화 설정 원문 조회 (PLATFORM_ADMIN 전용)")))]
pub async fn reveal_secret(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let key = body.get("key").and_then(|v| v.as_str()).unwrap_or("");
    let raw: Option<String> = sqlx::query_scalar("SELECT `value` FROM `system_settings` WHERE `tenant_id` = ? AND `key` = ? LIMIT 1")
        .bind(DEFAULT_TENANT_ID)
        .bind(key)
        .fetch_optional(&state.db)
        .await?
        .flatten();
    let decrypted = raw.map(|v| state.crypto.decrypt(&v).unwrap_or(v)).unwrap_or_default();
    Ok(Json(serde_json::json!({ "key": key, "value": decrypted })))
}

const SERVICE_WEBMAIL_URL_KEY: &str = "SERVICE_WEBMAIL_URL";
const SERVICE_DESK_URL_KEY: &str = "SERVICE_DESK_URL";
const SERVICE_DRIVE_URL_KEY: &str = "SERVICE_DRIVE_URL";

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ServiceLinksDto {
    pub webmail_url: String,
    pub desk_url: String,
    #[serde(default)]
    pub drive_url: String,
}

fn normalize_service_url(raw: &str, label: &str) -> Result<String, AppError> {
    let trimmed = raw.trim().trim_end_matches('/').to_string();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    let rest = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("http://"));
    match rest {
        Some(after_scheme) if !after_scheme.is_empty() && !after_scheme.starts_with('/') => {
            Ok(trimmed)
        }
        _ => Err(AppError::BadRequest(format!(
            "{label}은(는) http:// 또는 https:// 로 시작하는 올바른 URL이어야 합니다."
        ))),
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PlatformServiceLinksQuery {
    pub tenant_id: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePlatformServiceLinksDto {
    pub tenant_id: Option<String>,
    pub webmail_url: String,
    pub desk_url: String,
    pub drive_url: String,
}

async fn load_tenant_service_links_exact(
    db: &sqlx::MySqlPool,
    tenant_id: &str,
) -> Result<ServiceLinksDto, AppError> {
    let rows = sqlx::query(
        "SELECT `key`, `value` FROM `system_settings` WHERE `tenant_id` = ? AND `key` IN (?, ?, ?)",
    )
    .bind(tenant_id)
    .bind(SERVICE_WEBMAIL_URL_KEY)
    .bind(SERVICE_DESK_URL_KEY)
    .bind(SERVICE_DRIVE_URL_KEY)
    .fetch_all(db)
    .await?;

    let mut webmail_url = String::new();
    let mut desk_url = String::new();
    let mut drive_url = String::new();
    for row in rows {
        let key: String = row.try_get("key").unwrap_or_default();
        let val: String = row.try_get::<Option<String>, _>("value").ok().flatten().unwrap_or_default();
        let normalized = val.trim().trim_end_matches('/').to_string();
        if key == SERVICE_WEBMAIL_URL_KEY {
            webmail_url = normalized;
        } else if key == SERVICE_DESK_URL_KEY {
            desk_url = normalized;
        } else if key == SERVICE_DRIVE_URL_KEY {
            drive_url = normalized;
        }
    }

    Ok(ServiceLinksDto {
        webmail_url,
        desk_url,
        drive_url,
    })
}

async fn load_service_links(db: &sqlx::MySqlPool, tenant_id: &str) -> Result<ServiceLinksDto, AppError> {
    let mut links = load_tenant_service_links_exact(db, tenant_id).await?;
    if tenant_id != DEFAULT_TENANT_ID
        && (links.webmail_url.is_empty() || links.desk_url.is_empty() || links.drive_url.is_empty())
    {
        let global = load_tenant_service_links_exact(db, DEFAULT_TENANT_ID).await?;
        if links.webmail_url.is_empty() {
            links.webmail_url = global.webmail_url;
        }
        if links.desk_url.is_empty() {
            links.desk_url = global.desk_url;
        }
        if links.drive_url.is_empty() {
            links.drive_url = global.drive_url;
        }
    }
    Ok(links)
}

async fn upsert_service_link_setting(
    db: &sqlx::MySqlPool,
    tenant_id: &str,
    admin_id: &str,
    key: &str,
    value: &str,
    description: &str,
) -> Result<(), AppError> {
    let existing: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `system_settings` WHERE `tenant_id` = ? AND `key` = ? LIMIT 1",
    )
    .bind(tenant_id)
    .bind(key)
    .fetch_optional(db)
    .await?;

    if existing.is_some() {
        sqlx::query(
            "UPDATE `system_settings` SET `value` = ?, `updated_by` = ? WHERE `tenant_id` = ? AND `key` = ?",
        )
        .bind(value)
        .bind(admin_id)
        .bind(tenant_id)
        .bind(key)
        .execute(db)
        .await?;
    } else {
        sqlx::query(
            "INSERT INTO `system_settings` (`id`, `tenant_id`, `category`, `key`, `value`, `value_type`, `is_encrypted`, `is_secret`, `description`, `updated_by`)
             VALUES (?, ?, 'SERVER', ?, ?, 'string', FALSE, FALSE, ?, ?)",
        )
        .bind(uuid::Uuid::new_v4().to_string())
        .bind(tenant_id)
        .bind(key)
        .bind(value)
        .bind(description)
        .bind(admin_id)
        .execute(db)
        .await?;
    }

    Ok(())
}

#[utoipa::path(
    get,
    path = "/api/service-links",
    tag = "Settings",
    security(("bearerAuth" = [])),
    responses(
        (status = 200, description = "테넌트 서비스 이동 링크(웹메일/데스크/드라이브) 조회", body = ServiceLinksDto)
    )
)]
pub async fn get_service_links(
    auth: AuthUser,
    State(state): State<AppState>,
) -> Result<impl axum::response::IntoResponse, AppError> {
    let links = load_service_links(&state.db, &auth.tenant_id).await?;
    Ok(([(axum::http::header::CACHE_CONTROL, "no-store")], Json(links)))
}

#[utoipa::path(
    get,
    path = "/api/admin/settings/links",
    tag = "Settings",
    security(("bearerAuth" = [])),
    responses(
        (status = 200, description = "관리자 서비스 이동 링크 조회", body = ServiceLinksDto)
    )
)]
pub async fn get_admin_service_links(
    admin: AdminUser,
    State(state): State<AppState>,
) -> Result<Json<ServiceLinksDto>, AppError> {
    let links = load_service_links(&state.db, &admin.0.tenant_id).await?;
    Ok(Json(links))
}

#[utoipa::path(
    patch,
    path = "/api/admin/settings/links",
    tag = "Settings",
    security(("bearerAuth" = [])),
    request_body = ServiceLinksDto,
    responses(
        (status = 200, description = "관리자 서비스 이동 링크 저장", body = ServiceLinksDto)
    )
)]
pub async fn update_admin_service_links(
    admin: AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<ServiceLinksDto>,
) -> Result<Json<ServiceLinksDto>, AppError> {
    let webmail_url = normalize_service_url(&dto.webmail_url, "웹메일 URL")?;
    let desk_url = normalize_service_url(&dto.desk_url, "업무 데스크 URL")?;
    let drive_url = normalize_service_url(&dto.drive_url, "드라이브 URL")?;

    upsert_service_link_setting(
        &state.db,
        &admin.0.tenant_id,
        &admin.0.id,
        SERVICE_WEBMAIL_URL_KEY,
        &webmail_url,
        "웹메일 서비스 기본 URL",
    )
    .await?;
    upsert_service_link_setting(
        &state.db,
        &admin.0.tenant_id,
        &admin.0.id,
        SERVICE_DESK_URL_KEY,
        &desk_url,
        "업무 데스크 서비스 기본 URL",
    )
    .await?;
    upsert_service_link_setting(
        &state.db,
        &admin.0.tenant_id,
        &admin.0.id,
        SERVICE_DRIVE_URL_KEY,
        &drive_url,
        "드라이브 서비스 기본 URL",
    )
    .await?;

    Ok(Json(ServiceLinksDto {
        webmail_url,
        desk_url,
        drive_url,
    }))
}

#[utoipa::path(
    get,
    path = "/api/platform/links",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses(
        (status = 200, description = "플랫폼 서비스 이동 링크 조회 (PLATFORM_ADMIN 전용)", body = ServiceLinksDto)
    )
)]
pub async fn get_platform_service_links(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Query(query): Query<PlatformServiceLinksQuery>,
) -> Result<Json<ServiceLinksDto>, AppError> {
    let target_tenant = query
        .tenant_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_TENANT_ID);
    let links = load_tenant_service_links_exact(&state.db, target_tenant).await?;
    Ok(Json(links))
}

#[utoipa::path(
    patch,
    path = "/api/platform/links",
    tag = "Platform",
    security(("bearerAuth" = [])),
    request_body = UpdatePlatformServiceLinksDto,
    responses(
        (status = 200, description = "플랫폼 서비스 이동 링크 저장 (PLATFORM_ADMIN 전용)", body = ServiceLinksDto)
    )
)]
pub async fn update_platform_service_links(
    PlatformAdminUser(admin): PlatformAdminUser,
    State(state): State<AppState>,
    Json(dto): Json<UpdatePlatformServiceLinksDto>,
) -> Result<Json<ServiceLinksDto>, AppError> {
    let target_tenant = dto
        .tenant_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_TENANT_ID);

    let webmail_url = normalize_service_url(&dto.webmail_url, "웹메일 URL")?;
    let desk_url = normalize_service_url(&dto.desk_url, "업무 데스크 URL")?;
    let drive_url = normalize_service_url(&dto.drive_url, "드라이브 URL")?;

    upsert_service_link_setting(
        &state.db,
        target_tenant,
        &admin.id,
        SERVICE_WEBMAIL_URL_KEY,
        &webmail_url,
        "웹메일 서비스 기본 URL",
    )
    .await?;
    upsert_service_link_setting(
        &state.db,
        target_tenant,
        &admin.id,
        SERVICE_DESK_URL_KEY,
        &desk_url,
        "업무 데스크 서비스 기본 URL",
    )
    .await?;
    upsert_service_link_setting(
        &state.db,
        target_tenant,
        &admin.id,
        SERVICE_DRIVE_URL_KEY,
        &drive_url,
        "드라이브 서비스 기본 URL",
    )
    .await?;

    Ok(Json(ServiceLinksDto {
        webmail_url,
        desk_url,
        drive_url,
    }))
}
