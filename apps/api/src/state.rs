use crate::config::AppConfig;
use crate::crypto::CryptoService;
use crate::services::metrics::MetricsEvent;
use crate::services::storage::StorageService;
use redis::aio::ConnectionManager;
use sqlx::MySqlPool;
use std::sync::Arc;
use tokio::sync::{mpsc, RwLock};

#[derive(Clone)]
pub struct AppState {
    pub config: AppConfig,
    pub db: MySqlPool,
    pub redis: Option<ConnectionManager>,
    pub crypto: Arc<CryptoService>,
    pub storage: Arc<RwLock<StorageService>>,
    pub metrics_tx: mpsc::Sender<MetricsEvent>,
}

impl AppState {
    pub async fn storage_service(&self) -> StorageService {
        self.storage.read().await.clone()
    }

    pub async fn reload_storage(&self) {
        let next = StorageService::from_db_or_env(
            &self.db,
            &self.crypto,
            &self.config.smtp.archive_dir,
        )
        .await;
        let mut guard = self.storage.write().await;
        *guard = next;
    }
}
