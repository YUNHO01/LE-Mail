use crate::error::AppError;
use chrono::Utc;
use std::path::PathBuf;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StorageBackend {
    LocalFs,
    S3,
}

#[derive(Debug, Clone)]
pub struct StorageService {
    pub backend: StorageBackend,
    pub base_path: PathBuf,
    pub s3_endpoint: Option<String>,
    pub s3_bucket: Option<String>,
    http: reqwest::Client,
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
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(default_archive_dir));
        let s3_endpoint = std::env::var("S3_ENDPOINT").ok().filter(|v| !v.is_empty());
        let s3_bucket = std::env::var("S3_BUCKET").ok().filter(|v| !v.is_empty());

        Self {
            backend,
            base_path,
            s3_endpoint,
            s3_bucket,
            http: reqwest::Client::new(),
        }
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

    #[allow(dead_code)]
    pub fn tenant_drive_key(tenant_id: &str, file_id: &str, safe_filename: &str) -> String {
        format!("tenants/{tenant_id}/drive/{file_id}_{safe_filename}")
    }

    pub fn resolve_local_path(&self, key_or_path: &str) -> PathBuf {
        let p = PathBuf::from(key_or_path);
        if p.is_absolute() || p.exists() {
            p
        } else {
            self.base_path.join(key_or_path)
        }
    }

    pub async fn put_object(
        &self,
        key: &str,
        data: &[u8],
        content_type: &str,
    ) -> Result<String, AppError> {
        match self.backend {
            StorageBackend::LocalFs => {
                let target = self.base_path.join(key);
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
            StorageBackend::S3 => {
                if let (Some(endpoint), Some(bucket)) = (&self.s3_endpoint, &self.s3_bucket) {
                    let url = format!("{}/{}/{}", endpoint.trim_end_matches('/'), bucket, key);
                    let resp = self
                        .http
                        .put(&url)
                        .header("Content-Type", content_type)
                        .body(data.to_vec())
                        .send()
                        .await
                        .map_err(|e| AppError::Internal(format!("S3 업로드 실패: {e}")))?;
                    if !resp.status().is_success() {
                        return Err(AppError::Internal(format!(
                            "S3 업로드 오류 상태: {}",
                            resp.status()
                        )));
                    }
                    Ok(format!("s3://{bucket}/{key}"))
                } else {
                    // Fallback to local fs if S3 endpoint/bucket is not configured
                    let target = self.base_path.join(key);
                    if let Some(parent) = target.parent() {
                        let _ = tokio::fs::create_dir_all(parent).await;
                    }
                    tokio::fs::write(&target, data)
                        .await
                        .map_err(|e| AppError::Internal(format!("로컬 폴백 저장 실패: {e}")))?;
                    Ok(target.to_string_lossy().to_string())
                }
            }
        }
    }

    #[allow(dead_code)]
    pub async fn get_object(&self, key_or_path: &str) -> Result<Vec<u8>, AppError> {
        if let Some(s3_rest) = key_or_path.strip_prefix("s3://") {
            if let Some(endpoint) = &self.s3_endpoint {
                let url = format!("{}/{}", endpoint.trim_end_matches('/'), s3_rest);
                let resp = self
                    .http
                    .get(&url)
                    .send()
                    .await
                    .map_err(|e| AppError::Internal(format!("S3 조회 실패: {e}")))?;
                if !resp.status().is_success() {
                    return Err(AppError::NotFound("오브젝트를 찾을 수 없습니다.".to_string()));
                }
                let bytes = resp
                    .bytes()
                    .await
                    .map_err(|e| AppError::Internal(format!("S3 바디 읽기 실패: {e}")))?;
                return Ok(bytes.to_vec());
            }
        }
        let path = self.resolve_local_path(key_or_path);
        tokio::fs::read(&path)
            .await
            .map_err(|_| AppError::NotFound("파일을 찾을 수 없습니다.".to_string()))
    }

    #[allow(dead_code)]
    pub async fn delete_object(&self, key_or_path: &str) -> Result<(), AppError> {
        if let Some(s3_rest) = key_or_path.strip_prefix("s3://") {
            if let Some(endpoint) = &self.s3_endpoint {
                let url = format!("{}/{}", endpoint.trim_end_matches('/'), s3_rest);
                let _ = self.http.delete(&url).send().await;
                return Ok(());
            }
        }
        let path = self.resolve_local_path(key_or_path);
        let _ = tokio::fs::remove_file(path).await;
        Ok(())
    }
}
