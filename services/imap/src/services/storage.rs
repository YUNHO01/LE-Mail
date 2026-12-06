use crate::services::db::DbService;
use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use aws_credential_types::Credentials;
use aws_sdk_s3::config::{BehaviorVersion, Region};
use aws_sdk_s3::primitives::ByteStream;
use aws_sdk_s3::Client as S3Client;
use chrono::Utc;
use sha2::{Digest, Sha256};
use sqlx::Row;
use std::collections::HashMap;
use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tokio::sync::RwLock;

const DEFAULT_TENANT_ID: &str = "00000000-0000-0000-0000-000000000001";
const ENC_PREFIX: &str = "ENC:v1:";

fn resolve_encryption_key() -> [u8; 32] {
    if let Ok(env_key) = env::var("APP_ENCRYPTION_KEY") {
        if !env_key.is_empty() {
            if env_key.len() == 64 {
                if let Ok(bytes) = hex::decode(&env_key) {
                    if bytes.len() == 32 {
                        let mut key = [0u8; 32];
                        key.copy_from_slice(&bytes);
                        return key;
                    }
                }
            }
            let hash = Sha256::digest(env_key.as_bytes());
            let mut key = [0u8; 32];
            key.copy_from_slice(&hash);
            return key;
        }
    }

    for candidate in [
        ".encryption_key",
        "apps/api/.encryption_key",
        "../apps/api/.encryption_key",
        "../../apps/api/.encryption_key",
        "../.encryption_key",
        "../../.encryption_key",
    ] {
        let p = Path::new(candidate);
        if p.exists() {
            if let Ok(content) = fs::read_to_string(p) {
                let trimmed = content.trim();
                if trimmed.len() == 64 {
                    if let Ok(bytes) = hex::decode(trimmed) {
                        if bytes.len() == 32 {
                            let mut key = [0u8; 32];
                            key.copy_from_slice(&bytes);
                            return key;
                        }
                    }
                }
            }
        }
    }

    let secret = env::var("JWT_SECRET")
        .ok()
        .filter(|v| !v.is_empty())
        .unwrap_or_else(|| "lemail_default_secure_secret_key_2026!".to_string());
    let hash = Sha256::digest(format!("lemail:crypto:{secret}").as_bytes());
    let mut key = [0u8; 32];
    key.copy_from_slice(&hash);
    key
}

fn decrypt_setting(key_bytes: &[u8; 32], value: &str) -> String {
    if !value.starts_with(ENC_PREFIX) {
        return value.to_string();
    }
    let rest = &value[ENC_PREFIX.len()..];
    let parts: Vec<&str> = rest.split(':').collect();
    if parts.len() != 3 {
        return value.to_string();
    }
    let (Ok(iv), Ok(tag), Ok(cipher_body)) = (
        hex::decode(parts[0]),
        hex::decode(parts[1]),
        hex::decode(parts[2]),
    ) else {
        return value.to_string();
    };
    if iv.len() != 12 {
        return value.to_string();
    }
    let mut combined = Vec::with_capacity(cipher_body.len() + tag.len());
    combined.extend_from_slice(&cipher_body);
    combined.extend_from_slice(&tag);
    let key = Key::<Aes256Gcm>::from_slice(key_bytes);
    let cipher = Aes256Gcm::new(key);
    let nonce = Nonce::from_slice(&iv);
    cipher
        .decrypt(nonce, combined.as_ref())
        .ok()
        .and_then(|pt| String::from_utf8(pt).ok())
        .unwrap_or_else(|| value.to_string())
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StorageBackend {
    LocalFs,
    S3,
}

#[derive(Debug, Clone)]
pub struct ImapStorageConfig {
    pub backend: StorageBackend,
    pub base_path: PathBuf,
    pub s3_endpoint: Option<String>,
    pub s3_region: String,
    pub s3_bucket: Option<String>,
    pub s3_access_key_id: Option<String>,
    pub s3_secret_access_key: Option<String>,
    pub s3_force_path_style: bool,
}

#[derive(Clone)]
pub struct ImapStorageClient {
    config: ImapStorageConfig,
    s3_client: Option<S3Client>,
}

impl ImapStorageClient {
    pub fn from_env(default_archive_dir: &Path) -> Self {
        let backend_str = env::var("STORAGE_BACKEND")
            .unwrap_or_else(|_| "local".to_string())
            .trim()
            .to_ascii_lowercase();
        let backend = if backend_str == "s3" {
            StorageBackend::S3
        } else {
            StorageBackend::LocalFs
        };
        let base_path = env::var("STORAGE_BASE_PATH")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| default_archive_dir.to_path_buf());
        let s3_endpoint = env::var("S3_ENDPOINT")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());
        let s3_region = env::var("S3_REGION")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| "ap-northeast-2".to_string());
        let s3_bucket = env::var("S3_BUCKET")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());
        let s3_access_key_id = env::var("S3_ACCESS_KEY_ID")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());
        let s3_secret_access_key = env::var("S3_SECRET_ACCESS_KEY")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());
        let s3_force_path_style = env::var("S3_FORCE_PATH_STYLE")
            .ok()
            .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes"))
            .unwrap_or(false);

        let cfg = ImapStorageConfig {
            backend,
            base_path,
            s3_endpoint,
            s3_region,
            s3_bucket,
            s3_access_key_id,
            s3_secret_access_key,
            s3_force_path_style,
        };
        let s3_client = Self::build_s3_client(&cfg);
        Self {
            config: cfg,
            s3_client,
        }
    }

    fn build_s3_client(config: &ImapStorageConfig) -> Option<S3Client> {
        let _bucket = config.s3_bucket.as_deref().filter(|b| !b.is_empty())?;
        let mut builder = aws_sdk_s3::Config::builder()
            .behavior_version(BehaviorVersion::latest())
            .region(Region::new(config.s3_region.clone()))
            .force_path_style(config.s3_force_path_style);

        if let Some(ep) = config.s3_endpoint.as_deref().filter(|e| !e.is_empty()) {
            builder = builder.endpoint_url(ep);
        }
        if let (Some(ak), Some(sk)) = (
            config.s3_access_key_id.as_deref().filter(|s| !s.is_empty()),
            config.s3_secret_access_key.as_deref().filter(|s| !s.is_empty()),
        ) {
            builder = builder.credentials_provider(Credentials::new(
                ak,
                sk,
                None,
                None,
                "lemail-imap-storage",
            ));
        }

        Some(S3Client::from_conf(builder.build()))
    }

    pub async fn from_db_or_env(
        db: &DbService,
        enc_key: &[u8; 32],
        default_archive_dir: &Path,
    ) -> Self {
        let mut client = Self::from_env(default_archive_dir);
        let Ok(rows) = sqlx::query(
            "SELECT `key`, `value`, `is_encrypted` FROM `system_settings` WHERE `tenant_id` = ? AND `category` = 'STORAGE'",
        )
        .bind(DEFAULT_TENANT_ID)
        .fetch_all(db.pool())
        .await
        else {
            return client;
        };

        if rows.is_empty() {
            return client;
        }

        let mut map: HashMap<String, String> = HashMap::new();
        for row in rows {
            let key: String = row.try_get("key").unwrap_or_default();
            let raw_val: Option<String> = row.try_get("value").ok().flatten();
            let is_encrypted: bool = row.try_get("is_encrypted").unwrap_or(false);
            if let Some(v) = raw_val {
                let trimmed = v.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let plain = if is_encrypted {
                    decrypt_setting(enc_key, trimmed)
                } else {
                    trimmed.to_string()
                };
                map.insert(key, plain);
            }
        }

        if let Some(b) = map.get("STORAGE_BACKEND") {
            client.config.backend = if b.eq_ignore_ascii_case("s3") {
                StorageBackend::S3
            } else {
                StorageBackend::LocalFs
            };
        }
        if let Some(p) = map.get("STORAGE_BASE_PATH") {
            client.config.base_path = PathBuf::from(p);
        }
        if map.contains_key("S3_ENDPOINT") {
            client.config.s3_endpoint = map.get("S3_ENDPOINT").cloned().filter(|s| !s.is_empty());
        }
        if let Some(r) = map.get("S3_REGION") {
            client.config.s3_region = r.clone();
        }
        if map.contains_key("S3_BUCKET") {
            client.config.s3_bucket = map.get("S3_BUCKET").cloned().filter(|s| !s.is_empty());
        }
        if map.contains_key("S3_ACCESS_KEY_ID") {
            client.config.s3_access_key_id = map.get("S3_ACCESS_KEY_ID").cloned().filter(|s| !s.is_empty());
        }
        if map.contains_key("S3_SECRET_ACCESS_KEY") {
            client.config.s3_secret_access_key =
                map.get("S3_SECRET_ACCESS_KEY").cloned().filter(|s| !s.is_empty());
        }
        if let Some(fps) = map.get("S3_FORCE_PATH_STYLE") {
            client.config.s3_force_path_style =
                matches!(fps.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes");
        }

        client.s3_client = Self::build_s3_client(&client.config);
        client
    }

    pub fn tenant_eml_key(tenant_id: &str, message_id: &str) -> String {
        let ym = Utc::now().format("%Y/%m");
        format!("tenants/{tenant_id}/eml/{ym}/{message_id}.eml")
    }

    pub fn resolve_local_path(&self, raw_path: &str) -> Option<PathBuf> {
        if raw_path.is_empty() {
            return None;
        }
        let direct = PathBuf::from(raw_path);
        if direct.is_file() {
            return Some(direct);
        }
        let base_candidate = self.config.base_path.join(raw_path);
        if base_candidate.is_file() {
            return Some(base_candidate);
        }
        let cwd = env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
        let cleaned = raw_path
            .strip_prefix("./")
            .or_else(|| raw_path.strip_prefix(".\\"))
            .unwrap_or(raw_path);
        for candidate in [
            cwd.join(cleaned),
            cwd.join("../apps/api").join(cleaned),
            cwd.join("../../apps/api").join(cleaned),
        ] {
            if candidate.is_file() {
                return Some(candidate);
            }
        }
        None
    }

    pub async fn put_eml(&self, tenant_id: &str, mail_id: &str, data: &[u8]) -> Result<String, String> {
        let key = Self::tenant_eml_key(tenant_id, mail_id);
        match self.config.backend {
            StorageBackend::S3 => {
                if let (Some(client), Some(bucket)) = (&self.s3_client, &self.config.s3_bucket) {
                    client
                        .put_object()
                        .bucket(bucket)
                        .key(&key)
                        .content_type("message/rfc822")
                        .body(ByteStream::from(data.to_vec()))
                        .send()
                        .await
                        .map_err(|e| format!("S3 EML upload failed: {e}"))?;
                    return Ok(format!("s3://{bucket}/{key}"));
                }
            }
            StorageBackend::LocalFs => {}
        }

        let target = self.config.base_path.join(&key);
        if let Some(parent) = target.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|e| format!("Failed to create directory: {e}"))?;
        }
        tokio::fs::write(&target, data)
            .await
            .map_err(|e| format!("Failed to write EML: {e}"))?;
        Ok(target.to_string_lossy().to_string())
    }

    pub async fn get_object(&self, key_or_path: &str) -> Option<Vec<u8>> {
        if let Some(s3_rest) = key_or_path.strip_prefix("s3://") {
            let (bucket, key) = s3_rest.split_once('/')?;
            let client = self.s3_client.as_ref()?;
            let out = client
                .get_object()
                .bucket(bucket)
                .key(key)
                .send()
                .await
                .ok()?;
            let bytes = out.body.collect().await.ok()?;
            return Some(bytes.into_bytes().to_vec());
        }
        let resolved = self.resolve_local_path(key_or_path)?;
        tokio::fs::read(&resolved).await.ok()
    }

    pub async fn head_object_size(&self, key_or_path: &str) -> u64 {
        if let Some(s3_rest) = key_or_path.strip_prefix("s3://") {
            if let (Some((bucket, key)), Some(client)) = (s3_rest.split_once('/'), &self.s3_client) {
                if let Ok(head) = client.head_object().bucket(bucket).key(key).send().await {
                    return u64::try_from(head.content_length().unwrap_or(0)).unwrap_or(0);
                }
            }
            return 0;
        }
        if let Some(resolved) = self.resolve_local_path(key_or_path) {
            return tokio::fs::metadata(resolved)
                .await
                .map(|m| m.len())
                .unwrap_or(0);
        }
        0
    }

    pub async fn delete_object(&self, key_or_path: &str) {
        if let Some(s3_rest) = key_or_path.strip_prefix("s3://") {
            if let (Some((bucket, key)), Some(client)) = (s3_rest.split_once('/'), &self.s3_client) {
                let _ = client.delete_object().bucket(bucket).key(key).send().await;
            }
            return;
        }
        if let Some(resolved) = self.resolve_local_path(key_or_path) {
            let _ = tokio::fs::remove_file(&resolved).await;
            if let Some(parent) = resolved.parent() {
                if parent
                    .read_dir()
                    .ok()
                    .and_then(|mut it| it.next())
                    .is_none()
                {
                    let _ = tokio::fs::remove_dir(parent).await;
                }
            }
        }
    }
}

#[derive(Clone)]
pub struct ImapStorageService {
    db: DbService,
    default_archive_dir: PathBuf,
    enc_key: [u8; 32],
    cached: Arc<RwLock<(Instant, ImapStorageClient)>>,
}

impl ImapStorageService {
    pub fn new(db: DbService, default_archive_dir: PathBuf) -> Self {
        let initial = ImapStorageClient::from_env(&default_archive_dir);
        let past = Instant::now() - Duration::from_secs(120);
        Self {
            db,
            default_archive_dir,
            enc_key: resolve_encryption_key(),
            cached: Arc::new(RwLock::new((past, initial))),
        }
    }

    pub async fn client(&self) -> ImapStorageClient {
        {
            let guard = self.cached.read().await;
            if guard.0.elapsed() < Duration::from_secs(30) {
                return guard.1.clone();
            }
        }
        let fresh = ImapStorageClient::from_db_or_env(
            &self.db,
            &self.enc_key,
            &self.default_archive_dir,
        )
        .await;
        let mut guard = self.cached.write().await;
        *guard = (Instant::now(), fresh.clone());
        fresh
    }
}
