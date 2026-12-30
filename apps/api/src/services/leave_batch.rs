use chrono::{Datelike, FixedOffset, NaiveDate, Timelike, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{MySqlPool, Row};
use utoipa::ToSchema;

use crate::error::AppError;
use crate::services::leave_calc::{
    compute_annual_grant_minutes, compute_fiscal_period, compute_fiscal_year_for_date,
    under_one_year_month_seq_on_date,
};

pub const BATCH_CODE_ANNUAL_GRANT: &str = "LEAVE_ANNUAL_GRANT";
pub const BATCH_CODE_MONTHLY_UNDER_1Y: &str = "LEAVE_MONTHLY_UNDER_1Y";

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TenantBatchConfigDto {
    pub tenant_id: String,
    pub batch_code: String,
    pub name: String,
    pub description: String,
    pub enabled: bool,
    pub run_hour: i32,
    pub run_minute: i32,
    pub timezone: String,
    pub fiscal_start_mmdd: String,
    pub last_run_date: Option<String>,
    pub last_run_at: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateTenantBatchConfigDto {
    pub enabled: bool,
    pub run_hour: i32,
    pub run_minute: i32,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TenantBatchLogDto {
    pub id: String,
    pub tenant_id: String,
    pub batch_code: String,
    pub trigger_type: String,
    pub status: String,
    pub target_year: Option<i32>,
    pub target_count: i32,
    pub granted_count: i32,
    pub skipped_count: i32,
    pub summary_json: Option<serde_json::Value>,
    pub error_message: Option<String>,
    pub triggered_by: Option<String>,
    pub triggered_by_name: Option<String>,
    pub started_at: String,
    pub finished_at: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RunLeaveBatchRequestDto {
    pub batch_code: String,
    pub leave_year: Option<i32>,
    pub overwrite: Option<bool>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RunLeaveBatchResponseDto {
    pub log: TenantBatchLogDto,
    pub message: String,
}

pub fn batch_metadata(code: &str) -> Option<(&'static str, &'static str)> {
    match code {
        BATCH_CODE_ANNUAL_GRANT => Some((
            "회계연도 기산일 연차 일괄 부여",
            "테넌트 회계연도 기산일에 만 1년 이상 재직 사원의 연간 연차와 전년도 이월 연차를 자동 생성합니다.",
        )),
        BATCH_CODE_MONTHLY_UNDER_1Y => Some((
            "입사 1년 미만 월차 자동 부여",
            "입사 1년 미만 재직 사원에게 매월 입사일 기준일(말일 보정 포함)에 1일(소정 근로시간)의 월차를 자동 가산합니다.",
        )),
        _ => None,
    }
}

pub fn tenant_now(tz: &str) -> chrono::DateTime<FixedOffset> {
    let offset_secs = match tz.trim() {
        "UTC" => 0,
        "America/New_York" => -5 * 3600,
        "America/Los_Angeles" => -8 * 3600,
        "Asia/Tokyo" | "Asia/Seoul" | _ => 9 * 3600,
    };
    let offset = FixedOffset::east_opt(offset_secs).unwrap();
    Utc::now().with_timezone(&offset)
}

pub async fn ensure_default_batch_configs(pool: &MySqlPool, tenant_id: &str) -> Result<(), AppError> {
    for code in [BATCH_CODE_ANNUAL_GRANT, BATCH_CODE_MONTHLY_UNDER_1Y] {
        let id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT IGNORE INTO `tenant_batch_configs`
             (`id`, `tenant_id`, `batch_code`, `enabled`, `run_hour`, `run_minute`)
             VALUES (?, ?, ?, TRUE, 0, 10)",
        )
        .bind(&id)
        .bind(tenant_id)
        .bind(code)
        .execute(pool)
        .await?;
    }
    Ok(())
}

pub async fn compute_user_carry_over_minutes(
    pool: &MySqlPool,
    tenant_id: &str,
    user_id: &str,
    target_leave_year: i32,
    carry_over_enabled: bool,
    carry_over_max_minutes: i32,
) -> Result<i32, AppError> {
    if !carry_over_enabled {
        return Ok(0);
    }
    let prev_year = target_leave_year - 1;

    let granted: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`granted_minutes`), 0) AS SIGNED)
         FROM `leave_annual_grants`
         WHERE `tenant_id` = ? AND `user_id` = ? AND `leave_year` = ?",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(prev_year)
    .fetch_one(pool)
    .await?;

    let adj: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`delta_minutes`), 0) AS SIGNED)
         FROM `leave_adjustments`
         WHERE `tenant_id` = ? AND `user_id` = ? AND `leave_year` = ?",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(prev_year)
    .fetch_one(pool)
    .await?;

    let used: i64 = sqlx::query_scalar(
        "SELECT CAST(COALESCE(SUM(`minutes`), 0) AS SIGNED)
         FROM `leave_usages`
         WHERE `tenant_id` = ? AND `user_id` = ? AND `leave_year` = ?
           AND `deduct_pool` = 'ANNUAL' AND `status` IN ('CONFIRMED', 'RESERVED')",
    )
    .bind(tenant_id)
    .bind(user_id)
    .bind(prev_year)
    .fetch_one(pool)
    .await?;

    let remaining = (granted + adj - used).max(0);
    let capped = if carry_over_max_minutes > 0 {
        remaining.min(carry_over_max_minutes as i64)
    } else {
        remaining
    };
    Ok(capped as i32)
}

async fn fetch_company_and_policy(
    pool: &MySqlPool,
    tenant_id: &str,
) -> Result<(String, i32, String, bool, i32, bool), AppError> {
    let cs = sqlx::query(
        "SELECT `fiscal_start_mmdd`, `daily_work_minutes`, `timezone`
         FROM `company_settings` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(pool)
    .await?;

    let (mmdd, daily_minutes, tz) = match cs {
        Some(r) => (
            r.try_get::<String, _>("fiscal_start_mmdd")
                .unwrap_or_else(|_| "01-01".to_string()),
            r.try_get::<i32, _>("daily_work_minutes")
                .unwrap_or(480)
                .max(1),
            r.try_get::<String, _>("timezone")
                .unwrap_or_else(|_| "Asia/Seoul".to_string()),
        ),
        None => ("01-01".to_string(), 480, "Asia/Seoul".to_string()),
    };

    let lp = sqlx::query(
        "SELECT `carry_over_enabled`, `carry_over_max_minutes`, `prorate_under_one_year`
         FROM `leave_policies` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(tenant_id)
    .fetch_optional(pool)
    .await?;

    let (carry_enabled, carry_max, prorate) = match lp {
        Some(r) => (
            r.try_get::<bool, _>("carry_over_enabled").unwrap_or(false),
            r.try_get::<i32, _>("carry_over_max_minutes").unwrap_or(0),
            r.try_get::<bool, _>("prorate_under_one_year").unwrap_or(true),
        ),
        None => (false, 0, true),
    };

    Ok((mmdd, daily_minutes, tz, carry_enabled, carry_max, prorate))
}

async fn insert_batch_log(
    pool: &MySqlPool,
    tenant_id: &str,
    batch_code: &str,
    trigger_type: &str,
    status: &str,
    target_year: Option<i32>,
    target_count: i32,
    granted_count: i32,
    skipped_count: i32,
    summary_json: Option<serde_json::Value>,
    error_message: Option<String>,
    triggered_by: Option<&str>,
) -> Result<TenantBatchLogDto, AppError> {
    let id = uuid::Uuid::new_v4().to_string();
    let summary_str = summary_json.as_ref().map(|v| v.to_string());

    sqlx::query(
        "INSERT INTO `tenant_batch_logs`
         (`id`, `tenant_id`, `batch_code`, `trigger_type`, `status`, `target_year`,
          `target_count`, `granted_count`, `skipped_count`, `summary_json`, `error_message`, `triggered_by`, `finished_at`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())",
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(batch_code)
    .bind(trigger_type)
    .bind(status)
    .bind(target_year)
    .bind(target_count)
    .bind(granted_count)
    .bind(skipped_count)
    .bind(&summary_str)
    .bind(&error_message)
    .bind(triggered_by)
    .execute(pool)
    .await?;

    let row = sqlx::query(
        "SELECT l.`id`, l.`tenant_id`, l.`batch_code`, l.`trigger_type`, l.`status`, l.`target_year`,
                l.`target_count`, l.`granted_count`, l.`skipped_count`,
                CAST(l.`summary_json` AS CHAR) AS `summary_raw`, l.`error_message`,
                l.`triggered_by`, u.`name` AS `triggered_by_name`,
                DATE_FORMAT(l.`started_at`, '%Y-%m-%dT%H:%i:%sZ') AS `started_at_iso`,
                DATE_FORMAT(l.`finished_at`, '%Y-%m-%dT%H:%i:%sZ') AS `finished_at_iso`
         FROM `tenant_batch_logs` l
         LEFT JOIN `user` u ON u.`id` = l.`triggered_by`
         WHERE l.`id` = ? LIMIT 1",
    )
    .bind(&id)
    .fetch_one(pool)
    .await?;

    Ok(map_batch_log_row(&row))
}

pub fn map_batch_log_row(r: &sqlx::mysql::MySqlRow) -> TenantBatchLogDto {
    let summary_json = r
        .try_get::<Option<String>, _>("summary_raw")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok());

    TenantBatchLogDto {
        id: r.try_get("id").unwrap_or_default(),
        tenant_id: r.try_get("tenant_id").unwrap_or_default(),
        batch_code: r.try_get("batch_code").unwrap_or_default(),
        trigger_type: r.try_get("trigger_type").unwrap_or_else(|_| "AUTO".to_string()),
        status: r.try_get("status").unwrap_or_else(|_| "SUCCESS".to_string()),
        target_year: r.try_get("target_year").ok().flatten(),
        target_count: r.try_get("target_count").unwrap_or(0),
        granted_count: r.try_get("granted_count").unwrap_or(0),
        skipped_count: r.try_get("skipped_count").unwrap_or(0),
        summary_json,
        error_message: r.try_get("error_message").ok().flatten(),
        triggered_by: r.try_get("triggered_by").ok().flatten(),
        triggered_by_name: r.try_get("triggered_by_name").ok().flatten(),
        started_at: r.try_get("started_at_iso").unwrap_or_default(),
        finished_at: r.try_get("finished_at_iso").ok().flatten(),
    }
}

pub async fn execute_annual_fiscal_batch(
    pool: &MySqlPool,
    tenant_id: &str,
    leave_year: i32,
    overwrite: bool,
    trigger_type: &str,
    triggered_by: Option<&str>,
) -> Result<TenantBatchLogDto, AppError> {
    let (mmdd, daily_minutes, _tz, carry_enabled, carry_max, prorate) =
        fetch_company_and_policy(pool, tenant_id).await?;
    let (period_start, period_end) = compute_fiscal_period(leave_year, &mmdd);

    let rows = sqlx::query(
        "SELECT `id`, `hire_date` FROM `user`
         WHERE `tenant_id` = ? AND `is_active` = TRUE AND `role` <> 'PLATFORM_ADMIN'",
    )
    .bind(tenant_id)
    .fetch_all(pool)
    .await?;

    let target_count = rows.len() as i32;
    let mut granted_count = 0i32;
    let mut skipped_count = 0i32;
    let mut carry_over_users = 0i32;

    for r in rows {
        let uid: String = r.try_get("id").unwrap_or_default();
        let hire_date = r.try_get::<Option<NaiveDate>, _>("hire_date").ok().flatten();
        let (base_minutes, monthly_minutes) = compute_annual_grant_minutes(
            hire_date,
            period_start,
            period_end,
            daily_minutes,
            prorate,
        );
        let carry_over_minutes = compute_user_carry_over_minutes(
            pool,
            tenant_id,
            &uid,
            leave_year,
            carry_enabled,
            carry_max,
        )
        .await?;
        if carry_over_minutes > 0 {
            carry_over_users += 1;
        }
        let granted_minutes = base_minutes + monthly_minutes + carry_over_minutes;
        let id = uuid::Uuid::new_v4().to_string();

        if overwrite {
            sqlx::query(
                "INSERT INTO `leave_annual_grants`
                 (`id`, `tenant_id`, `user_id`, `leave_year`, `period_start`, `period_end`,
                  `base_minutes`, `monthly_minutes`, `carry_over_minutes`, `granted_minutes`, `generation_mode`, `created_by`)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AUTO_FISCAL', ?)
                 ON DUPLICATE KEY UPDATE
                   `period_start` = VALUES(`period_start`),
                   `period_end` = VALUES(`period_end`),
                   `base_minutes` = VALUES(`base_minutes`),
                   `monthly_minutes` = VALUES(`monthly_minutes`),
                   `carry_over_minutes` = VALUES(`carry_over_minutes`),
                   `granted_minutes` = VALUES(`granted_minutes`)",
            )
            .bind(&id)
            .bind(tenant_id)
            .bind(&uid)
            .bind(leave_year)
            .bind(period_start)
            .bind(period_end)
            .bind(base_minutes)
            .bind(monthly_minutes)
            .bind(carry_over_minutes)
            .bind(granted_minutes)
            .bind(triggered_by)
            .execute(pool)
            .await?;
            let _ = insert_annual_grant_log(
                pool,
                tenant_id,
                Some(&id),
                &uid,
                leave_year,
                "BATCH_FISCAL",
                "OVERWRITTEN",
                period_start,
                period_end,
                base_minutes,
                monthly_minutes,
                carry_over_minutes,
                granted_minutes,
                triggered_by,
            )
            .await;
            granted_count += 1;
        } else {
            let res = sqlx::query(
                "INSERT IGNORE INTO `leave_annual_grants`
                 (`id`, `tenant_id`, `user_id`, `leave_year`, `period_start`, `period_end`,
                  `base_minutes`, `monthly_minutes`, `carry_over_minutes`, `granted_minutes`, `generation_mode`, `created_by`)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'AUTO_FISCAL', ?)",
            )
            .bind(&id)
            .bind(tenant_id)
            .bind(&uid)
            .bind(leave_year)
            .bind(period_start)
            .bind(period_end)
            .bind(base_minutes)
            .bind(monthly_minutes)
            .bind(carry_over_minutes)
            .bind(granted_minutes)
            .bind(triggered_by)
            .execute(pool)
            .await?;
            if res.rows_affected() > 0 {
                let _ = insert_annual_grant_log(
                    pool,
                    tenant_id,
                    Some(&id),
                    &uid,
                    leave_year,
                    "BATCH_FISCAL",
                    "CREATED",
                    period_start,
                    period_end,
                    base_minutes,
                    monthly_minutes,
                    carry_over_minutes,
                    granted_minutes,
                    triggered_by,
                )
                .await;
                granted_count += 1;
            } else {
                skipped_count += 1;
            }
        }
    }

    let summary = serde_json::json!({
        "periodStart": period_start.format("%Y-%m-%d").to_string(),
        "periodEnd": period_end.format("%Y-%m-%d").to_string(),
        "carryOverEnabled": carry_enabled,
        "carryOverUsers": carry_over_users,
        "overwrite": overwrite,
    });

    insert_batch_log(
        pool,
        tenant_id,
        BATCH_CODE_ANNUAL_GRANT,
        trigger_type,
        "SUCCESS",
        Some(leave_year),
        target_count,
        granted_count,
        skipped_count,
        Some(summary),
        None,
        triggered_by,
    )
    .await
}

pub async fn execute_monthly_under_1y_batch(
    pool: &MySqlPool,
    tenant_id: &str,
    target_date: NaiveDate,
    trigger_type: &str,
    triggered_by: Option<&str>,
) -> Result<TenantBatchLogDto, AppError> {
    let (mmdd, daily_minutes, _tz, _carry_enabled, _carry_max, _prorate) =
        fetch_company_and_policy(pool, tenant_id).await?;
    let leave_year = compute_fiscal_year_for_date(target_date, &mmdd);
    let (period_start, period_end) = compute_fiscal_period(leave_year, &mmdd);

    let rows = sqlx::query(
        "SELECT `id`, `hire_date` FROM `user`
         WHERE `tenant_id` = ? AND `is_active` = TRUE AND `hire_date` IS NOT NULL AND `role` <> 'PLATFORM_ADMIN'",
    )
    .bind(tenant_id)
    .fetch_all(pool)
    .await?;

    let mut target_count = 0i32;
    let mut granted_count = 0i32;
    let mut skipped_count = 0i32;

    for r in rows {
        let uid: String = r.try_get("id").unwrap_or_default();
        let Some(hire_date) = r.try_get::<Option<NaiveDate>, _>("hire_date").ok().flatten() else {
            continue;
        };

        let Some(month_seq) = under_one_year_month_seq_on_date(hire_date, target_date) else {
            continue;
        };

        target_count += 1;
        let log_id = uuid::Uuid::new_v4().to_string();
        let res = sqlx::query(
            "INSERT IGNORE INTO `leave_monthly_grant_logs`
             (`id`, `tenant_id`, `user_id`, `month_seq`, `grant_date`, `leave_year`, `granted_minutes`)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&log_id)
        .bind(tenant_id)
        .bind(&uid)
        .bind(month_seq)
        .bind(target_date)
        .bind(leave_year)
        .bind(daily_minutes)
        .execute(pool)
        .await?;

        if res.rows_affected() > 0 {
            let grant_id = uuid::Uuid::new_v4().to_string();
            sqlx::query(
                "INSERT INTO `leave_annual_grants`
                 (`id`, `tenant_id`, `user_id`, `leave_year`, `period_start`, `period_end`,
                  `base_minutes`, `monthly_minutes`, `carry_over_minutes`, `granted_minutes`, `generation_mode`, `created_by`)
                 VALUES (?, ?, ?, ?, ?, ?, 0, ?, 0, ?, 'AUTO_FISCAL', ?)
                 ON DUPLICATE KEY UPDATE
                   `monthly_minutes` = `monthly_minutes` + VALUES(`monthly_minutes`),
                   `granted_minutes` = `granted_minutes` + VALUES(`granted_minutes`)",
            )
            .bind(&grant_id)
            .bind(tenant_id)
            .bind(&uid)
            .bind(leave_year)
            .bind(period_start)
            .bind(period_end)
            .bind(daily_minutes)
            .bind(daily_minutes)
            .bind(triggered_by)
            .execute(pool)
            .await?;
            let _ = insert_annual_grant_log(
                pool,
                tenant_id,
                Some(&grant_id),
                &uid,
                leave_year,
                "BATCH_MONTHLY",
                "MONTHLY_ACCRUED",
                period_start,
                period_end,
                0,
                daily_minutes,
                0,
                daily_minutes,
                triggered_by,
            )
            .await;
            granted_count += 1;
        } else {
            skipped_count += 1;
        }
    }

    let summary = serde_json::json!({
        "targetDate": target_date.format("%Y-%m-%d").to_string(),
        "dailyWorkMinutes": daily_minutes,
    });

    insert_batch_log(
        pool,
        tenant_id,
        BATCH_CODE_MONTHLY_UNDER_1Y,
        trigger_type,
        "SUCCESS",
        Some(leave_year),
        target_count,
        granted_count,
        skipped_count,
        Some(summary),
        None,
        triggered_by,
    )
    .await
}

pub async fn insert_annual_grant_log(
    pool: &MySqlPool,
    tenant_id: &str,
    grant_id: Option<&str>,
    user_id: &str,
    leave_year: i32,
    source: &str,
    action: &str,
    period_start: NaiveDate,
    period_end: NaiveDate,
    base_minutes: i32,
    monthly_minutes: i32,
    carry_over_minutes: i32,
    granted_minutes: i32,
    actor_user_id: Option<&str>,
) -> Result<(), AppError> {
    let log_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `leave_annual_grant_logs`
         (`id`, `tenant_id`, `grant_id`, `user_id`, `leave_year`, `source`, `action`,
          `period_start`, `period_end`, `base_minutes`, `monthly_minutes`, `carry_over_minutes`,
          `granted_minutes`, `actor_user_id`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&log_id)
    .bind(tenant_id)
    .bind(grant_id)
    .bind(user_id)
    .bind(leave_year)
    .bind(source)
    .bind(action)
    .bind(period_start)
    .bind(period_end)
    .bind(base_minutes)
    .bind(monthly_minutes)
    .bind(carry_over_minutes)
    .bind(granted_minutes)
    .bind(actor_user_id)
    .execute(pool)
    .await?;
    Ok(())
}

pub async fn run_due_leave_batches(pool: &MySqlPool) {
    let tenants = match sqlx::query("SELECT `id` FROM `tenants` WHERE `status` = 'ACTIVE'")
        .fetch_all(pool)
        .await
    {
        Ok(rows) => rows,
        Err(e) => {
            tracing::debug!("run_due_leave_batches failed to load tenants: {}", e);
            return;
        }
    };

    for t in tenants {
        let tenant_id: String = t.try_get("id").unwrap_or_default();
        if tenant_id.is_empty() {
            continue;
        }
        let _ = ensure_default_batch_configs(pool, &tenant_id).await;

        let Ok((mmdd, _daily, tz, _ce, _cm, _pr)) = fetch_company_and_policy(pool, &tenant_id).await else {
            continue;
        };
        let local_now = tenant_now(&tz);
        let local_date = local_now.date_naive();
        let now_minutes = (local_now.hour() as i32) * 60 + (local_now.minute() as i32);

        let Ok(cfgs) = sqlx::query(
            "SELECT `batch_code`, `enabled`, `run_hour`, `run_minute`, `last_run_date`
             FROM `tenant_batch_configs`
             WHERE `tenant_id` = ? AND `enabled` = TRUE",
        )
        .bind(&tenant_id)
        .fetch_all(pool)
        .await
        else {
            continue;
        };

        for c in cfgs {
            let code: String = c.try_get("batch_code").unwrap_or_default();
            let run_hour: i32 = c.try_get::<i8, _>("run_hour").unwrap_or(0) as i32;
            let run_minute: i32 = c.try_get::<i8, _>("run_minute").unwrap_or(10) as i32;
            let last_run_date: Option<NaiveDate> =
                c.try_get::<Option<NaiveDate>, _>("last_run_date").ok().flatten();

            if now_minutes < run_hour * 60 + run_minute {
                continue;
            }
            if last_run_date == Some(local_date) {
                continue;
            }

            if code == BATCH_CODE_ANNUAL_GRANT {
                let today_mmdd = local_date.format("%m-%d").to_string();
                if today_mmdd != mmdd {
                    continue;
                }
            }

            // Claim today's execution atomically
            let claimed = sqlx::query(
                "UPDATE `tenant_batch_configs`
                 SET `last_run_date` = ?, `last_run_at` = NOW()
                 WHERE `tenant_id` = ? AND `batch_code` = ?
                   AND (`last_run_date` IS NULL OR `last_run_date` < ?)",
            )
            .bind(local_date)
            .bind(&tenant_id)
            .bind(&code)
            .bind(local_date)
            .execute(pool)
            .await
            .map(|r| r.rows_affected() > 0)
            .unwrap_or(false);

            if !claimed {
                continue;
            }

            let res = match code.as_str() {
                BATCH_CODE_ANNUAL_GRANT => {
                    execute_annual_fiscal_batch(
                        pool,
                        &tenant_id,
                        local_date.year(),
                        false,
                        "AUTO",
                        None,
                    )
                    .await
                }
                BATCH_CODE_MONTHLY_UNDER_1Y => {
                    execute_monthly_under_1y_batch(pool, &tenant_id, local_date, "AUTO", None).await
                }
                _ => continue,
            };

            if let Err(err) = res {
                let _ = insert_batch_log(
                    pool,
                    &tenant_id,
                    &code,
                    "AUTO",
                    "FAILED",
                    Some(local_date.year()),
                    0,
                    0,
                    0,
                    None,
                    Some(err.to_string()),
                    None,
                )
                .await;
            }
        }
    }
}
