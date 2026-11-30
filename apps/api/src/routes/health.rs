use crate::state::AppState;
use axum::extract::State;
use axum::Json;
use serde::Serialize;
use utoipa::ToSchema;

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct HealthResponse {
    pub status: String,
    pub version: String,
    pub database: String,
    pub redis: String,
}

#[utoipa::path(
    get,
    path = "/api",
    tag = "Health",
    responses(
        (status = 200, description = "Root greeting", body = String)
    )
)]
pub async fn get_hello() -> &'static str {
    "Hello World!"
}

#[utoipa::path(
    get,
    path = "/api/health",
    tag = "Health",
    responses(
        (status = 200, description = "Infrastructure health status", body = HealthResponse)
    )
)]
pub async fn get_health(State(state): State<AppState>) -> Json<HealthResponse> {
    let db_status = match sqlx::query_scalar::<_, i32>("SELECT 1")
        .fetch_one(&state.db)
        .await
    {
        Ok(_) => "up".to_string(),
        Err(e) => format!("down: {e}"),
    };

    let redis_status = match state.redis.clone() {
        Some(mut conn) => match redis::cmd("PING").query_async::<String>(&mut conn).await {
            Ok(_) => "up".to_string(),
            Err(e) => format!("down: {e}"),
        },
        None => "disabled".to_string(),
    };

    let overall = if db_status == "up" { "ok" } else { "degraded" };

    Json(HealthResponse {
        status: overall.to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        database: db_status,
        redis: redis_status,
    })
}
