use crate::config::AppConfig;
use crate::crypto::CryptoService;
use crate::services::metrics::MetricsEvent;
use crate::services::storage::StorageService;
use redis::aio::ConnectionManager;
use sqlx::MySqlPool;
use std::sync::Arc;
use tokio::sync::mpsc;

#[derive(Clone)]
pub struct AppState {
    pub config: AppConfig,
    pub db: MySqlPool,
    pub redis: Option<ConnectionManager>,
    pub crypto: Arc<CryptoService>,
    pub storage: Arc<StorageService>,
    pub metrics_tx: mpsc::Sender<MetricsEvent>,
}
