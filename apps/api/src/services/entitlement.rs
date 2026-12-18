use crate::config::DeploymentMode;
use crate::error::AppError;
use crate::services::license::get_license_status;
use crate::state::AppState;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use utoipa::ToSchema;

static MCP_INVOCATION_DEDUP: OnceLock<Mutex<HashMap<String, Instant>>> = OnceLock::new();
const MCP_INVOCATION_DEDUP_TTL: Duration = Duration::from_secs(60);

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

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ServiceStorageUsageDto {
    pub service_code: String,
    pub used_bytes: i64,
    pub file_count: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TenantStorageBreakdownDto {
    pub tenant_id: String,
    pub limit_bytes: Option<i64>,
    pub used_bytes: i64,
    pub mail_used_bytes: i64,
    pub non_mail_used_bytes: i64,
    pub mailbox_quota_total_bytes: i64,
    pub effective_allocated_bytes: i64,
    pub remaining_bytes: Option<i64>,
    pub is_over_allocated: bool,
    pub active_user_count: i64,
    pub storage_override_mode: String,
    pub storage_override_bytes: Option<i64>,
    pub services: Vec<ServiceStorageUsageDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TenantStorageReconcileResult {
    pub tenant_id: String,
    pub mail_used_bytes: i64,
    pub mail_file_count: i64,
    pub total_used_bytes: i64,
    pub reconciled_at: String,
}

fn default_enterprise_features() -> HashMap<String, bool> {
    HashMap::from([
        ("dashboard".to_string(), true),
        ("mail".to_string(), true),
        ("calendar".to_string(), true),
        ("contacts".to_string(), true),
        ("drive".to_string(), true),
        ("kanban".to_string(), true),
        ("board".to_string(), true),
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
                CAST(ts.`storage_override_mode` AS CHAR) AS `storage_override_mode`,
                ts.`storage_override_bytes`,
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

    let mut ent = if let Some(r) = row {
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
        let override_mode: String = r
            .try_get::<Option<String>, _>("storage_override_mode")
            .ok()
            .flatten()
            .unwrap_or_else(|| "INHERIT".to_string());
        let override_bytes: Option<i64> = r.try_get("storage_override_bytes").ok().flatten();
        let storage_limit_bytes = match override_mode.as_str() {
            "UNLIMITED" => None,
            "TOTAL" => override_bytes,
            "PER_USER" => override_bytes.map(|u| u.saturating_mul(seat_count.max(1))),
            _ => total_limit.or_else(|| per_user_limit.map(|u| u.saturating_mul(seat_count.max(1)))),
        };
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

    if state.config.deployment_mode == DeploymentMode::Onprem {
        let lic = get_license_status(&state.db).await?;
        ent.max_users = lic.max_users.filter(|&m| m > 0);
        ent.is_expired = ent.is_expired || !lic.is_valid;
    }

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

pub fn is_drive_quota_exceeded(used_bytes: i64, quota_bytes: Option<i64>, add_bytes: i64) -> bool {
    if add_bytes <= 0 {
        return false;
    }
    if let Some(limit) = quota_bytes {
        return used_bytes.saturating_add(add_bytes) > limit;
    }
    false
}

pub async fn check_drive_upload_quotas(
    state: &AppState,
    tenant_id: &str,
    user_id: &str,
    add_bytes: i64,
) -> Result<(), AppError> {
    let row = sqlx::query(
        "SELECT `drive_quota_bytes`, `drive_used_bytes` FROM `user` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(user_id)
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?;

    if let Some(r) = row {
        let quota: Option<i64> = r.try_get("drive_quota_bytes").ok().flatten();
        let used: i64 = r.try_get("drive_used_bytes").unwrap_or(0);
        if is_drive_quota_exceeded(used, quota, add_bytes) {
            return Err(AppError::Forbidden(
                "사용자 개인 드라이브 할당 용량을 초과했습니다.".to_string(),
            ));
        }
    }

    check_storage_quota(state, tenant_id, add_bytes).await?;
    Ok(())
}

pub async fn adjust_user_drive_used_bytes(
    db: &sqlx::MySqlPool,
    tenant_id: &str,
    user_id: &str,
    delta_bytes: i64,
) {
    if delta_bytes == 0 {
        return;
    }
    let _ = sqlx::query(
        "UPDATE `user`
         SET `drive_used_bytes` = GREATEST(0, `drive_used_bytes` + ?)
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(delta_bytes)
    .bind(user_id)
    .bind(tenant_id)
    .execute(db)
    .await;
}

pub async fn adjust_service_storage_usage_db(
    db: &sqlx::MySqlPool,
    tenant_id: &str,
    service_code: &str,
    delta_bytes: i64,
    delta_files: i64,
) {
    if delta_bytes == 0 && delta_files == 0 {
        return;
    }
    let code = service_code.trim().to_uppercase();
    if code.is_empty() {
        return;
    }
    if let Ok(mut tx) = db.begin().await {
        let _ = sqlx::query(
            "INSERT INTO `tenant_service_storage` (`tenant_id`, `service_code`, `used_bytes`, `file_count`)
             VALUES (?, ?, GREATEST(0, ?), GREATEST(0, ?))
             ON DUPLICATE KEY UPDATE
               `used_bytes` = GREATEST(0, `used_bytes` + ?),
               `file_count` = GREATEST(0, `file_count` + ?)",
        )
        .bind(tenant_id)
        .bind(&code)
        .bind(delta_bytes)
        .bind(delta_files)
        .bind(delta_bytes)
        .bind(delta_files)
        .execute(&mut *tx)
        .await;

        let _ = sqlx::query(
            "INSERT INTO `tenant_usage_counters` (`tenant_id`, `storage_used_bytes`, `mcp_month_key`)
             VALUES (?, GREATEST(0, ?), DATE_FORMAT(NOW(), '%Y-%m'))
             ON DUPLICATE KEY UPDATE `storage_used_bytes` = GREATEST(0, `storage_used_bytes` + ?)",
        )
        .bind(tenant_id)
        .bind(delta_bytes)
        .bind(delta_bytes)
        .execute(&mut *tx)
        .await;

        let _ = tx.commit().await;
    }
}

pub async fn adjust_service_storage_usage(
    state: &AppState,
    tenant_id: &str,
    service_code: &str,
    delta_bytes: i64,
    delta_files: i64,
) {
    adjust_service_storage_usage_db(&state.db, tenant_id, service_code, delta_bytes, delta_files).await;
}

pub async fn get_tenant_storage_breakdown(
    state: &AppState,
    tenant_id: &str,
) -> Result<TenantStorageBreakdownDto, AppError> {
    let ent = get_entitlement(state, tenant_id).await?;
    let used_bytes: i64 = sqlx::query_scalar(
        "SELECT `storage_used_bytes` FROM `tenant_usage_counters` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?
    .unwrap_or(0);

    let sub_row = sqlx::query(
        "SELECT CAST(`storage_override_mode` AS CHAR) AS `storage_override_mode`, `storage_override_bytes`
         FROM `tenant_subscriptions` WHERE `tenant_id` = ? ORDER BY `created_at` DESC LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?;

    let (storage_override_mode, storage_override_bytes) = if let Some(r) = sub_row {
        (
            r.try_get::<Option<String>, _>("storage_override_mode")
                .ok()
                .flatten()
                .unwrap_or_else(|| "INHERIT".to_string()),
            r.try_get("storage_override_bytes").ok().flatten(),
        )
    } else {
        ("INHERIT".to_string(), None)
    };

    let rows = sqlx::query(
        "SELECT `service_code`, `used_bytes`, `file_count`
         FROM `tenant_service_storage` WHERE `tenant_id` = ? ORDER BY `used_bytes` DESC",
    )
    .bind(tenant_id)
    .fetch_all(&state.db)
    .await?;

    let services: Vec<ServiceStorageUsageDto> = rows
        .into_iter()
        .map(|r| ServiceStorageUsageDto {
            service_code: r.try_get("service_code").unwrap_or_default(),
            used_bytes: r.try_get("used_bytes").unwrap_or(0),
            file_count: r.try_get("file_count").unwrap_or(0),
        })
        .collect();

    let mail_used_bytes: i64 = services
        .iter()
        .find(|s| s.service_code == "MAIL")
        .map(|s| s.used_bytes)
        .unwrap_or(0);
    let non_mail_used_bytes: i64 = services
        .iter()
        .filter(|s| s.service_code != "MAIL")
        .map(|s| s.used_bytes)
        .sum();

    let user_agg = sqlx::query(
        "SELECT CAST(COUNT(*) AS SIGNED) AS `cnt`,
                CAST(COALESCE(SUM(`mailbox_quota_mb`), 0) AS SIGNED) AS `quota_mb`
         FROM `user` WHERE `tenant_id` = ? AND `is_active` = TRUE",
    )
    .bind(tenant_id)
    .fetch_one(&state.db)
    .await?;
    let active_user_count: i64 = user_agg.try_get("cnt").unwrap_or(0);
    let mailbox_quota_total_bytes: i64 =
        user_agg.try_get::<i64, _>("quota_mb").unwrap_or(0).saturating_mul(1024 * 1024);

    let effective_allocated_bytes = mailbox_quota_total_bytes
        .max(mail_used_bytes)
        .saturating_add(non_mail_used_bytes);
    let remaining_bytes = ent
        .storage_limit_bytes
        .map(|limit| (limit - effective_allocated_bytes).max(0));
    let is_over_allocated = ent
        .storage_limit_bytes
        .is_some_and(|limit| effective_allocated_bytes > limit);

    Ok(TenantStorageBreakdownDto {
        tenant_id: tenant_id.to_string(),
        limit_bytes: ent.storage_limit_bytes,
        used_bytes,
        mail_used_bytes,
        non_mail_used_bytes,
        mailbox_quota_total_bytes,
        effective_allocated_bytes,
        remaining_bytes,
        is_over_allocated,
        active_user_count,
        storage_override_mode,
        storage_override_bytes,
        services,
    })
}

/// 방안 B(엄격한 예약 기준): 변경 후 예상 메일함 배정 합계가 테넌트 통합 한도를 초과하는지 검증합니다.
pub async fn check_mailbox_quota_allocation(
    state: &AppState,
    tenant_id: &str,
    projected_mailbox_total_bytes: i64,
) -> Result<(), AppError> {
    let breakdown = get_tenant_storage_breakdown(state, tenant_id).await?;
    if let Some(limit) = breakdown.limit_bytes {
        let projected_effective = projected_mailbox_total_bytes
            .max(breakdown.mail_used_bytes)
            .saturating_add(breakdown.non_mail_used_bytes);
        if projected_effective > limit {
            let max_for_mail_mb = ((limit - breakdown.non_mail_used_bytes).max(0)) / (1024 * 1024);
            return Err(AppError::BadRequest(format!(
                "테넌트 전체 할당 용량을 초과하여 메일함을 배정할 수 없습니다. (타 서비스 사용량 제외 메일함 최대 배정 가능 합계: {max_for_mail_mb} MB). 용량을 줄이거나 요금제(플랜)를 업그레이드해 주세요."
            )));
        }
    }
    Ok(())
}

pub async fn consume_mcp_quota_with_dedup(
    state: &AppState,
    tenant_id: &str,
    invocation_id: Option<&str>,
) -> Result<(), AppError> {
    let valid_inv_id = invocation_id
        .map(str::trim)
        .filter(|id| id.len() >= 8 && id.len() <= 128);

    let Some(inv_id) = valid_inv_id else {
        return consume_mcp_quota(state, tenant_id).await;
    };

    let dedup_key = format!("mcp_inv:{tenant_id}:{inv_id}");
    if let Some(ref redis_client) = state.redis {
        let mut conn = redis_client.clone();
        let acquired: Option<String> = redis::cmd("SET")
            .arg(&dedup_key)
            .arg("1")
            .arg("NX")
            .arg("EX")
            .arg(MCP_INVOCATION_DEDUP_TTL.as_secs())
            .query_async(&mut conn)
            .await
            .unwrap_or_else(|_| Some("OK".to_string()));

        if acquired.is_none() {
            return Ok(());
        }

        if let Err(err) = consume_mcp_quota(state, tenant_id).await {
            let _: Result<(), _> = redis::cmd("DEL")
                .arg(&dedup_key)
                .query_async(&mut conn)
                .await;
            return Err(err);
        }
        return Ok(());
    }

    let cache = MCP_INVOCATION_DEDUP.get_or_init(|| Mutex::new(HashMap::new()));
    let now = Instant::now();
    {
        let mut guard = cache.lock().unwrap_or_else(|e| e.into_inner());
        if guard.len() > 2048 {
            guard.retain(|_, exp| *exp > now);
        }
        if let Some(exp) = guard.get(&dedup_key) {
            if *exp > now {
                return Ok(());
            }
        }
        guard.insert(dedup_key.clone(), now + MCP_INVOCATION_DEDUP_TTL);
    }

    if let Err(err) = consume_mcp_quota(state, tenant_id).await {
        let mut guard = cache.lock().unwrap_or_else(|e| e.into_inner());
        guard.remove(&dedup_key);
        return Err(err);
    }
    Ok(())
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
        let mut val: i64 = redis::cmd("INCR")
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

            // Redis 재시작/만료 시 같은 월의 MySQL 기존 카운트를 복구하여 덮어쓰기 방지
            if let Ok(Some(existing_count)) = sqlx::query_scalar::<_, i32>(
                "SELECT `mcp_call_count` FROM `tenant_usage_counters` WHERE `tenant_id` = ? AND `mcp_month_key` = ? LIMIT 1",
            )
            .bind(tenant_id)
            .bind(&month_key)
            .fetch_optional(&state.db)
            .await
            {
                if existing_count > 0 {
                    val = redis::cmd("INCRBY")
                        .arg(&rkey)
                        .arg(existing_count)
                        .query_async(&mut conn)
                        .await
                        .unwrap_or(existing_count as i64 + 1);
                }
            }
        }
        val
    } else {
        sqlx::query(
            "INSERT INTO `tenant_usage_counters` (`tenant_id`, `mcp_month_key`, `mcp_call_count`)
             VALUES (?, ?, 1)
             ON DUPLICATE KEY UPDATE
               `mcp_call_count` = IF(`mcp_month_key` = VALUES(`mcp_month_key`), `mcp_call_count` + 1, 1),
               `mcp_month_key` = VALUES(`mcp_month_key`)",
        )
        .bind(tenant_id)
        .bind(&month_key)
        .execute(&state.db)
        .await?;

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

    // Mirror Redis counter to MySQL synchronously so dashboard reflects updates immediately
    if state.redis.is_some() {
        if let Err(err) = sqlx::query(
            "INSERT INTO `tenant_usage_counters` (`tenant_id`, `mcp_month_key`, `mcp_call_count`)
             VALUES (?, ?, ?)
             ON DUPLICATE KEY UPDATE
               `mcp_call_count` = IF(`mcp_month_key` = VALUES(`mcp_month_key`), GREATEST(`mcp_call_count`, VALUES(`mcp_call_count`)), VALUES(`mcp_call_count`)),
               `mcp_month_key` = VALUES(`mcp_month_key`)",
        )
        .bind(tenant_id)
        .bind(&month_key)
        .bind(count as i32)
        .execute(&state.db)
        .await
        {
            tracing::warn!(tenant_id = %tenant_id, error = %err, "Failed to mirror MCP call count to MySQL");
        }
    }

    Ok(())
}

/// 특정 테넌트의 메일 논리적 보유 용량을 재산정하고 전체 서비스 합계를 동기화합니다.
/// 하루에 한 번만 실행 가능하도록 `tenant_usage_counters.last_reconciled_at` 날짜를 검증합니다.
pub async fn reconcile_tenant_storage(
    db: &sqlx::MySqlPool,
    storage: &crate::services::storage::StorageService,
    tenant_id: &str,
) -> Result<TenantStorageReconcileResult, AppError> {
    let last_run: Option<chrono::NaiveDateTime> = sqlx::query_scalar(
        "SELECT `last_reconciled_at` FROM `tenant_usage_counters` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(db)
    .await?
    .flatten();

    let already_today: bool = sqlx::query_scalar::<_, Option<i32>>(
        "SELECT IF(DATE(`last_reconciled_at`) = CURDATE(), 1, 0)
         FROM `tenant_usage_counters` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(db)
    .await?
    .flatten()
    .unwrap_or(0)
        == 1;

    if already_today {
        let last_str = last_run
            .map(|dt| dt.format("%Y-%m-%d %H:%M:%S").to_string())
            .unwrap_or_else(|| "오늘".to_string());
        return Err(AppError::BadRequest(format!(
            "용량 재산정은 하루에 한 번만 실행할 수 있습니다. (오늘 이미 실행됨: {last_str})"
        )));
    }

    let rows = sqlx::query(
        "SELECT um.`message_id`,
                CAST(COUNT(*) AS SIGNED) AS `copy_count`,
                mm.`raw_file_path`,
                COALESCE(att.`att_bytes`, 0) AS `att_bytes`
         FROM `user_mail` um
         INNER JOIN `mail_message` mm ON mm.`id` = um.`message_id`
         LEFT JOIN (
             SELECT `message_id`, CAST(SUM(`size_bytes`) AS SIGNED) AS `att_bytes`
             FROM `mail_attachment`
             GROUP BY `message_id`
         ) att ON att.`message_id` = um.`message_id`
         WHERE um.`tenant_id` = ?
         GROUP BY um.`message_id`, mm.`raw_file_path`, att.`att_bytes`",
    )
    .bind(tenant_id)
    .fetch_all(db)
    .await?;

    let mut mail_used_bytes: i64 = 0;
    let mut mail_file_count: i64 = 0;

    for r in rows {
        let copy_count: i64 = r.try_get("copy_count").unwrap_or(0);
        let raw_path: String = r.try_get("raw_file_path").unwrap_or_default();
        let att_bytes: i64 = r.try_get("att_bytes").unwrap_or(0);
        let eml_bytes: i64 = if raw_path.is_empty() {
            0
        } else {
            i64::try_from(storage.head_object_size(&raw_path).await).unwrap_or(0)
        };
        let msg_bytes = eml_bytes + att_bytes;
        mail_used_bytes = mail_used_bytes.saturating_add(msg_bytes.saturating_mul(copy_count));
        mail_file_count = mail_file_count.saturating_add(copy_count);
    }

    let mut tx = db.begin().await?;
    sqlx::query(
        "INSERT INTO `tenant_service_storage` (`tenant_id`, `service_code`, `used_bytes`, `file_count`)
         VALUES (?, 'MAIL', ?, ?)
         ON DUPLICATE KEY UPDATE
           `used_bytes` = VALUES(`used_bytes`),
           `file_count` = VALUES(`file_count`)",
    )
    .bind(tenant_id)
    .bind(mail_used_bytes)
    .bind(mail_file_count)
    .execute(&mut *tx)
    .await?;

    let drive_row = sqlx::query(
        "SELECT COALESCE(CAST(SUM(`size_bytes`) AS SIGNED), 0) AS `used_bytes`,
                CAST(COUNT(*) AS SIGNED) AS `file_count`
         FROM `drive_items`
         WHERE `tenant_id` = ? AND `item_type` = 'FILE'",
    )
    .bind(tenant_id)
    .fetch_one(&mut *tx)
    .await?;
    let drive_used_bytes: i64 = drive_row.try_get("used_bytes").unwrap_or(0);
    let drive_file_count: i64 = drive_row.try_get("file_count").unwrap_or(0);

    sqlx::query(
        "INSERT INTO `tenant_service_storage` (`tenant_id`, `service_code`, `used_bytes`, `file_count`)
         VALUES (?, 'DRIVE', ?, ?)
         ON DUPLICATE KEY UPDATE
           `used_bytes` = VALUES(`used_bytes`),
           `file_count` = VALUES(`file_count`)",
    )
    .bind(tenant_id)
    .bind(drive_used_bytes)
    .bind(drive_file_count)
    .execute(&mut *tx)
    .await?;

    let total_used_bytes: i64 = sqlx::query_scalar(
        "SELECT COALESCE(CAST(SUM(`used_bytes`) AS SIGNED), 0)
         FROM `tenant_service_storage` WHERE `tenant_id` = ?",
    )
    .bind(tenant_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query(
        "INSERT INTO `tenant_usage_counters` (`tenant_id`, `storage_used_bytes`, `mcp_month_key`, `last_reconciled_at`)
         VALUES (?, ?, DATE_FORMAT(NOW(), '%Y-%m'), NOW())
         ON DUPLICATE KEY UPDATE
           `storage_used_bytes` = VALUES(`storage_used_bytes`),
           `last_reconciled_at` = NOW()",
    )
    .bind(tenant_id)
    .bind(total_used_bytes)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    Ok(TenantStorageReconcileResult {
        tenant_id: tenant_id.to_string(),
        mail_used_bytes,
        mail_file_count,
        total_used_bytes,
        reconciled_at: Utc::now().to_rfc3339(),
    })
}

/// 서버 기동 시 하루 1회만 전체 테넌트의 초기/일일 용량 정합성을 자동 보정합니다.
pub async fn reconcile_all_tenants_daily(
    db: &sqlx::MySqlPool,
    storage: &crate::services::storage::StorageService,
) {
    let today_key: String = sqlx::query_scalar("SELECT DATE_FORMAT(CURDATE(), '%Y-%m-%d')")
        .fetch_one(db)
        .await
        .unwrap_or_else(|_| Utc::now().format("%Y-%m-%d").to_string());

    let last_date: Option<String> = sqlx::query_scalar(
        "SELECT `value` FROM `system_settings` WHERE `key` = 'STORAGE_DAILY_RECONCILE_DATE' LIMIT 1",
    )
    .fetch_optional(db)
    .await
    .ok()
    .flatten();

    if last_date.as_deref() == Some(today_key.as_str()) {
        tracing::info!("[StorageReconcile] 오늘({today_key}) 이미 일일 용량 산정이 실행되어 건너뜁니다.");
        return;
    }

    let tenant_ids: Vec<String> = sqlx::query_scalar(
        "SELECT `id` FROM `tenants` WHERE `status` <> 'DELETED'",
    )
    .fetch_all(db)
    .await
    .unwrap_or_default();

    let mut updated_count = 0usize;
    for tid in tenant_ids {
        if reconcile_tenant_storage(db, storage, &tid).await.is_ok() {
            updated_count += 1;
        }
    }

    let _ = sqlx::query(
        "INSERT INTO `system_settings` (`key`, `value`, `category`, `value_type`, `description`, `restart_required`)
         VALUES ('STORAGE_DAILY_RECONCILE_DATE', ?, 'STORAGE', 'string', '일일 통합 스토리지 용량 재산정 마지막 실행 일자', 'NONE')
         ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)",
    )
    .bind(&today_key)
    .execute(db)
    .await;

    tracing::info!("[StorageReconcile] 일일 용량 재산정 완료 ({today_key}, 갱신 테넌트: {updated_count}개)");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_is_drive_quota_exceeded() {
        assert!(!is_drive_quota_exceeded(100, None, 1_000_000));
        assert!(!is_drive_quota_exceeded(100, Some(500), 400));
        assert!(is_drive_quota_exceeded(100, Some(500), 401));
        assert!(!is_drive_quota_exceeded(500, Some(500), 0));
    }
}
