use crate::error::AppError;
use base64::Engine;
use chrono::{DateTime, NaiveDateTime, Utc};
use rsa::pkcs1v15::{Signature, VerifyingKey};
use rsa::pkcs8::DecodePublicKey;
use rsa::signature::Verifier;
use rsa::RsaPublicKey;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use sqlx::{MySqlPool, Row};
use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::PathBuf;
use utoipa::ToSchema;

pub const DEFAULT_LICENSE_PUBLIC_KEY: &str = "-----BEGIN PUBLIC KEY-----
MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAy8lnI4j0NPdlsQB/BPfC
I5Z4cISGqF5b8tFK+N7Dkmkj7HfmpzqWUkLqVmrL++xh2csZxUFfq50myABfLad3
+2e1LQzkm5cDavBIO8Fk+oEyVvpUh8yOlJF8d4YsYfK+FoevwdhclPAdgc4OY+Ls
ROwybuwotZcpGDGLQhUEBgqgFiqiRRvYLygNlwZeBr8FcA+uW4Cgectta4bkCwOF
hgohtIpj92dzw/RFN9mtvO8gatR4i9GGYwP9jVSFok3h19qKgo7BjXwgcwVExhha
jQl2MWhKhoiddcS1vNaFb6rOYIi0jQ/X1XA6WUV1hBe2tIPqejL+tfPyYdyWz/8p
4wIDAQAB
-----END PUBLIC KEY-----";

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SystemLicenseInfo {
    pub is_valid: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub license_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub product: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub organization_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_users: Option<i32>,
    pub current_users: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_unlimited: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_expired: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub days_remaining: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub issued_at: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub registered_at: Option<String>,
    pub file_integrity_matched: bool,
    pub message: String,
}

impl SystemLicenseInfo {
    fn invalid(current_users: i64, message: impl Into<String>) -> Self {
        Self {
            is_valid: false,
            license_id: None,
            product: None,
            organization_name: None,
            max_users: None,
            current_users,
            expires_at: None,
            is_unlimited: None,
            is_expired: None,
            days_remaining: None,
            issued_at: None,
            registered_at: None,
            file_integrity_matched: false,
            message: message.into(),
        }
    }
}

pub fn format_brand_name(status: &SystemLicenseInfo) -> String {
    if status.is_valid {
        if let Some(org) = &status.organization_name {
            let trimmed = org.trim();
            if !trimmed.is_empty() {
                return format!("{} Mail", trimmed);
            }
        }
    }
    "LEMail".to_string()
}

pub fn resolve_license_file_path() -> PathBuf {
    if let Ok(env_path) = env::var("LICENSE_FILE_PATH") {
        if !env_path.trim().is_empty() {
            return PathBuf::from(env_path);
        }
    }
    let cwd = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let candidates = [
        cwd.join("license/lemail-license.lic"),
        cwd.join("apps/api/license/lemail-license.lic"),
        cwd.join("../api/license/lemail-license.lic"),
    ];
    for p in &candidates {
        if p.exists() {
            return p.clone();
        }
    }
    candidates[0].clone()
}

pub fn resolve_public_key_pem() -> String {
    if let Ok(env_key) = env::var("LICENSE_PUBLIC_KEY") {
        if !env_key.trim().is_empty() {
            return env_key.replace("\\n", "\n");
        }
    }
    let cwd = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    let candidates = [
        cwd.join("keys/license-public.pem"),
        cwd.join("apps/api/src/modules/license/keys/license-public.pem"),
        cwd.join("apps/api/dist/modules/license/keys/license-public.pem"),
        cwd.join("../api/src/modules/license/keys/license-public.pem"),
    ];
    for p in candidates {
        if p.is_file() {
            if let Ok(content) = fs::read_to_string(&p) {
                return content;
            }
        }
    }
    DEFAULT_LICENSE_PUBLIC_KEY.to_string()
}

fn calculate_hash(content: &str) -> String {
    let mut hasher = Sha256::new();
    hasher.update(content.trim().as_bytes());
    hex::encode(hasher.finalize())
}

fn canonical_json_string(payload: &Value) -> Result<String, String> {
    let obj = payload
        .as_object()
        .ok_or_else(|| "License payload is not a JSON object".to_string())?;
    let mut sorted = BTreeMap::new();
    for (k, v) in obj {
        sorted.insert(k.clone(), v.clone());
    }
    serde_json::to_string(&sorted).map_err(|e| format!("Canonical JSON error: {e}"))
}

fn verify_signature(public_key_pem: &str, data: &str, signature_b64: &str) -> bool {
    let Ok(pub_key) = RsaPublicKey::from_public_key_pem(public_key_pem.trim()) else {
        return false;
    };
    let Ok(sig_bytes) = base64::engine::general_purpose::STANDARD.decode(signature_b64.trim())
    else {
        return false;
    };
    let Ok(signature) = Signature::try_from(sig_bytes.as_slice()) else {
        return false;
    };
    let verifying_key = VerifyingKey::<Sha256>::new(pub_key);
    verifying_key.verify(data.as_bytes(), &signature).is_ok()
}

fn parse_mysql_datetime_opt(val: Option<NaiveDateTime>) -> Option<DateTime<Utc>> {
    val.map(|ndt| DateTime::<Utc>::from_naive_utc_and_offset(ndt, Utc))
}

pub async fn get_license_status(pool: &MySqlPool) -> Result<SystemLicenseInfo, AppError> {
    let current_users: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `user` WHERE `is_active` = TRUE")
            .fetch_one(pool)
            .await?;

    let row = sqlx::query(
        "SELECT `license_id`, `product`, `organization_name`, `max_users`, `expires_at`, `is_unlimited`, `issued_at`, `file_hash`, `license_raw`, `signature`, `created_at`
         FROM `system_licenses` WHERE `is_active` = TRUE ORDER BY `created_at` DESC LIMIT 1",
    )
    .fetch_optional(pool)
    .await?;

    let Some(row) = row else {
        return Ok(SystemLicenseInfo::invalid(
            current_users,
            "등록된 시스템 라이선스가 없습니다. 정품 LEMail 라이선스를 등록해 주세요.",
        ));
    };

    let license_id: String = row.try_get("license_id").unwrap_or_default();
    let product: String = row.try_get("product").unwrap_or_default();
    let organization_name: String = row.try_get("organization_name").unwrap_or_default();
    let max_users: i32 = row.try_get("max_users").unwrap_or(0);
    let expires_at_raw: Option<NaiveDateTime> = row.try_get("expires_at").ok().flatten();
    let is_unlimited: bool = row.try_get("is_unlimited").unwrap_or(false);
    let issued_at_raw: Option<NaiveDateTime> = row.try_get("issued_at").ok().flatten();
    let created_at_raw: Option<NaiveDateTime> = row.try_get("created_at").ok().flatten();
    let db_file_hash: String = row.try_get("file_hash").unwrap_or_default();
    let license_raw: String = row.try_get("license_raw").unwrap_or_default();
    let db_signature: String = row.try_get("signature").unwrap_or_default();

    let license_path = resolve_license_file_path();
    if !license_path.exists() {
        let mut res = SystemLicenseInfo::invalid(
            current_users,
            "라이선스 파일과 DB 정보 불일치: 서버에 라이선스 파일이 존재하지 않습니다. 라이선스를 다시 등록해 주세요.",
        );
        res.license_id = Some(license_id);
        res.organization_name = Some(organization_name);
        return Ok(res);
    }

    let file_content = match fs::read_to_string(&license_path) {
        Ok(c) => c,
        Err(e) => {
            return Ok(SystemLicenseInfo::invalid(
                current_users,
                format!("라이선스 파일을 읽을 수 없습니다: {e}"),
            ));
        }
    };

    let disk_hash = calculate_hash(&file_content);
    if disk_hash != db_file_hash {
        let mut res = SystemLicenseInfo::invalid(
            current_users,
            "라이선스 무결성 위반: 디스크의 라이선스 파일과 데이터베이스 저장 해시가 일치하지 않습니다.",
        );
        res.license_id = Some(license_id);
        res.organization_name = Some(organization_name);
        return Ok(res);
    }

    let parsed: Value = match serde_json::from_str(&file_content) {
        Ok(v) => v,
        Err(_) => {
            return Ok(SystemLicenseInfo::invalid(
                current_users,
                "디스크의 라이선스 파일 포맷이 올바르지 않습니다.",
            ));
        }
    };

    let payload = match parsed.get("payload") {
        Some(p) => p,
        None => {
            return Ok(SystemLicenseInfo::invalid(
                current_users,
                "라이선스 파일 구조가 유효하지 않습니다.",
            ));
        }
    };
    let signature = match parsed.get("signature").and_then(|v| v.as_str()) {
        Some(s) => s,
        None => {
            return Ok(SystemLicenseInfo::invalid(
                current_users,
                "라이선스 서명이 누락되었습니다.",
            ));
        }
    };

    let f_product = payload.get("product").and_then(|v| v.as_str()).unwrap_or("");
    if f_product != "LEMail" {
        return Ok(SystemLicenseInfo::invalid(
            current_users,
            format!("타 제품({f_product})의 라이선스는 LEMail에서 사용할 수 없습니다."),
        ));
    }

    let f_id = payload.get("licenseId").and_then(|v| v.as_str()).unwrap_or("");
    let f_org = payload
        .get("organizationName")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let f_max = payload.get("maxUsers").and_then(|v| v.as_i64()).unwrap_or(-1) as i32;

    if f_id != license_id
        || f_org != organization_name
        || f_max != max_users
        || f_product != product
        || signature != db_signature
    {
        return Ok(SystemLicenseInfo::invalid(
            current_users,
            "라이선스 파일과 데이터베이스 정보가 일치하지 않습니다.",
        ));
    }

    // Verify DB raw payload matches DB columns
    if let Ok(db_raw_val) = serde_json::from_str::<Value>(&license_raw) {
        let r_id = db_raw_val.get("licenseId").and_then(|v| v.as_str()).unwrap_or("");
        let r_org = db_raw_val
            .get("organizationName")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let r_max = db_raw_val.get("maxUsers").and_then(|v| v.as_i64()).unwrap_or(-1) as i32;
        let r_prod = db_raw_val.get("product").and_then(|v| v.as_str()).unwrap_or("");
        if r_id != license_id || r_org != organization_name || r_max != max_users || r_prod != "LEMail" {
            return Ok(SystemLicenseInfo::invalid(
                current_users,
                "데이터베이스 컬럼 정보가 원본 서명 데이터와 일치하지 않습니다 (DB 변조 감지).",
            ));
        }
    } else {
        return Ok(SystemLicenseInfo::invalid(
            current_users,
            "데이터베이스에 저장된 원본 라이선스 데이터가 손상되었습니다.",
        ));
    }

    let pub_key = resolve_public_key_pem();
    let canonical = canonical_json_string(payload).map_err(AppError::Internal)?;
    if !verify_signature(&pub_key, &canonical, signature) {
        return Ok(SystemLicenseInfo::invalid(
            current_users,
            "라이선스 전자서명 검증에 실패했습니다. 키가 일치하지 않거나 파일이 변조되었습니다.",
        ));
    }

    let expires_dt = parse_mysql_datetime_opt(expires_at_raw);
    let issued_dt = parse_mysql_datetime_opt(issued_at_raw);
    let created_dt = parse_mysql_datetime_opt(created_at_raw);

    let mut is_expired = false;
    let mut days_remaining: Option<i64> = None;

    if !is_unlimited {
        if let Some(exp) = expires_dt {
            let diff_secs = (exp - Utc::now()).num_seconds();
            let days = (diff_secs as f64 / 86400.0).ceil() as i64;
            days_remaining = Some(days);
            if diff_secs <= 0 {
                is_expired = true;
            }
        }
    }

    let expires_str = expires_dt.map(|d| d.to_rfc3339());
    let issued_str = issued_dt.map(|d| d.to_rfc3339());
    let registered_str = created_dt.map(|d| d.to_rfc3339());

    if is_expired {
        return Ok(SystemLicenseInfo {
            is_valid: false,
            license_id: Some(license_id),
            product: Some(product),
            organization_name: Some(organization_name),
            max_users: Some(max_users),
            current_users,
            expires_at: expires_str,
            is_unlimited: Some(false),
            is_expired: Some(true),
            days_remaining: Some(0),
            issued_at: issued_str,
            registered_at: registered_str,
            file_integrity_matched: true,
            message: "라이선스 사용 기한이 만료되었습니다. 라이선스 갱신이 필요합니다.".to_string(),
        });
    }

    if current_users > max_users as i64 {
        return Ok(SystemLicenseInfo {
            is_valid: false,
            license_id: Some(license_id),
            product: Some(product),
            organization_name: Some(organization_name.clone()),
            max_users: Some(max_users),
            current_users,
            expires_at: expires_str,
            is_unlimited: Some(is_unlimited),
            is_expired: Some(false),
            days_remaining,
            issued_at: issued_str,
            registered_at: registered_str,
            file_integrity_matched: true,
            message: format!(
                "라이선스 허용 사용자 수({max_users}명)를 초과했습니다. (현재 활성 사용자: {current_users}명)"
            ),
        });
    }

    Ok(SystemLicenseInfo {
        is_valid: true,
        license_id: Some(license_id),
        product: Some(product),
        organization_name: Some(organization_name),
        max_users: Some(max_users),
        current_users,
        expires_at: expires_str,
        is_unlimited: Some(is_unlimited),
        is_expired: Some(false),
        days_remaining,
        issued_at: issued_str,
        registered_at: registered_str,
        file_integrity_matched: true,
        message: "정상 인증된 정품 LEMail 라이선스입니다.".to_string(),
    })
}

pub async fn register_license(
    pool: &MySqlPool,
    license_content: &str,
    write_to_disk: bool,
) -> Result<SystemLicenseInfo, AppError> {
    let trimmed = license_content.trim();
    if trimmed.is_empty() {
        return Err(AppError::BadRequest("라이선스 내용이 비어있습니다.".to_string()));
    }

    let parsed: Value = serde_json::from_str(trimmed)
        .map_err(|_| AppError::BadRequest("올바른 JSON 포맷의 라이선스 파일이 아닙니다.".to_string()))?;

    let payload = parsed
        .get("payload")
        .ok_or_else(|| AppError::BadRequest("라이선스 파일 구조가 유효하지 않습니다 (payload 누락).".to_string()))?;
    let signature = parsed
        .get("signature")
        .and_then(|v| v.as_str())
        .ok_or_else(|| AppError::BadRequest("라이선스 파일 구조가 유효하지 않습니다 (signature 누락).".to_string()))?;

    let product = payload.get("product").and_then(|v| v.as_str()).unwrap_or("");
    if product != "LEMail" {
        return Err(AppError::BadRequest(format!(
            "타 제품({product})의 라이선스는 등록할 수 없습니다."
        )));
    }

    let pub_key = resolve_public_key_pem();
    let canonical = canonical_json_string(payload).map_err(AppError::BadRequest)?;
    if !verify_signature(&pub_key, &canonical, signature) {
        return Err(AppError::BadRequest(
            "라이선스 전자서명 검증에 실패했습니다.".to_string(),
        ));
    }

    let license_id = payload
        .get("licenseId")
        .and_then(|v| v.as_str())
        .ok_or_else(|| AppError::BadRequest("licenseId가 누락되었습니다.".to_string()))?;
    let org_name = payload
        .get("organizationName")
        .and_then(|v| v.as_str())
        .ok_or_else(|| AppError::BadRequest("organizationName이 누락되었습니다.".to_string()))?;
    let max_users = payload
        .get("maxUsers")
        .and_then(|v| v.as_i64())
        .unwrap_or(200) as i32;
    let is_unlimited = payload
        .get("isUnlimited")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let parse_iso = |key: &str| -> Option<NaiveDateTime> {
        payload
            .get(key)
            .and_then(|v| v.as_str())
            .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
            .map(|dt| dt.naive_utc())
    };

    let register_expires_at = parse_iso("registerExpiresAt");
    let expires_at = parse_iso("expiresAt");
    let issued_at = parse_iso("issuedAt").unwrap_or_else(|| Utc::now().naive_utc());

    if let Some(reg_exp) = register_expires_at {
        if reg_exp < Utc::now().naive_utc() {
            return Err(AppError::BadRequest(
                "라이선스 등록 가능 기한이 만료되었습니다.".to_string(),
            ));
        }
    }

    if write_to_disk {
        let dest = resolve_license_file_path();
        if let Some(parent) = dest.parent() {
            let _ = fs::create_dir_all(parent);
        }
        fs::write(&dest, trimmed)
            .map_err(|e| AppError::Internal(format!("라이선스 파일 저장 실패: {e}")))?;
    }

    let file_hash = calculate_hash(trimmed);
    let license_raw = serde_json::to_string(payload).unwrap_or_else(|_| "{}".to_string());

    sqlx::query("UPDATE `system_licenses` SET `is_active` = FALSE WHERE `is_active` = TRUE")
        .execute(pool)
        .await?;

    let existing_id: Option<String> =
        sqlx::query_scalar("SELECT `id` FROM `system_licenses` WHERE `license_id` = ? LIMIT 1")
            .bind(license_id)
            .fetch_optional(pool)
            .await?;

    if let Some(id) = existing_id {
        sqlx::query(
            "UPDATE `system_licenses` SET `product` = ?, `organization_name` = ?, `max_users` = ?, `register_expires_at` = ?, `expires_at` = ?, `is_unlimited` = ?, `issued_at` = ?, `file_hash` = ?, `license_raw` = ?, `signature` = ?, `is_active` = TRUE WHERE `id` = ?",
        )
        .bind(product)
        .bind(org_name)
        .bind(max_users)
        .bind(register_expires_at)
        .bind(expires_at)
        .bind(is_unlimited)
        .bind(issued_at)
        .bind(&file_hash)
        .bind(&license_raw)
        .bind(signature)
        .bind(id)
        .execute(pool)
        .await?;
    } else {
        let new_id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO `system_licenses` (`id`, `license_id`, `product`, `organization_name`, `max_users`, `register_expires_at`, `expires_at`, `is_unlimited`, `issued_at`, `file_hash`, `license_raw`, `signature`, `is_active`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, TRUE)",
        )
        .bind(new_id)
        .bind(license_id)
        .bind(product)
        .bind(org_name)
        .bind(max_users)
        .bind(register_expires_at)
        .bind(expires_at)
        .bind(is_unlimited)
        .bind(issued_at)
        .bind(&file_hash)
        .bind(&license_raw)
        .bind(signature)
        .execute(pool)
        .await?;
    }

    get_license_status(pool).await
}
