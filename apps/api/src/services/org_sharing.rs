use crate::db::DEFAULT_TENANT_ID;
use crate::error::AppError;
use sqlx::MySqlPool;

pub const SETTING_KEY_SHARE_ORG_ACROSS_TENANTS: &str = "org.shareAcrossTenants";

/// 플랫폼 전역 시스템 설정에서 테넌트 간 조직정보 공유 기본값을 조회합니다.
pub async fn get_global_share_org_info(db: &MySqlPool) -> bool {
    let raw: Option<String> = sqlx::query_scalar(
        "SELECT `value` FROM `system_settings` WHERE `tenant_id` = ? AND `key` = ? LIMIT 1",
    )
    .bind(DEFAULT_TENANT_ID)
    .bind(SETTING_KEY_SHARE_ORG_ACROSS_TENANTS)
    .fetch_optional(db)
    .await
    .ok()
    .flatten();

    matches!(raw.as_deref(), Some("true") | Some("1"))
}

/// 현재 테넌트가 조회/노출할 수 있는 테넌트 ID 목록을 반환합니다.
///
/// - 현재 테넌트의 실효 공유 여부(`COALESCE(share_org_info, global_default)`)가 false이면 자사 테넌트 ID만 반환합니다.
/// - true이면 자사 테넌트와 더불어 실효 공유 여부가 true인 ACTIVE 테넌트들을 상호 공유 대상으로 반환합니다.
pub async fn get_visible_tenant_ids(
    db: &MySqlPool,
    current_tenant_id: &str,
) -> Result<Vec<String>, AppError> {
    let global_default = get_global_share_org_info(db).await;

    let current_override: Option<bool> = sqlx::query_scalar(
        "SELECT `share_org_info` FROM `tenants` WHERE `id` = ? LIMIT 1",
    )
    .bind(current_tenant_id)
    .fetch_optional(db)
    .await?
    .flatten();

    if !current_override.unwrap_or(global_default) {
        return Ok(vec![current_tenant_id.to_string()]);
    }

    let mut ids: Vec<String> = sqlx::query_scalar(
        "SELECT `id` FROM `tenants` WHERE `id` = ? OR (`status` = 'ACTIVE' AND COALESCE(`share_org_info`, ?) = TRUE)",
    )
    .bind(current_tenant_id)
    .bind(global_default)
    .fetch_all(db)
    .await?;

    if !ids.iter().any(|id| id == current_tenant_id) {
        ids.push(current_tenant_id.to_string());
    }
    Ok(ids)
}

/// SQL `IN (...)` 절에 사용할 `?` 플레이스홀더 문자열을 생성합니다.
pub fn sql_in_placeholders(len: usize) -> String {
    if len == 0 {
        return "NULL".to_string();
    }
    vec!["?"; len].join(", ")
}
