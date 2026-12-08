use crate::crypto::CryptoService;
use crate::db::DEFAULT_TENANT_ID;
use crate::error::AppError;
use aws_credential_types::Credentials;
use aws_sdk_s3::config::{BehaviorVersion, Region};
use aws_sdk_s3::primitives::ByteStream;
use aws_sdk_s3::Client as S3Client;
use chrono::Utc;
use sqlx::{MySqlPool, Row};
use std::collections::HashMap;
use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StorageBackend {
    LocalFs,
    S3,
}

#[derive(Debug, Clone)]
pub struct StorageConfig {
    pub backend: StorageBackend,
    pub base_path: PathBuf,
    pub s3_endpoint: Option<String>,
    pub s3_region: String,
    pub s3_bucket: Option<String>,
    pub s3_access_key_id: Option<String>,
    pub s3_secret_access_key: Option<String>,
    pub s3_force_path_style: bool,
}

#[derive(Debug, Clone)]
pub struct StorageService {
    pub config: StorageConfig,
    s3_client: Option<S3Client>,
}

impl StorageService {
    pub fn from_env(default_archive_dir: &str) -> Self {
        let backend_str = std::env::var("STORAGE_BACKEND")
            .unwrap_or_else(|_| "local".to_string())
            .trim()
            .to_ascii_lowercase();
        let backend = if backend_str == "s3" {
            StorageBackend::S3
        } else {
            StorageBackend::LocalFs
        };
        let base_path = std::env::var("STORAGE_BASE_PATH")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(default_archive_dir));
        let s3_endpoint = std::env::var("S3_ENDPOINT")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());
        let s3_region = std::env::var("S3_REGION")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| "ap-northeast-2".to_string());
        let s3_bucket = std::env::var("S3_BUCKET")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());
        let s3_access_key_id = std::env::var("S3_ACCESS_KEY_ID")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());
        let s3_secret_access_key = std::env::var("S3_SECRET_ACCESS_KEY")
            .ok()
            .map(|v| v.trim().to_string())
            .filter(|v| !v.is_empty());
        let s3_force_path_style = std::env::var("S3_FORCE_PATH_STYLE")
            .ok()
            .map(|v| matches!(v.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes"))
            .unwrap_or(false);

        Self::from_config(StorageConfig {
            backend,
            base_path,
            s3_endpoint,
            s3_region,
            s3_bucket,
            s3_access_key_id,
            s3_secret_access_key,
            s3_force_path_style,
        })
    }

    pub fn from_config(config: StorageConfig) -> Self {
        let s3_client = Self::build_s3_client(&config);
        Self { config, s3_client }
    }

    fn build_s3_client(config: &StorageConfig) -> Option<S3Client> {
        let bucket = config.s3_bucket.as_deref().filter(|b| !b.is_empty())?;
        let _ = bucket;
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
                "lemail-storage",
            ));
        }

        Some(S3Client::from_conf(builder.build()))
    }

    pub async fn from_db_or_env(
        db: &MySqlPool,
        crypto: &CryptoService,
        default_archive_dir: &str,
    ) -> Self {
        let mut svc = Self::from_env(default_archive_dir);
        let rows = match sqlx::query(
            "SELECT `key`, `value`, `is_encrypted` FROM `system_settings` WHERE `tenant_id` = ? AND `category` = 'STORAGE'",
        )
        .bind(DEFAULT_TENANT_ID)
        .fetch_all(db)
        .await
        {
            Ok(r) => r,
            Err(e) => {
                tracing::warn!("[StorageService] DB 설정 조회 실패 (env 폴백 사용): {e}");
                return svc;
            }
        };

        if rows.is_empty() {
            return svc;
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
                    crypto.decrypt(trimmed).unwrap_or_else(|_| trimmed.to_string())
                } else {
                    trimmed.to_string()
                };
                map.insert(key, plain);
            }
        }

        if let Some(b) = map.get("STORAGE_BACKEND") {
            svc.config.backend = if b.eq_ignore_ascii_case("s3") {
                StorageBackend::S3
            } else {
                StorageBackend::LocalFs
            };
        }
        if let Some(p) = map.get("STORAGE_BASE_PATH") {
            svc.config.base_path = PathBuf::from(p);
        }
        if map.contains_key("S3_ENDPOINT") {
            svc.config.s3_endpoint = map.get("S3_ENDPOINT").cloned().filter(|s| !s.is_empty());
        }
        if let Some(r) = map.get("S3_REGION") {
            svc.config.s3_region = r.clone();
        }
        if map.contains_key("S3_BUCKET") {
            svc.config.s3_bucket = map.get("S3_BUCKET").cloned().filter(|s| !s.is_empty());
        }
        if map.contains_key("S3_ACCESS_KEY_ID") {
            svc.config.s3_access_key_id = map.get("S3_ACCESS_KEY_ID").cloned().filter(|s| !s.is_empty());
        }
        if map.contains_key("S3_SECRET_ACCESS_KEY") {
            svc.config.s3_secret_access_key = map.get("S3_SECRET_ACCESS_KEY").cloned().filter(|s| !s.is_empty());
        }
        if let Some(fps) = map.get("S3_FORCE_PATH_STYLE") {
            svc.config.s3_force_path_style =
                matches!(fps.trim().to_ascii_lowercase().as_str(), "true" | "1" | "yes");
        }

        svc.s3_client = Self::build_s3_client(&svc.config);
        svc
    }

    pub fn tenant_mail_attachment_key(
        tenant_id: &str,
        message_id: &str,
        attachment_id: &str,
        safe_filename: &str,
    ) -> String {
        let ym = Utc::now().format("%Y/%m");
        format!("tenants/{tenant_id}/mail/{ym}/{message_id}/{attachment_id}_{safe_filename}")
    }

    pub fn tenant_eml_key(tenant_id: &str, message_id: &str) -> String {
        let ym = Utc::now().format("%Y/%m");
        format!("tenants/{tenant_id}/eml/{ym}/{message_id}.eml")
    }

    pub fn tenant_desk_attachment_key(
        tenant_id: &str,
        task_id: &str,
        attachment_id: &str,
        safe_filename: &str,
    ) -> String {
        format!("tenants/{tenant_id}/desk/{task_id}/{attachment_id}_{safe_filename}")
    }

    pub fn tenant_board_attachment_key(
        tenant_id: &str,
        board_id: &str,
        attachment_id: &str,
        safe_filename: &str,
    ) -> String {
        format!("tenants/{tenant_id}/board/{board_id}/{attachment_id}_{safe_filename}")
    }

    #[allow(dead_code)]
    pub fn tenant_drive_key(tenant_id: &str, file_id: &str, safe_filename: &str) -> String {
        format!("tenants/{tenant_id}/drive/{file_id}_{safe_filename}")
    }

    pub fn resolve_local_path(&self, key_or_path: &str) -> PathBuf {
        let p = PathBuf::from(key_or_path);
        if p.exists() || p.is_absolute() {
            return p;
        }
        let base_candidate = self.config.base_path.join(key_or_path);
        if base_candidate.exists() {
            return base_candidate;
        }
        let cleaned = key_or_path
            .strip_prefix("./")
            .or_else(|| key_or_path.strip_prefix(".\\"))
            .unwrap_or(key_or_path);
        for base in ["../api", "../..", "."] {
            let candidate = PathBuf::from(base).join(cleaned);
            if candidate.exists() {
                return candidate;
            }
        }
        base_candidate
    }

    pub async fn put_object(
        &self,
        key: &str,
        data: &[u8],
        content_type: &str,
    ) -> Result<String, AppError> {
        match self.config.backend {
            StorageBackend::LocalFs => self.put_local(key, data).await,
            StorageBackend::S3 => {
                if let (Some(client), Some(bucket)) = (&self.s3_client, &self.config.s3_bucket) {
                    client
                        .put_object()
                        .bucket(bucket)
                        .key(key)
                        .content_type(content_type)
                        .body(ByteStream::from(data.to_vec()))
                        .send()
                        .await
                        .map_err(|e| AppError::Internal(format!("S3 업로드 실패: {e}")))?;
                    Ok(format!("s3://{bucket}/{key}"))
                } else {
                    tracing::warn!("[StorageService] S3 버킷/클라이언트 미설정 — 로컬 스토리지로 폴백 저장");
                    self.put_local(key, data).await
                }
            }
        }
    }

    async fn put_local(&self, key: &str, data: &[u8]) -> Result<String, AppError> {
        let target = self.config.base_path.join(key);
        if let Some(parent) = target.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|e| AppError::Internal(format!("디렉토리 생성 실패: {e}")))?;
        }
        tokio::fs::write(&target, data)
            .await
            .map_err(|e| AppError::Internal(format!("파일 저장 실패: {e}")))?;
        Ok(target.to_string_lossy().to_string())
    }

    pub async fn get_object(&self, key_or_path: &str) -> Result<Vec<u8>, AppError> {
        if let Some(s3_rest) = key_or_path.strip_prefix("s3://") {
            let (bucket, key) = s3_rest
                .split_once('/')
                .ok_or_else(|| AppError::Internal(format!("잘못된 S3 경로 형식: {key_or_path}")))?;
            let client = self.s3_client.as_ref().ok_or_else(|| {
                AppError::Internal("S3 클라이언트가 설정되지 않아 S3 파일을 조회할 수 없습니다.".to_string())
            })?;
            let out = client
                .get_object()
                .bucket(bucket)
                .key(key)
                .send()
                .await
                .map_err(|e| {
                    tracing::warn!("[StorageService] S3 조회 실패 ({key_or_path}): {e}");
                    AppError::NotFound("S3 오브젝트를 찾을 수 없습니다.".to_string())
                })?;
            let bytes = out
                .body
                .collect()
                .await
                .map_err(|e| AppError::Internal(format!("S3 바디 읽기 실패: {e}")))?;
            return Ok(bytes.into_bytes().to_vec());
        }

        let path = self.resolve_local_path(key_or_path);
        tokio::fs::read(&path)
            .await
            .map_err(|_| AppError::NotFound("파일을 찾을 수 없습니다.".to_string()))
    }

    pub async fn delete_object(&self, key_or_path: &str) -> Result<(), AppError> {
        if let Some(s3_rest) = key_or_path.strip_prefix("s3://") {
            if let Some((bucket, key)) = s3_rest.split_once('/') {
                if let Some(client) = &self.s3_client {
                    if let Err(e) = client
                        .delete_object()
                        .bucket(bucket)
                        .key(key)
                        .send()
                        .await
                    {
                        tracing::warn!("[StorageService] S3 삭제 실패 ({key_or_path}): {e}");
                    }
                }
            }
            return Ok(());
        }

        let path = self.resolve_local_path(key_or_path);
        let _ = tokio::fs::remove_file(&path).await;
        if let Some(parent) = path.parent() {
            if parent
                .read_dir()
                .ok()
                .and_then(|mut it| it.next())
                .is_none()
            {
                let _ = tokio::fs::remove_dir(parent).await;
            }
        }
        Ok(())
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
        let path = self.resolve_local_path(key_or_path);
        tokio::fs::metadata(path)
            .await
            .map(|m| m.len())
            .unwrap_or(0)
    }

    pub async fn test_connection(&self) -> Result<String, AppError> {
        match self.config.backend {
            StorageBackend::LocalFs => {
                tokio::fs::create_dir_all(&self.config.base_path)
                    .await
                    .map_err(|e| AppError::BadRequest(format!("로컬 경로 생성 실패: {e}")))?;
                let probe = self.config.base_path.join(".lemail_storage_probe");
                tokio::fs::write(&probe, b"ok")
                    .await
                    .map_err(|e| AppError::BadRequest(format!("로컬 쓰기 테스트 실패: {e}")))?;
                let _ = tokio::fs::remove_file(&probe).await;
                Ok(format!(
                    "로컬 스토리지({}) 읽기/쓰기 확인 성공",
                    self.config.base_path.display()
                ))
            }
            StorageBackend::S3 => {
                let bucket = self
                    .config
                    .s3_bucket
                    .as_deref()
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| AppError::BadRequest("S3 버킷명이 설정되지 않았습니다.".to_string()))?;
                let client = self
                    .s3_client
                    .as_ref()
                    .ok_or_else(|| AppError::BadRequest("S3 클라이언트 초기화 실패".to_string()))?;
                client
                    .head_bucket()
                    .bucket(bucket)
                    .send()
                    .await
                    .map_err(|e| AppError::BadRequest(format!("S3 버킷({bucket}) 연결 실패: {e}")))?;
                Ok(format!("S3 버킷({bucket}) 연결 및 권한 확인 성공"))
            }
        }
    }
}
