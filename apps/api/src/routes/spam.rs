use crate::error::AppError;
use crate::middleware::auth::{is_tenant_admin_role, AdminUser, AuthUser};
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use utoipa::ToSchema;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QuarantineQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub search: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SpamRuleDto {
    pub id: String,
    pub user_id: Option<String>,
    #[serde(rename = "type")]
    pub rule_type: String,
    pub target_type: String,
    pub pattern: String,
    pub reason: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateSpamRuleDto {
    #[serde(rename = "type")]
    pub rule_type: String,
    pub target_type: String,
    pub pattern: String,
    pub reason: Option<String>,
}

#[utoipa::path(
    get,
    path = "/api/spam/rules",
    tag = "Spam",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "스팸 규칙 목록 조회", body = Vec<SpamRuleDto>))
)]
pub async fn list_spam_rules(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<SpamRuleDto>>, AppError> {
    let rows = if is_tenant_admin_role(&user.role) {
        sqlx::query("SELECT * FROM `spam_rules` WHERE `tenant_id` = ? ORDER BY `created_at` DESC")
            .bind(&user.tenant_id)
            .fetch_all(&state.db)
            .await?
    } else {
        sqlx::query("SELECT * FROM `spam_rules` WHERE `tenant_id` = ? AND (`user_id` = ? OR `user_id` IS NULL) ORDER BY `created_at` DESC")
            .bind(&user.tenant_id)
            .bind(&user.id)
            .fetch_all(&state.db)
            .await?
    };

    let items = rows
        .into_iter()
        .map(|r| SpamRuleDto {
            id: r.try_get("id").unwrap_or_default(),
            user_id: r.try_get("user_id").ok().flatten(),
            rule_type: r.try_get("type").unwrap_or_else(|_| "BLACKLIST".to_string()),
            target_type: r.try_get("target_type").unwrap_or_else(|_| "EMAIL".to_string()),
            pattern: r.try_get("pattern").unwrap_or_default(),
            reason: r.try_get("reason").ok().flatten(),
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/spam/rules",
    tag = "Spam",
    security(("bearerAuth" = [])),
    request_body = CreateSpamRuleDto,
    responses((status = 201, description = "스팸 규칙 등록", body = SpamRuleDto))
)]
pub async fn create_spam_rule(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateSpamRuleDto>,
) -> Result<(StatusCode, Json<SpamRuleDto>), AppError> {
    let pattern = dto.pattern.trim().to_lowercase();
    if pattern.is_empty() {
        return Err(AppError::BadRequest("패턴을 입력해 주세요.".to_string()));
    }
    let uid = if is_tenant_admin_role(&user.role) {
        None
    } else {
        Some(user.id)
    };

    let dup: i64 = if let Some(ref u) = uid {
        sqlx::query_scalar(
            "SELECT COUNT(*) FROM `spam_rules` WHERE `tenant_id` = ? AND `user_id` = ? AND `type` = ? AND LOWER(`pattern`) = ?",
        )
        .bind(&user.tenant_id)
        .bind(u)
        .bind(&dto.rule_type)
        .bind(&pattern)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0)
    } else {
        sqlx::query_scalar(
            "SELECT COUNT(*) FROM `spam_rules` WHERE `tenant_id` = ? AND `user_id` IS NULL AND `type` = ? AND LOWER(`pattern`) = ?",
        )
        .bind(&user.tenant_id)
        .bind(&dto.rule_type)
        .bind(&pattern)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0)
    };
    if dup > 0 {
        return Err(AppError::Conflict("이미 등록된 스팸 규칙입니다.".to_string()));
    }

    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `spam_rules` (`id`, `tenant_id`, `user_id`, `type`, `target_type`, `pattern`, `reason`) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&uid)
    .bind(&dto.rule_type)
    .bind(&dto.target_type)
    .bind(&pattern)
    .bind(&dto.reason)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(SpamRuleDto {
            id,
            user_id: uid,
            rule_type: dto.rule_type,
            target_type: dto.target_type,
            pattern,
            reason: dto.reason,
        }),
    ))
}

#[utoipa::path(
    delete,
    path = "/api/spam/rules/{id}",
    tag = "Spam",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "스팸 규칙 삭제"))
)]
pub async fn delete_spam_rule(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let res = if is_tenant_admin_role(&user.role) {
        sqlx::query("DELETE FROM `spam_rules` WHERE `id` = ? AND `tenant_id` = ?")
            .bind(&id)
            .bind(&user.tenant_id)
            .execute(&state.db)
            .await?
    } else {
        sqlx::query("DELETE FROM `spam_rules` WHERE `id` = ? AND `tenant_id` = ? AND `user_id` = ?")
            .bind(&id)
            .bind(&user.tenant_id)
            .bind(&user.id)
            .execute(&state.db)
            .await?
    };
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("스팸 규칙을 찾을 수 없습니다.".to_string()));
    }
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(
    get,
    path = "/api/admin/quarantine",
    tag = "Quarantine",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "격리함 메일 목록"))
)]
pub async fn list_quarantine(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(query): Query<QuarantineQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let page = query.page.unwrap_or(1).max(1);
    let limit = query.limit.unwrap_or(20).clamp(1, 200);
    let offset = (page - 1) * limit;
    let search = query
        .search
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `status` = 'QUARANTINED' AND (? IS NULL OR `sender` LIKE ? OR `subject` LIKE ?)",
    )
    .bind(&admin.tenant_id)
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(search.as_deref())
    .fetch_one(&state.db)
    .await?;

    let rows = sqlx::query(
        "SELECT `id`, `sender`, `subject`, `spam_score`, `spam_reasons`, `spf_result`, `dkim_result`, `dmarc_result`, `status`, `created_at`
         FROM `mail_message`
         WHERE `tenant_id` = ? AND `status` = 'QUARANTINED' AND (? IS NULL OR `sender` LIKE ? OR `subject` LIKE ?)
         ORDER BY `created_at` DESC LIMIT ? OFFSET ?",
    )
    .bind(&admin.tenant_id)
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;

    let mut items: Vec<serde_json::Value> = Vec::with_capacity(rows.len());
    for r in rows {
        let mid: String = r.try_get("id").unwrap_or_default();
        let rcpts: Vec<String> = sqlx::query_scalar(
            "SELECT `address` FROM `mail_recipient` WHERE `message_id` = ?",
        )
        .bind(&mid)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();
        let reasons_raw: Option<String> = r.try_get("spam_reasons").ok().flatten();
        let reasons: Vec<String> = reasons_raw
            .as_deref()
            .and_then(|s| serde_json::from_str::<Vec<String>>(s).ok())
            .unwrap_or_else(|| reasons_raw.into_iter().collect());
        let created_at: Option<chrono::NaiveDateTime> = r.try_get("created_at").ok().flatten();
        let created_iso = created_at
            .map(|n| chrono::DateTime::<chrono::Utc>::from_naive_utc_and_offset(n, chrono::Utc).to_rfc3339())
            .unwrap_or_else(|| chrono::Utc::now().to_rfc3339());

        items.push(serde_json::json!({
            "id": mid,
            "sender": r.try_get::<String, _>("sender").unwrap_or_default(),
            "subject": r.try_get::<Option<String>, _>("subject").ok().flatten(),
            "spamScore": r.try_get::<f32, _>("spam_score").unwrap_or(0.0),
            "spamReasons": reasons,
            "spfResult": r.try_get::<String, _>("spf_result").unwrap_or_else(|_| "NONE".to_string()),
            "dkimResult": r.try_get::<String, _>("dkim_result").unwrap_or_else(|_| "NONE".to_string()),
            "dmarcResult": r.try_get::<String, _>("dmarc_result").unwrap_or_else(|_| "NONE".to_string()),
            "status": r.try_get::<String, _>("status").unwrap_or_else(|_| "QUARANTINED".to_string()),
            "recipients": rcpts,
            "createdAt": created_iso,
        }));
    }

    Ok(Json(serde_json::json!({
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
    })))
}

#[utoipa::path(
    delete,
    path = "/api/admin/quarantine/{id}",
    tag = "Quarantine",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "격리 메일 영구 삭제"))
)]
pub async fn drop_quarantine(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let raw_path: Option<String> = sqlx::query_scalar(
        "SELECT `raw_file_path` FROM `mail_message` WHERE `id` = ? AND `tenant_id` = ? AND `status` = 'QUARANTINED' LIMIT 1",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    let Some(rp) = raw_path else {
        return Err(AppError::NotFound("격리 메일을 찾을 수 없습니다.".to_string()));
    };

    let res = sqlx::query("DELETE FROM `mail_message` WHERE `id` = ? AND `tenant_id` = ? AND `status` = 'QUARANTINED'")
        .bind(&id)
        .bind(&admin.tenant_id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() > 0 {
        let storage = state.storage_service().await;
        let _ = storage.delete_object(&rp).await;
    }
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(
    get,
    path = "/api/spam/analytics",
    tag = "Spam",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "스팸 방어 및 보안 통계"))
)]
pub async fn get_spam_analytics(
    user: AuthUser,
    State(state): State<AppState>,
    Query(q): Query<std::collections::HashMap<String, String>>,
) -> Result<Json<serde_json::Value>, AppError> {
    let range = q.get("range").map(|s| s.as_str()).unwrap_or("7d");
    let days: i64 = match range {
        "today" => 0,
        "30d" => 30,
        _ => 7,
    };

    let total_inbound: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `direction` = 'INBOUND' AND `created_at` >= DATE_SUB(CURDATE(), INTERVAL ? DAY)",
    )
    .bind(&user.tenant_id)
    .bind(days)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    let quarantined_mails: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `direction` = 'INBOUND' AND `status` = 'QUARANTINED' AND `created_at` >= DATE_SUB(CURDATE(), INTERVAL ? DAY)",
    )
    .bind(&user.tenant_id)
    .bind(days)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    let spam_mails: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `direction` = 'INBOUND' AND (`status` = 'QUARANTINED' OR `spam_score` >= 5.0) AND `created_at` >= DATE_SUB(CURDATE(), INTERVAL ? DAY)",
    )
    .bind(&user.tenant_id)
    .bind(days)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    let clean_mails = (total_inbound - spam_mails).max(0);
    let block_rate = if total_inbound > 0 {
        ((spam_mails as f64 / total_inbound as f64) * 1000.0).round() / 10.0
    } else {
        0.0
    };

    let whitelist_cnt: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `spam_rules` WHERE `tenant_id` = ? AND `type` = 'WHITELIST'")
            .bind(&user.tenant_id)
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let blacklist_cnt: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `spam_rules` WHERE `tenant_id` = ? AND `type` = 'BLACKLIST'")
            .bind(&user.tenant_id)
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);

    let trend_rows = sqlx::query(
        "SELECT DATE_FORMAT(`created_at`, '%Y-%m-%d') AS d,
                COUNT(*) AS total,
                SUM(CASE WHEN `status` = 'QUARANTINED' THEN 1 ELSE 0 END) AS quarantined,
                SUM(CASE WHEN `status` = 'QUARANTINED' OR `spam_score` >= 5.0 THEN 1 ELSE 0 END) AS spam
         FROM `mail_message`
         WHERE `tenant_id` = ? AND `direction` = 'INBOUND' AND `created_at` >= DATE_SUB(CURDATE(), INTERVAL ? DAY)
         GROUP BY d ORDER BY d ASC",
    )
    .bind(&user.tenant_id)
    .bind(days)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let daily_trends: Vec<serde_json::Value> = trend_rows
        .into_iter()
        .map(|r| {
            let total: i64 = r.try_get("total").unwrap_or(0);
            let spam: i64 = r.try_get("spam").unwrap_or(0);
            let quar: i64 = r.try_get("quarantined").unwrap_or(0);
            serde_json::json!({
                "date": r.try_get::<String, _>("d").unwrap_or_default(),
                "total": total,
                "clean": (total - spam).max(0),
                "spam": spam,
                "quarantined": quar,
            })
        })
        .collect();

    Ok(Json(serde_json::json!({
        "range": range,
        "kpi": {
            "totalInbound": total_inbound,
            "cleanMails": clean_mails,
            "spamMails": spam_mails,
            "quarantinedMails": quarantined_mails,
            "blockRatePercent": block_rate,
            "activeRulesCount": {
                "whitelist": whitelist_cnt,
                "blacklist": blacklist_cnt,
            }
        },
        "threatBreakdown": {
            "authFailure": 0,
            "rblBlocked": 0,
            "malwareAttachment": 0,
            "phishingKeyword": 0,
            "blacklistRule": spam_mails,
            "otherSpam": 0,
        },
        "dailyTrends": daily_trends,
        "topSpammers": []
    })))
}

#[utoipa::path(
    get,
    path = "/api/spam/config",
    tag = "Spam",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "스팸 정책 설정 조회"))
)]
pub async fn get_spam_config(
    _user: AuthUser,
    State(state): State<AppState>,
) -> Json<serde_json::Value> {
    let mut cfg = serde_json::json!({
        "spamThreshold": 5.0,
        "quarantineThreshold": 8.0,
        "clamavEnabled": false,
        "clamavHost": "127.0.0.1",
        "clamavPort": 3310,
        "quarantineRetentionDays": 30,
    });
    if let Some(ref redis_client) = state.redis {
        let mut conn = redis_client.clone();
        if let Ok(Some(raw)) = redis::cmd("GET")
            .arg("lemail:config:spam_policy")
            .query_async::<Option<String>>(&mut conn)
            .await
        {
            if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(&raw) {
                if let (Some(dst), Some(src)) = (cfg.as_object_mut(), parsed.as_object()) {
                    for (k, v) in src {
                        dst.insert(k.clone(), v.clone());
                    }
                }
            }
        }
    }
    let host = cfg.get("clamavHost").and_then(|v| v.as_str()).unwrap_or("127.0.0.1").to_string();
    let port = cfg.get("clamavPort").and_then(|v| v.as_u64()).unwrap_or(3310);
    let clam_ok = tokio::time::timeout(
        std::time::Duration::from_secs(1),
        tokio::net::TcpStream::connect(format!("{host}:{port}")),
    )
    .await
    .is_ok_and(|r| r.is_ok());

    let clam_enabled = cfg.get("clamavEnabled").and_then(|v| v.as_bool()).unwrap_or(false) && clam_ok;
    if let Some(obj) = cfg.as_object_mut() {
        obj.insert("clamavEnabled".to_string(), serde_json::Value::Bool(clam_enabled));
        obj.insert(
            "clamavHealth".to_string(),
            serde_json::json!({
                "enabled": clam_enabled,
                "isHealthy": clam_ok,
                "host": host,
                "port": port,
            }),
        );
    }
    Json(cfg)
}

#[utoipa::path(
    get,
    path = "/api/admin/quarantine/stats",
    tag = "Quarantine",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "격리함 통계"))
)]
pub async fn get_quarantine_stats(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let total_quarantined: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `status` = 'QUARANTINED'")
            .bind(&admin.tenant_id)
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
    let high_risk_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `mail_message` WHERE `tenant_id` = ? AND `status` = 'QUARANTINED' AND `spam_score` >= 12.0",
    )
    .bind(&admin.tenant_id)
    .fetch_one(&state.db)
    .await
    .unwrap_or(0);

    Ok(Json(serde_json::json!({
        "totalQuarantined": total_quarantined,
        "highRiskCount": high_risk_count,
    })))
}

#[utoipa::path(patch, path = "/api/spam/config", tag = "Spam", security(("bearerAuth" = [])), responses((status = 200, description = "스팸 정책 설정 변경")))]
pub async fn update_spam_config(
    _admin: AdminUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Json<serde_json::Value> {
    if let Some(ref redis_client) = state.redis {
        let mut conn = redis_client.clone();
        let _: Result<(), _> = redis::cmd("SET")
            .arg("lemail:config:spam_policy")
            .arg(body.to_string())
            .query_async(&mut conn)
            .await;
    }
    Json(serde_json::json!({ "success": true, "config": body }))
}

#[utoipa::path(post, path = "/api/spam/clamav/test-connection", tag = "Spam", security(("bearerAuth" = [])), responses((status = 200, description = "ClamAV 연결 테스트")))]
pub async fn test_clamav_connection(
    _admin: AdminUser,
    Json(body): Json<serde_json::Value>,
) -> Json<serde_json::Value> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    let host = body.get("host").and_then(|v| v.as_str()).unwrap_or("127.0.0.1");
    let port = body.get("port").and_then(|v| v.as_u64()).unwrap_or(3310);
    let started = std::time::Instant::now();
    let mut version: Option<String> = None;
    let ok = match tokio::time::timeout(
        std::time::Duration::from_secs(3),
        tokio::net::TcpStream::connect(format!("{host}:{port}")),
    )
    .await
    {
        Ok(Ok(mut stream)) => {
            if stream.write_all(b"zVERSION\0").await.is_ok() {
                let mut buf = [0u8; 256];
                if let Ok(Ok(n)) = tokio::time::timeout(
                    std::time::Duration::from_secs(2),
                    stream.read(&mut buf),
                )
                .await
                {
                    if n > 0 {
                        version = Some(
                            String::from_utf8_lossy(&buf[..n])
                                .trim_matches('\0')
                                .trim()
                                .to_string(),
                        );
                    }
                }
            }
            true
        }
        _ => false,
    };

    Json(serde_json::json!({
        "enabled": ok,
        "isHealthy": ok,
        "host": host,
        "port": port,
        "version": version,
        "latencyMs": started.elapsed().as_millis() as u64,
        "checkedAt": chrono::Utc::now().to_rfc3339(),
    }))
}

#[utoipa::path(get, path = "/api/spam/security-incidents", tag = "Spam", security(("bearerAuth" = [])), responses((status = 200, description = "계정 보안 이벤트 목록")))]
pub async fn list_security_incidents(
    _admin: AdminUser,
    State(state): State<AppState>,
) -> Json<Vec<serde_json::Value>> {
    let mut incidents = Vec::new();
    if let Some(ref redis_client) = state.redis {
        let mut conn = redis_client.clone();
        if let Ok(keys) = redis::cmd("KEYS")
            .arg("lemail:defense:locked:*")
            .query_async::<Vec<String>>(&mut conn)
            .await
        {
            for key in keys {
                let uid = key.trim_start_matches("lemail:defense:locked:").to_string();
                let val: Option<String> = redis::cmd("GET").arg(&key).query_async(&mut conn).await.ok();
                let ttl: i64 = redis::cmd("TTL").arg(&key).query_async(&mut conn).await.unwrap_or(-1);
                incidents.push(serde_json::json!({
                    "userId": uid,
                    "reason": val.unwrap_or_else(|| "LOCKED".to_string()),
                    "ttlSeconds": ttl,
                }));
            }
        }
    }
    Json(incidents)
}

#[utoipa::path(post, path = "/api/spam/security-incidents/{user_id}/unlock", tag = "Spam", security(("bearerAuth" = [])), responses((status = 200, description = "계정 잠금 해제")))]
pub async fn unlock_security_incident(
    _admin: AdminUser,
    State(state): State<AppState>,
    Path(user_id): Path<String>,
) -> Json<serde_json::Value> {
    if let Some(ref redis_client) = state.redis {
        let mut conn = redis_client.clone();
        let _: Result<(), _> = redis::cmd("DEL")
            .arg(format!("lemail:defense:locked:{user_id}"))
            .arg(format!("lemail:defense:violations:{user_id}"))
            .query_async(&mut conn)
            .await;
    }
    Json(serde_json::json!({ "success": true, "userId": user_id }))
}

#[utoipa::path(post, path = "/api/spam/dmarc-reports/parse", tag = "Spam", security(("bearerAuth" = [])), responses((status = 200, description = "DMARC 리포트 파싱")))]
pub async fn parse_dmarc_report(_user: AuthUser) -> Json<serde_json::Value> {
    Json(serde_json::json!({ "success": true, "records": [] }))
}

#[utoipa::path(get, path = "/api/spam/bayesian/stats", tag = "Spam", security(("bearerAuth" = [])), responses((status = 200, description = "베이지안 학습 통계")))]
pub async fn get_bayesian_stats(
    _user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let total_tokens: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `bayesian_tokens`")
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    Ok(Json(serde_json::json!({ "totalTokens": total_tokens })))
}

#[utoipa::path(post, path = "/api/spam/report/{message_id}", tag = "Spam", security(("bearerAuth" = [])), responses((status = 200, description = "스팸 신고")))]
pub async fn spam_report_message(
    user: AuthUser,
    State(state): State<AppState>,
    Path(message_id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    crate::routes::mail::report_spam(user, State(state), Path(message_id)).await
}

#[utoipa::path(post, path = "/api/spam/unreport/{message_id}", tag = "Spam", security(("bearerAuth" = [])), responses((status = 200, description = "스팸 해제")))]
pub async fn spam_unreport_message(
    user: AuthUser,
    State(state): State<AppState>,
    Path(message_id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    crate::routes::mail::unreport_spam(user, State(state), Path(message_id)).await
}

#[utoipa::path(post, path = "/api/admin/quarantine/purge-expired", tag = "Quarantine", security(("bearerAuth" = [])), responses((status = 200, description = "만료 격리 메일 정리")))]
pub async fn purge_expired_quarantine(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    raw_body: String,
) -> Result<Json<serde_json::Value>, AppError> {
    let body = serde_json::from_str::<serde_json::Value>(&raw_body).ok();
    let days = body.as_ref().and_then(|b| b.get("retentionDays")).and_then(|v| v.as_i64()).unwrap_or(30);
    let paths: Vec<String> = sqlx::query_scalar(
        "SELECT `raw_file_path` FROM `mail_message` WHERE `tenant_id` = ? AND `status` = 'QUARANTINED' AND `created_at` < DATE_SUB(NOW(), INTERVAL ? DAY)",
    )
    .bind(&admin.tenant_id)
    .bind(days)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let res = sqlx::query("DELETE FROM `mail_message` WHERE `tenant_id` = ? AND `status` = 'QUARANTINED' AND `created_at` < DATE_SUB(NOW(), INTERVAL ? DAY)")
        .bind(&admin.tenant_id)
        .bind(days)
        .execute(&state.db)
        .await?;
    if !paths.is_empty() {
        let storage = state.storage_service().await;
        for p in paths {
            let _ = storage.delete_object(&p).await;
        }
    }
    Ok(Json(serde_json::json!({ "success": true, "deleted": res.rows_affected() })))
}

#[utoipa::path(get, path = "/api/admin/quarantine/{id}", tag = "Quarantine", security(("bearerAuth" = [])), responses((status = 200, description = "격리 메일 상세")))]
pub async fn get_quarantine_detail(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query("SELECT `id`, `sender`, `subject`, `spam_score`, `spam_reasons`, `created_at` FROM `mail_message` WHERE `id` = ? AND `tenant_id` = ? AND `status` = 'QUARANTINED' LIMIT 1")
        .bind(&id)
        .bind(&admin.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("격리 메일을 찾을 수 없습니다.".to_string()))?;

    Ok(Json(serde_json::json!({
        "id": row.try_get::<String, _>("id").unwrap_or_default(),
        "sender": row.try_get::<String, _>("sender").unwrap_or_default(),
        "subject": row.try_get::<Option<String>, _>("subject").ok().flatten(),
        "spamScore": row.try_get::<f32, _>("spam_score").unwrap_or(0.0),
        "spamReasons": row.try_get::<Option<String>, _>("spam_reasons").ok().flatten(),
    })))
}

#[utoipa::path(post, path = "/api/admin/quarantine/{id}/release", tag = "Quarantine", security(("bearerAuth" = [])), responses((status = 200, description = "격리 메일 해제")))]
pub async fn release_quarantine(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    raw_body: String,
) -> Result<Json<serde_json::Value>, AppError> {
    let body = serde_json::from_str::<serde_json::Value>(&raw_body).ok();
    let target_folder_type = body
        .as_ref()
        .and_then(|b| b.get("targetFolderType"))
        .and_then(|v| v.as_str())
        .unwrap_or("INBOX");
    let add_to_whitelist = body
        .as_ref()
        .and_then(|b| b.get("addToWhitelist"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);

    let msg_row = sqlx::query(
        "SELECT `sender`, `subject` FROM `mail_message` WHERE `id` = ? AND `tenant_id` = ? AND `status` = 'QUARANTINED' LIMIT 1",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("격리 메일을 찾을 수 없습니다.".to_string()))?;
    let sender: String = msg_row.try_get("sender").unwrap_or_default();
    let subject: String = msg_row.try_get::<Option<String>, _>("subject").ok().flatten().unwrap_or_default();

    let rcpt_addrs: Vec<String> = sqlx::query_scalar(
        "SELECT `address` FROM `mail_recipient` WHERE `message_id` = ?",
    )
    .bind(&id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut delivered_users = std::collections::HashSet::<String>::new();
    for addr in rcpt_addrs {
        let lower = addr.trim().to_lowercase();
        if let Ok(Some(uid)) = sqlx::query_scalar::<_, String>(
            "SELECT `id` FROM `user` WHERE `tenant_id` = ? AND LOWER(`email`) = ? AND `is_active` = TRUE LIMIT 1",
        )
        .bind(&admin.tenant_id)
        .bind(&lower)
        .fetch_optional(&state.db)
        .await
        {
            if !delivered_users.insert(uid.clone()) {
                continue;
            }
            let _ = crate::routes::users::ensure_user_system_folders(&state.db, &uid).await;
            if let Ok(Some(f_row)) = sqlx::query(
                "SELECT `id`, `uidnext` FROM `mail_folder` WHERE `user_id` = ? AND `type` = ? LIMIT 1",
            )
            .bind(&uid)
            .bind(target_folder_type)
            .fetch_optional(&state.db)
            .await
            {
                let fid: String = f_row.try_get("id").unwrap_or_default();
                let uidnext: u32 = f_row.try_get("uidnext").unwrap_or(1);
                let um_exists: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM `user_mail` WHERE `user_id` = ? AND `message_id` = ?",
                )
                .bind(&uid)
                .bind(&id)
                .fetch_one(&state.db)
                .await
                .unwrap_or(0);
                if um_exists == 0 {
                    let _ = sqlx::query(
                        "INSERT INTO `user_mail` (`id`, `tenant_id`, `user_id`, `folder_id`, `message_id`, `uid`) VALUES (?, ?, ?, ?, ?, ?)",
                    )
                    .bind(uuid::Uuid::new_v4().to_string())
                    .bind(&admin.tenant_id)
                    .bind(&uid)
                    .bind(&fid)
                    .bind(&id)
                    .bind(uidnext)
                    .execute(&state.db)
                    .await;
                    let _ = sqlx::query("UPDATE `mail_folder` SET `uidnext` = `uidnext` + 1 WHERE `id` = ?")
                        .bind(&fid)
                        .execute(&state.db)
                        .await;
                }
                if let Some(ref redis_client) = state.redis {
                    let mut conn = redis_client.clone();
                    let evt = serde_json::json!({
                        "type": "NEW_MAIL",
                        "mailId": id,
                        "subject": subject,
                        "sender": sender,
                    });
                    let _: Result<(), _> = redis::cmd("PUBLISH")
                        .arg(format!("mailbox:events:{uid}"))
                        .arg(evt.to_string())
                        .query_async(&mut conn)
                        .await;
                }
            }
        }
    }

    if add_to_whitelist && !sender.trim().is_empty() {
        let pat = sender.trim().to_lowercase();
        let dup: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM `spam_rules` WHERE `tenant_id` = ? AND `user_id` IS NULL AND `type` = 'WHITELIST' AND LOWER(`pattern`) = ?",
        )
        .bind(&admin.tenant_id)
        .bind(&pat)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
        if dup == 0 {
            let _ = sqlx::query(
                "INSERT INTO `spam_rules` (`id`, `tenant_id`, `user_id`, `type`, `target_type`, `pattern`, `reason`) VALUES (?, ?, NULL, 'WHITELIST', 'EMAIL', ?, '격리 해제 시 화이트리스트 추가')",
            )
            .bind(uuid::Uuid::new_v4().to_string())
            .bind(&admin.tenant_id)
            .bind(&pat)
            .execute(&state.db)
            .await;
        }
    }

    sqlx::query("UPDATE `mail_message` SET `status` = 'PROCESSED' WHERE `id` = ? AND `tenant_id` = ? AND `status` = 'QUARANTINED'")
        .bind(&id)
        .bind(&admin.tenant_id)
        .execute(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}
