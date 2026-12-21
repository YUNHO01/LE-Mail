use crate::db::DEFAULT_TENANT_ID;
use crate::state::AppState;
use lettre::transport::smtp::authentication::Credentials;
use lettre::transport::smtp::client::{Tls, TlsParameters};
use lettre::SmtpTransport;
use sqlx::Row;
use std::collections::HashMap;
use std::time::Duration;

#[derive(Debug, Clone)]
pub struct SmtpRelayConfig {
    pub host: String,
    pub port: u16,
    pub secure: bool,
    pub reject_unauthorized: bool,
    pub username: Option<String>,
    pub password: Option<String>,
    pub timeout_secs: u64,
}

fn parse_bool_setting(raw: Option<&String>, default: bool) -> bool {
    match raw.map(|s| s.trim().to_ascii_lowercase()) {
        Some(v) if matches!(v.as_str(), "1" | "true" | "yes" | "on") => true,
        Some(v) if matches!(v.as_str(), "0" | "false" | "no" | "off") => false,
        _ => default,
    }
}

pub fn build_smtp_transport(cfg: &SmtpRelayConfig) -> Result<SmtpTransport, String> {
    let host = cfg.host.trim();
    if host.is_empty() {
        return Err("SMTP 릴레이 호스트가 비어 있습니다.".to_string());
    }

    let mut tls_builder = TlsParameters::builder(host.to_string());
    if !cfg.reject_unauthorized {
        tls_builder = tls_builder.dangerous_accept_invalid_certs(true);
    }
    let tls_params = tls_builder
        .build()
        .map_err(|e| format!("TLS 파라미터 구성 실패: {e}"))?;

    let tls = if cfg.secure {
        Tls::Wrapper(tls_params)
    } else if cfg.port == 587 {
        Tls::Required(tls_params)
    } else {
        Tls::Opportunistic(tls_params)
    };

    let mut builder = SmtpTransport::builder_dangerous(host)
        .port(cfg.port)
        .tls(tls);

    if let (Some(user), Some(pass)) = (
        cfg.username
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty()),
        cfg.password.as_deref().filter(|s| !s.is_empty()),
    ) {
        builder = builder.credentials(Credentials::new(user.to_string(), pass.to_string()));
    }

    Ok(builder
        .timeout(Some(Duration::from_secs(cfg.timeout_secs.max(1))))
        .build())
}

async fn load_relay_settings(state: &AppState) -> HashMap<String, String> {
    let rows = sqlx::query(
        "SELECT `key`, `value` FROM `system_settings`
         WHERE `key` IN (
             'SMTP_RELAY_ENABLED', 'SMTP_RELAY_HOST', 'SMTP_RELAY_PORT',
             'SMTP_RELAY_SECURE', 'SMTP_RELAY_REJECT_UNAUTHORIZED',
             'SMTP_RELAY_USER', 'SMTP_RELAY_PASS',
             'HARAKA_ENABLED', 'HARAKA_HOST', 'HARAKA_PORT'
         )
         ORDER BY CASE WHEN `tenant_id` = ? THEN 0 ELSE 1 END",
    )
    .bind(DEFAULT_TENANT_ID)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut map = HashMap::new();
    for row in rows {
        let key: String = row.try_get("key").unwrap_or_default();
        let val: String = row.try_get("value").unwrap_or_default();
        if !key.is_empty() {
            map.entry(key).or_insert(val);
        }
    }
    map
}

/// Resolves the outbound SMTP transport from `system_settings`.
/// Returns `Ok(None)` when both external SMTP relay and local Haraka MTA are disabled.
pub async fn resolve_outbound_transport(state: &AppState) -> Result<Option<SmtpTransport>, String> {
    let settings = load_relay_settings(state).await;

    let relay_enabled = parse_bool_setting(settings.get("SMTP_RELAY_ENABLED"), false);
    let relay_host = settings
        .get("SMTP_RELAY_HOST")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    if relay_enabled {
        if let Some(host) = relay_host {
            let port = settings
                .get("SMTP_RELAY_PORT")
                .and_then(|s| s.trim().parse::<u16>().ok())
                .unwrap_or(587);
            let secure = parse_bool_setting(settings.get("SMTP_RELAY_SECURE"), port == 465);
            let reject_unauthorized =
                parse_bool_setting(settings.get("SMTP_RELAY_REJECT_UNAUTHORIZED"), true);
            let username = settings.get("SMTP_RELAY_USER").cloned();
            let password = settings
                .get("SMTP_RELAY_PASS")
                .map(|v| state.crypto.decrypt(v).unwrap_or_else(|_| v.clone()));

            let transport = build_smtp_transport(&SmtpRelayConfig {
                host,
                port,
                secure,
                reject_unauthorized,
                username,
                password,
                timeout_secs: 15,
            })?;
            return Ok(Some(transport));
        }
        return Err("SMTP_RELAY_ENABLED가 활성화되어 있으나 SMTP_RELAY_HOST가 비어 있습니다.".to_string());
    }

    let haraka_enabled = parse_bool_setting(settings.get("HARAKA_ENABLED"), true);
    if haraka_enabled {
        let host = settings
            .get("HARAKA_HOST")
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "127.0.0.1".to_string());
        let port = settings
            .get("HARAKA_PORT")
            .and_then(|s| s.trim().parse::<u16>().ok())
            .unwrap_or(2526);

        let transport = build_smtp_transport(&SmtpRelayConfig {
            host,
            port,
            secure: false,
            reject_unauthorized: false,
            username: None,
            password: None,
            timeout_secs: 15,
        })?;
        return Ok(Some(transport));
    }

    Ok(None)
}
