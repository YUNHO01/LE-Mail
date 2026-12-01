use std::env;
use std::path::Path;

#[derive(Debug, Clone)]
pub struct DatabaseConfig {
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: String,
    pub database: String,
    pub pool_size: u32,
}

impl DatabaseConfig {
    pub fn connection_url(&self) -> String {
        if self.password.is_empty() {
            format!(
                "mysql://{}@{}:{}/{}",
                self.username, self.host, self.port, self.database
            )
        } else {
            format!(
                "mysql://{}:{}@{}:{}/{}",
                self.username, self.password, self.host, self.port, self.database
            )
        }
    }
}

#[derive(Debug, Clone)]
pub struct RedisConfig {
    pub host: String,
    pub port: u16,
    pub password: Option<String>,
}

impl RedisConfig {
    pub fn connection_url(&self) -> String {
        match &self.password {
            Some(pw) if !pw.is_empty() => format!("redis://:{}@{}:{}", pw, self.host, self.port),
            _ => format!("redis://{}:{}", self.host, self.port),
        }
    }
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct SmtpConfig {
    pub port: u16,
    pub spool_dir: String,
    pub archive_dir: String,
    pub spool_cleanup: bool,
    pub use_proxy: bool,
    pub max_clients: usize,
    pub cache_ttl_seconds: u64,
    pub rbl_enabled: bool,
    pub rbl_servers: String,
}

#[derive(Debug, Clone)]
pub struct AuthConfig {
    pub jwt_secret: String,
    pub jwt_expires_in: String,
}

#[derive(Debug, Clone)]
pub struct DefaultAdminConfig {
    pub email: String,
    pub password: String,
    pub name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DeploymentMode {
    Onprem,
    Saas,
}

impl DeploymentMode {
    pub fn from_env_str(val: &str) -> Self {
        match val.trim().to_ascii_lowercase().as_str() {
            "saas" => Self::Saas,
            _ => Self::Onprem,
        }
    }

    #[allow(dead_code)]
    pub fn as_db_str(&self) -> &'static str {
        match self {
            Self::Onprem => "ONPREM",
            Self::Saas => "SAAS",
        }
    }
}

#[derive(Debug, Clone)]
#[allow(dead_code)]
pub struct AppConfig {
    pub port: u16,
    pub worker_concurrency: usize,
    pub deployment_mode: DeploymentMode,
    pub saas_base_mail_domain: String,
    pub smtp: SmtpConfig,
    pub database: DatabaseConfig,
    pub redis: RedisConfig,
    pub auth: AuthConfig,
    pub default_admin: DefaultAdminConfig,
    pub default_platform_admin: DefaultAdminConfig,
}

/// Load `.env` from current or parent directories (matching apps/api ConfigModule behavior).
pub fn load_dotenv() {
    let candidates = [".env", "../.env", "../../.env", "apps/api/.env"];
    for candidate in candidates {
        let p = Path::new(candidate);
        if p.exists() {
            let _ = dotenvy::from_path(p);
            break;
        }
    }
}

fn env_or(key: &str, default: &str) -> String {
    env::var(key)
        .ok()
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| default.to_string())
}

fn env_parse<T: std::str::FromStr>(key: &str, default: T) -> T {
    env::var(key)
        .ok()
        .and_then(|v| v.parse::<T>().ok())
        .unwrap_or(default)
}

impl AppConfig {
    pub fn from_env() -> Self {
        Self {
            port: env_parse("PORT", 9200),
            worker_concurrency: env_parse("WORKER_CONCURRENCY", 5),
            deployment_mode: DeploymentMode::from_env_str(&env_or("DEPLOYMENT_MODE", "onprem")),
            saas_base_mail_domain: env_or("SAAS_BASE_MAIL_DOMAIN", "lemail.cloud"),
            smtp: SmtpConfig {
                port: env_parse("SMTP_PORT", 2525),
                spool_dir: env::var("MAIL_SPOOL_DIR")
                    .or_else(|_| env::var("SPOOL_DIR"))
                    .unwrap_or_else(|_| "./mail-spool".to_string()),
                archive_dir: env::var("MAIL_ARCHIVE_DIR")
                    .or_else(|_| env::var("ARCHIVE_DIR"))
                    .unwrap_or_else(|_| "./mail-archive".to_string()),
                spool_cleanup: env_or("MAIL_SPOOL_CLEANUP", "false") == "true",
                use_proxy: env_or("SMTP_USE_PROXY", "false") == "true",
                max_clients: env_parse("SMTP_MAX_CLIENTS", 100),
                cache_ttl_seconds: env_parse("MAILBOX_CACHE_TTL", 60),
                rbl_enabled: env_or("SMTP_RBL_ENABLED", "false") == "true",
                rbl_servers: env_or("SMTP_RBL_SERVERS", "zen.spamhaus.org,spamlist.or.kr"),
            },
            database: DatabaseConfig {
                host: env_or("DB_HOST", "127.0.0.1"),
                port: env_parse("DB_PORT", 3300),
                username: env_or("DB_USERNAME", "lemail"),
                password: env::var("DB_PASSWORD").unwrap_or_default(),
                database: env_or("DB_DATABASE", "lemaildb"),
                pool_size: env_parse("DB_POOL_SIZE", 20),
            },
            redis: RedisConfig {
                host: env_or("REDIS_HOST", "127.0.0.1"),
                port: env_parse("REDIS_PORT", 6379),
                password: env::var("REDIS_PASSWORD").ok().filter(|v| !v.is_empty()),
            },
            auth: AuthConfig {
                jwt_secret: env_or("JWT_SECRET", "lemail_super_secret_jwt_key_2026!"),
                jwt_expires_in: env_or("JWT_EXPIRES_IN", "1d"),
            },
            default_admin: DefaultAdminConfig {
                email: env_or("DEFAULT_ADMIN_EMAIL", "admin@lineedge.com"),
                password: env_or("DEFAULT_ADMIN_PASSWORD", "admin1234!"),
                name: env_or("DEFAULT_ADMIN_NAME", "시스템관리자"),
            },
            default_platform_admin: DefaultAdminConfig {
                email: env_or("DEFAULT_PLATFORM_ADMIN_EMAIL", "platform@lemail.cloud"),
                password: env_or("DEFAULT_PLATFORM_ADMIN_PASSWORD", "platform1234!"),
                name: env_or("DEFAULT_PLATFORM_ADMIN_NAME", "플랫폼운영자"),
            },
        }
    }
}
