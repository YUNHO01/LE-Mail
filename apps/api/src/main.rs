mod config;
mod crypto;
mod db;
mod error;
mod middleware;
mod routes;
mod services;
mod state;

use crate::config::{load_dotenv, AppConfig};
use crate::crypto::CryptoService;
use crate::routes::ApiDoc;
use crate::state::AppState;
use axum::extract::DefaultBodyLimit;
use axum::http::HeaderValue;
use axum::Router;
use std::fs;
use std::net::SocketAddr;
use std::sync::Arc;
use tower_http::cors::CorsLayer;
use tower_http::set_header::SetResponseHeaderLayer;
use tower_http::trace::TraceLayer;
use tracing_subscriber::EnvFilter;
use utoipa::OpenApi;
use utoipa_swagger_ui::SwaggerUi;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    load_dotenv();
    routes::monitoring::init_start_time();

    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();

    let cfg = AppConfig::from_env();
    let crypto = Arc::new(CryptoService::new());

    tracing::info!("Connecting to MySQL ({}:{})...", cfg.database.host, cfg.database.port);
    let db_pool = db::create_pool(&cfg.database.connection_url(), cfg.database.pool_size).await?;
    db::sync_schema(&db_pool).await?;
    db::migrate_holiday_api_key_secret(&db_pool, &crypto).await;
    db::migrate_contact_pii_encryption(&db_pool, &crypto).await;
    services::seed::run_startup_seed(&db_pool, &cfg).await;

    match services::license::get_license_status(&db_pool).await {
        Ok(lic) if lic.is_valid => {
            tracing::info!(
                "[License] ✅ System License Verified: [{}] Max Users: {} (Current: {}) - Expiry: {}",
                lic.organization_name.as_deref().unwrap_or("-"),
                lic.max_users.unwrap_or(0),
                lic.current_users,
                if lic.is_unlimited.unwrap_or(false) {
                    "Unlimited"
                } else {
                    lic.expires_at.as_deref().unwrap_or("-")
                }
            );
        }
        Ok(lic) => {
            tracing::warn!(
                "[License] ⚠️ System License Warning: {} (API access will be restricted until valid license is registered)",
                lic.message
            );
        }
        Err(e) => {
            tracing::error!("[License] ❌ Failed to verify system license on startup: {}", e);
        }
    }

    let redis_conn = match redis::Client::open(cfg.redis.connection_url()) {
        Ok(client) => match client.get_connection_manager().await {
            Ok(mgr) => {
                tracing::info!("Connected to Redis ({}:{}).", cfg.redis.host, cfg.redis.port);
                Some(mgr)
            }
            Err(e) => {
                tracing::warn!("Redis connection failed (continuing degraded): {}", e);
                None
            }
        },
        Err(e) => {
            tracing::warn!("Invalid Redis config (continuing degraded): {}", e);
            None
        }
    };

    let storage = Arc::new(tokio::sync::RwLock::new(
        services::storage::StorageService::from_db_or_env(
            &db_pool,
            &crypto,
            &cfg.smtp.archive_dir,
        )
        .await,
    ));

    let (fallback_tx, fallback_rx) = tokio::sync::mpsc::channel(256);
    services::smtp_ingestion::start_smtp_server(
        cfg.clone(),
        db_pool.clone(),
        redis_conn.clone(),
        fallback_tx,
    );
    services::worker_pool::start_worker_pool(
        cfg.clone(),
        db_pool.clone(),
        redis_conn.clone(),
        crypto.clone(),
        storage.clone(),
        fallback_rx,
    );

    let metrics_tx = services::metrics::start_metrics_collector(db_pool.clone(), redis_conn.clone());
    let state = AppState {
        config: cfg.clone(),
        db: db_pool,
        redis: redis_conn,
        crypto,
        storage,
        metrics_tx,
    };
    services::scheduler::start_background_schedulers(state.clone());

    let openapi = ApiDoc::openapi();
    if let Ok(json_str) = serde_json::to_string_pretty(&openapi) {
        if let Err(e) = fs::write("swagger.json", json_str) {
            tracing::warn!("Failed to export swagger.json: {}", e);
        } else {
            tracing::info!("Exported swagger.json specification");
        }
    }

    let cors = CorsLayer::very_permissive();

    let app = Router::new()
        .merge(routes::well_known_router())
        .nest("/api", routes::api_router())
        .merge(SwaggerUi::new("/api/docs").url("/api/docs/openapi.json", openapi))
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            middleware::license_guard::license_guard_middleware,
        ))
        .layer(axum::middleware::from_fn_with_state(
            state.clone(),
            middleware::metrics::api_metrics_middleware,
        ))
        .with_state(state)
        .layer(DefaultBodyLimit::max(50 * 1024 * 1024)) // 50MB
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .layer(SetResponseHeaderLayer::overriding(
            axum::http::header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            axum::http::header::X_FRAME_OPTIONS,
            HeaderValue::from_static("SAMEORIGIN"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            axum::http::header::REFERRER_POLICY,
            HeaderValue::from_static("strict-origin-when-cross-origin"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            axum::http::header::HeaderName::from_static("x-dns-prefetch-control"),
            HeaderValue::from_static("off"),
        ))
        .layer(SetResponseHeaderLayer::overriding(
            axum::http::header::HeaderName::from_static("permissions-policy"),
            HeaderValue::from_static("camera=(), microphone=(), geolocation=()"),
        ));

    let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
    tracing::info!(
        "LEMail HTTP & REST API Server (Rust v2) running on port {} (Swagger: http://localhost:{}/api/docs)",
        cfg.port,
        cfg.port
    );

    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).await?;

    Ok(())
}
