use crate::error::AppError;
use crate::middleware::auth::{AdminUser, PlatformAdminUser};
use crate::services::license::{
    format_brand_name, get_license_status, register_license, SystemLicenseInfo,
};
use crate::state::AppState;
use axum::extract::State;
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PublicBrandResponse {
    pub is_valid: bool,
    pub brand_name: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RegisterLicenseDto {
    pub license_content: String,
}

#[utoipa::path(
    get,
    path = "/api/license/public",
    tag = "License",
    responses(
        (status = 200, description = "공개 브랜드명 및 라이선스 유효 여부", body = PublicBrandResponse)
    )
)]
pub async fn get_public_brand(
    State(state): State<AppState>,
) -> Result<Json<PublicBrandResponse>, AppError> {
    let status = get_license_status(&state.db).await?;
    Ok(Json(PublicBrandResponse {
        is_valid: status.is_valid,
        brand_name: format_brand_name(&status),
    }))
}

#[utoipa::path(
    get,
    path = "/api/admin/license/status",
    tag = "License",
    security(("bearerAuth" = [])),
    responses(
        (status = 200, description = "시스템 라이선스 상태 조회", body = SystemLicenseInfo)
    )
)]
pub async fn get_admin_license_status(
    _admin: AdminUser,
    State(state): State<AppState>,
) -> Result<Json<SystemLicenseInfo>, AppError> {
    let status = get_license_status(&state.db).await?;
    Ok(Json(status))
}

#[utoipa::path(
    post,
    path = "/api/admin/license/register",
    tag = "License",
    security(("bearerAuth" = [])),
    request_body = RegisterLicenseDto,
    responses(
        (status = 201, description = "라이선스 등록 성공 (플랫폼 운영자 전용)", body = SystemLicenseInfo)
    )
)]
pub async fn post_register_license(
    _admin: AdminUser,
    State(_state): State<AppState>,
    Json(_dto): Json<RegisterLicenseDto>,
) -> Result<(StatusCode, Json<SystemLicenseInfo>), AppError> {
    Err(AppError::Forbidden(
        "라이선스 등록은 플랫폼 운영 콘솔(Platform)에서만 수행할 수 있습니다.".to_string(),
    ))
}

#[utoipa::path(
    get,
    path = "/api/platform/license/status",
    tag = "Platform",
    security(("bearerAuth" = [])),
    responses(
        (status = 200, description = "플랫폼 전역 라이선스 상태 조회 (PLATFORM_ADMIN 전용)", body = SystemLicenseInfo)
    )
)]
pub async fn get_platform_license_status(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
) -> Result<Json<SystemLicenseInfo>, AppError> {
    let status = get_license_status(&state.db).await?;
    Ok(Json(status))
}

#[utoipa::path(
    post,
    path = "/api/platform/license/register",
    tag = "Platform",
    security(("bearerAuth" = [])),
    request_body = RegisterLicenseDto,
    responses(
        (status = 201, description = "플랫폼 전역 라이선스 등록 성공 (PLATFORM_ADMIN 전용)", body = SystemLicenseInfo)
    )
)]
pub async fn post_platform_register_license(
    _admin: PlatformAdminUser,
    State(state): State<AppState>,
    Json(dto): Json<RegisterLicenseDto>,
) -> Result<(StatusCode, Json<SystemLicenseInfo>), AppError> {
    let status = register_license(&state.db, &dto.license_content, true).await?;
    Ok((StatusCode::CREATED, Json(status)))
}
