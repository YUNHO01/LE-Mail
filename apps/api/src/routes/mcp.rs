use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::state::AppState;
use axum::extract::State;
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::Json;
use sqlx::Row;
use std::convert::Infallible;
use std::time::Duration;
use tokio_stream::Stream;

async fn is_mcp_enabled(db: &sqlx::MySqlPool, tenant_id: Option<&str>) -> bool {
    if let Some(tid) = tenant_id {
        if let Ok(Some(val)) = sqlx::query_scalar::<_, String>(
            "SELECT `value` FROM `system_settings` WHERE `tenant_id` = ? AND `key` = 'MCP_SERVER_ENABLED' LIMIT 1",
        )
        .bind(tid)
        .fetch_optional(db)
        .await
        {
            return val == "true" || val == "1";
        }
    }
    sqlx::query_scalar::<_, String>(
        "SELECT `value` FROM `system_settings` WHERE `tenant_id` = ? AND `key` = 'MCP_SERVER_ENABLED' LIMIT 1",
    )
    .bind(crate::db::DEFAULT_TENANT_ID)
    .fetch_optional(db)
    .await
    .ok()
    .flatten()
    .is_none_or(|v| v == "true" || v == "1")
}

#[utoipa::path(
    get,
    path = "/api/mcp/health",
    tag = "MCP",
    responses((status = 200, description = "MCP 서버 상태 확인"))
)]
pub async fn mcp_health(State(state): State<AppState>) -> Json<serde_json::Value> {
    let enabled = is_mcp_enabled(&state.db, None).await;
    Json(serde_json::json!({
        "status": if enabled { "UP" } else { "DISABLED" },
        "server": "lemail-mcp-rust",
        "version": env!("CARGO_PKG_VERSION"),
        "endpoints": {
            "sse": "/api/mcp/sse",
            "messages": "/api/mcp/messages"
        },
        "capabilities": {
            "tools": true,
            "resources": true,
            "prompts": true
        }
    }))
}

#[utoipa::path(
    get,
    path = "/api/mcp/sse",
    tag = "MCP",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "MCP SSE 스트림 연결"))
)]
pub async fn mcp_sse(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Sse<impl Stream<Item = Result<Event, Infallible>>>, AppError> {
    if !is_mcp_enabled(&state.db, Some(&user.tenant_id)).await {
        return Err(AppError::Forbidden(
            "관리자 설정에 의해 MCP 서버가 비활성화되어 있습니다.".to_string(),
        ));
    }
    let session_id = uuid::Uuid::new_v4().to_string();
    let stream = async_stream::stream! {
        yield Ok(Event::default().event("endpoint").data(format!("/api/mcp/messages?sessionId={session_id}")));
        loop {
            tokio::time::sleep(Duration::from_secs(25)).await;
            yield Ok(Event::default().comment("keepalive"));
        }
    };
    Ok(Sse::new(stream).keep_alive(KeepAlive::default()))
}

#[utoipa::path(
    post,
    path = "/api/mcp/messages",
    tag = "MCP",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "MCP JSON-RPC 메시지 처리"))
)]
pub async fn mcp_messages(
    user: AuthUser,
    State(state): State<AppState>,
    Json(req): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    if !is_mcp_enabled(&state.db, Some(&user.tenant_id)).await {
        return Err(AppError::Forbidden(
            "관리자 설정에 의해 MCP 서버가 비활성화되어 있습니다.".to_string(),
        ));
    }

    let id = req.get("id").cloned().unwrap_or(serde_json::Value::Null);
    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or_else(|| serde_json::json!({}));

    if method == "tools/call" {
        crate::services::entitlement::consume_mcp_quota(&state, &user.tenant_id).await?;
    }

    let result = match method {
        "initialize" => serde_json::json!({
            "protocolVersion": "2024-11-05",
            "capabilities": { "tools": {}, "resources": {}, "prompts": {} },
            "serverInfo": { "name": "lemail-mcp", "version": env!("CARGO_PKG_VERSION") }
        }),
        "tools/list" => serde_json::json!({
            "tools": [
                { "name": "get_my_profile", "description": "내 프로필 조회", "inputSchema": { "type": "object", "properties": {} } },
                { "name": "list_folders", "description": "편지함 목록 조회", "inputSchema": { "type": "object", "properties": {} } },
                { "name": "list_mails", "description": "메일 목록 조회", "inputSchema": { "type": "object", "properties": { "folderId": { "type": "string" }, "limit": { "type": "number" } } } },
                { "name": "search_mails", "description": "메일 검색", "inputSchema": { "type": "object", "properties": { "query": { "type": "string" } } } },
                { "name": "get_mail_detail", "description": "메일 상세 조회", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } },
                { "name": "search_contacts", "description": "주소록/임직원 검색", "inputSchema": { "type": "object", "properties": { "query": { "type": "string" } } } },
                { "name": "list_company_users", "description": "사내 임직원 목록", "inputSchema": { "type": "object", "properties": {} } },
                { "name": "list_calendars", "description": "캘린더 목록 조회", "inputSchema": { "type": "object", "properties": {} } },
                { "name": "list_events", "description": "일정 목록 조회", "inputSchema": { "type": "object", "properties": { "start": { "type": "string" }, "end": { "type": "string" } } } },
                { "name": "mark_mail_read", "description": "읽음 상태 변경", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "isRead": { "type": "boolean" } }, "required": ["id", "isRead"] } },
                { "name": "toggle_mail_star", "description": "별표 토글", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "isStarred": { "type": "boolean" } }, "required": ["id", "isStarred"] } },
                { "name": "move_mail", "description": "메일 이동", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "targetFolderId": { "type": "string" } }, "required": ["id", "targetFolderId"] } },
                { "name": "delete_mail", "description": "메일 삭제", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } },
                { "name": "report_spam", "description": "스팸 신고", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } },
                { "name": "create_draft", "description": "임시저장 생성", "inputSchema": { "type": "object", "properties": { "subject": { "type": "string" }, "bodyText": { "type": "string" } } } },
                { "name": "send_mail", "description": "메일 발송", "inputSchema": { "type": "object", "properties": { "to": { "type": "array" }, "subject": { "type": "string" }, "bodyText": { "type": "string" } }, "required": ["to", "subject"] } },
                { "name": "create_folder", "description": "편지함 생성", "inputSchema": { "type": "object", "properties": { "name": { "type": "string" } }, "required": ["name"] } },
                { "name": "create_contact", "description": "연락처 생성", "inputSchema": { "type": "object", "properties": { "name": { "type": "string" }, "email": { "type": "string" } }, "required": ["name", "email"] } },
                { "name": "create_event", "description": "일정 생성", "inputSchema": { "type": "object", "properties": { "calendarId": { "type": "string" }, "title": { "type": "string" }, "startAt": { "type": "string" }, "endAt": { "type": "string" } }, "required": ["calendarId", "title", "startAt", "endAt"] } },
                { "name": "update_event", "description": "일정 수정", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "title": { "type": "string" } }, "required": ["id"] } },
                { "name": "desk_list_projects", "description": "업무 데스크 칸반 프로젝트 목록 조회", "inputSchema": { "type": "object", "properties": {} } },
                { "name": "desk_list_tasks", "description": "칸반 프로젝트 내 업무 목록 조회", "inputSchema": { "type": "object", "properties": { "projectId": { "type": "string" } }, "required": ["projectId"] } },
                { "name": "desk_create_task", "description": "칸반 프로젝트에 새 업무 생성", "inputSchema": { "type": "object", "properties": { "projectId": { "type": "string" }, "title": { "type": "string" }, "priority": { "type": "string" } }, "required": ["projectId", "title"] } },
                { "name": "desk_move_task_lane", "description": "칸반 업무 레인 이동", "inputSchema": { "type": "object", "properties": { "taskId": { "type": "string" }, "laneId": { "type": "string" } }, "required": ["taskId", "laneId"] } },
                { "name": "desk_archive_task", "description": "칸반 업무 보관", "inputSchema": { "type": "object", "properties": { "taskId": { "type": "string" } }, "required": ["taskId"] } }
            ]
        }),
        "tools/call" => {
            let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or_else(|| serde_json::json!({}));
            let tool_out = execute_mcp_tool(&state, &user, name, args).await?;
            serde_json::json!({
                "content": [{ "type": "text", "text": serde_json::to_string_pretty(&tool_out).unwrap_or_default() }]
            })
        }
        "resources/list" => serde_json::json!({
            "resources": [
                { "uri": "lemail://profile", "name": "My Profile", "mimeType": "application/json" },
                { "uri": "lemail://folders", "name": "Mail Folders", "mimeType": "application/json" },
                { "uri": "lemail://calendars", "name": "Calendars", "mimeType": "application/json" }
            ]
        }),
        "resources/read" => {
            let uri = params.get("uri").and_then(|v| v.as_str()).unwrap_or("");
            let data = match uri {
                "lemail://profile" => serde_json::json!({ "id": user.id, "email": user.email, "name": user.name, "role": user.role }),
                "lemail://folders" => execute_mcp_tool(&state, &user, "list_folders", serde_json::json!({})).await?,
                "lemail://calendars" => execute_mcp_tool(&state, &user, "list_calendars", serde_json::json!({})).await?,
                _ => return Err(AppError::NotFound("리소스를 찾을 수 없습니다.".to_string())),
            };
            serde_json::json!({
                "contents": [{ "uri": uri, "mimeType": "application/json", "text": serde_json::to_string_pretty(&data).unwrap_or_default() }]
            })
        }
        "prompts/list" => serde_json::json!({
            "prompts": [
                { "name": "summarize_inbox", "description": "최근 받은편지함 요약" },
                { "name": "draft_reply", "description": "메일 답장 초안 작성" }
            ]
        }),
        "prompts/get" => {
            let pname = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            serde_json::json!({
                "description": pname,
                "messages": [{ "role": "user", "content": { "type": "text", "text": format!("LEMail prompt: {pname}") } }]
            })
        }
        _ => serde_json::json!({}),
    };

    Ok(Json(serde_json::json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result,
    })))
}

async fn execute_mcp_tool(
    state: &AppState,
    user: &AuthUser,
    name: &str,
    args: serde_json::Value,
) -> Result<serde_json::Value, AppError> {
    match name {
        "get_my_profile" => Ok(serde_json::json!({
            "id": user.id,
            "email": user.email,
            "name": user.name,
            "role": user.role,
        })),
        "list_folders" => {
            let rows = sqlx::query(
                "SELECT `id`, `name`, `type`, `sort_order` FROM `mail_folder` WHERE `user_id` = ? ORDER BY `sort_order` ASC",
            )
            .bind(&user.id)
            .fetch_all(&state.db)
            .await?;
            let items: Vec<_> = rows
                .into_iter()
                .map(|r| serde_json::json!({
                    "id": r.try_get::<String, _>("id").unwrap_or_default(),
                    "name": r.try_get::<String, _>("name").unwrap_or_default(),
                    "type": r.try_get::<String, _>("type").unwrap_or_default(),
                }))
                .collect();
            Ok(serde_json::json!({ "folders": items }))
        }
        "list_mails" | "search_mails" => {
            let limit = args.get("limit").and_then(|v| v.as_i64()).unwrap_or(20).clamp(1, 50);
            let q_pat = args
                .get("query")
                .and_then(|v| v.as_str())
                .map(|s| format!("%{}%", s.trim()));
            let folder_id = args.get("folderId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let rows = sqlx::query(
                "SELECT mm.`id`, mm.`sender`, mm.`subject`, um.`is_read`, mm.`created_at`
                 FROM `user_mail` um
                 INNER JOIN `mail_message` mm ON mm.`id` = um.`message_id`
                 WHERE um.`user_id` = ? AND um.`is_deleted` = FALSE
                   AND (? IS NULL OR um.`folder_id` = ?)
                   AND (? IS NULL OR mm.`subject` LIKE ? OR mm.`sender` LIKE ?)
                 ORDER BY mm.`created_at` DESC LIMIT ?",
            )
            .bind(&user.id)
            .bind(folder_id.as_deref())
            .bind(folder_id.as_deref())
            .bind(q_pat.as_deref())
            .bind(q_pat.as_deref())
            .bind(q_pat.as_deref())
            .bind(limit)
            .fetch_all(&state.db)
            .await?;
            let items: Vec<_> = rows
                .into_iter()
                .map(|r| serde_json::json!({
                    "id": r.try_get::<String, _>("id").unwrap_or_default(),
                    "sender": r.try_get::<String, _>("sender").unwrap_or_default(),
                    "subject": r.try_get::<Option<String>, _>("subject").ok().flatten(),
                    "isRead": r.try_get::<bool, _>("is_read").unwrap_or(false),
                }))
                .collect();
            Ok(serde_json::json!({ "items": items }))
        }
        "get_mail_detail" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("");
            let row = sqlx::query(
                "SELECT mm.`id`, mm.`sender`, mm.`subject` FROM `user_mail` um INNER JOIN `mail_message` mm ON mm.`id` = um.`message_id` WHERE um.`user_id` = ? AND (mm.`id` = ? OR um.`id` = ?) LIMIT 1",
            )
            .bind(&user.id)
            .bind(id)
            .bind(id)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::NotFound("메일을 찾을 수 없습니다.".to_string()))?;
            Ok(serde_json::json!({
                "id": row.try_get::<String, _>("id").unwrap_or_default(),
                "sender": row.try_get::<String, _>("sender").unwrap_or_default(),
                "subject": row.try_get::<Option<String>, _>("subject").ok().flatten(),
            }))
        }
        "search_contacts" | "list_company_users" => {
            let q = args.get("query").and_then(|v| v.as_str()).unwrap_or("").trim();
            let pat = format!("%{q}%");
            let visible_tenants =
                crate::services::org_sharing::get_visible_tenant_ids(&state.db, &user.tenant_id)
                    .await?;
            let placeholders =
                crate::services::org_sharing::sql_in_placeholders(visible_tenants.len());
            let sql = format!(
                "SELECT u.`name`, u.`email`, t.`name` AS tenant_name
                 FROM `user` u
                 LEFT JOIN `tenants` t ON t.`id` = u.`tenant_id`
                 WHERE u.`tenant_id` IN ({placeholders}) AND u.`is_active` = TRUE AND (u.`name` LIKE ? OR u.`email` LIKE ?)
                 LIMIT 20"
            );
            let mut query = sqlx::query(&sql);
            for tid in &visible_tenants {
                query = query.bind(tid);
            }
            let rows = query
                .bind(&pat)
                .bind(&pat)
                .fetch_all(&state.db)
                .await?;
            let items: Vec<_> = rows
                .into_iter()
                .map(|r| serde_json::json!({
                    "name": r.try_get::<String, _>("name").unwrap_or_default(),
                    "email": r.try_get::<String, _>("email").unwrap_or_default(),
                    "tenantName": r.try_get::<Option<String>, _>("tenant_name").ok().flatten(),
                }))
                .collect();
            Ok(serde_json::json!({ "items": items }))
        }
        "list_calendars" => {
            let rows = sqlx::query("SELECT `id`, `name`, `type` FROM `calendar` WHERE `user_id` = ?")
                .bind(&user.id)
                .fetch_all(&state.db)
                .await?;
            let items: Vec<_> = rows
                .into_iter()
                .map(|r| serde_json::json!({
                    "id": r.try_get::<String, _>("id").unwrap_or_default(),
                    "name": r.try_get::<String, _>("name").unwrap_or_default(),
                    "type": r.try_get::<String, _>("type").unwrap_or_default(),
                }))
                .collect();
            Ok(serde_json::json!({ "calendars": items }))
        }
        "list_events" => {
            let rows = sqlx::query("SELECT `id`, `title`, `start_at`, `end_at` FROM `calendar_event` WHERE `user_id` = ? ORDER BY `start_at` ASC LIMIT 50")
                .bind(&user.id)
                .fetch_all(&state.db)
                .await?;
            let items: Vec<_> = rows
                .into_iter()
                .map(|r| serde_json::json!({
                    "id": r.try_get::<String, _>("id").unwrap_or_default(),
                    "title": r.try_get::<String, _>("title").unwrap_or_default(),
                }))
                .collect();
            Ok(serde_json::json!({ "events": items }))
        }
        "send_mail" => {
            let allow_direct: bool = sqlx::query_scalar::<_, String>(
                "SELECT `value` FROM `system_settings` WHERE `key` = 'MCP_ALLOW_DIRECT_SEND' LIMIT 1",
            )
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten()
            .is_some_and(|v| v == "true" || v == "1");
            if !allow_direct {
                return Err(AppError::Forbidden(
                    "관리자 정책(MCP_ALLOW_DIRECT_SEND)에 의해 MCP 직접 메일 발송이 허용되지 않습니다. create_draft를 사용해 주세요.".to_string(),
                ));
            }
            let dto: crate::routes::mail::SendMailDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("send_mail 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::mail::send_mail(
                user.clone(),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(res)
        }
        "create_draft" => {
            let (_, Json(res)) = crate::routes::mail::save_draft(
                user.clone(),
                State(state.clone()),
                Json(args),
            )
            .await?;
            Ok(res)
        }
        "mark_mail_read" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let is_read = args.get("isRead").and_then(|v| v.as_bool()).unwrap_or(true);
            sqlx::query("UPDATE `user_mail` SET `is_read` = ?, `is_seen` = ? WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?)")
                .bind(is_read)
                .bind(is_read)
                .bind(&user.id)
                .bind(&id)
                .bind(&id)
                .execute(&state.db)
                .await?;
            Ok(serde_json::json!({ "success": true }))
        }
        "toggle_mail_star" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let is_starred = args.get("isStarred").and_then(|v| v.as_bool()).unwrap_or(true);
            sqlx::query("UPDATE `user_mail` SET `is_starred` = ? WHERE `user_id` = ? AND (`message_id` = ? OR `id` = ?)")
                .bind(is_starred)
                .bind(&user.id)
                .bind(&id)
                .bind(&id)
                .execute(&state.db)
                .await?;
            Ok(serde_json::json!({ "success": true }))
        }
        "move_mail" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let target = args.get("targetFolderId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::mail::move_mail(
                user.clone(),
                State(state.clone()),
                axum::extract::Path(id),
                Json(crate::routes::mail::MoveMailDto {
                    target_folder_id: target,
                    folder_id: None,
                }),
            )
            .await?;
            Ok(res)
        }
        "delete_mail" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::mail::delete_mail(
                user.clone(),
                State(state.clone()),
                axum::extract::Path(id),
                axum::extract::Query(std::collections::HashMap::new()),
            )
            .await?;
            Ok(res)
        }
        "report_spam" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::mail::report_spam(
                user.clone(),
                State(state.clone()),
                axum::extract::Path(id),
            )
            .await?;
            Ok(res)
        }
        "create_folder" => {
            let dto: crate::routes::mail_folder::CreateMailFolderDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("create_folder 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::mail_folder::create_folder(
                user.clone(),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "create_contact" => {
            let dto: crate::routes::contacts::CreateContactDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("create_contact 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::contacts::create_contact(
                user.clone(),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "create_event" => {
            let dto: crate::routes::calendar::CreateEventDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("create_event 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::calendar::create_event(
                user.clone(),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(res)
        }
        "update_event" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let title = args.get("title").and_then(|v| v.as_str());
            sqlx::query("UPDATE `calendar_event` SET `title` = COALESCE(?, `title`) WHERE `id` = ? AND `user_id` = ?")
                .bind(title)
                .bind(&id)
                .bind(&user.id)
                .execute(&state.db)
                .await?;
            Ok(serde_json::json!({ "success": true, "id": id }))
        }
        "desk_list_projects" => {
            let Json(res) = crate::routes::desk::list_projects(user.clone(), State(state.clone())).await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_list_tasks" => {
            let project_id = args.get("projectId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::desk::list_tasks(
                user.clone(),
                axum::extract::Path(project_id),
                axum::extract::Query(crate::routes::desk::TaskListQuery { archived: Some(false), lane_id: None }),
                State(state.clone()),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_create_task" => {
            let project_id = args.get("projectId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let title = args.get("title").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let priority = args.get("priority").and_then(|v| v.as_str()).map(|s| s.to_string());
            let (_, Json(res)) = crate::routes::desk::create_task(
                user.clone(),
                axum::extract::Path(project_id),
                State(state.clone()),
                Json(crate::routes::desk::CreateDeskTaskDto {
                    title,
                    lane_id: None,
                    notes: None,
                    priority,
                    kind: None,
                    due_date: None,
                    module_id: None,
                    cycle_id: None,
                    source_mail_id: None,
                    label_ids: None,
                    assignee_ids: None,
                }),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_move_task_lane" => {
            let task_id = args.get("taskId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let lane_id = args.get("laneId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let Json(res) = crate::routes::desk::update_task(
                user.clone(),
                axum::extract::Path(task_id),
                State(state.clone()),
                Json(crate::routes::desk::UpdateDeskTaskDto {
                    title: None,
                    notes: None,
                    lane_id,
                    priority: None,
                    kind: None,
                    due_date: None,
                    clear_due_date: None,
                    module_id: None,
                    clear_module_id: None,
                    cycle_id: None,
                    clear_cycle_id: None,
                    sort_order: None,
                    label_ids: None,
                    assignee_ids: None,
                }),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_archive_task" => {
            let task_id = args.get("taskId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            crate::routes::desk::archive_task(
                user.clone(),
                axum::extract::Path(task_id.clone()),
                State(state.clone()),
            )
            .await?;
            Ok(serde_json::json!({ "success": true, "taskId": task_id }))
        }
        _ => Err(AppError::BadRequest(format!("지원하지 않는 MCP 도구: {name}"))),
    }
}
