use axum::{
    extract::{Path, Query, State},
    Json,
};
use chrono::Datelike;
use serde::Deserialize;
use sqlx::Row;

use crate::error::AppError;
use crate::middleware::auth::AdminUser;
use crate::services::distributed_lock::DistributedLockGuard;
use std::time::Duration;
use crate::services::leave_batch::{
    batch_metadata, ensure_default_batch_configs, execute_annual_fiscal_batch,
    execute_monthly_under_1y_batch, map_batch_log_row, tenant_now, RunLeaveBatchRequestDto,
    RunLeaveBatchResponseDto, TenantBatchConfigDto, TenantBatchLogDto, UpdateTenantBatchConfigDto,
    BATCH_CODE_ANNUAL_GRANT, BATCH_CODE_MONTHLY_UNDER_1Y,
};
use crate::AppState;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ListBatchLogsQuery {
    pub batch_code: Option<String>,
    pub limit: Option<i64>,
}

#[utoipa::path(
    get,
    path = "/api/admin/batches",
    tag = "Batch",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "테넌트 배치 설정 목록 조회", body = Vec<TenantBatchConfigDto>))
)]
pub async fn list_batch_configs(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<TenantBatchConfigDto>>, AppError> {
    ensure_default_batch_configs(&state.db, &admin.tenant_id).await?;

    let cs = sqlx::query(
        "SELECT `timezone`, `fiscal_start_mmdd` FROM `company_settings` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?;

    let (timezone, fiscal_start_mmdd) = match cs {
        Some(r) => (
            r.try_get::<String, _>("timezone")
                .unwrap_or_else(|_| "Asia/Seoul".to_string()),
            r.try_get::<String, _>("fiscal_start_mmdd")
                .unwrap_or_else(|_| "01-01".to_string()),
        ),
        None => ("Asia/Seoul".to_string(), "01-01".to_string()),
    };

    let rows = sqlx::query(
        "SELECT `tenant_id`, `batch_code`, `enabled`, `run_hour`, `run_minute`,
                DATE_FORMAT(`last_run_date`, '%Y-%m-%d') AS `last_run_date_str`,
                DATE_FORMAT(`last_run_at`, '%Y-%m-%dT%H:%i:%sZ') AS `last_run_at_iso`,
                DATE_FORMAT(`updated_at`, '%Y-%m-%dT%H:%i:%sZ') AS `updated_at_iso`
         FROM `tenant_batch_configs`
         WHERE `tenant_id` = ?
         ORDER BY `batch_code` ASC",
    )
    .bind(&admin.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let mut out = Vec::new();
    for r in rows {
        let code: String = r.try_get("batch_code").unwrap_or_default();
        let Some((name, description)) = batch_metadata(&code) else {
            continue;
        };
        out.push(TenantBatchConfigDto {
            tenant_id: r.try_get("tenant_id").unwrap_or_default(),
            batch_code: code,
            name: name.to_string(),
            description: description.to_string(),
            enabled: r.try_get::<bool, _>("enabled").unwrap_or(true),
            run_hour: r.try_get::<i8, _>("run_hour").unwrap_or(0) as i32,
            run_minute: r.try_get::<i8, _>("run_minute").unwrap_or(10) as i32,
            timezone: timezone.clone(),
            fiscal_start_mmdd: fiscal_start_mmdd.clone(),
            last_run_date: r.try_get("last_run_date_str").ok().flatten(),
            last_run_at: r.try_get("last_run_at_iso").ok().flatten(),
            updated_at: r.try_get("updated_at_iso").ok().flatten(),
        });
    }

    Ok(Json(out))
}

#[utoipa::path(
    put,
    path = "/api/admin/batches/{code}",
    tag = "Batch",
    security(("bearerAuth" = [])),
    request_body = UpdateTenantBatchConfigDto,
    responses((status = 200, description = "테넌트 배치 설정 수정", body = TenantBatchConfigDto))
)]
pub async fn update_batch_config(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(code): Path<String>,
    Json(dto): Json<UpdateTenantBatchConfigDto>,
) -> Result<Json<TenantBatchConfigDto>, AppError> {
    let Some((name, description)) = batch_metadata(&code) else {
        return Err(AppError::BadRequest(format!("지원하지 않는 배치 코드입니다: {code}")));
    };
    if !(0..=23).contains(&dto.run_hour) || !(0..=59).contains(&dto.run_minute) {
        return Err(AppError::BadRequest(
            "실행 시각은 0~23시, 0~59분 범위여야 합니다.".to_string(),
        ));
    }

    ensure_default_batch_configs(&state.db, &admin.tenant_id).await?;

    sqlx::query(
        "UPDATE `tenant_batch_configs`
         SET `enabled` = ?, `run_hour` = ?, `run_minute` = ?, `updated_by` = ?
         WHERE `tenant_id` = ? AND `batch_code` = ?",
    )
    .bind(dto.enabled)
    .bind(dto.run_hour)
    .bind(dto.run_minute)
    .bind(&admin.id)
    .bind(&admin.tenant_id)
    .bind(&code)
    .execute(&state.db)
    .await?;

    let cs = sqlx::query(
        "SELECT `timezone`, `fiscal_start_mmdd` FROM `company_settings` WHERE `tenant_id` = ? LIMIT 1",
    )
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    let (timezone, fiscal_start_mmdd) = match cs {
        Some(r) => (
            r.try_get::<String, _>("timezone")
                .unwrap_or_else(|_| "Asia/Seoul".to_string()),
            r.try_get::<String, _>("fiscal_start_mmdd")
                .unwrap_or_else(|_| "01-01".to_string()),
        ),
        None => ("Asia/Seoul".to_string(), "01-01".to_string()),
    };

    let r = sqlx::query(
        "SELECT `tenant_id`, `batch_code`, `enabled`, `run_hour`, `run_minute`,
                DATE_FORMAT(`last_run_date`, '%Y-%m-%d') AS `last_run_date_str`,
                DATE_FORMAT(`last_run_at`, '%Y-%m-%dT%H:%i:%sZ') AS `last_run_at_iso`,
                DATE_FORMAT(`updated_at`, '%Y-%m-%dT%H:%i:%sZ') AS `updated_at_iso`
         FROM `tenant_batch_configs`
         WHERE `tenant_id` = ? AND `batch_code` = ? LIMIT 1",
    )
    .bind(&admin.tenant_id)
    .bind(&code)
    .fetch_one(&state.db)
    .await?;

    Ok(Json(TenantBatchConfigDto {
        tenant_id: r.try_get("tenant_id").unwrap_or_default(),
        batch_code: code,
        name: name.to_string(),
        description: description.to_string(),
        enabled: r.try_get::<bool, _>("enabled").unwrap_or(true),
        run_hour: r.try_get::<i8, _>("run_hour").unwrap_or(0) as i32,
        run_minute: r.try_get::<i8, _>("run_minute").unwrap_or(10) as i32,
        timezone,
        fiscal_start_mmdd,
        last_run_date: r.try_get("last_run_date_str").ok().flatten(),
        last_run_at: r.try_get("last_run_at_iso").ok().flatten(),
        updated_at: r.try_get("updated_at_iso").ok().flatten(),
    }))
}

#[utoipa::path(
    get,
    path = "/api/admin/batches/logs",
    tag = "Batch",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "테넌트 배치 실행 이력 조회", body = Vec<TenantBatchLogDto>))
)]
pub async fn list_batch_logs(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<ListBatchLogsQuery>,
) -> Result<Json<Vec<TenantBatchLogDto>>, AppError> {
    let limit = q.limit.unwrap_or(50).clamp(1, 200);

    let rows = if let Some(ref code) = q.batch_code {
        if !code.trim().is_empty() {
            sqlx::query(
                "SELECT l.`id`, l.`tenant_id`, l.`batch_code`, l.`trigger_type`, l.`status`, l.`target_year`,
                        l.`target_count`, l.`granted_count`, l.`skipped_count`,
                        CAST(l.`summary_json` AS CHAR) AS `summary_raw`, l.`error_message`,
                        l.`triggered_by`, u.`name` AS `triggered_by_name`,
                        DATE_FORMAT(l.`started_at`, '%Y-%m-%dT%H:%i:%sZ') AS `started_at_iso`,
                        DATE_FORMAT(l.`finished_at`, '%Y-%m-%dT%H:%i:%sZ') AS `finished_at_iso`
                 FROM `tenant_batch_logs` l
                 LEFT JOIN `user` u ON u.`id` = l.`triggered_by`
                 WHERE l.`tenant_id` = ? AND l.`batch_code` = ?
                 ORDER BY l.`started_at` DESC
                 LIMIT ?",
            )
            .bind(&admin.tenant_id)
            .bind(code.trim())
            .bind(limit)
            .fetch_all(&state.db)
            .await?
        } else {
            sqlx::query(
                "SELECT l.`id`, l.`tenant_id`, l.`batch_code`, l.`trigger_type`, l.`status`, l.`target_year`,
                        l.`target_count`, l.`granted_count`, l.`skipped_count`,
                        CAST(l.`summary_json` AS CHAR) AS `summary_raw`, l.`error_message`,
                        l.`triggered_by`, u.`name` AS `triggered_by_name`,
                        DATE_FORMAT(l.`started_at`, '%Y-%m-%dT%H:%i:%sZ') AS `started_at_iso`,
                        DATE_FORMAT(l.`finished_at`, '%Y-%m-%dT%H:%i:%sZ') AS `finished_at_iso`
                 FROM `tenant_batch_logs` l
                 LEFT JOIN `user` u ON u.`id` = l.`triggered_by`
                 WHERE l.`tenant_id` = ?
                 ORDER BY l.`started_at` DESC
                 LIMIT ?",
            )
            .bind(&admin.tenant_id)
            .bind(limit)
            .fetch_all(&state.db)
            .await?
        }
    } else {
        sqlx::query(
            "SELECT l.`id`, l.`tenant_id`, l.`batch_code`, l.`trigger_type`, l.`status`, l.`target_year`,
                    l.`target_count`, l.`granted_count`, l.`skipped_count`,
                    CAST(l.`summary_json` AS CHAR) AS `summary_raw`, l.`error_message`,
                    l.`triggered_by`, u.`name` AS `triggered_by_name`,
                    DATE_FORMAT(l.`started_at`, '%Y-%m-%dT%H:%i:%sZ') AS `started_at_iso`,
                    DATE_FORMAT(l.`finished_at`, '%Y-%m-%dT%H:%i:%sZ') AS `finished_at_iso`
             FROM `tenant_batch_logs` l
             LEFT JOIN `user` u ON u.`id` = l.`triggered_by`
             WHERE l.`tenant_id` = ?
             ORDER BY l.`started_at` DESC
             LIMIT ?",
        )
        .bind(&admin.tenant_id)
        .bind(limit)
        .fetch_all(&state.db)
        .await?
    };

    Ok(Json(rows.iter().map(map_batch_log_row).collect()))
}

#[utoipa::path(
    post,
    path = "/api/admin/batches/run",
    tag = "Batch",
    security(("bearerAuth" = [])),
    request_body = RunLeaveBatchRequestDto,
    responses((status = 200, description = "테넌트 배치 수동 즉시 실행", body = RunLeaveBatchResponseDto))
)]
pub async fn run_leave_batch_manual(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<RunLeaveBatchRequestDto>,
) -> Result<Json<RunLeaveBatchResponseDto>, AppError> {
    let batch_code = dto.batch_code.trim().to_string();
    if batch_code != BATCH_CODE_ANNUAL_GRANT && batch_code != BATCH_CODE_MONTHLY_UNDER_1Y {
        return Err(AppError::BadRequest(format!(
            "지원하지 않는 배치 코드입니다: {batch_code}"
        )));
    }

    let lock_key = format!("batch:manual:{}:{}", admin.tenant_id, batch_code);
    let Some(lock) = DistributedLockGuard::try_acquire(
        &state.db,
        &state.redis,
        &lock_key,
        Duration::from_secs(60),
    )
    .await
    else {
        return Err(AppError::Conflict(
            "동일한 배치가 이미 실행 중입니다. 잠시 후 다시 확인해 주세요.".to_string(),
        ));
    };

    let result = async {
        let tz: String = sqlx::query_scalar(
            "SELECT `timezone` FROM `company_settings` WHERE `tenant_id` = ? LIMIT 1",
        )
        .bind(&admin.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .unwrap_or_else(|| "Asia/Seoul".to_string());

        let local_date = tenant_now(&tz).date_naive();

        let log = match batch_code.as_str() {
            BATCH_CODE_ANNUAL_GRANT => {
                let year = dto.leave_year.unwrap_or_else(|| local_date.year());
                let overwrite = dto.overwrite.unwrap_or(false);
                execute_annual_fiscal_batch(
                    &state.db,
                    &admin.tenant_id,
                    year,
                    overwrite,
                    "MANUAL",
                    Some(&admin.id),
                )
                .await?
            }
            BATCH_CODE_MONTHLY_UNDER_1Y => {
                execute_monthly_under_1y_batch(
                    &state.db,
                    &admin.tenant_id,
                    local_date,
                    "MANUAL",
                    Some(&admin.id),
                )
                .await?
            }
            _ => unreachable!(),
        };

        let message = format!(
            "배치 실행 완료: 대상 {}명 중 {}명 부여, {}명 스킵",
            log.target_count, log.granted_count, log.skipped_count
        );

        Ok(Json(RunLeaveBatchResponseDto { log, message }))
    }
    .await;

    lock.release().await;
    result
}
