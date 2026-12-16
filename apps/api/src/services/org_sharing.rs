use crate::error::AppError;
use sqlx::MySqlPool;

/// 현재 테넌트(`current_tenant_id`)가 조회할 수 있는 테넌트 ID 목록을
/// 플랫폼 전역 `sort_order ASC, name ASC` 순으로 반환합니다.
///
/// - 자사 테넌트(`current_tenant_id`)는 항상 포함됩니다.
/// - 단방향 공유 매핑(`tenant_org_sharing.target_tenant_id = current_tenant_id`)에 등록되어 있고
///   `source` 테넌트가 `ACTIVE` 상태인 테넌트의 조직정보가 함께 노출됩니다.
pub async fn get_visible_tenant_ids(
    db: &MySqlPool,
    current_tenant_id: &str,
) -> Result<Vec<String>, AppError> {
    let mut ids: Vec<String> = sqlx::query_scalar(
        "SELECT t.`id`
         FROM `tenants` t
         WHERE t.`id` = ?
            OR (
                t.`status` = 'ACTIVE'
                AND EXISTS (
                    SELECT 1
                    FROM `tenant_org_sharing` s
                    WHERE s.`source_tenant_id` = t.`id`
                      AND s.`target_tenant_id` = ?
                )
            )
         ORDER BY t.`sort_order` ASC, t.`name` ASC",
    )
    .bind(current_tenant_id)
    .bind(current_tenant_id)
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
