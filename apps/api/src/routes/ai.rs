use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::Json;
use serde::Deserialize;
use sqlx::Row;
use utoipa::ToSchema;

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateUserAiSettingsDto {
    pub is_enabled: Option<bool>,
    pub provider: Option<String>,
    pub model: Option<String>,
    pub api_key: Option<String>,
    pub clear_api_key: Option<bool>,
    pub custom_base_url: Option<String>,
    pub response_tone: Option<String>,
    pub preferred_language: Option<String>,
    pub auto_summarize_on_read: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SummarizeMailDto {
    pub mail_id: Option<String>,
    pub message_id: Option<String>,
    pub subject: Option<String>,
    pub sender: Option<String>,
    pub body: Option<String>,
    pub body_text: Option<String>,
    pub body_html: Option<String>,
    pub force_refresh: Option<bool>,
}

fn mask_secret(plain: &str) -> String {
    let chars: Vec<char> = plain.chars().collect();
    if chars.len() <= 8 {
        return "••••••••".to_string();
    }
    let prefix: String = chars[..4].iter().collect();
    let suffix: String = chars[chars.len() - 4..].iter().collect();
    format!("{prefix}••••••••{suffix}")
}

fn strip_html_tags(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    for ch in html.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub(crate) async fn call_ai_provider(
    provider: &str,
    model: &str,
    api_key: &str,
    custom_base_url: Option<&str>,
    prompt: &str,
) -> Result<String, AppError> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .build()
        .map_err(|e| AppError::Internal(e.to_string()))?;

    match provider.to_uppercase().as_str() {
        "GEMINI" => {
            let url = format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
            );
            let resp = client
                .post(&url)
                .json(&serde_json::json!({
                    "contents": [{ "parts": [{ "text": prompt }] }]
                }))
                .send()
                .await
                .map_err(|e| AppError::Internal(format!("Gemini 요청 실패: {e}")))?;

            let status = resp.status();
            let val: serde_json::Value = resp
                .json()
                .await
                .map_err(|e| AppError::Internal(format!("Gemini 응답 파싱 실패: {e}")))?;

            if !status.is_success() {
                let err_msg = val["error"]["message"]
                    .as_str()
                    .unwrap_or("Gemini API 오류");
                return Err(AppError::BadRequest(format!("Gemini 오류 ({status}): {err_msg}")));
            }

            Ok(val["candidates"][0]["content"]["parts"][0]["text"]
                .as_str()
                .unwrap_or("")
                .to_string())
        }
        "ANTHROPIC" => {
            let resp = client
                .post("https://api.anthropic.com/v1/messages")
                .header("x-api-key", api_key)
                .header("anthropic-version", "2023-06-01")
                .json(&serde_json::json!({
                    "model": model,
                    "max_tokens": 1024,
                    "messages": [{ "role": "user", "content": prompt }]
                }))
                .send()
                .await
                .map_err(|e| AppError::Internal(format!("Anthropic 요청 실패: {e}")))?;

            let status = resp.status();
            let val: serde_json::Value = resp
                .json()
                .await
                .map_err(|e| AppError::Internal(format!("Anthropic 응답 파싱 실패: {e}")))?;

            if !status.is_success() {
                let err_msg = val["error"]["message"]
                    .as_str()
                    .unwrap_or("Anthropic API 오류");
                return Err(AppError::BadRequest(format!("Anthropic 오류 ({status}): {err_msg}")));
            }

            Ok(val["content"][0]["text"]
                .as_str()
                .unwrap_or("")
                .to_string())
        }
        _ => {
            let base = custom_base_url
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("https://api.openai.com/v1");
            let endpoint = format!("{}/chat/completions", base.trim_end_matches('/'));
            let resp = client
                .post(&endpoint)
                .bearer_auth(api_key)
                .json(&serde_json::json!({
                    "model": model,
                    "messages": [{ "role": "user", "content": prompt }],
                    "temperature": 0.2
                }))
                .send()
                .await
                .map_err(|e| AppError::Internal(format!("AI 요청 실패: {e}")))?;

            let status = resp.status();
            let val: serde_json::Value = resp
                .json()
                .await
                .map_err(|e| AppError::Internal(format!("AI 응답 파싱 실패: {e}")))?;

            if !status.is_success() {
                let err_msg = val["error"]["message"]
                    .as_str()
                    .or_else(|| val["message"].as_str())
                    .unwrap_or("AI API 오류");
                return Err(AppError::BadRequest(format!("AI 오류 ({status}): {err_msg}")));
            }

            Ok(val["choices"][0]["message"]["content"]
                .as_str()
                .unwrap_or("")
                .to_string())
        }
    }
}

async fn call_ai_provider_with_image(
    provider: &str,
    model: &str,
    api_key: &str,
    custom_base_url: Option<&str>,
    prompt: &str,
    mime_type: &str,
    base64_data: &str,
) -> Result<String, AppError> {
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(45))
        .build()
        .map_err(|e| AppError::Internal(e.to_string()))?;

    match provider.to_uppercase().as_str() {
        "GEMINI" => {
            let url = format!(
                "https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}"
            );
            let resp = client
                .post(&url)
                .json(&serde_json::json!({
                    "contents": [{
                        "parts": [
                            { "text": prompt },
                            { "inline_data": { "mime_type": mime_type, "data": base64_data } }
                        ]
                    }]
                }))
                .send()
                .await
                .map_err(|e| AppError::Internal(format!("Gemini 이미지 요청 실패: {e}")))?;

            let status = resp.status();
            let val: serde_json::Value = resp
                .json()
                .await
                .map_err(|e| AppError::Internal(format!("Gemini 응답 파싱 실패: {e}")))?;

            if !status.is_success() {
                let err_msg = val["error"]["message"]
                    .as_str()
                    .unwrap_or("Gemini API 오류");
                return Err(AppError::BadRequest(format!("Gemini 오류 ({status}): {err_msg}")));
            }

            Ok(val["candidates"][0]["content"]["parts"][0]["text"]
                .as_str()
                .unwrap_or("")
                .to_string())
        }
        "ANTHROPIC" => {
            let resp = client
                .post("https://api.anthropic.com/v1/messages")
                .header("x-api-key", api_key)
                .header("anthropic-version", "2023-06-01")
                .json(&serde_json::json!({
                    "model": model,
                    "max_tokens": 1024,
                    "messages": [{
                        "role": "user",
                        "content": [
                            {
                                "type": "image",
                                "source": {
                                    "type": "base64",
                                    "media_type": mime_type,
                                    "data": base64_data
                                }
                            },
                            { "type": "text", "text": prompt }
                        ]
                    }]
                }))
                .send()
                .await
                .map_err(|e| AppError::Internal(format!("Anthropic 이미지 요청 실패: {e}")))?;

            let status = resp.status();
            let val: serde_json::Value = resp
                .json()
                .await
                .map_err(|e| AppError::Internal(format!("Anthropic 응답 파싱 실패: {e}")))?;

            if !status.is_success() {
                let err_msg = val["error"]["message"]
                    .as_str()
                    .unwrap_or("Anthropic API 오류");
                return Err(AppError::BadRequest(format!("Anthropic 오류 ({status}): {err_msg}")));
            }

            Ok(val["content"][0]["text"]
                .as_str()
                .unwrap_or("")
                .to_string())
        }
        _ => {
            let base = custom_base_url
                .filter(|s| !s.trim().is_empty())
                .unwrap_or("https://api.openai.com/v1");
            let endpoint = format!("{}/chat/completions", base.trim_end_matches('/'));
            let data_url = format!("data:{mime_type};base64,{base64_data}");
            let resp = client
                .post(&endpoint)
                .bearer_auth(api_key)
                .json(&serde_json::json!({
                    "model": model,
                    "messages": [{
                        "role": "user",
                        "content": [
                            { "type": "text", "text": prompt },
                            { "type": "image_url", "image_url": { "url": data_url } }
                        ]
                    }],
                    "temperature": 0.2
                }))
                .send()
                .await
                .map_err(|e| AppError::Internal(format!("AI 이미지 요청 실패: {e}")))?;

            let status = resp.status();
            let val: serde_json::Value = resp
                .json()
                .await
                .map_err(|e| AppError::Internal(format!("AI 응답 파싱 실패: {e}")))?;

            if !status.is_success() {
                let err_msg = val["error"]["message"]
                    .as_str()
                    .or_else(|| val["message"].as_str())
                    .unwrap_or("AI API 오류");
                return Err(AppError::BadRequest(format!("AI 오류 ({status}): {err_msg}")));
            }

            Ok(val["choices"][0]["message"]["content"]
                .as_str()
                .unwrap_or("")
                .to_string())
        }
    }
}

pub(crate) async fn fetch_ai_policy_for_tenant(
    db: &sqlx::MySqlPool,
    tenant_id: &str,
) -> (bool, bool, Vec<String>, i64) {
    let mut rows = sqlx::query(
        "SELECT `key`, `value` FROM `system_settings` WHERE `tenant_id` = ? AND `key` IN ('AI_PERSONAL_EXTERNAL_ENABLED', 'AI_IMAGE_ANALYSIS_ENABLED', 'AI_ALLOWED_PROVIDERS', 'AI_MAX_CONTEXT_CHARS')",
    )
    .bind(tenant_id)
    .fetch_all(db)
    .await
    .unwrap_or_default();

    if rows.is_empty() && tenant_id != crate::db::DEFAULT_TENANT_ID {
        rows = sqlx::query(
            "SELECT `key`, `value` FROM `system_settings` WHERE `tenant_id` = ? AND `key` IN ('AI_PERSONAL_EXTERNAL_ENABLED', 'AI_IMAGE_ANALYSIS_ENABLED', 'AI_ALLOWED_PROVIDERS', 'AI_MAX_CONTEXT_CHARS')",
        )
        .bind(crate::db::DEFAULT_TENANT_ID)
        .fetch_all(db)
        .await
        .unwrap_or_default();
    }

    let mut map = std::collections::HashMap::<String, String>::new();
    for r in rows {
        let k: String = r.try_get("key").unwrap_or_default();
        if let Ok(Some(v)) = r.try_get::<Option<String>, _>("value") {
            map.insert(k, v);
        }
    }

    let personal_external = map
        .get("AI_PERSONAL_EXTERNAL_ENABLED")
        .is_some_and(|v| v == "true" || v == "1");
    let image_analysis = map
        .get("AI_IMAGE_ANALYSIS_ENABLED")
        .is_some_and(|v| v == "true" || v == "1");
    let allowed_providers: Vec<String> = map
        .get("AI_ALLOWED_PROVIDERS")
        .and_then(|s| serde_json::from_str::<Vec<String>>(s).ok())
        .unwrap_or_else(|| vec!["OPENAI".into(), "GEMINI".into(), "ANTHROPIC".into(), "CUSTOM".into()]);
    let max_context_chars = map
        .get("AI_MAX_CONTEXT_CHARS")
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|&n| n > 0)
        .unwrap_or(15000);

    (personal_external, image_analysis, allowed_providers, max_context_chars)
}

async fn fetch_ai_policy(db: &sqlx::MySqlPool) -> (bool, bool, Vec<String>, i64) {
    fetch_ai_policy_for_tenant(db, crate::db::DEFAULT_TENANT_ID).await
}

#[utoipa::path(
    get,
    path = "/api/ai/policy",
    tag = "AI",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "전역 AI 지원 정책 조회"))
)]
pub async fn get_ai_policy(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let (personal_external, image_analysis, allowed_providers, max_context_chars) =
        fetch_ai_policy_for_tenant(&state.db, &user.tenant_id).await;

    Ok(Json(serde_json::json!({
        "personalExternalAiEnabled": personal_external,
        "imageAnalysisEnabled": image_analysis,
        "allowedProviders": allowed_providers,
        "maxContextChars": max_context_chars,
    })))
}

#[utoipa::path(
    get,
    path = "/api/ai/settings",
    tag = "AI",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "개인 AI 설정 조회"))
)]
pub async fn get_ai_settings(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query("SELECT * FROM `user_ai_settings` WHERE `user_id` = ? LIMIT 1")
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?;

    if let Some(r) = row {
        let enc: Option<String> = r
            .try_get::<Option<String>, _>("api_key_encrypted")
            .ok()
            .flatten()
            .filter(|s| !s.is_empty());
        let has_key = enc.is_some();
        let masked_api_key = enc.map(|e| {
            state
                .crypto
                .decrypt(&e)
                .map(|p| mask_secret(&p))
                .unwrap_or_else(|_| "••••••••".to_string())
        });

        Ok(Json(serde_json::json!({
            "isEnabled": r.try_get::<bool, _>("is_enabled").unwrap_or(false),
            "provider": r.try_get::<String, _>("provider").unwrap_or_else(|_| "OPENAI".to_string()),
            "model": r.try_get::<String, _>("model").unwrap_or_else(|_| "gpt-4o-mini".to_string()),
            "hasApiKey": has_key,
            "maskedApiKey": masked_api_key,
            "customBaseUrl": r.try_get::<Option<String>, _>("custom_base_url").ok().flatten(),
            "responseTone": r.try_get::<String, _>("response_tone").unwrap_or_else(|_| "PROFESSIONAL".to_string()),
            "preferredLanguage": r.try_get::<String, _>("preferred_language").unwrap_or_else(|_| "ko".to_string()),
            "autoSummarizeOnRead": r.try_get::<bool, _>("auto_summarize_on_read").unwrap_or(false),
        })))
    } else {
        Ok(Json(serde_json::json!({
            "isEnabled": false,
            "provider": "OPENAI",
            "model": "gpt-4o-mini",
            "hasApiKey": false,
            "maskedApiKey": null,
            "customBaseUrl": null,
            "responseTone": "PROFESSIONAL",
            "preferredLanguage": "ko",
            "autoSummarizeOnRead": false,
        })))
    }
}

#[utoipa::path(
    put,
    path = "/api/ai/settings",
    tag = "AI",
    security(("bearerAuth" = [])),
    request_body = UpdateUserAiSettingsDto,
    responses((status = 200, description = "개인 AI 설정 저장"))
)]
pub async fn update_ai_settings(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<UpdateUserAiSettingsDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let (personal_external, _, allowed_providers, _) = fetch_ai_policy(&state.db).await;
    if dto.is_enabled == Some(true) && !personal_external {
        return Err(AppError::Forbidden(
            "관리자 정책에 의해 개인용 외부 AI 연동이 비활성화되어 있습니다.".to_string(),
        ));
    }
    if let Some(ref prov) = dto.provider {
        let prov_upper = prov.trim().to_uppercase();
        if !allowed_providers.iter().any(|p| p.eq_ignore_ascii_case(&prov_upper)) {
            return Err(AppError::Forbidden(format!(
                "관리자 정책에 의해 허용되지 않는 AI 제공자({prov_upper})입니다."
            )));
        }
    }

    let clear_key = dto.clear_api_key.unwrap_or(false);
    let enc_key = if clear_key {
        None
    } else {
        match dto.api_key {
            Some(ref k) if !k.trim().is_empty() && !k.contains("••••") && !k.contains("****") => {
                Some(state.crypto.encrypt(k.trim()).map_err(AppError::Internal)?)
            }
            _ => None,
        }
    };

    let existing: Option<String> =
        sqlx::query_scalar("SELECT `id` FROM `user_ai_settings` WHERE `user_id` = ? LIMIT 1")
            .bind(&user.id)
            .fetch_optional(&state.db)
            .await?;

    if let Some(eid) = existing {
        sqlx::query(
            "UPDATE `user_ai_settings` SET
                `is_enabled` = COALESCE(?, `is_enabled`),
                `provider` = COALESCE(?, `provider`),
                `model` = COALESCE(?, `model`),
                `api_key_encrypted` = CASE WHEN ? THEN NULL ELSE COALESCE(?, `api_key_encrypted`) END,
                `custom_base_url` = COALESCE(?, `custom_base_url`),
                `response_tone` = COALESCE(?, `response_tone`),
                `preferred_language` = COALESCE(?, `preferred_language`),
                `auto_summarize_on_read` = COALESCE(?, `auto_summarize_on_read`)
             WHERE `id` = ?",
        )
        .bind(dto.is_enabled)
        .bind(&dto.provider)
        .bind(&dto.model)
        .bind(clear_key)
        .bind(&enc_key)
        .bind(&dto.custom_base_url)
        .bind(&dto.response_tone)
        .bind(&dto.preferred_language)
        .bind(dto.auto_summarize_on_read)
        .bind(eid)
        .execute(&state.db)
        .await?;
    } else {
        let id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO `user_ai_settings` (`id`, `tenant_id`, `user_id`, `is_enabled`, `provider`, `model`, `api_key_encrypted`, `custom_base_url`, `response_tone`, `preferred_language`, `auto_summarize_on_read`)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(id)
        .bind(&user.tenant_id)
        .bind(&user.id)
        .bind(dto.is_enabled.unwrap_or(false))
        .bind(dto.provider.as_deref().unwrap_or("OPENAI"))
        .bind(dto.model.as_deref().unwrap_or("gpt-4o-mini"))
        .bind(&enc_key)
        .bind(&dto.custom_base_url)
        .bind(dto.response_tone.as_deref().unwrap_or("PROFESSIONAL"))
        .bind(dto.preferred_language.as_deref().unwrap_or("ko"))
        .bind(dto.auto_summarize_on_read.unwrap_or(false))
        .execute(&state.db)
        .await?;
    }

    get_ai_settings(user, State(state)).await
}

fn clean_summary_md(s: &str) -> String {
    s.lines()
        .map(|l| {
            let t = l.trim();
            let t = t.strip_prefix("* ").or_else(|| t.strip_prefix("- ")).unwrap_or(t);
            t.replace("**", "").replace('*', "")
        })
        .collect::<Vec<_>>()
        .join("\n")
        .trim()
        .to_string()
}

fn sanitize_extracted_contact(val: Option<&serde_json::Value>) -> Option<serde_json::Value> {
    let obj = val?.as_object()?;
    let has_any = ["name", "email", "company", "phone", "mobile"]
        .iter()
        .any(|k| obj.get(*k).and_then(|v| v.as_str()).is_some_and(|s| !s.trim().is_empty()));
    if has_any { Some(serde_json::Value::Object(obj.clone())) } else { None }
}

fn sanitize_extracted_calendar(val: Option<&serde_json::Value>) -> Option<serde_json::Value> {
    let obj = val?.as_object()?;
    let title = obj.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
    let start_at = obj.get("startAt").and_then(|v| v.as_str()).unwrap_or("").trim();
    if title.is_empty() || start_at.is_empty() {
        return None;
    }
    Some(serde_json::Value::Object(obj.clone()))
}

fn sanitize_extracted_desk_task(val: Option<&serde_json::Value>) -> Option<serde_json::Value> {
    let obj = val?.as_object()?;
    let title = obj.get("title").and_then(|v| v.as_str()).unwrap_or("").trim();
    if title.is_empty() {
        return None;
    }
    let mut cloned = obj.clone();
    let priority = cloned
        .get("priority")
        .and_then(|v| v.as_str())
        .filter(|p| matches!(*p, "none" | "low" | "medium" | "high" | "urgent"))
        .unwrap_or("medium")
        .to_string();
    cloned.insert("priority".to_string(), serde_json::json!(priority));
    Some(serde_json::Value::Object(cloned))
}

async fn find_cached_summary(
    db: &sqlx::MySqlPool,
    user_id: &str,
    msg_id: &str,
) -> Option<serde_json::Value> {
    let cached = sqlx::query(
        "SELECT `summary`, `action_items_json`, `key_dates_json`, `structured_data_json` FROM `user_mail_ai_summaries` WHERE `user_id` = ? AND `message_id` = ? LIMIT 1",
    )
    .bind(user_id)
    .bind(msg_id)
    .fetch_optional(db)
    .await
    .ok()??;

    let summary = clean_summary_md(&cached.try_get::<String, _>("summary").unwrap_or_default());
    let actions_str: Option<String> = cached.try_get("action_items_json").ok().flatten();
    let dates_str: Option<String> = cached.try_get("key_dates_json").ok().flatten();
    let structured_str: Option<String> = cached.try_get("structured_data_json").ok().flatten();
    let action_items: serde_json::Value = actions_str
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!([]));
    let key_dates: serde_json::Value = dates_str
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!([]));
    let structured: serde_json::Value = structured_str
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_else(|| serde_json::json!({}));

    let extracted_contact = sanitize_extracted_contact(structured.get("extractedContact"));
    let extracted_calendar = sanitize_extracted_calendar(structured.get("extractedCalendar"));
    let extracted_desk_task = sanitize_extracted_desk_task(structured.get("extractedDeskTask"));

    Some(serde_json::json!({
        "summary": summary,
        "actionItems": action_items,
        "keyDates": key_dates,
        "extractedContact": extracted_contact,
        "extractedCalendar": extracted_calendar,
        "extractedDeskTask": extracted_desk_task,
        "cached": true,
    }))
}

#[utoipa::path(
    get,
    path = "/api/ai/mail/summarize/{mail_id}",
    tag = "AI",
    security(("bearerAuth" = [])),
    params(("mail_id" = String, Path, description = "메일 ID")),
    responses((status = 200, description = "저장된 AI 메일 요약 조회 (없으면 null)"))
)]
pub async fn get_mail_summary(
    user: AuthUser,
    State(state): State<AppState>,
    Path(mail_id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let resolved_mid = sqlx::query_scalar::<_, String>(
        "SELECT `message_id` FROM `user_mail` WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?) LIMIT 1",
    )
    .bind(&user.id)
    .bind(&mail_id)
    .bind(&mail_id)
    .fetch_optional(&state.db)
    .await?
    .unwrap_or(mail_id);

    let cached = find_cached_summary(&state.db, &user.id, &resolved_mid).await;
    Ok(Json(cached.unwrap_or(serde_json::Value::Null)))
}

#[utoipa::path(
    post,
    path = "/api/ai/mail/summarize",
    tag = "AI",
    security(("bearerAuth" = [])),
    request_body = SummarizeMailDto,
    responses((status = 200, description = "AI 메일 요약"))
)]
pub async fn summarize_mail(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<SummarizeMailDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let (personal_external, _, allowed_providers, _) =
        fetch_ai_policy_for_tenant(&state.db, &user.tenant_id).await;
    if !personal_external {
        return Err(AppError::Forbidden(
            "관리자 정책에 의해 개인용 외부 AI 연동이 비활성화되어 있습니다.".to_string(),
        ));
    }
    let row = sqlx::query(
        "SELECT `provider`, `model`, `api_key_encrypted`, `custom_base_url`, `preferred_language` FROM `user_ai_settings` WHERE `user_id` = ? AND `is_enabled` = TRUE LIMIT 1",
    )
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::BadRequest("AI 기능이 활성화되어 있지 않습니다.".to_string()))?;

    let prov_check: String = row.try_get("provider").unwrap_or_default();
    if !allowed_providers.iter().any(|p| p.eq_ignore_ascii_case(&prov_check)) {
        return Err(AppError::Forbidden(format!(
            "관리자 정책에 의해 허용되지 않는 AI 제공자({prov_check})입니다."
        )));
    }

    let api_key_enc: String = row
        .try_get::<Option<String>, _>("api_key_encrypted")
        .ok()
        .flatten()
        .unwrap_or_default();
    let api_key = state.crypto.decrypt(&api_key_enc).map_err(AppError::Internal)?;
    let provider: String = row.try_get("provider").unwrap_or_else(|_| "OPENAI".to_string());
    let model: String = row.try_get("model").unwrap_or_else(|_| "gpt-4o-mini".to_string());
    let base_url: Option<String> = row.try_get("custom_base_url").ok().flatten();
    let lang: String = row.try_get("preferred_language").unwrap_or_else(|_| "ko".to_string());

    let raw_msg_id = dto.mail_id.clone().or(dto.message_id.clone());
    let msg_id = match raw_msg_id {
        Some(ref mid) => {
            let resolved = sqlx::query_scalar::<_, String>(
                "SELECT `message_id` FROM `user_mail` WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?) LIMIT 1",
            )
            .bind(&user.id)
            .bind(mid)
            .bind(mid)
            .fetch_optional(&state.db)
            .await?
            .unwrap_or_else(|| mid.clone());
            Some(resolved)
        }
        None => None,
    };
    let force_refresh = dto.force_refresh.unwrap_or(false);

    let clean_md = clean_summary_md;

    if let Some(ref mid) = msg_id {
        if !force_refresh {
            if let Some(cached) = find_cached_summary(&state.db, &user.id, mid).await {
                return Ok(Json(cached));
            }
        }
    }

    let raw_body = dto
        .body
        .filter(|s| !s.trim().is_empty())
        .or_else(|| dto.body_text.filter(|s| !s.trim().is_empty()))
        .or_else(|| dto.body_html.map(|h| strip_html_tags(&h)))
        .unwrap_or_default();

    if raw_body.trim().is_empty() {
        return Err(AppError::BadRequest("요약할 메일 본문이 비어 있습니다.".to_string()));
    }

    let reference_date = chrono::Utc::now().to_rfc3339();
    let prompt = format!(
        "다음 이메일을 {lang} 언어로 핵심 요약하고, 후속 활용을 위한 구조화된 정보를 함께 추출하세요.\n\
         기준 시각: {reference_date}\n\
         반드시 마크다운(*, **, # 등) 없이 자연스러운 평문 문장으로 작성하고, 아래 JSON 형식으로만 응답하세요:\n\
         {{\n\
           \"summary\":\"2~3문장의 간결한 핵심 요약\",\n\
           \"actionItems\":[\"할 일 1\"],\n\
           \"keyDates\":[\"날짜 및 일정\"],\n\
           \"extractedContact\":null,\n\
           \"extractedCalendar\":null,\n\
           \"extractedDeskTask\":null\n\
         }}\n\
         추출 규칙:\n\
         1. 서명이나 본문에 연락처(이름, 이메일, 회사, 부서, 직책, 전화번호 등)가 있으면 extractedContact를 {{\"name\":null,\"email\":null,\"company\":null,\"department\":null,\"jobTitle\":null,\"phone\":null,\"mobile\":null,\"address\":null,\"websiteUrl\":null,\"memo\":null}} 형태로 채우고, 없으면 null로 두세요.\n\
         2. 본문에 구체적인 회의/일정/약속이 있으면 extractedCalendar를 {{\"title\":\"\",\"description\":null,\"location\":null,\"startAt\":\"ISO8601\",\"endAt\":\"ISO8601\",\"isAllDay\":false}} 형태로 채우고, 없으면 null로 두세요.\n\
         3. 본문에 요청사항이나 칸반에 등록할 만한 할 일이 있으면 extractedDeskTask를 {{\"title\":\"간결한 할 일 제목\",\"notes\":\"세부 내용 요약\",\"priority\":\"none|low|medium|high|urgent\",\"dueDate\":\"YYYY-MM-DD 또는 null\"}} 형태로 채우고, 없으면 null로 두세요.\n\n\
         발신자: {}\n제목: {}\n본문:\n{}",
        dto.sender.as_deref().unwrap_or("(알 수 없음)"),
        dto.subject.as_deref().unwrap_or("(없음)"),
        raw_body.chars().take(12000).collect::<String>()
    );

    let raw_ai = call_ai_provider(&provider, &model, &api_key, base_url.as_deref(), &prompt).await?;
    let cleaned_json = raw_ai
        .trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim();

    let (summary, action_items, key_dates, extracted_contact, extracted_calendar, extracted_desk_task) =
        if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(cleaned_json) {
            let s = parsed
                .get("summary")
                .and_then(|v| v.as_str())
                .map(clean_md)
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| clean_md(cleaned_json));
            let acts = parsed
                .get("actionItems")
                .filter(|v| v.is_array())
                .cloned()
                .unwrap_or_else(|| serde_json::json!([]));
            let dates = parsed
                .get("keyDates")
                .filter(|v| v.is_array())
                .cloned()
                .unwrap_or_else(|| serde_json::json!([]));
            let contact = sanitize_extracted_contact(parsed.get("extractedContact"));
            let calendar = sanitize_extracted_calendar(parsed.get("extractedCalendar"));
            let desk_task = sanitize_extracted_desk_task(parsed.get("extractedDeskTask"));
            (s, acts, dates, contact, calendar, desk_task)
        } else {
            (clean_md(&raw_ai), serde_json::json!([]), serde_json::json!([]), None, None, None)
        };

    let structured_payload = serde_json::json!({
        "extractedContact": extracted_contact,
        "extractedCalendar": extracted_calendar,
        "extractedDeskTask": extracted_desk_task,
    });

    if let Some(ref mid) = msg_id {
        let acts_str = serde_json::to_string(&action_items).unwrap_or_else(|_| "[]".to_string());
        let dates_str = serde_json::to_string(&key_dates).unwrap_or_else(|_| "[]".to_string());
        let structured_str = serde_json::to_string(&structured_payload).unwrap_or_else(|_| "{}".to_string());
        let _ = sqlx::query(
            "INSERT INTO `user_mail_ai_summaries` (`id`, `tenant_id`, `user_id`, `message_id`, `preferred_language`, `content_hash`, `provider`, `model`, `summary`, `action_items_json`, `key_dates_json`, `structured_data_json`)
             VALUES (?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE `summary` = VALUES(`summary`), `action_items_json` = VALUES(`action_items_json`), `key_dates_json` = VALUES(`key_dates_json`), `structured_data_json` = VALUES(`structured_data_json`), `provider` = VALUES(`provider`), `model` = VALUES(`model`)",
        )
        .bind(uuid::Uuid::new_v4().to_string())
        .bind(&user.tenant_id)
        .bind(&user.id)
        .bind(mid)
        .bind(&lang)
        .bind(&provider)
        .bind(&model)
        .bind(&summary)
        .bind(&acts_str)
        .bind(&dates_str)
        .bind(&structured_str)
        .execute(&state.db)
        .await;
    }

    Ok(Json(serde_json::json!({
        "summary": summary,
        "actionItems": action_items,
        "keyDates": key_dates,
        "extractedContact": extracted_contact,
        "extractedCalendar": extracted_calendar,
        "extractedDeskTask": extracted_desk_task,
        "cached": false,
    })))
}

#[utoipa::path(post, path = "/api/ai/settings/test", tag = "AI", security(("bearerAuth" = [])), responses((status = 200, description = "AI 연결 테스트")))]
pub async fn test_ai_settings(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let provider = body.get("provider").and_then(|v| v.as_str()).unwrap_or("OPENAI");
    let model = body.get("model").and_then(|v| v.as_str()).unwrap_or("gpt-4o-mini");
    let custom_base_url = body.get("customBaseUrl").and_then(|v| v.as_str());
    let mut api_key = body
        .get("apiKey")
        .and_then(|v| v.as_str())
        .unwrap_or("")
        .trim()
        .to_string();

    if api_key.is_empty() || api_key.contains("••••") || api_key.contains("****") {
        if let Ok(Some(e)) = sqlx::query_scalar::<_, String>(
            "SELECT `api_key_encrypted` FROM `user_ai_settings` WHERE `user_id` = ? AND `api_key_encrypted` IS NOT NULL LIMIT 1",
        )
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await
        {
            api_key = state.crypto.decrypt(&e).unwrap_or_default();
        }
    }

    if api_key.is_empty() && provider != "CUSTOM" {
        return Ok(Json(serde_json::json!({
            "success": false,
            "message": "테스트할 API Key가 입력되지 않았습니다."
        })));
    }

    let start = std::time::Instant::now();
    match call_ai_provider(provider, model, &api_key, custom_base_url, "Reply with OK").await {
        Ok(_) => Ok(Json(serde_json::json!({
            "success": true,
            "message": format!("{provider} ({model}) 연결 테스트 성공"),
            "latencyMs": start.elapsed().as_millis() as u64,
        }))),
        Err(e) => Ok(Json(serde_json::json!({
            "success": false,
            "message": format!("연결 실패: {e}"),
        }))),
    }
}

async fn load_user_ai_config(
    state: &AppState,
    user: &AuthUser,
    require_image_policy: bool,
) -> Result<(String, String, String, Option<String>, String, i64), AppError> {
    let (personal_external, image_analysis, allowed_providers, max_chars) =
        fetch_ai_policy_for_tenant(&state.db, &user.tenant_id).await;
    if !personal_external {
        return Err(AppError::Forbidden(
            "관리자 정책에 의해 개인용 외부 AI 연동이 비활성화되어 있습니다.".to_string(),
        ));
    }
    if require_image_policy && !image_analysis {
        return Err(AppError::Forbidden(
            "관리자 정책에 의해 이미지 AI 분석이 비활성화되어 있습니다.".to_string(),
        ));
    }
    let row = sqlx::query(
        "SELECT `provider`, `model`, `api_key_encrypted`, `custom_base_url`, `response_tone` FROM `user_ai_settings` WHERE `user_id` = ? AND `is_enabled` = TRUE LIMIT 1",
    )
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::BadRequest("AI 기능이 활성화되어 있지 않습니다.".to_string()))?;

    let provider: String = row.try_get("provider").unwrap_or_else(|_| "OPENAI".to_string());
    if !allowed_providers.iter().any(|p| p.eq_ignore_ascii_case(&provider)) {
        return Err(AppError::Forbidden(format!(
            "관리자 정책에 의해 허용되지 않는 AI 제공자({provider})입니다."
        )));
    }
    let model: String = row.try_get("model").unwrap_or_else(|_| "gpt-4o-mini".to_string());
    let custom_url: Option<String> = row.try_get("custom_base_url").ok().flatten();
    let response_tone: String = row
        .try_get::<Option<String>, _>("response_tone")
        .ok()
        .flatten()
        .unwrap_or_else(|| "PROFESSIONAL".to_string());
    let api_key_enc: String = row
        .try_get::<Option<String>, _>("api_key_encrypted")
        .ok()
        .flatten()
        .unwrap_or_default();
    let api_key = state.crypto.decrypt(&api_key_enc).unwrap_or_default();
    if api_key.is_empty() && provider != "CUSTOM" {
        return Err(AppError::BadRequest("AI API Key가 등록되어 있지 않습니다.".to_string()));
    }

    Ok((provider, model, api_key, custom_url, response_tone, max_chars))
}

async fn run_user_ai_prompt(
    state: &AppState,
    user: &AuthUser,
    prompt: &str,
    require_image_policy: bool,
) -> Result<String, AppError> {
    let (provider, model, api_key, custom_url, _, max_chars) =
        load_user_ai_config(state, user, require_image_policy).await?;
    let truncated: String = prompt.chars().take(max_chars as usize).collect();
    call_ai_provider(&provider, &model, &api_key, custom_url.as_deref(), &truncated).await
}

fn strip_json_fence(raw: &str) -> &str {
    raw.trim()
        .trim_start_matches("```json")
        .trim_start_matches("```")
        .trim_end_matches("```")
        .trim()
}

fn normalize_plain_text(raw: &str) -> String {
    if raw.contains('<') && raw.contains('>') {
        strip_html_tags(raw)
    } else {
        raw.trim().to_string()
    }
}

#[derive(Clone, Copy)]
enum DraftAiTarget {
    Mail,
    Board,
}

async fn run_draft_ai_inner(
    state: &AppState,
    user: &AuthUser,
    body: &serde_json::Value,
    target: DraftAiTarget,
) -> Result<Json<serde_json::Value>, AppError> {
    let (_, _, _, _, default_tone, _) = load_user_ai_config(state, user, false).await?;
    let mode = body.get("mode").and_then(|v| v.as_str()).unwrap_or("compose");
    let prompt_txt = body
        .get("prompt")
        .or_else(|| body.get("instruction"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let subject = body.get("subject").and_then(|v| v.as_str()).unwrap_or("");
    let board_name = body.get("boardName").and_then(|v| v.as_str()).unwrap_or("");
    let original_raw = body
        .get("originalBody")
        .or_else(|| body.get("originalContent"))
        .or_else(|| body.get("content"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let original = normalize_plain_text(original_raw);
    let tone = body
        .get("tone")
        .and_then(|v| v.as_str())
        .unwrap_or(&default_tone);
    let lang = body
        .get("targetLanguage")
        .or_else(|| body.get("language"))
        .and_then(|v| v.as_str())
        .unwrap_or("ko");

    let mode_instruction = match target {
        DraftAiTarget::Mail => match mode.to_lowercase().as_str() {
            "reply" => format!(
                "원본 메일에 대한 정중하고 명확한 답장 초안을 {lang} 언어로 작성하세요. (어조: {tone})"
            ),
            "translate" => format!(
                "원본 메일의 제목과 본문을 자연스러운 {lang} 언어로 번역하세요. 원문의 의미와 서식을 유지하세요."
            ),
            "polish" => format!(
                "작성 중인 메일 내용을 자연스럽고 매끄러운 문체({tone}, 언어: {lang})로 다듬어 주세요."
            ),
            _ => format!(
                "요청사항을 바탕으로 이메일 제목과 본문 초안을 {lang} 언어로 작성하세요. (어조: {tone})"
            ),
        },
        DraftAiTarget::Board => match mode.to_lowercase().as_str() {
            "translate" => format!(
                "원본 사내 게시판 게시글의 제목과 본문을 자연스러운 {lang} 언어로 번역하세요. 원문의 의미와 서식을 유지하세요."
            ),
            "polish" => format!(
                "작성 중인 사내 게시판 게시글 내용을 자연스럽고 명확한 문체({tone}, 언어: {lang})로 다듬어 주세요."
            ),
            _ => format!(
                "요청사항을 바탕으로 사내 게시판 게시글 제목과 본문 초안을 {lang} 언어로 작성하세요. (어조: {tone})"
            ),
        },
    };

    let board_context = if matches!(target, DraftAiTarget::Board) && !board_name.trim().is_empty() {
        format!("게시판 이름: {board_name}\n")
    } else {
        String::new()
    };

    let full_prompt = format!(
        "{mode_instruction}\n\
         반드시 아래 JSON 형식으로만 응답하세요 (마크다운 코드블록 없이 순수 JSON 권장):\n\
         {{\"subject\":\"제목\",\"body\":\"본문 내용\"}}\n\n\
         {board_context}\
         요청사항: {prompt_txt}\n\
         원본 제목: {subject}\n\
         원본 본문:\n{original}"
    );
    let raw = run_user_ai_prompt(state, user, &full_prompt, false).await?;
    let cleaned = strip_json_fence(&raw);
    if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(cleaned) {
        let out_subject = parsed
            .get("subject")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(if subject.is_empty() { "제목 초안" } else { subject });
        let out_body = parsed
            .get("body")
            .and_then(|v| v.as_str())
            .unwrap_or(cleaned);
        return Ok(Json(serde_json::json!({
            "subject": out_subject,
            "body": out_body,
            "content": out_body,
        })));
    }
    Ok(Json(serde_json::json!({
        "subject": if subject.is_empty() { "제목 초안" } else { subject },
        "body": raw,
        "content": raw,
    })))
}

#[utoipa::path(post, path = "/api/ai/mail/draft", tag = "AI", security(("bearerAuth" = [])), responses((status = 200, description = "AI 메일 초안 생성")))]
pub async fn draft_mail_ai(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    run_draft_ai_inner(&state, &user, &body, DraftAiTarget::Mail).await
}

#[utoipa::path(post, path = "/api/ai/board/draft", tag = "AI", security(("bearerAuth" = [])), responses((status = 200, description = "AI 게시판 게시글 초안 생성")))]
pub async fn draft_board_ai(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    run_draft_ai_inner(&state, &user, &body, DraftAiTarget::Board).await
}

fn parse_data_url_image(data_url: &str) -> Option<(String, String)> {
    let rest = data_url.trim().strip_prefix("data:")?;
    let (meta, data) = rest.split_once(',')?;
    if !meta.contains(";base64") {
        return None;
    }
    let mime = meta.split(';').next().unwrap_or("image/png").trim().to_string();
    Some((mime, data.trim().to_string()))
}

#[utoipa::path(post, path = "/api/ai/mail/analyze-image", tag = "AI", security(("bearerAuth" = [])), responses((status = 200, description = "AI 이미지 분석")))]
pub async fn analyze_image_ai(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let (provider, model, api_key, custom_url, _, _) =
        load_user_ai_config(&state, &user, true).await?;

    let mail_id = body.get("mailId").and_then(|v| v.as_str()).map(|s| s.to_string());
    let attachment_id = body
        .get("attachmentId")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let image_data_url = body
        .get("imageDataUrl")
        .or_else(|| body.get("dataUrl"))
        .or_else(|| body.get("imageUrl"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let extract_contact = body
        .get("extractContact")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let custom_prompt = body.get("prompt").and_then(|v| v.as_str());

    let (mime_type, base64_data) = if let Some(att_id) = attachment_id {
        let row = sqlx::query(
            "SELECT a.`content_type`, a.`storage_path`
             FROM `mail_attachment` a
             INNER JOIN `user_mail` um ON um.`message_id` = a.`message_id`
             WHERE um.`user_id` = ? AND a.`id` = ?
               AND (? IS NULL OR a.`message_id` = ? OR um.`id` = ?)
             LIMIT 1",
        )
        .bind(&user.id)
        .bind(&att_id)
        .bind(&mail_id)
        .bind(&mail_id)
        .bind(&mail_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("첨부 이미지를 찾을 수 없습니다.".to_string()))?;

        let content_type: String = row
            .try_get("content_type")
            .unwrap_or_else(|_| "image/png".to_string());
        let storage_path: String = row.try_get("storage_path").unwrap_or_default();
        let storage = state.storage_service().await;
        let bytes = storage
            .get_object(&storage_path)
            .await
            .map_err(|_| AppError::NotFound("이미지 파일이 스토리지에 존재하지 않습니다.".to_string()))?;
        use base64::Engine as _;
        let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
        (content_type, encoded)
    } else if let Some((mime, b64)) = parse_data_url_image(image_data_url) {
        (mime, b64)
    } else {
        return Err(AppError::BadRequest(
            "분석할 이미지 데이터 또는 첨부파일 정보가 없습니다.".to_string(),
        ));
    };

    let prompt_txt = custom_prompt.unwrap_or(
        "이 이미지를 분석하여 한국어로 설명하고, 이미지 안의 텍스트를 추출하세요.",
    );
    let contact_hint = if extract_contact {
        "명함이나 연락처 정보가 보이면 detectedContact 객체에 채우고, 없으면 detectedContact를 null로 두세요."
    } else {
        "detectedContact는 null로 두세요."
    };
    let full_prompt = format!(
        "{prompt_txt}\n{contact_hint}\n\
         반드시 아래 JSON 형식으로만 응답하세요:\n\
         {{\"description\":\"이미지 요약 설명\",\"extractedText\":\"추출된 텍스트 또는 null\",\"detectedContact\":{{\"name\":null,\"email\":null,\"company\":null,\"department\":null,\"jobTitle\":null,\"phone\":null,\"mobile\":null,\"address\":null,\"websiteUrl\":null,\"memo\":null}}}}"
    );

    let raw = call_ai_provider_with_image(
        &provider,
        &model,
        &api_key,
        custom_url.as_deref(),
        &full_prompt,
        &mime_type,
        &base64_data,
    )
    .await?;

    let cleaned = strip_json_fence(&raw);
    if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(cleaned) {
        let description = parsed
            .get("description")
            .and_then(|v| v.as_str())
            .unwrap_or(cleaned)
            .to_string();
        let extracted_text = parsed
            .get("extractedText")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .map(|s| s.to_string());
        let detected_contact = parsed.get("detectedContact").and_then(|dc| {
            if dc.is_null() {
                return None;
            }
            let has_any = ["name", "email", "company", "phone", "mobile"]
                .iter()
                .any(|k| dc.get(*k).and_then(|v| v.as_str()).is_some_and(|s| !s.trim().is_empty()));
            if has_any { Some(dc.clone()) } else { None }
        });
        return Ok(Json(serde_json::json!({
            "description": description,
            "extractedText": extracted_text,
            "detectedContact": detected_contact,
        })));
    }

    Ok(Json(serde_json::json!({
        "description": raw,
        "extractedText": null,
        "detectedContact": null,
    })))
}

#[utoipa::path(post, path = "/api/ai/contacts/parse", tag = "AI", security(("bearerAuth" = [])), responses((status = 200, description = "AI 연락처 파싱")))]
pub async fn parse_contacts_ai(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let raw_input = body
        .get("rawText")
        .or_else(|| body.get("text"))
        .or_else(|| body.get("content"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let text = normalize_plain_text(raw_input);
    let sender_name = body.get("senderName").and_then(|v| v.as_str()).unwrap_or("");
    let sender_email = body.get("senderEmail").and_then(|v| v.as_str()).unwrap_or("");

    if text.trim().is_empty() && sender_name.is_empty() && sender_email.is_empty() {
        return Err(AppError::BadRequest("연락처를 추출할 메일 본문이 비어 있습니다.".to_string()));
    }

    let prompt = format!(
        "다음 이메일 본문(특히 하단 서명)과 발신자 정보에서 연락처 1건을 추출해 JSON 객체로만 반환하세요.\n\
         누락된 필드는 null로 두고, 반드시 아래 키 이름을 그대로 사용하세요:\n\
         {{\"name\":null,\"email\":null,\"company\":null,\"department\":null,\"jobTitle\":null,\"phone\":null,\"mobile\":null,\"address\":null,\"websiteUrl\":null,\"memo\":null}}\n\n\
         발신자 이름(참고): {sender_name}\n\
         발신자 이메일(참고): {sender_email}\n\
         본문:\n{text}"
    );
    let raw = run_user_ai_prompt(&state, &user, &prompt, false).await?;
    let cleaned = strip_json_fence(&raw);
    if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(cleaned) {
        let obj = if let Some(first) = parsed.get("contacts").and_then(|c| c.as_array()).and_then(|a| a.first()) {
            first.clone()
        } else {
            parsed
        };
        return Ok(Json(obj));
    }
    Ok(Json(serde_json::json!({
        "name": if sender_name.is_empty() { serde_json::Value::Null } else { serde_json::json!(sender_name) },
        "email": if sender_email.is_empty() { serde_json::Value::Null } else { serde_json::json!(sender_email) },
    })))
}

#[utoipa::path(post, path = "/api/ai/calendar/parse", tag = "AI", security(("bearerAuth" = [])), responses((status = 200, description = "AI 일정 파싱")))]
pub async fn parse_calendar_ai(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let raw_input = body
        .get("rawText")
        .or_else(|| body.get("text"))
        .or_else(|| body.get("content"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let text = normalize_plain_text(raw_input);
    if text.trim().is_empty() {
        return Err(AppError::BadRequest("일정을 추출할 메일 본문이 비어 있습니다.".to_string()));
    }
    let reference_date = body
        .get("referenceDate")
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let timezone = body
        .get("timezone")
        .and_then(|v| v.as_str())
        .unwrap_or("Asia/Seoul");

    let prompt = format!(
        "다음 이메일 본문에서 가장 핵심적인 일정 1건을 추출해 JSON 객체로만 반환하세요.\n\
         기준 시각: {reference_date} (시간대: {timezone})\n\
         startAt과 endAt은 반드시 ISO8601 형식(예: 2026-12-07T14:00:00+09:00)으로 작성하고, 종료 시각이 명시되지 않으면 시작 시각 +1시간으로 설정하세요.\n\
         반드시 아래 키 이름을 그대로 사용하세요:\n\
         {{\"title\":\"\",\"description\":null,\"location\":null,\"startAt\":\"\",\"endAt\":\"\",\"isAllDay\":false}}\n\n\
         본문:\n{text}"
    );
    let raw = run_user_ai_prompt(&state, &user, &prompt, false).await?;
    let cleaned = strip_json_fence(&raw);
    if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(cleaned) {
        let obj = if let Some(first) = parsed.get("events").and_then(|c| c.as_array()).and_then(|a| a.first()) {
            first.clone()
        } else {
            parsed
        };
        return Ok(Json(obj));
    }
    Err(AppError::BadRequest("본문에서 일정 정보를 추출하지 못했습니다.".to_string()))
}

#[utoipa::path(post, path = "/api/ai/desk/parse", tag = "AI", security(("bearerAuth" = [])), responses((status = 200, description = "AI 칸반 할 일 파싱")))]
pub async fn parse_desk_task_ai(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let raw_input = body
        .get("rawText")
        .or_else(|| body.get("text"))
        .or_else(|| body.get("content"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let text = normalize_plain_text(raw_input);
    let subject = body.get("subject").and_then(|v| v.as_str()).unwrap_or("");
    if text.trim().is_empty() && subject.trim().is_empty() {
        return Err(AppError::BadRequest("할 일을 추출할 메일 본문이 비어 있습니다.".to_string()));
    }
    let reference_date = body
        .get("referenceDate")
        .and_then(|v| v.as_str())
        .unwrap_or("");

    let prompt = format!(
        "다음 이메일에서 칸반 보드에 등록할 핵심 할 일(업무) 1건을 추출해 JSON 객체로만 반환하세요.\n\
         기준 시각: {reference_date}\n\
         priority는 반드시 none, low, medium, high, urgent 중 하나여야 합니다.\n\
         dueDate는 마감일이 파악되면 YYYY-MM-DD 형식, 없으면 null로 두세요.\n\
         반드시 아래 JSON 형식으로만 응답하세요:\n\
         {{\"title\":\"간결한 할 일 제목\",\"notes\":\"세부 내용 및 요청사항 요약\",\"priority\":\"medium\",\"dueDate\":null}}\n\n\
         제목: {subject}\n\
         본문:\n{text}"
    );
    let raw = run_user_ai_prompt(&state, &user, &prompt, false).await?;
    let cleaned = strip_json_fence(&raw);
    if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(cleaned) {
        let title = parsed
            .get("title")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty())
            .unwrap_or(if subject.is_empty() { "새 할 일" } else { subject });
        let notes = parsed.get("notes").and_then(|v| v.as_str()).unwrap_or("");
        let priority = parsed
            .get("priority")
            .and_then(|v| v.as_str())
            .filter(|p| matches!(*p, "none" | "low" | "medium" | "high" | "urgent"))
            .unwrap_or("medium");
        let due_date = parsed
            .get("dueDate")
            .and_then(|v| v.as_str())
            .filter(|s| !s.trim().is_empty());
        return Ok(Json(serde_json::json!({
            "title": title,
            "notes": notes,
            "priority": priority,
            "dueDate": due_date,
        })));
    }
    Ok(Json(serde_json::json!({
        "title": if subject.is_empty() { "새 할 일" } else { subject },
        "notes": text.chars().take(500).collect::<String>(),
        "priority": "medium",
        "dueDate": null,
    })))
}
