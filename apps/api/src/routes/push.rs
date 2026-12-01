use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use sqlx::Row;
use std::env;
use utoipa::ToSchema;

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PushSubscriptionDto {
    pub endpoint: String,
    pub keys: PushKeysDto,
    pub user_agent: Option<String>,
    pub device_label: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
pub struct PushKeysDto {
    pub p256dh: String,
    pub auth: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct PushSettingsDto {
    pub push_enabled: Option<bool>,
    pub push_preview_enabled: Option<bool>,
    pub calendar_notify_channel: Option<String>,
}

#[utoipa::path(
    get,
    path = "/api/push/vapid-public-key",
    tag = "Push",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "VAPID 공개키 조회"))
)]
pub async fn get_vapid_public_key(
    _user: AuthUser,
    State(state): State<AppState>,
) -> Json<serde_json::Value> {
    let (pub_key, _, _) = crate::services::webpush::ensure_vapid_keys(&state.db, &state.crypto).await;
    let key = if !pub_key.is_empty() {
        pub_key
    } else {
        env::var("VAPID_PUBLIC_KEY").unwrap_or_default()
    };
    Json(serde_json::json!({ "publicKey": key }))
}

#[utoipa::path(
    get,
    path = "/api/push/subscriptions",
    tag = "Push",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "푸시 구독 목록 조회"))
)]
pub async fn list_subscriptions(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let user_row = sqlx::query("SELECT `push_enabled`, `push_preview_enabled`, `calendar_notify_channel` FROM `user` WHERE `id` = ? LIMIT 1")
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?;
    let push_enabled = user_row.as_ref().map(|r| r.try_get("push_enabled").unwrap_or(true)).unwrap_or(true);
    let push_preview_enabled = user_row.as_ref().map(|r| r.try_get("push_preview_enabled").unwrap_or(true)).unwrap_or(true);
    let calendar_notify_channel: String = user_row
        .as_ref()
        .and_then(|r| r.try_get::<Option<String>, _>("calendar_notify_channel").ok().flatten())
        .unwrap_or_else(|| "BOTH".to_string());

    let rows = sqlx::query(
        "SELECT `id`, `endpoint`, `user_agent`, `device_label`, `last_used_at`, `created_at`
         FROM `push_subscription` WHERE `user_id` = ? ORDER BY `created_at` DESC",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;

    let dt_col_iso = |r: &sqlx::mysql::MySqlRow, col: &str| -> Option<String> {
        if let Ok(Some(dt)) = r.try_get::<Option<chrono::DateTime<chrono::Utc>>, _>(col) {
            return Some(dt.to_rfc3339());
        }
        if let Ok(Some(ndt)) = r.try_get::<Option<chrono::NaiveDateTime>, _>(col) {
            return Some(chrono::DateTime::<chrono::Utc>::from_naive_utc_and_offset(ndt, chrono::Utc).to_rfc3339());
        }
        None
    };
    let subscriptions: Vec<serde_json::Value> = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.try_get::<String, _>("id").unwrap_or_default(),
                "endpoint": r.try_get::<String, _>("endpoint").unwrap_or_default(),
                "userAgent": r.try_get::<Option<String>, _>("user_agent").ok().flatten(),
                "deviceLabel": r.try_get::<Option<String>, _>("device_label").ok().flatten(),
                "lastUsedAt": dt_col_iso(&r, "last_used_at"),
                "createdAt": dt_col_iso(&r, "created_at"),
            })
        })
        .collect();
    Ok(Json(serde_json::json!({
        "pushEnabled": push_enabled,
        "pushPreviewEnabled": push_preview_enabled,
        "calendarNotifyChannel": calendar_notify_channel,
        "subscriptions": subscriptions,
    })))
}

#[utoipa::path(
    post,
    path = "/api/push/subscriptions",
    tag = "Push",
    security(("bearerAuth" = [])),
    request_body = PushSubscriptionDto,
    responses((status = 201, description = "푸시 구독 등록"))
)]
pub async fn register_subscription(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<PushSubscriptionDto>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    let endpoint_hash = hex::encode(Sha256::digest(dto.endpoint.as_bytes()));
    let existing: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `push_subscription` WHERE `endpoint_hash` = ? LIMIT 1",
    )
    .bind(&endpoint_hash)
    .fetch_optional(&state.db)
    .await?;

    let id = if let Some(eid) = existing {
        sqlx::query(
            "UPDATE `push_subscription` SET `user_id` = ?, `p256dh` = ?, `auth` = ?, `user_agent` = ?, `device_label` = ?, `last_used_at` = NOW() WHERE `id` = ?",
        )
        .bind(&user.id)
        .bind(&dto.keys.p256dh)
        .bind(&dto.keys.auth)
        .bind(&dto.user_agent)
        .bind(&dto.device_label)
        .bind(&eid)
        .execute(&state.db)
        .await?;
        eid
    } else {
        let nid = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO `push_subscription` (`id`, `tenant_id`, `user_id`, `endpoint`, `endpoint_hash`, `p256dh`, `auth`, `user_agent`, `device_label`)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&nid)
        .bind(&user.tenant_id)
        .bind(&user.id)
        .bind(&dto.endpoint)
        .bind(&endpoint_hash)
        .bind(&dto.keys.p256dh)
        .bind(&dto.keys.auth)
        .bind(&dto.user_agent)
        .bind(&dto.device_label)
        .execute(&state.db)
        .await?;
        nid
    };

    Ok((StatusCode::CREATED, Json(serde_json::json!({ "id": id, "success": true }))))
}

#[utoipa::path(
    delete,
    path = "/api/push/subscriptions/{id}",
    tag = "Push",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "푸시 구독 해제"))
)]
pub async fn delete_subscription(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let res = sqlx::query("DELETE FROM `push_subscription` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("푸시 구독 정보를 찾을 수 없습니다.".to_string()));
    }
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(
    patch,
    path = "/api/push/settings",
    tag = "Push",
    security(("bearerAuth" = [])),
    request_body = PushSettingsDto,
    responses((status = 200, description = "푸시 알림 설정 변경"))
)]
pub async fn update_push_settings(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<PushSettingsDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let channel = dto.calendar_notify_channel.as_deref().map(|s| match s {
        "EMAIL" | "PUSH" | "BOTH" => s,
        _ => "BOTH",
    });
    sqlx::query(
        "UPDATE `user` SET `push_enabled` = COALESCE(?, `push_enabled`), `push_preview_enabled` = COALESCE(?, `push_preview_enabled`), `calendar_notify_channel` = COALESCE(?, `calendar_notify_channel`) WHERE `id` = ?",
    )
    .bind(dto.push_enabled)
    .bind(dto.push_preview_enabled)
    .bind(channel)
    .bind(&user.id)
    .execute(&state.db)
    .await?;

    if let Some(ch) = channel {
        let _ = sqlx::query(
            "UPDATE `calendar_event` SET `reminder_channel` = ? WHERE `user_id` = ? AND `reminder_sent_at` IS NULL",
        )
        .bind(ch)
        .bind(&user.id)
        .execute(&state.db)
        .await;
    }

    list_subscriptions(user, State(state)).await
}

#[utoipa::path(post, path = "/api/push/test", tag = "Push", security(("bearerAuth" = [])), responses((status = 200, description = "테스트 푸시 발송")))]
pub async fn send_test_push(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let payload = serde_json::json!({
        "type": "PUSH_TEST",
        "title": "LEMail 테스트 알림",
        "body": "Web Push VAPID 알림이 정상적으로 동작합니다.",
        "url": "/mail/inbox",
    });
    let (sent, failed) =
        crate::services::webpush::send_web_push_to_user(&state.db, &state.crypto, &user.id, &payload)
            .await;

    if let Some(ref redis_client) = state.redis {
        let mut conn = redis_client.clone();
        let _: Result<(), _> = redis::cmd("PUBLISH")
            .arg(format!("mailbox:events:{}", user.id))
            .arg(payload.to_string())
            .query_async(&mut conn)
            .await;
    }

    Ok(Json(serde_json::json!({
        "success": true,
        "userId": user.id,
        "sent": sent,
        "failed": failed,
        "message": if sent > 0 { format!("{sent}개 기기로 Web Push 알림을 전송했습니다.") } else { "전송 가능한 푸시 구독 기기가 없습니다.".to_string() }
    })))
}
