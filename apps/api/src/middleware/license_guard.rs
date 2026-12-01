use crate::services::license::{get_license_status, SystemLicenseInfo};
use crate::state::AppState;
use axum::body::Body;
use axum::extract::State;
use axum::http::{Request, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct LicenseBlockedBody {
    status_code: u16,
    error: &'static str,
    message: String,
    license_status: SystemLicenseInfo,
}

fn is_exempt_path(path: &str) -> bool {
    path == "/api"
        || path == "/api/"
        || path.starts_with("/api/auth")
        || path.starts_with("/api/v1/auth")
        || path.starts_with("/api/admin/license")
        || path.starts_with("/api/v1/admin/license")
        || path.starts_with("/api/platform/license")
        || path.starts_with("/api/v1/platform/license")
        || path.starts_with("/api/license/public")
        || path.starts_with("/api/docs")
        || path.starts_with("/api/health")
        || path.starts_with("/health")
        || path.starts_with("/docs")
}

pub async fn license_guard_middleware(
    State(state): State<AppState>,
    req: Request<Body>,
    next: Next,
) -> Response {
    let path = req.uri().path();
    if is_exempt_path(path) {
        return next.run(req).await;
    }

    match get_license_status(&state.db).await {
        Ok(status) if status.is_valid => next.run(req).await,
        Ok(status) => {
            let body = LicenseBlockedBody {
                status_code: 403,
                error: "License Required",
                message: if status.message.is_empty() {
                    "시스템 정품 라이선스가 유효하지 않거나 만료되었습니다.".to_string()
                } else {
                    status.message.clone()
                },
                license_status: status,
            };
            (StatusCode::FORBIDDEN, Json(body)).into_response()
        }
        Err(err) => err.into_response(),
    }
}
