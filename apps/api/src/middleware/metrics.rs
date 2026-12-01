use crate::error::ErrorMeta;
use crate::services::metrics::MetricsEvent;
use crate::state::AppState;
use axum::extract::{MatchedPath, Request, State};
use axum::http::header;
use axum::middleware::Next;
use axum::response::Response;
use std::time::Instant;
use uuid::Uuid;

pub async fn api_metrics_middleware(
    State(state): State<AppState>,
    req: Request,
    next: Next,
) -> Response {
    let method = req.method().to_string();
    let raw_uri = req
        .uri()
        .path_and_query()
        .map(|pq| pq.as_str().to_string())
        .unwrap_or_else(|| req.uri().path().to_string());

    let route_pattern = req
        .extensions()
        .get::<MatchedPath>()
        .map(|mp| mp.as_str().to_string())
        .unwrap_or_else(|| req.uri().path().to_string());

    // Skip monitoring self-polling and healthchecks to avoid distorting traffic metrics
    if route_pattern.starts_with("/api/platform/monitoring")
        || route_pattern == "/api/health"
        || !route_pattern.starts_with("/api")
    {
        return next.run(req).await;
    }

    let client_ip = req
        .headers()
        .get("x-forwarded-for")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.split(',').next())
        .map(|s| s.trim().to_string())
        .or_else(|| {
            req.headers()
                .get("x-real-ip")
                .and_then(|v| v.to_str().ok())
                .map(|s| s.trim().to_string())
        });

    let user_agent = req
        .headers()
        .get(header::USER_AGENT)
        .and_then(|v| v.to_str().ok())
        .map(|s| s.to_string());

    let request_id = Uuid::new_v4().to_string();
    let started = Instant::now();

    let response = next.run(req).await;

    let latency_ms = started.elapsed().as_millis() as u64;
    let status_code = response.status().as_u16();
    let err_meta = response.extensions().get::<ErrorMeta>().cloned();
    let canonical = response
        .status()
        .canonical_reason()
        .map(|r| r.to_string());

    let ev = MetricsEvent {
        request_id,
        method,
        route_pattern,
        raw_uri,
        status_code,
        latency_ms,
        error_type: err_meta
            .as_ref()
            .map(|m| m.error_type.clone())
            .or(canonical),
        error_message: err_meta.map(|m| m.message),
        client_ip,
        user_agent,
    };

    // Non-blocking send; drop metric if channel is saturated
    let _ = state.metrics_tx.try_send(ev);

    response
}
