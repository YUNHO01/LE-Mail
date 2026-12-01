use crate::config::DeploymentMode;
use crate::error::AppError;
use crate::services::license::get_license_status;
use crate::state::AppState;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::HashMap;
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TenantEntitlement {
    pub tenant_id: String,
    pub plan_code: String,
    pub plan_name: String,
    pub max_users: Option<i32>,
    pub storage_limit_bytes: Option<i64>,
    pub mcp_monthly_limit: i32,
    pub features: HashMap<String, bool>,
    pub is_expired: bool,
    pub is_suspended: bool,
}

fn default_enterprise_features() -> HashMap<String, bool> {
    HashMap::from([
        ("dashboard".to_string(), true),
        ("mail".to_string(), true),
        ("calendar".to_string(), true),
        ("contacts".to_string(), true),
        ("drive".to_string(), true),
        ("kanban".to_string(), true),
        ("meeting_notes".to_string(), true),
        ("leave".to_string(), true),
        ("approval".to_string(), true),
        ("docs".to_string(), true),
    ])
}

pub async fn get_entitlement(
    state: &AppState,
    tenant_id: &str,
) -> Result<TenantEntitlement, AppError> {
    if state.config.deployment_mode == DeploymentMode::Onprem {
        let lic = get_license_status(&state.db).await?;
        return Ok(TenantEntitlement {
            tenant_id: tenant_id.to_string(),
            plan_code: "ONPREM_ENTERPRISE".to_string(),
            plan_name: "Enterprise On-Premise".to_string(),
            max_users: lic.max_users.filter(|&m| m > 0),
            storage_limit_bytes: None,
            mcp_monthly_limit: 100_000,
            features: default_enterprise_features(),
            is_expired: !lic.is_valid,
            is_suspended: false,
        });
    }

    let cache_key = format!("entitlement:{tenant_id}");
    if let Some(ref redis_client) = state.redis {
        let mut conn = redis_client.clone();
        if let Ok(Some(raw)) = redis::cmd("GET")
            .arg(&cache_key)
            .query_async::<Option<String>>(&mut conn)
            .await
        {
            if let Ok(parsed) = serde_json::from_str::<TenantEntitlement>(&raw) {
                return Ok(parsed);
            }
        }
    }

    let row = sqlx::query(
        "SELECT t.`status` AS `tenant_status`,
                p.`code` AS `plan_code`,
                p.`name` AS `plan_name`,
                p.`max_users`,
                p.`storage_limit_total_bytes`,
                p.`storage_limit_per_user_bytes`,
                p.`mcp_monthly_limit`,
                CAST(p.`features_json` AS CHAR) AS `features_json`,
                ts.`status` AS `sub_status`,
                ts.`seat_count`,
                ts.`expires_at`
         FROM `tenants` t
         LEFT JOIN `tenant_subscriptions` ts ON ts.`tenant_id` = t.`id` AND ts.`status` IN ('ACTIVE', 'TRIAL')
         LEFT JOIN `plans` p ON p.`id` = ts.`plan_id`
         WHERE t.`id` = ?
         ORDER BY ts.`created_at` DESC
         LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?;

    let ent = if let Some(r) = row {
        let tenant_status: String = r
            .try_get("tenant_status")
            .unwrap_or_else(|_| "ACTIVE".to_string());
        let sub_status: Option<String> = r.try_get("sub_status").ok().flatten();
        let plan_code: String = r
            .try_get::<Option<String>, _>("plan_code")
            .ok()
            .flatten()
            .unwrap_or_else(|| "FREE".to_string());
        let plan_name: String = r
            .try_get::<Option<String>, _>("plan_name")
            .ok()
            .flatten()
            .unwrap_or_else(|| "Free".to_string());
        let max_users: Option<i32> = r.try_get("max_users").ok().flatten();
        let total_limit: Option<i64> = r.try_get("storage_limit_total_bytes").ok().flatten();
        let per_user_limit: Option<i64> = r.try_get("storage_limit_per_user_bytes").ok().flatten();
        let seat_count: i64 = r.try_get::<Option<i32>, _>("seat_count").ok().flatten().unwrap_or(10) as i64;
        let storage_limit_bytes = total_limit.or_else(|| per_user_limit.map(|u| u.saturating_mul(seat_count.max(1))));
        let mcp_monthly_limit: i32 = r
            .try_get::<Option<i32>, _>("mcp_monthly_limit")
            .ok()
            .flatten()
            .unwrap_or(100);
        let features: HashMap<String, bool> = r
            .try_get::<Option<String>, _>("features_json")
            .ok()
            .flatten()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_else(default_enterprise_features);
        let expires_at: Option<chrono::NaiveDateTime> = r.try_get("expires_at").ok().flatten();
        let is_expired = expires_at.is_some_and(|e| e < Utc::now().naive_utc())
            || matches!(sub_status.as_deref(), Some("EXPIRED") | Some("CANCELED"));

        TenantEntitlement {
            tenant_id: tenant_id.to_string(),
            plan_code,
            plan_name,
            max_users,
            storage_limit_bytes,
            mcp_monthly_limit,
            features,
            is_expired,
            is_suspended: matches!(tenant_status.as_str(), "SUSPENDED" | "DELETED"),
        }
    } else {
        TenantEntitlement {
            tenant_id: tenant_id.to_string(),
            plan_code: "FREE".to_string(),
            plan_name: "Free".to_string(),
            max_users: Some(10),
            storage_limit_bytes: Some(10_i64 * 1024 * 1024 * 1024),
            mcp_monthly_limit: 100,
            features: default_enterprise_features(),
            is_expired: false,
            is_suspended: false,
        }
    };

    if let Some(ref redis_client) = state.redis {
        if let Ok(json_str) = serde_json::to_string(&ent) {
            let mut conn = redis_client.clone();
            let _: Result<(), _> = redis::cmd("SETEX")
                .arg(&cache_key)
                .arg(60)
                .arg(json_str)
                .query_async(&mut conn)
                .await;
        }
    }

    Ok(ent)
}

pub async fn invalidate_entitlement_cache(state: &AppState, tenant_id: &str) {
    if let Some(ref redis_client) = state.redis {
        let mut conn = redis_client.clone();
        let _: Result<(), _> = redis::cmd("DEL")
            .arg(format!("entitlement:{tenant_id}"))
            .query_async(&mut conn)
            .await;
    }
}

/// 시스템 전역 라이선스 유효성 및 전체 테넌트 합산 활성 사용자 정원을 검증합니다.
pub async fn check_global_license_seat_quota(state: &AppState) -> Result<(), AppError> {
    let lic = get_license_status(&state.db).await?;
    if !lic.is_valid {
        return Err(AppError::Forbidden(if lic.message.is_empty() {
            "유효한 시스템 라이선스가 등록되어 있지 않거나 만료되었습니다.".to_string()
        } else {
            lic.message
        }));
    }
    if let Some(max_users) = lic.max_users.filter(|&m| m > 0) {
        if lic.current_users >= max_users as i64 {
            return Err(AppError::Forbidden(format!(
                "시스템 라이선스의 전체 최대 사용자 정원({max_users}명)을 초과했습니다. (현재 전체 활성 사용자: {}명)",
                lic.current_users
            )));
        }
    }
    Ok(())
}

pub async fn check_seat_quota(state: &AppState, tenant_id: &str) -> Result<(), AppError> {
    // 1. SaaS / On-Premise 공통: 전체 테넌트 합산 활성 사용자 vs 시스템 라이선스 정원 검증
    check_global_license_seat_quota(state).await?;

    // 2. 테넌트 상태 및 (SaaS 모드) 테넌트별 요금제 정원 검증
    let ent = get_entitlement(state, tenant_id).await?;
    if ent.is_suspended {
        return Err(AppError::Forbidden("소속 테넌트가 정지 상태입니다.".to_string()));
    }
    if ent.is_expired {
        return Err(AppError::Forbidden("구독 또는 라이선스가 만료되었습니다.".to_string()));
    }
    if state.config.deployment_mode == DeploymentMode::Saas {
        if let Some(max_users) = ent.max_users {
            let active_users: i64 = sqlx::query_scalar(
                "SELECT COUNT(*) FROM `user` WHERE `tenant_id` = ? AND `is_active` = TRUE",
            )
            .bind(tenant_id)
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
            if active_users >= max_users as i64 {
                return Err(AppError::Forbidden(format!(
                    "현재 요금제({})의 최대 사용자 정원({max_users}명)을 초과했습니다. 플랜을 업그레이드해 주세요.",
                    ent.plan_name
                )));
            }
        }
    }
    Ok(())
}

#[allow(dead_code)]
pub async fn check_storage_quota(
    state: &AppState,
    tenant_id: &str,
    add_bytes: i64,
) -> Result<(), AppError> {
    let ent = get_entitlement(state, tenant_id).await?;
    if let Some(limit) = ent.storage_limit_bytes {
        let used: i64 = sqlx::query_scalar(
            "SELECT `storage_used_bytes` FROM `tenant_usage_counters` WHERE `tenant_id` = ? LIMIT 1",
        )
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?
        .unwrap_or(0);
        if used.saturating_add(add_bytes) > limit {
            return Err(AppError::Forbidden(format!(
                "테넌트 스토리지 용량 한도({})를 초과했습니다. 플랜을 업그레이드해 주세요.",
                ent.plan_name
            )));
        }
    }
    Ok(())
}

pub async fn adjust_storage_usage(state: &AppState, tenant_id: &str, delta_bytes: i64) {
    if delta_bytes == 0 {
        return;
    }
    let _ = sqlx::query(
        "INSERT INTO `tenant_usage_counters` (`tenant_id`, `storage_used_bytes`, `mcp_month_key`)
         VALUES (?, GREATEST(0, ?), DATE_FORMAT(NOW(), '%Y-%m'))
         ON DUPLICATE KEY UPDATE `storage_used_bytes` = GREATEST(0, `storage_used_bytes` + ?)",
    )
    .bind(tenant_id)
    .bind(delta_bytes)
    .bind(delta_bytes)
    .execute(&state.db)
    .await;
}

pub async fn consume_mcp_quota(state: &AppState, tenant_id: &str) -> Result<(), AppError> {
    let ent = get_entitlement(state, tenant_id).await?;
    if ent.is_suspended || ent.is_expired {
        return Err(AppError::Forbidden("활성 구독이 없어 MCP를 사용할 수 없습니다.".to_string()));
    }
    let month_key = Utc::now().format("%Y-%m").to_string();

    let count: i64 = if let Some(ref redis_client) = state.redis {
        let mut conn = redis_client.clone();
        let rkey = format!("mcp_quota:{tenant_id}:{month_key}");
        let val: i64 = redis::cmd("INCR")
            .arg(&rkey)
            .query_async(&mut conn)
            .await
            .unwrap_or(1);
        if val == 1 {
            let _: Result<(), _> = redis::cmd("EXPIRE")
                .arg(&rkey)
                .arg(35 * 86400)
                .query_async(&mut conn)
                .await;
        }
        val
    } else {
        let _ = sqlx::query(
            "INSERT INTO `tenant_usage_counters` (`tenant_id`, `mcp_month_key`, `mcp_call_count`)
             VALUES (?, ?, 1)
             ON DUPLICATE KEY UPDATE
               `mcp_call_count` = IF(`mcp_month_key` = VALUES(`mcp_month_key`), `mcp_call_count` + 1, 1),
               `mcp_month_key` = VALUES(`mcp_month_key`)",
        )
        .bind(tenant_id)
        .bind(&month_key)
        .execute(&state.db)
        .await;

        sqlx::query_scalar::<_, i32>(
            "SELECT `mcp_call_count` FROM `tenant_usage_counters` WHERE `tenant_id` = ? LIMIT 1",
        )
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?
        .unwrap_or(1) as i64
    };

    if count > ent.mcp_monthly_limit as i64 {
        return Err(AppError::Forbidden(format!(
            "월간 MCP 호출 한도({}건)를 초과했습니다. 요금제를 업그레이드해 주세요.",
            ent.mcp_monthly_limit
        )));
    }

    // Periodically mirror Redis counter to MySQL
    if state.redis.is_some() {
        let db = state.db.clone();
        let tid = tenant_id.to_string();
        let mk = month_key;
        tokio::spawn(async move {
            let _ = sqlx::query(
                "INSERT INTO `tenant_usage_counters` (`tenant_id`, `mcp_month_key`, `mcp_call_count`)
                 VALUES (?, ?, ?)
                 ON DUPLICATE KEY UPDATE `mcp_month_key` = VALUES(`mcp_month_key`), `mcp_call_count` = VALUES(`mcp_call_count`)",
            )
            .bind(tid)
            .bind(mk)
            .bind(count as i32)
            .execute(&db)
            .await;
        });
    }

    Ok(())
}
