use crate::error::AppError;
use crate::middleware::auth::{AuthUser, McpAuthUser};
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::Json;
use sqlx::Row;
use std::convert::Infallible;
use std::time::Duration;
use tokio_stream::Stream;

const DESK_WORKFLOW_SKILL_MD: &str = include_str!("../assets/desk-product-dev-skill.md");
const DESK_OPS_WORKFLOW_SKILL_MD: &str = include_str!("../assets/desk-ops-project-skill.md");
const DESK_MEETING_WORKFLOW_SKILL_MD: &str = include_str!("../assets/desk-ops-meeting-skill.md");

fn infer_attachment_content_type(file_name: &str) -> &'static str {
    let ext = file_name
        .rsplit('.')
        .next()
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "md" => "text/markdown; charset=utf-8",
        "txt" => "text/plain; charset=utf-8",
        "csv" => "text/csv; charset=utf-8",
        "json" => "application/json; charset=utf-8",
        "html" | "htm" => "text/html; charset=utf-8",
        "pdf" => "application/pdf",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "application/octet-stream",
    }
}

const MAX_MCP_INLINE_ATTACHMENT_BYTES: usize = 5 * 1024 * 1024;

fn is_text_like_attachment(content_type: &str, file_name: &str) -> bool {
    let mime = content_type
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_ascii_lowercase();
    if mime.starts_with("text/")
        || matches!(
            mime.as_str(),
            "application/json"
                | "application/xml"
                | "application/javascript"
                | "application/x-javascript"
                | "application/yaml"
                | "application/x-yaml"
                | "application/toml"
                | "application/sql"
                | "application/x-sh"
        )
        || mime.ends_with("+json")
        || mime.ends_with("+xml")
    {
        return true;
    }
    let ext = file_name
        .rsplit('.')
        .next()
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    matches!(
        ext.as_str(),
        "md" | "markdown"
            | "txt"
            | "json"
            | "csv"
            | "tsv"
            | "xml"
            | "yaml"
            | "yml"
            | "html"
            | "htm"
            | "css"
            | "js"
            | "ts"
            | "tsx"
            | "jsx"
            | "sql"
            | "log"
            | "ini"
            | "conf"
            | "env"
            | "toml"
            | "sh"
            | "py"
            | "rs"
            | "go"
            | "java"
    )
}

#[utoipa::path(
    get,
    path = "/api/mcp/skills/{skill_name}",
    tag = "MCP",
    params(
        ("skill_name" = String, Path, description = "다운로드할 Desk 스킬 이름 (desk-product-dev | desk-ops-project | desk-ops-meeting)")
    ),
    responses(
        (status = 200, description = "SKILL.md 파일 다운로드", content_type = "text/markdown"),
        (status = 404, description = "지원하지 않는 스킬 이름")
    )
)]
pub async fn download_mcp_skill(Path(skill_name): Path<String>) -> Result<Response, AppError> {
    let (filename, content) = match skill_name.as_str() {
        "desk-product-dev" => ("desk-product-dev-SKILL.md", DESK_WORKFLOW_SKILL_MD),
        "desk-ops-project" => ("desk-ops-project-SKILL.md", DESK_OPS_WORKFLOW_SKILL_MD),
        "desk-ops-meeting" => ("desk-ops-meeting-SKILL.md", DESK_MEETING_WORKFLOW_SKILL_MD),
        _ => {
            return Err(AppError::NotFound(format!(
                "지원하지 않는 스킬입니다: {skill_name}"
            )))
        }
    };

    let disposition = format!("attachment; filename=\"{filename}\"");
    let mut response = (StatusCode::OK, content).into_response();
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/markdown; charset=utf-8"),
    );
    if let Ok(val) = HeaderValue::from_str(&disposition) {
        response.headers_mut().insert(header::CONTENT_DISPOSITION, val);
    }
    Ok(response)
}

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
            "streamableHttp": "/api/mcp",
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
    McpAuthUser(user): McpAuthUser,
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
    McpAuthUser(user): McpAuthUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    if !is_mcp_enabled(&state.db, Some(&user.tenant_id)).await {
        return Err(AppError::Forbidden(
            "관리자 설정에 의해 MCP 서버가 비활성화되어 있습니다.".to_string(),
        ));
    }

    let response_json = handle_mcp_jsonrpc(&state, &user, &headers, &req, false).await?;
    Ok(Json(response_json))
}

#[utoipa::path(
    post,
    path = "/api/mcp",
    tag = "MCP",
    security(("bearerAuth" = [])),
    responses(
        (status = 200, description = "MCP Streamable HTTP JSON-RPC 응답"),
        (status = 202, description = "MCP Notification 수신 확인")
    )
)]
pub async fn mcp_streamable_post(
    McpAuthUser(user): McpAuthUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(req): Json<serde_json::Value>,
) -> Result<Response, AppError> {
    if !is_mcp_enabled(&state.db, Some(&user.tenant_id)).await {
        return Err(AppError::Forbidden(
            "관리자 설정에 의해 MCP 서버가 비활성화되어 있습니다.".to_string(),
        ));
    }

    let session_id = headers
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());

    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let is_notification = method.starts_with("notifications/") || req.get("id").is_none();

    if is_notification {
        let mut resp = StatusCode::ACCEPTED.into_response();
        if let Ok(val) = HeaderValue::from_str(&session_id) {
            resp.headers_mut().insert("mcp-session-id", val);
        }
        return Ok(resp);
    }

    let response_json = handle_mcp_jsonrpc(&state, &user, &headers, &req, true).await?;
    let mut resp = (StatusCode::OK, Json(response_json)).into_response();
    if let Ok(val) = HeaderValue::from_str(&session_id) {
        resp.headers_mut().insert("mcp-session-id", val);
    }
    Ok(resp)
}

#[utoipa::path(
    get,
    path = "/api/mcp",
    tag = "MCP",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "MCP Streamable HTTP SSE 서버 푸시 스트림"))
)]
pub async fn mcp_streamable_get(
    McpAuthUser(user): McpAuthUser,
    State(state): State<AppState>,
    headers: HeaderMap,
) -> Result<Response, AppError> {
    if !is_mcp_enabled(&state.db, Some(&user.tenant_id)).await {
        return Err(AppError::Forbidden(
            "관리자 설정에 의해 MCP 서버가 비활성화되어 있습니다.".to_string(),
        ));
    }

    let session_id = headers
        .get("mcp-session-id")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());

    let stream = async_stream::stream! {
        loop {
            tokio::time::sleep(Duration::from_secs(25)).await;
            yield Ok::<Event, Infallible>(Event::default().comment("keepalive"));
        }
    };
    let mut resp = Sse::new(stream).keep_alive(KeepAlive::default()).into_response();
    if let Ok(val) = HeaderValue::from_str(&session_id) {
        resp.headers_mut().insert("mcp-session-id", val);
    }
    Ok(resp)
}

#[utoipa::path(
    delete,
    path = "/api/mcp",
    tag = "MCP",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "MCP Streamable HTTP 세션 종료"))
)]
pub async fn mcp_streamable_delete(McpAuthUser(_user): McpAuthUser) -> StatusCode {
    StatusCode::NO_CONTENT
}

async fn handle_mcp_jsonrpc(
    state: &AppState,
    user: &AuthUser,
    headers: &HeaderMap,
    req: &serde_json::Value,
    streamable_http: bool,
) -> Result<serde_json::Value, AppError> {
    let id = req.get("id").cloned().unwrap_or(serde_json::Value::Null);
    let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
    let params = req.get("params").cloned().unwrap_or_else(|| serde_json::json!({}));

    if method == "tools/call" {
        crate::services::entitlement::consume_mcp_quota(state, &user.tenant_id).await?;
    }

    let result = match method {
        "initialize" => {
            let requested_version = params
                .get("protocolVersion")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let protocol_version = if streamable_http {
                match requested_version {
                    "2024-11-05" => "2024-11-05",
                    "2025-06-18" => "2025-06-18",
                    "2025-11-25" => "2025-11-25",
                    _ => "2025-03-26",
                }
            } else {
                "2024-11-05"
            };
            let base_url = crate::routes::oauth::resolve_public_base_url(headers, state);
            serde_json::json!({
                "protocolVersion": protocol_version,
                "capabilities": { "tools": {}, "resources": {}, "prompts": {} },
                "serverInfo": {
                    "name": "lemail-mcp",
                    "title": "LEMail",
                    "version": env!("CARGO_PKG_VERSION"),
                    "description": "LEMail 메일·주소록·캘린더·업무 데스크 통합 MCP 서버",
                    "websiteUrl": base_url,
                    "icons": [
                        {
                            "src": format!("{base_url}/icons/icon-192x192.png"),
                            "mimeType": "image/png",
                            "sizes": ["192x192"]
                        },
                        {
                            "src": format!("{base_url}/icons/icon-512x512.png"),
                            "mimeType": "image/png",
                            "sizes": ["512x512"]
                        }
                    ]
                }
            })
        }
        "tools/list" => serde_json::json!({ "tools": mcp_tools_list() }),
        "tools/call" => {
            let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let req_scope = required_scope_for_tool(name);
            if !user.has_mcp_scope(req_scope) {
                return Err(AppError::Forbidden(format!(
                    "권한 부족: '{name}' 도구를 실행하려면 '{req_scope}' 스코프가 필요합니다."
                )));
            }
            let args = params.get("arguments").cloned().unwrap_or_else(|| serde_json::json!({}));
            let tool_out = execute_mcp_tool(state, user, name, args).await?;
            serde_json::json!({
                "content": [{ "type": "text", "text": serde_json::to_string_pretty(&tool_out).unwrap_or_default() }]
            })
        }
        "resources/list" => serde_json::json!({
            "resources": [
                { "uri": "lemail://profile", "name": "My Profile", "mimeType": "application/json" },
                { "uri": "lemail://folders", "name": "Mail Folders", "mimeType": "application/json" },
                { "uri": "lemail://calendars", "name": "Calendars", "mimeType": "application/json" },
                { "uri": "lemail://desk/workflow-skill", "name": "Desk Product Dev Workflow Skill", "mimeType": "text/markdown" },
                { "uri": "lemail://desk/ops-workflow-skill", "name": "Desk Ops Project Workflow Skill", "mimeType": "text/markdown" },
                { "uri": "lemail://desk/meeting-workflow-skill", "name": "Desk Ops Meeting Workflow Skill", "mimeType": "text/markdown" }
            ]
        }),
        "resources/read" => {
            let uri = params.get("uri").and_then(|v| v.as_str()).unwrap_or("");
            if uri == "lemail://desk/workflow-skill" {
                serde_json::json!({
                    "contents": [{ "uri": uri, "mimeType": "text/markdown", "text": DESK_WORKFLOW_SKILL_MD }]
                })
            } else if uri == "lemail://desk/ops-workflow-skill" {
                serde_json::json!({
                    "contents": [{ "uri": uri, "mimeType": "text/markdown", "text": DESK_OPS_WORKFLOW_SKILL_MD }]
                })
            } else if uri == "lemail://desk/meeting-workflow-skill" {
                serde_json::json!({
                    "contents": [{ "uri": uri, "mimeType": "text/markdown", "text": DESK_MEETING_WORKFLOW_SKILL_MD }]
                })
            } else {
                let data = match uri {
                    "lemail://profile" => serde_json::json!({ "id": user.id, "email": user.email, "name": user.name, "role": user.role }),
                    "lemail://folders" => execute_mcp_tool(state, user, "list_folders", serde_json::json!({})).await?,
                    "lemail://calendars" => execute_mcp_tool(state, user, "list_calendars", serde_json::json!({})).await?,
                    _ => return Err(AppError::NotFound("리소스를 찾을 수 없습니다.".to_string())),
                };
                serde_json::json!({
                    "contents": [{ "uri": uri, "mimeType": "application/json", "text": serde_json::to_string_pretty(&data).unwrap_or_default() }]
                })
            }
        }
        "prompts/list" => serde_json::json!({
            "prompts": [
                { "name": "summarize_inbox", "description": "최근 받은편지함 요약" },
                { "name": "draft_reply", "description": "메일 답장 초안 작성" },
                { "name": "desk_product_dev_workflow", "description": "LEMail Desk 제품 기획·자동등록 및 구현대기 순차구현 표준 워크플로우 지침" },
                { "name": "desk_ops_project_workflow", "description": "LEMail Desk 비개발 일반 업무(기획·행사·TF·경영지원) WBS 등록 및 초안대기 순차처리 표준 워크플로우 지침" },
                { "name": "desk_ops_meeting_workflow", "description": "LEMail Desk 회의록·녹취록 분석, 액션아이템 등록 및 후속대기 팔로업 메일 초안 작성 표준 워크플로우 지침" }
            ]
        }),
        "prompts/get" => {
            let pname = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let text = match pname {
                "desk_product_dev_workflow" => DESK_WORKFLOW_SKILL_MD.to_string(),
                "desk_ops_project_workflow" => DESK_OPS_WORKFLOW_SKILL_MD.to_string(),
                "desk_ops_meeting_workflow" => DESK_MEETING_WORKFLOW_SKILL_MD.to_string(),
                _ => format!("LEMail prompt: {pname}"),
            };
            serde_json::json!({
                "description": pname,
                "messages": [{ "role": "user", "content": { "type": "text", "text": text } }]
            })
        }
        _ => serde_json::json!({}),
    };

    Ok(serde_json::json!({
        "jsonrpc": "2.0",
        "id": id,
        "result": result,
    }))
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
        "send_web_push" => {
            let dto: crate::routes::push::SendPushDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("send_web_push 인자 오류: {e}")))?;
            let Json(res) = crate::routes::push::send_push_to_users(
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
        "desk_get_project_context" => {
            let project_id = args.get("projectId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(project) = crate::routes::desk::get_project(user.clone(), axum::extract::Path(project_id.clone()), State(state.clone())).await?;
            let Json(lanes) = crate::routes::desk::list_lanes(user.clone(), axum::extract::Path(project_id.clone()), State(state.clone())).await?;
            let Json(task_kinds) = crate::routes::desk::list_task_kinds(user.clone(), axum::extract::Path(project_id.clone()), State(state.clone())).await?;
            let Json(cycles) = crate::routes::desk::list_cycles(user.clone(), axum::extract::Path(project_id.clone()), State(state.clone())).await?;
            let Json(modules) = crate::routes::desk::list_modules(user.clone(), axum::extract::Path(project_id.clone()), State(state.clone())).await?;
            let Json(labels) = crate::routes::desk::list_labels(user.clone(), axum::extract::Path(project_id), State(state.clone())).await?;
            Ok(serde_json::json!({
                "project": project,
                "lanes": lanes,
                "taskKinds": task_kinds,
                "cycles": cycles,
                "modules": modules,
                "labels": labels
            }))
        }
        "desk_bootstrap_project" => {
            let dto: crate::routes::desk::BootstrapDeskProjectDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("desk_bootstrap_project 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::desk::bootstrap_project(
                user.clone(),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_list_tasks" => {
            let project_id = args.get("projectId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let lane_id = args.get("laneId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let archived = args.get("archived").and_then(|v| v.as_bool()).unwrap_or(false);
            let cycle_id = args.get("cycleId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let module_id = args.get("moduleId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let status_filter = args.get("status").and_then(|v| v.as_str()).map(|s| s.to_string());
            let query = args.get("query").and_then(|v| v.as_str()).map(|s| s.to_string());
            let assignee_id = args.get("assigneeId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let limit = args.get("limit").and_then(|v| v.as_i64());
            let offset = args.get("offset").and_then(|v| v.as_i64());
            let compact = args.get("compact").and_then(|v| v.as_bool());
            let res = crate::routes::desk::query_project_tasks_paged(
                user.clone(),
                project_id,
                crate::routes::desk::TaskListQuery {
                    archived: Some(archived),
                    lane_id,
                    cycle_id,
                    module_id,
                    status: status_filter,
                    query,
                    assignee_id,
                    limit,
                    offset,
                    compact,
                },
                state.clone(),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_get_task_detail" => {
            let project_id = args.get("projectId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let task_id = args.get("taskId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(tasks) = crate::routes::desk::list_tasks(
                user.clone(),
                axum::extract::Path(project_id),
                axum::extract::Query(crate::routes::desk::TaskListQuery { archived: Some(false), ..Default::default() }),
                State(state.clone()),
            )
            .await?;
            let task = tasks.into_iter().find(|t| t.id == task_id);
            let Json(comments) = crate::routes::desk::list_comments(user.clone(), axum::extract::Path(task_id.clone()), State(state.clone())).await?;
            let Json(history) = crate::routes::desk::list_history(user.clone(), axum::extract::Path(task_id.clone()), State(state.clone())).await?;
            let Json(attachments) = crate::routes::desk::list_attachments(user.clone(), axum::extract::Path(task_id.clone()), State(state.clone())).await?;
            let Json(relations) = crate::routes::desk::list_task_relations(user.clone(), axum::extract::Path(task_id), State(state.clone())).await?;
            Ok(serde_json::json!({
                "task": task,
                "comments": comments,
                "history": history,
                "attachments": attachments,
                "relations": relations
            }))
        }
        "desk_create_task" => {
            let project_id = args.get("projectId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let mut dto: crate::routes::desk::CreateDeskTaskDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("desk_create_task 인자 오류: {e}")))?;
            if dto.assignee_ids.as_ref().map_or(true, |v| v.is_empty()) {
                dto.assignee_ids = Some(vec![user.id.clone()]);
            }
            let (_, Json(res)) = crate::routes::desk::create_task(
                user.clone(),
                axum::extract::Path(project_id),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_update_task" => {
            let task_id = args.get("taskId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let mut dto: crate::routes::desk::UpdateDeskTaskDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("desk_update_task 인자 오류: {e}")))?;
            if dto.lane_id.is_some() && !dto.ignore_blockers.unwrap_or(false) {
                dto.enforce_blockers = Some(true);
            }
            let Json(res) = crate::routes::desk::update_task(
                user.clone(),
                axum::extract::Path(task_id),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_move_task_lane" => {
            let task_id = args.get("taskId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let lane_id = args.get("laneId").and_then(|v| v.as_str()).map(|s| s.to_string());
            let ignore_blockers = args.get("ignoreBlockers").and_then(|v| v.as_bool()).unwrap_or(false);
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
                    kind_name: None,
                    module_name: None,
                    label_names: None,
                    blocked_by_task_ids: None,
                    blocks_task_ids: None,
                    relates_to_task_ids: None,
                    ignore_blockers: Some(ignore_blockers),
                    enforce_blockers: Some(!ignore_blockers),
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
        "desk_upload_task_attachment" => {
            let task_id = args
                .get("taskId")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if task_id.is_empty() {
                return Err(AppError::BadRequest("taskId는 필수입니다.".to_string()));
            }
            let file_name = args
                .get("fileName")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if file_name.is_empty() {
                return Err(AppError::BadRequest("fileName은 필수입니다.".to_string()));
            }

            let raw_base64 = args
                .get("contentBase64")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty());
            let raw_text = args
                .get("contentText")
                .or_else(|| args.get("content"))
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty());

            let content_base64 = if let Some(b64) = raw_base64 {
                b64.to_string()
            } else if let Some(text) = raw_text {
                use base64::Engine as _;
                base64::engine::general_purpose::STANDARD.encode(text.as_bytes())
            } else {
                return Err(AppError::BadRequest(
                    "contentText 또는 contentBase64 중 하나를 반드시 전달해야 합니다.".to_string(),
                ));
            };

            let content_type = args
                .get("contentType")
                .and_then(|v| v.as_str())
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| infer_attachment_content_type(&file_name).to_string());
            let dto = crate::routes::desk::UploadDeskAttachmentDto {
                file_name,
                content_type,
                content_base64,
            };
            let (_, Json(res)) = crate::routes::desk::upload_attachment(
                user.clone(),
                axum::extract::Path(task_id),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_download_task_attachment" => {
            let attachment_id = args
                .get("attachmentId")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if attachment_id.is_empty() {
                return Err(AppError::BadRequest("attachmentId는 필수입니다.".to_string()));
            }
            let payload =
                crate::routes::desk::fetch_attachment_for_user(state, user, &attachment_id).await?;
            let file_size = payload.bytes.len();
            if file_size > MAX_MCP_INLINE_ATTACHMENT_BYTES {
                return Err(AppError::BadRequest(format!(
                    "첨부파일 크기({file_size} bytes)가 MCP 인라인 반환 한도({MAX_MCP_INLINE_ATTACHMENT_BYTES} bytes)를 초과합니다. 웹 또는 REST API(/api/desk/attachments/{attachment_id}/download)를 이용해 주세요."
                )));
            }
            if is_text_like_attachment(&payload.content_type, &payload.file_name) {
                if let Ok(text) = std::str::from_utf8(&payload.bytes) {
                    return Ok(serde_json::json!({
                        "attachmentId": attachment_id,
                        "taskId": payload.task_id,
                        "fileName": payload.file_name,
                        "contentType": payload.content_type,
                        "fileSize": file_size,
                        "encoding": "utf-8",
                        "contentText": text,
                    }));
                }
            }
            use base64::Engine as _;
            let content_base64 = base64::engine::general_purpose::STANDARD.encode(&payload.bytes);
            Ok(serde_json::json!({
                "attachmentId": attachment_id,
                "taskId": payload.task_id,
                "fileName": payload.file_name,
                "contentType": payload.content_type,
                "fileSize": file_size,
                "encoding": "base64",
                "contentBase64": content_base64,
            }))
        }
        "desk_add_task_comment" => {
            let task_id = args.get("taskId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dto: crate::routes::desk::CreateDeskCommentDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("desk_add_task_comment 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::desk::create_comment(
                user.clone(),
                axum::extract::Path(task_id),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_update_task_comment" => {
            let task_id = args.get("taskId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let comment_id = args.get("commentId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dto: crate::routes::desk::UpdateDeskCommentDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("desk_update_task_comment 인자 오류: {e}")))?;
            let Json(res) = crate::routes::desk::update_comment(
                user.clone(),
                axum::extract::Path((task_id, comment_id)),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_delete_task_comment" => {
            let task_id = args.get("taskId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let comment_id = args.get("commentId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            crate::routes::desk::delete_comment(
                user.clone(),
                axum::extract::Path((task_id.clone(), comment_id.clone())),
                State(state.clone()),
            )
            .await?;
            Ok(serde_json::json!({ "success": true, "taskId": task_id, "commentId": comment_id }))
        }
        "desk_add_task_relation" => {
            let task_id = args.get("taskId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dto: crate::routes::desk::CreateDeskTaskRelationDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("desk_add_task_relation 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::desk::create_task_relation(
                user.clone(),
                axum::extract::Path(task_id),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_remove_task_relation" => {
            let task_id = args.get("taskId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let relation_id = args.get("relationId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            crate::routes::desk::delete_task_relation(
                user.clone(),
                axum::extract::Path((task_id.clone(), relation_id.clone())),
                State(state.clone()),
            )
            .await?;
            Ok(serde_json::json!({ "success": true, "taskId": task_id, "relationId": relation_id }))
        }
        "desk_create_lane" => {
            let project_id = args.get("projectId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dto: crate::routes::desk::CreateDeskLaneDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("desk_create_lane 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::desk::create_lane(
                user.clone(),
                axum::extract::Path(project_id),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_create_task_kind" => {
            let project_id = args.get("projectId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dto: crate::routes::desk::CreateDeskTaskKindDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("desk_create_task_kind 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::desk::create_task_kind(
                user.clone(),
                axum::extract::Path(project_id),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_create_cycle" => {
            let project_id = args.get("projectId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dto: crate::routes::desk::CreateDeskCycleDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("desk_create_cycle 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::desk::create_cycle(
                user.clone(),
                axum::extract::Path(project_id),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_create_module" => {
            let project_id = args.get("projectId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dto: crate::routes::desk::CreateDeskModuleDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("desk_create_module 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::desk::create_module(
                user.clone(),
                axum::extract::Path(project_id),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "desk_create_label" => {
            let project_id = args.get("projectId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dto: crate::routes::desk::CreateDeskLabelDto = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("desk_create_label 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::desk::create_label(
                user.clone(),
                axum::extract::Path(project_id),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "visitor_list_meta" => {
            let Json(res) = crate::routes::visitor::desk_get_visitor_meta(
                user.clone(),
                State(state.clone()),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "visitor_list_requests" => {
            let q: crate::routes::visitor::MyVisitorListQuery = serde_json::from_value(args)
                .unwrap_or(crate::routes::visitor::MyVisitorListQuery { status: None, search: None });
            let Json(mut res) = crate::routes::visitor::desk_list_my_visitors(
                user.clone(),
                State(state.clone()),
                axum::extract::Query(q),
            )
            .await?;
            for item in &mut res {
                item.visitor_email = crate::services::visitor_policy::mask_email(&item.visitor_email);
                item.visitor_phone = crate::services::visitor_policy::mask_phone(&item.visitor_phone);
            }
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "visitor_create_invite" => {
            let dto: crate::routes::visitor::CreateVisitorInviteRequest = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("visitor_create_invite 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::visitor::desk_create_visitor_request(
                user.clone(),
                State(state.clone()),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "visitor_approve_request" => {
            let req_id = args.get("requestId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::visitor::desk_approve_visitor_request(
                user.clone(),
                State(state.clone()),
                axum::extract::Path(req_id),
                None,
            )
            .await?;
            Ok(res)
        }
        "visitor_reject_request" => {
            let req_id = args.get("requestId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let reason = args.get("reason").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::visitor::desk_reject_visitor_request(
                user.clone(),
                State(state.clone()),
                axum::extract::Path(req_id),
                Json(crate::routes::visitor::VisitorReasonBody { reason }),
            )
            .await?;
            Ok(res)
        }
        "visitor_cancel_request" => {
            let req_id = args.get("requestId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let reason = args.get("reason").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::visitor::desk_cancel_visitor_request(
                user.clone(),
                State(state.clone()),
                axum::extract::Path(req_id),
                Json(crate::routes::visitor::VisitorReasonBody { reason }),
            )
            .await?;
            Ok(res)
        }
        "visitor_reception_dashboard" => {
            let is_rec = crate::middleware::auth::is_tenant_admin_role(&user.role)
                || sqlx::query(
                    "SELECT 1 FROM `visitor_staff_roles` WHERE `tenant_id` = ? AND `user_id` = ? AND `role_type` IN ('RECEPTIONIST', 'SECURITY_APPROVER') LIMIT 1",
                )
                .bind(&user.tenant_id)
                .bind(&user.id)
                .fetch_optional(&state.db)
                .await?
                .is_some();
            if !is_rec {
                return Err(AppError::Forbidden("안내데스크(리셉션/보안) 권한이 필요합니다.".to_string()));
            }
            let q: crate::routes::visitor::ReceptionDashboardQuery = serde_json::from_value(args)
                .unwrap_or(crate::routes::visitor::ReceptionDashboardQuery {
                    date: None,
                    site_id: None,
                    status: None,
                    search: None,
                });
            let Json(mut res) = crate::routes::visitor::reception_dashboard(
                crate::middleware::auth::VisitorReceptionUser(user.clone()),
                State(state.clone()),
                axum::extract::Query(q),
            )
            .await?;
            for item in &mut res.items {
                item.visitor_email = crate::services::visitor_policy::mask_email(&item.visitor_email);
                item.visitor_phone = crate::services::visitor_policy::mask_phone(&item.visitor_phone);
            }
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        // ==========================================
        // Enterprise Drive (drive_*) MCP Tools
        // ==========================================
        "drive_list_items" => {
            let q: crate::routes::drive::ListDriveItemsQuery = serde_json::from_value(args)
                .unwrap_or_default();
            let Json(res) = crate::routes::drive::list_drive_items(
                State(state.clone()),
                user.clone(),
                axum::extract::Query(q),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_list_recent" => {
            let Json(res) = crate::routes::drive::list_recent_drive_items(
                State(state.clone()),
                user.clone(),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_list_shared_with_me" => {
            let Json(res) = crate::routes::drive::list_shared_with_me(
                State(state.clone()),
                user.clone(),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_get_quota" => {
            let Json(res) = crate::routes::drive::get_my_drive_quota(
                State(state.clone()),
                user.clone(),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_download_file" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            if id.is_empty() {
                return Err(AppError::BadRequest("id(드라이브 항목 ID)가 필요합니다.".to_string()));
            }
            let item = crate::routes::drive::ensure_drive_item_read_access(state, user, &id).await?;
            if item.item_type != "FILE" {
                return Err(AppError::BadRequest("폴더는 직접 다운로드할 수 없습니다.".to_string()));
            }
            if item.size_bytes > MAX_MCP_INLINE_ATTACHMENT_BYTES as i64 {
                return Err(AppError::BadRequest(format!(
                    "파일 크기({} bytes)가 MCP 인라인 반환 한도({MAX_MCP_INLINE_ATTACHMENT_BYTES} bytes)를 초과합니다. 공개 링크(drive_create_public_link) 또는 REST API(/api/drive/items/{id}/download)를 이용해 주세요.",
                    item.size_bytes
                )));
            }
            let storage_key = item
                .storage_key
                .as_deref()
                .ok_or_else(|| AppError::NotFound("저장된 파일 경로가 없습니다.".to_string()))?;
            let storage = state.storage_service().await;
            let bytes = storage.get_object(storage_key).await?;
            let file_size = bytes.len();
            if file_size > MAX_MCP_INLINE_ATTACHMENT_BYTES {
                return Err(AppError::BadRequest(format!(
                    "파일 크기({file_size} bytes)가 MCP 인라인 반환 한도({MAX_MCP_INLINE_ATTACHMENT_BYTES} bytes)를 초과합니다."
                )));
            }
            let mime_type = item
                .mime_type
                .clone()
                .unwrap_or_else(|| "application/octet-stream".to_string());
            if is_text_like_attachment(&mime_type, &item.name) {
                if let Ok(text) = std::str::from_utf8(&bytes) {
                    return Ok(serde_json::json!({
                        "id": item.id,
                        "name": item.name,
                        "mimeType": mime_type,
                        "sizeBytes": file_size,
                        "encoding": "utf-8",
                        "contentText": text,
                    }));
                }
            }
            use base64::Engine as _;
            let content_base64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
            Ok(serde_json::json!({
                "id": item.id,
                "name": item.name,
                "mimeType": mime_type,
                "sizeBytes": file_size,
                "encoding": "base64",
                "contentBase64": content_base64,
            }))
        }
        "drive_list_shares" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::drive::list_drive_item_shares(
                State(state.clone()),
                user.clone(),
                axum::extract::Path(id),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_list_public_links" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::drive::list_drive_public_links(
                State(state.clone()),
                user.clone(),
                axum::extract::Path(id),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_create_folder" => {
            let dto: crate::routes::drive::CreateFolderRequest = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("drive_create_folder 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::drive::create_drive_folder(
                State(state.clone()),
                user.clone(),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_upload_file" => {
            let file_name = args
                .get("fileName")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();
            if file_name.is_empty() {
                return Err(AppError::BadRequest("fileName이 필요합니다.".to_string()));
            }
            let content_base64 = if let Some(b64) = args
                .get("contentBase64")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
            {
                b64.to_string()
            } else if let Some(txt) = args.get("contentText").and_then(|v| v.as_str()) {
                use base64::Engine as _;
                base64::engine::general_purpose::STANDARD.encode(txt.as_bytes())
            } else {
                return Err(AppError::BadRequest(
                    "contentBase64 또는 contentText 중 하나는 필수입니다.".to_string(),
                ));
            };
            let dto = crate::routes::drive::SingleUploadRequest {
                file_name,
                parent_id: args.get("parentId").and_then(|v| v.as_str()).map(|s| s.to_string()),
                scope: args.get("scope").and_then(|v| v.as_str()).map(|s| s.to_string()),
                mime_type: args.get("mimeType").and_then(|v| v.as_str()).map(|s| s.to_string()),
                content_base64,
            };
            let (_, Json(res)) = crate::routes::drive::upload_single_file(
                State(state.clone()),
                user.clone(),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_rename_item" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let name = args.get("name").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::drive::rename_drive_item(
                State(state.clone()),
                user.clone(),
                axum::extract::Path(id),
                Json(crate::routes::drive::RenameDriveItemRequest { name }),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_move_item" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let target_parent_id = args
                .get("targetParentId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let Json(res) = crate::routes::drive::move_drive_item(
                State(state.clone()),
                user.clone(),
                axum::extract::Path(id),
                Json(crate::routes::drive::MoveDriveItemRequest { target_parent_id }),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_copy_item" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let target_parent_id = args
                .get("targetParentId")
                .and_then(|v| v.as_str())
                .map(|s| s.to_string());
            let name = args.get("name").and_then(|v| v.as_str()).map(|s| s.to_string());
            let (_, Json(res)) = crate::routes::drive::copy_drive_item(
                State(state.clone()),
                user.clone(),
                axum::extract::Path(id),
                Json(crate::routes::drive::CopyDriveItemRequest {
                    target_parent_id,
                    name,
                }),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_trash_item" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::drive::trash_drive_item(
                State(state.clone()),
                user.clone(),
                axum::extract::Path(id),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_restore_item" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::drive::restore_drive_item(
                State(state.clone()),
                user.clone(),
                axum::extract::Path(id),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_upsert_share" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dto: crate::routes::drive::UpsertDriveShareRequest = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("drive_upsert_share 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::drive::upsert_drive_item_share(
                State(state.clone()),
                user.clone(),
                axum::extract::Path(id),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_delete_share" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let share_id = args.get("shareId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::drive::delete_drive_item_share(
                State(state.clone()),
                user.clone(),
                axum::extract::Path((id, share_id)),
            )
            .await?;
            Ok(res)
        }
        "drive_create_public_link" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let dto: crate::routes::drive::CreatePublicLinkRequest = serde_json::from_value(args)
                .map_err(|e| AppError::BadRequest(format!("drive_create_public_link 인자 오류: {e}")))?;
            let (_, Json(res)) = crate::routes::drive::create_drive_public_link(
                State(state.clone()),
                user.clone(),
                axum::extract::Path(id),
                Json(dto),
            )
            .await?;
            Ok(serde_json::to_value(res).unwrap_or_default())
        }
        "drive_delete_public_link" => {
            let id = args.get("id").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let link_id = args.get("linkId").and_then(|v| v.as_str()).unwrap_or("").to_string();
            let Json(res) = crate::routes::drive::delete_drive_public_link(
                State(state.clone()),
                user.clone(),
                axum::extract::Path((id, link_id)),
            )
            .await?;
            Ok(res)
        }
        _ => Err(AppError::BadRequest(format!("지원하지 않는 MCP 도구: {name}"))),
    }
}

pub fn required_scope_for_tool(name: &str) -> &'static str {
    match name {
        "get_my_profile"
        | "list_folders"
        | "list_mails"
        | "search_mails"
        | "get_mail_detail"
        | "search_contacts"
        | "list_company_users"
        | "list_calendars"
        | "list_events"
        | "desk_list_projects"
        | "desk_get_project_context"
        | "desk_list_tasks"
        | "desk_get_task_detail"
        | "desk_download_task_attachment"
        | "visitor_list_meta"
        | "visitor_list_requests"
        | "visitor_reception_dashboard"
        | "drive_list_items"
        | "drive_list_recent"
        | "drive_list_shared_with_me"
        | "drive_get_quota"
        | "drive_download_file"
        | "drive_list_shares"
        | "drive_list_public_links" => "mcp:read",
        _ => "mcp:write",
    }
}

pub fn mcp_tools_list() -> Vec<serde_json::Value> {
    let string_array = serde_json::json!({ "type": "array", "items": { "type": "string" } });
    let object_array = serde_json::json!({ "type": "array", "items": { "type": "object" } });
    vec![
        serde_json::json!({ "name": "get_my_profile", "description": "내 프로필 조회", "inputSchema": { "type": "object", "properties": {} } }),
        serde_json::json!({ "name": "list_folders", "description": "편지함 목록 조회", "inputSchema": { "type": "object", "properties": {} } }),
        serde_json::json!({ "name": "list_mails", "description": "메일 목록 조회", "inputSchema": { "type": "object", "properties": { "folderId": { "type": "string" }, "limit": { "type": "number" } } } }),
        serde_json::json!({ "name": "search_mails", "description": "메일 검색", "inputSchema": { "type": "object", "properties": { "query": { "type": "string" } } } }),
        serde_json::json!({ "name": "get_mail_detail", "description": "메일 상세 조회", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "search_contacts", "description": "주소록/임직원 검색", "inputSchema": { "type": "object", "properties": { "query": { "type": "string" } } } }),
        serde_json::json!({ "name": "list_company_users", "description": "사내 임직원 목록", "inputSchema": { "type": "object", "properties": {} } }),
        serde_json::json!({ "name": "list_calendars", "description": "캘린더 목록 조회", "inputSchema": { "type": "object", "properties": {} } }),
        serde_json::json!({ "name": "list_events", "description": "일정 목록 조회", "inputSchema": { "type": "object", "properties": { "start": { "type": "string" }, "end": { "type": "string" } } } }),
        serde_json::json!({ "name": "mark_mail_read", "description": "읽음 상태 변경", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "isRead": { "type": "boolean" } }, "required": ["id", "isRead"] } }),
        serde_json::json!({ "name": "toggle_mail_star", "description": "별표 토글", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "isStarred": { "type": "boolean" } }, "required": ["id", "isStarred"] } }),
        serde_json::json!({ "name": "move_mail", "description": "메일 이동", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "targetFolderId": { "type": "string" } }, "required": ["id", "targetFolderId"] } }),
        serde_json::json!({ "name": "delete_mail", "description": "메일 삭제", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "report_spam", "description": "스팸 신고", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "create_draft", "description": "임시저장 생성", "inputSchema": { "type": "object", "properties": { "subject": { "type": "string" }, "bodyText": { "type": "string" } } } }),
        serde_json::json!({ "name": "send_mail", "description": "메일 발송", "inputSchema": { "type": "object", "properties": { "to": string_array, "subject": { "type": "string" }, "bodyText": { "type": "string" } }, "required": ["to", "subject"] } }),
        serde_json::json!({
            "name": "send_web_push",
            "description": "지정한 사내 사용자(단일/다중)에게 Web Push 알림을 전송합니다.",
            "inputSchema": {
                "type": "object",
                "properties": {
                    "userIds": string_array,
                    "emails": string_array,
                    "names": string_array,
                    "recipients": string_array,
                    "title": { "type": "string", "description": "알림 제목" },
                    "body": { "type": "string", "description": "알림 메시지 본문" },
                    "message": { "type": "string", "description": "알림 메시지 본문 (body 별칭)" },
                    "url": { "type": "string", "description": "알림 클릭 시 이동 경로 (기본 /mail/inbox)" },
                    "icon": { "type": "string", "description": "알림 아이콘 경로 (기본 /icons/icon-192x192.png)" },
                    "badge": { "type": "string", "description": "알림 배지 아이콘 경로" },
                    "tag": { "type": "string", "description": "알림 그룹 태그" }
                },
                "required": ["title"]
            }
        }),
        serde_json::json!({ "name": "create_folder", "description": "편지함 생성", "inputSchema": { "type": "object", "properties": { "name": { "type": "string" } }, "required": ["name"] } }),
        serde_json::json!({ "name": "create_contact", "description": "연락처 생성", "inputSchema": { "type": "object", "properties": { "name": { "type": "string" }, "email": { "type": "string" } }, "required": ["name", "email"] } }),
        serde_json::json!({ "name": "create_event", "description": "일정 생성", "inputSchema": { "type": "object", "properties": { "calendarId": { "type": "string" }, "title": { "type": "string" }, "startAt": { "type": "string" }, "endAt": { "type": "string" } }, "required": ["calendarId", "title", "startAt", "endAt"] } }),
        serde_json::json!({ "name": "update_event", "description": "일정 수정", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "title": { "type": "string" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "desk_list_projects", "description": "업무 데스크 칸반 프로젝트 목록 조회", "inputSchema": { "type": "object", "properties": {} } }),
        serde_json::json!({ "name": "desk_get_project_context", "description": "프로젝트의 레인·업무유형·사이클·모듈·라벨 메타데이터 일괄 조회", "inputSchema": { "type": "object", "properties": { "projectId": { "type": "string" } }, "required": ["projectId"] } }),
        serde_json::json!({ "name": "desk_bootstrap_project", "description": "프로젝트·레인·업무유형·사이클·모듈·라벨·업무 일괄 생성", "inputSchema": { "type": "object", "properties": { "name": { "type": "string" }, "projectKey": { "type": "string" }, "notes": { "type": "string" }, "visibility": { "type": "string" }, "lanes": object_array, "taskKinds": object_array, "cycles": object_array, "modules": object_array, "labels": object_array, "tasks": object_array }, "required": ["name"] } }),
        serde_json::json!({ "name": "desk_list_tasks", "description": "칸반 프로젝트 내 업무 목록 조회 (검색어/담당자/페이지네이션/compact 모드 지원)", "inputSchema": { "type": "object", "properties": { "projectId": { "type": "string" }, "laneId": { "type": "string" }, "cycleId": { "type": "string" }, "moduleId": { "type": "string" }, "status": { "type": "string" }, "archived": { "type": "boolean" }, "query": { "type": "string", "description": "제목/본문 검색어" }, "assigneeId": { "type": "string", "description": "담당자 사용자 ID" }, "limit": { "type": "number", "description": "페이지 크기 (기본 50, 최대 200)" }, "offset": { "type": "number", "description": "시작 오프셋 (기본 0)" }, "compact": { "type": "boolean", "description": "true 시 본문/메타 제외한 경량 필드만 반환" } }, "required": ["projectId"] } }),
        serde_json::json!({ "name": "desk_get_task_detail", "description": "칸반 업무 상세(본문·댓글·이력·첨부) 조회", "inputSchema": { "type": "object", "properties": { "projectId": { "type": "string" }, "taskId": { "type": "string" } }, "required": ["projectId", "taskId"] } }),
        serde_json::json!({ "name": "desk_create_task", "description": "칸반 프로젝트에 새 업무 생성 (미존재 유형·모듈·라벨 자동 생성, 호출자 기본 담당자 배정, 선행/후행 관계 자동 등록 지원)", "inputSchema": { "type": "object", "properties": { "projectId": { "type": "string" }, "title": { "type": "string" }, "laneId": { "type": "string" }, "notes": { "type": "string" }, "priority": { "type": "string" }, "kind": { "type": "string" }, "kindName": { "type": "string", "description": "업무유형 이름 (미존재 시 자동 생성)" }, "dueDate": { "type": "string" }, "moduleId": { "type": "string" }, "moduleName": { "type": "string", "description": "모듈 이름 (미존재 시 자동 생성)" }, "cycleId": { "type": "string" }, "labelIds": string_array, "labelNames": string_array, "assigneeIds": string_array, "blockedByTaskIds": string_array, "blocksTaskIds": string_array, "relatesToTaskIds": string_array }, "required": ["projectId", "title"] } }),
        serde_json::json!({ "name": "desk_update_task", "description": "칸반 업무 수정 (레인 이동, 본문, 우선순위, 유형/모듈/라벨, 선행/후행 관계 등 — kindName/moduleName/labelNames 미존재 시 자동 생성, labelNames 단독 전달 시 기존 라벨 유지+추가, labelIds 동시 전달 시 교체, 미완료 선행 블로커가 있으면 doing/review/done 이동 차단)", "inputSchema": { "type": "object", "properties": { "taskId": { "type": "string" }, "title": { "type": "string" }, "notes": { "type": "string" }, "laneId": { "type": "string" }, "priority": { "type": "string" }, "kind": { "type": "string" }, "kindName": { "type": "string", "description": "업무유형 이름 (미존재 시 자동 생성)" }, "dueDate": { "type": "string" }, "moduleId": { "type": "string" }, "moduleName": { "type": "string", "description": "모듈 이름 (미존재 시 자동 생성)" }, "cycleId": { "type": "string" }, "sortOrder": { "type": "number" }, "labelIds": string_array, "labelNames": { "type": "array", "items": { "type": "string" }, "description": "라벨 이름 목록 (미존재 시 자동 생성, 단독 전달 시 기존 라벨 유지+추가, labelIds와 함께 전달 시 교체)" }, "assigneeIds": string_array, "blockedByTaskIds": string_array, "blocksTaskIds": string_array, "relatesToTaskIds": string_array, "ignoreBlockers": { "type": "boolean", "description": "true 지정 시 미완료 선행 블로커 체크를 우회해 레인 강제 이동" } }, "required": ["taskId"] } }),
        serde_json::json!({ "name": "desk_move_task_lane", "description": "칸반 업무 레인 이동 (미완료 선행 블로커가 있으면 doing/review/done 이동 차단, ignoreBlockers=true로 우회 가능)", "inputSchema": { "type": "object", "properties": { "taskId": { "type": "string" }, "laneId": { "type": "string" }, "ignoreBlockers": { "type": "boolean", "description": "true 지정 시 미완료 선행 블로커 체크를 우회해 강제 이동" } }, "required": ["taskId", "laneId"] } }),
        serde_json::json!({ "name": "desk_archive_task", "description": "칸반 업무 보관", "inputSchema": { "type": "object", "properties": { "taskId": { "type": "string" } }, "required": ["taskId"] } }),
        serde_json::json!({ "name": "desk_upload_task_attachment", "description": "칸반 업무에 첨부파일 업로드 (텍스트 원문 contentText 또는 Base64 contentBase64 지원)", "inputSchema": { "type": "object", "properties": { "taskId": { "type": "string", "description": "Desk 업무 ID" }, "fileName": { "type": "string", "description": "첨부파일명 (예: SEM27-1_기획안.md)" }, "contentText": { "type": "string", "description": "텍스트/마크다운 파일 본문(UTF-8). 웹 채팅/원격 MCP 환경에서 권장" }, "contentBase64": { "type": "string", "description": "Base64 인코딩된 바이너리 파일 본문 (contentText 미지정 시 사용)" }, "contentType": { "type": "string", "description": "MIME 타입 (생략 시 파일 확장자 기준 자동 추론)" } }, "required": ["taskId", "fileName"] } }),
        serde_json::json!({ "name": "desk_download_task_attachment", "description": "칸반 업무 첨부파일 다운로드 (텍스트/JSON/마크다운은 contentText, 바이너리는 contentBase64 반환)", "inputSchema": { "type": "object", "properties": { "attachmentId": { "type": "string", "description": "Desk 첨부파일 ID (desk_get_task_detail의 attachments[].id)" } }, "required": ["attachmentId"] } }),
        serde_json::json!({ "name": "desk_add_task_comment", "description": "칸반 업무에 진행/완료/오류 리포트 댓글 등록", "inputSchema": { "type": "object", "properties": { "taskId": { "type": "string" }, "content": { "type": "string" }, "mentions": string_array }, "required": ["taskId", "content"] } }),
        serde_json::json!({ "name": "desk_update_task_comment", "description": "칸반 업무 댓글 수정", "inputSchema": { "type": "object", "properties": { "taskId": { "type": "string" }, "commentId": { "type": "string" }, "content": { "type": "string" }, "mentions": string_array }, "required": ["taskId", "commentId", "content"] } }),
        serde_json::json!({ "name": "desk_delete_task_comment", "description": "칸반 업무 댓글 삭제", "inputSchema": { "type": "object", "properties": { "taskId": { "type": "string" }, "commentId": { "type": "string" } }, "required": ["taskId", "commentId"] } }),
        serde_json::json!({ "name": "desk_create_lane", "description": "칸반 프로젝트에 레인 추가", "inputSchema": { "type": "object", "properties": { "projectId": { "type": "string" }, "name": { "type": "string" }, "status": { "type": "string" }, "sortOrder": { "type": "number" } }, "required": ["projectId", "name", "status"] } }),
        serde_json::json!({ "name": "desk_create_task_kind", "description": "칸반 프로젝트에 업무유형 추가", "inputSchema": { "type": "object", "properties": { "projectId": { "type": "string" }, "name": { "type": "string" }, "color": { "type": "string" }, "sortOrder": { "type": "number" } }, "required": ["projectId", "name"] } }),
        serde_json::json!({ "name": "desk_create_cycle", "description": "칸반 프로젝트에 사이클 추가", "inputSchema": { "type": "object", "properties": { "projectId": { "type": "string" }, "name": { "type": "string" }, "startDate": { "type": "string" }, "endDate": { "type": "string" }, "sortOrder": { "type": "number" } }, "required": ["projectId", "name", "startDate", "endDate"] } }),
        serde_json::json!({ "name": "desk_create_module", "description": "칸반 프로젝트에 모듈 추가", "inputSchema": { "type": "object", "properties": { "projectId": { "type": "string" }, "name": { "type": "string" }, "description": { "type": "string" }, "sortOrder": { "type": "number" } }, "required": ["projectId", "name"] } }),
        serde_json::json!({ "name": "desk_create_label", "description": "칸반 프로젝트에 라벨 추가", "inputSchema": { "type": "object", "properties": { "projectId": { "type": "string" }, "name": { "type": "string" }, "color": { "type": "string" }, "sortOrder": { "type": "number" } }, "required": ["projectId", "name"] } }),
        serde_json::json!({ "name": "desk_add_task_relation", "description": "칸반 업무 간 선행/후행(blocks) 또는 연관(relates_to) 관계 등록 (DAG 순환 참조 검증)", "inputSchema": { "type": "object", "properties": { "taskId": { "type": "string", "description": "원본 업무 ID" }, "targetTaskId": { "type": "string", "description": "대상 업무 ID" }, "relationType": { "type": "string", "description": "blocks | relates_to (기본 blocks)" } }, "required": ["taskId", "targetTaskId"] } }),
        serde_json::json!({ "name": "desk_remove_task_relation", "description": "칸반 업무 간 관계 삭제", "inputSchema": { "type": "object", "properties": { "taskId": { "type": "string" }, "relationId": { "type": "string" } }, "required": ["taskId", "relationId"] } }),
        serde_json::json!({ "name": "visitor_list_meta", "description": "방문관리 시설 그룹(방문관리 ON)·시설 목록 및 내 권한 메타 조회", "inputSchema": { "type": "object", "properties": {} } }),
        serde_json::json!({ "name": "visitor_list_requests", "description": "내 방문 초청/접견 목록 조회", "inputSchema": { "type": "object", "properties": { "status": { "type": "string" }, "search": { "type": "string" } } } }),
        serde_json::json!({ "name": "visitor_create_invite", "description": "방문객 사전 초청 등록", "inputSchema": { "type": "object", "properties": { "siteId": { "type": "string" }, "zoneId": { "type": "string" }, "visitorName": { "type": "string" }, "visitorCompany": { "type": "string" }, "visitorEmail": { "type": "string" }, "visitorPhone": { "type": "string" }, "purpose": { "type": "string" }, "vehicleNumber": { "type": "string" }, "plannedStartAt": { "type": "string" }, "plannedEndAt": { "type": "string" } }, "required": ["siteId", "zoneId", "visitorName", "visitorEmail", "visitorPhone", "purpose", "plannedStartAt", "plannedEndAt"] } }),
        serde_json::json!({ "name": "visitor_approve_request", "description": "방문 요청 승인", "inputSchema": { "type": "object", "properties": { "requestId": { "type": "string" } }, "required": ["requestId"] } }),
        serde_json::json!({ "name": "visitor_reject_request", "description": "방문 요청 반려 (사유 필수)", "inputSchema": { "type": "object", "properties": { "requestId": { "type": "string" }, "reason": { "type": "string" } }, "required": ["requestId", "reason"] } }),
        serde_json::json!({ "name": "visitor_cancel_request", "description": "방문 예약 취소 (사유 필수)", "inputSchema": { "type": "object", "properties": { "requestId": { "type": "string" }, "reason": { "type": "string" } }, "required": ["requestId", "reason"] } }),
        serde_json::json!({ "name": "visitor_reception_dashboard", "description": "안내데스크 당일 방문객 현황 조회 (리셉션 권한 필요)", "inputSchema": { "type": "object", "properties": { "date": { "type": "string" }, "siteId": { "type": "string" }, "status": { "type": "string" }, "search": { "type": "string" } } } }),
        serde_json::json!({ "name": "drive_list_items", "description": "드라이브 폴더/파일 목록 조회 (MY/TEAM, 폴더, 검색어 q, 확장자 ext 필터)", "inputSchema": { "type": "object", "properties": { "parentId": { "type": "string" }, "scope": { "type": "string" }, "sortBy": { "type": "string" }, "sortDir": { "type": "string" }, "itemType": { "type": "string" }, "starredOnly": { "type": "boolean" }, "q": { "type": "string" }, "ext": { "type": "string" }, "limit": { "type": "number" } } } }),
        serde_json::json!({ "name": "drive_list_recent", "description": "최근 사용한 드라이브 파일 목록 조회", "inputSchema": { "type": "object", "properties": {} } }),
        serde_json::json!({ "name": "drive_list_shared_with_me", "description": "나에게 공유된 드라이브 항목 목록 조회", "inputSchema": { "type": "object", "properties": {} } }),
        serde_json::json!({ "name": "drive_get_quota", "description": "드라이브 사용자 및 테넌트 스토리지 용량 요약 조회", "inputSchema": { "type": "object", "properties": {} } }),
        serde_json::json!({ "name": "drive_download_file", "description": "드라이브 파일 다운로드 (텍스트는 contentText, 바이너리는 contentBase64 반환, 10MB 이하)", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "drive_list_shares", "description": "드라이브 항목의 내부 공유 대상 목록 조회", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "drive_list_public_links", "description": "드라이브 항목의 외부 공개 링크 목록 조회", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "drive_create_folder", "description": "드라이브 새 폴더 생성", "inputSchema": { "type": "object", "properties": { "name": { "type": "string" }, "parentId": { "type": "string" }, "scope": { "type": "string" } }, "required": ["name"] } }),
        serde_json::json!({ "name": "drive_upload_file", "description": "드라이브 파일 단일 업로드 (contentText 또는 contentBase64, 쿼터 검증 포함)", "inputSchema": { "type": "object", "properties": { "fileName": { "type": "string" }, "contentBase64": { "type": "string" }, "contentText": { "type": "string" }, "parentId": { "type": "string" }, "scope": { "type": "string" }, "mimeType": { "type": "string" } }, "required": ["fileName"] } }),
        serde_json::json!({ "name": "drive_rename_item", "description": "드라이브 항목 이름 변경", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "name": { "type": "string" } }, "required": ["id", "name"] } }),
        serde_json::json!({ "name": "drive_move_item", "description": "드라이브 항목 이동", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "targetParentId": { "type": "string" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "drive_copy_item", "description": "드라이브 파일 복사", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "targetParentId": { "type": "string" }, "name": { "type": "string" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "drive_trash_item", "description": "드라이브 항목 휴지통 이동", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "drive_restore_item", "description": "휴지통 드라이브 항목 복원", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "drive_upsert_share", "description": "드라이브 항목 내부 공유 부여/갱신 (USER 또는 DEPARTMENT)", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "targetType": { "type": "string" }, "targetId": { "type": "string" }, "permission": { "type": "string" } }, "required": ["id", "targetType", "targetId"] } }),
        serde_json::json!({ "name": "drive_delete_share", "description": "드라이브 항목 내부 공유 해제", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "shareId": { "type": "string" } }, "required": ["id", "shareId"] } }),
        serde_json::json!({ "name": "drive_create_public_link", "description": "드라이브 파일 외부 공개 링크 생성 (대용량 링크 첨부 연계, shareUrl=/s/{token} 반환)", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "password": { "type": "string" }, "expiresAt": { "type": "string" }, "maxDownloads": { "type": "number" }, "allowDownload": { "type": "boolean" } }, "required": ["id"] } }),
        serde_json::json!({ "name": "drive_delete_public_link", "description": "드라이브 파일 외부 공개 링크 삭제", "inputSchema": { "type": "object", "properties": { "id": { "type": "string" }, "linkId": { "type": "string" } }, "required": ["id", "linkId"] } }),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_array_schemas_have_items() {
        for tool in mcp_tools_list() {
            let name = tool["name"].as_str().unwrap_or("");
            if let Some(props) = tool["inputSchema"]["properties"].as_object() {
                for (prop_name, schema) in props {
                    if schema.get("type").and_then(|v| v.as_str()) == Some("array") {
                        assert!(
                            schema.get("items").is_some(),
                            "Tool '{name}' array property '{prop_name}' is missing 'items'"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn scope_enforcement_works_for_read_and_write_tools() {
        assert_eq!(required_scope_for_tool("list_mails"), "mcp:read");
        assert_eq!(required_scope_for_tool("desk_list_tasks"), "mcp:read");
        assert_eq!(required_scope_for_tool("desk_download_task_attachment"), "mcp:read");
        assert_eq!(required_scope_for_tool("drive_list_items"), "mcp:read");
        assert_eq!(required_scope_for_tool("drive_download_file"), "mcp:read");
        assert_eq!(required_scope_for_tool("drive_get_quota"), "mcp:read");
        assert_eq!(required_scope_for_tool("send_mail"), "mcp:write");
        assert_eq!(required_scope_for_tool("send_web_push"), "mcp:write");
        assert_eq!(required_scope_for_tool("desk_create_task"), "mcp:write");
        assert_eq!(required_scope_for_tool("drive_upload_file"), "mcp:write");
        assert_eq!(required_scope_for_tool("drive_create_public_link"), "mcp:write");

        let has_send_web_push = mcp_tools_list()
            .iter()
            .any(|t| t["name"].as_str() == Some("send_web_push"));
        assert!(has_send_web_push);

        let read_only = AuthUser {
            id: "u1".to_string(),
            tenant_id: "t1".to_string(),
            email: "u1@example.com".to_string(),
            name: "User".to_string(),
            role: "USER".to_string(),
            is_active: true,
            is_mcp: true,
            scopes: vec!["mcp:read".to_string()],
            client_id: None,
        };
        assert!(read_only.has_mcp_scope("mcp:read"));
        assert!(!read_only.has_mcp_scope("mcp:write"));

        let web_user = AuthUser {
            is_mcp: false,
            scopes: vec![],
            ..read_only.clone()
        };
        assert!(web_user.has_mcp_scope("mcp:write"));
    }
}
