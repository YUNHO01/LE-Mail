use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::routes::users::ensure_user_system_folders;
use crate::state::AppState;
use axum::extract::{Path, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::Utc;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct MailFolderDto {
    pub id: String,
    pub parent_id: Option<String>,
    pub name: String,
    #[serde(rename = "type")]
    pub folder_type: String,
    pub sort_order: i32,
    pub is_system: bool,
    pub unread_count: i64,
    pub total_count: i64,
    #[schema(no_recursion)]
    pub children: Vec<MailFolderDto>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateMailFolderDto {
    pub name: String,
    pub parent_id: Option<String>,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateMailFolderDto {
    pub name: Option<String>,
    pub parent_id: Option<String>,
    pub sort_order: Option<i32>,
}

#[utoipa::path(
    get,
    path = "/api/mail-folders",
    tag = "MailFolders",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "편지함 목록 조회", body = Vec<MailFolderDto>))
)]
pub async fn list_folders(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<MailFolderDto>>, AppError> {
    ensure_user_system_folders(&state.db, &user.id).await?;

    let rows = sqlx::query(
        "SELECT f.`id`, f.`parent_id`, f.`name`, f.`type`, f.`sort_order`, f.`is_system`,
                COUNT(um.`id`) AS total_count,
                COALESCE(SUM(CASE WHEN um.`is_read` = FALSE THEN 1 ELSE 0 END), 0) AS unread_count
         FROM `mail_folder` f
         LEFT JOIN `user_mail` um ON um.`folder_id` = f.`id` AND um.`user_id` = f.`user_id` AND um.`is_deleted` = FALSE
         WHERE f.`user_id` = ? AND f.`tenant_id` = ?
         GROUP BY f.`id`
         ORDER BY f.`sort_order` ASC, f.`created_at` ASC",
    )
    .bind(&user.id)
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let flat: Vec<MailFolderDto> = rows
        .into_iter()
        .map(|r| MailFolderDto {
            id: r.try_get("id").unwrap_or_default(),
            parent_id: r.try_get("parent_id").ok().flatten(),
            name: r.try_get("name").unwrap_or_default(),
            folder_type: r.try_get("type").unwrap_or_else(|_| "CUSTOM".to_string()),
            sort_order: r.try_get("sort_order").unwrap_or(0),
            is_system: r.try_get("is_system").unwrap_or(false),
            unread_count: r.try_get("unread_count").unwrap_or(0),
            total_count: r.try_get("total_count").unwrap_or(0),
            children: Vec::new(),
        })
        .collect();

    // Build tree (Adjacency List -> Nested children)
    use std::collections::HashMap;
    let mut children_map: HashMap<String, Vec<MailFolderDto>> = HashMap::new();
    for item in &flat {
        if let Some(ref pid) = item.parent_id {
            children_map.entry(pid.clone()).or_default().push(item.clone());
        }
    }

    fn attach_children(
        mut node: MailFolderDto,
        map: &mut HashMap<String, Vec<MailFolderDto>>,
    ) -> MailFolderDto {
        if let Some(mut kids) = map.remove(&node.id) {
            kids.sort_by(|a, b| a.name.cmp(&b.name));
            node.children = kids
                .into_iter()
                .map(|k| attach_children(k, map))
                .collect();
        }
        node
    }

    let mut roots: Vec<MailFolderDto> = flat
        .into_iter()
        .filter(|f| f.parent_id.is_none())
        .map(|f| attach_children(f, &mut children_map))
        .collect();
    roots.sort_by(|a, b| match (a.is_system, b.is_system) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        (true, true) => a.sort_order.cmp(&b.sort_order),
        (false, false) => a.name.cmp(&b.name),
    });

    Ok(Json(roots))
}

#[utoipa::path(
    post,
    path = "/api/mail-folders",
    tag = "MailFolders",
    security(("bearerAuth" = [])),
    request_body = CreateMailFolderDto,
    responses((status = 201, description = "하위 편지함 생성", body = MailFolderDto))
)]
pub async fn create_folder(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateMailFolderDto>,
) -> Result<(StatusCode, Json<MailFolderDto>), AppError> {
    let name = dto.name.trim();
    if name.is_empty() {
        return Err(AppError::BadRequest("편지함 이름을 입력해 주세요.".to_string()));
    }

    ensure_user_system_folders(&state.db, &user.id).await?;

    let resolved_parent_id: Option<String> = match dto.parent_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(pid) => {
            let exists: Option<String> = sqlx::query_scalar(
                "SELECT `id` FROM `mail_folder` WHERE `id` = ? AND `user_id` = ? LIMIT 1",
            )
            .bind(pid)
            .bind(&user.id)
            .fetch_optional(&state.db)
            .await?;
            if exists.is_none() {
                return Err(AppError::NotFound("상위 편지함을 찾을 수 없습니다.".to_string()));
            }
            Some(pid.to_string())
        }
        None => sqlx::query_scalar(
            "SELECT `id` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'CUSTOM' AND `is_system` = TRUE LIMIT 1",
        )
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?,
    };

    let id = uuid::Uuid::new_v4().to_string();
    let uidvalidity = Utc::now().timestamp() as u32;
    let sort_order = dto.sort_order.unwrap_or(10);

    sqlx::query(
        "INSERT INTO `mail_folder` (`id`, `tenant_id`, `user_id`, `parent_id`, `name`, `type`, `sort_order`, `is_system`, `uidvalidity`, `uidnext`)
         VALUES (?, ?, ?, ?, ?, 'CUSTOM', ?, FALSE, ?, 1)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&resolved_parent_id)
    .bind(name)
    .bind(sort_order)
    .bind(uidvalidity)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(MailFolderDto {
            id,
            parent_id: resolved_parent_id,
            name: name.to_string(),
            folder_type: "CUSTOM".to_string(),
            sort_order,
            is_system: false,
            unread_count: 0,
            total_count: 0,
            children: Vec::new(),
        }),
    ))
}

#[utoipa::path(
    patch,
    path = "/api/mail-folders/{id}",
    tag = "MailFolders",
    security(("bearerAuth" = [])),
    request_body = UpdateMailFolderDto,
    responses((status = 200, description = "편지함 수정", body = MailFolderDto))
)]
pub async fn update_folder(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateMailFolderDto>,
) -> Result<Json<MailFolderDto>, AppError> {
    let row = sqlx::query("SELECT `is_system` FROM `mail_folder` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("편지함을 찾을 수 없습니다.".to_string()))?;

    let is_system: bool = row.try_get("is_system").unwrap_or(false);
    if is_system && (dto.name.is_some() || dto.parent_id.is_some()) {
        return Err(AppError::BadRequest(
            "시스템 기본 편지함의 이름이나 위치는 수정할 수 없습니다.".to_string(),
        ));
    }

    if let Some(ref pid) = dto.parent_id {
        let pid_trimmed = pid.trim();
        if pid_trimmed == id {
            return Err(AppError::BadRequest(
                "자기 자신을 상위 편지함으로 지정할 수 없습니다.".to_string(),
            ));
        }
        if !pid_trimmed.is_empty() {
            let all_folders = sqlx::query("SELECT `id`, `parent_id` FROM `mail_folder` WHERE `user_id` = ?")
                .bind(&user.id)
                .fetch_all(&state.db)
                .await?;
            let mut exists = false;
            let mut parent_map = std::collections::HashMap::new();
            for f in &all_folders {
                let fid: String = f.try_get("id").unwrap_or_default();
                let fpid: Option<String> = f.try_get("parent_id").ok().flatten();
                if fid == pid_trimmed {
                    exists = true;
                }
                parent_map.insert(fid, fpid);
            }
            if !exists {
                return Err(AppError::NotFound("상위 편지함을 찾을 수 없습니다.".to_string()));
            }
            let mut cur = Some(pid_trimmed.to_string());
            while let Some(c) = cur {
                if c == id {
                    return Err(AppError::BadRequest(
                        "하위 편지함으로 이동할 수 없습니다.".to_string(),
                    ));
                }
                cur = parent_map.get(&c).and_then(|p| p.clone());
            }
        }
    }

    sqlx::query(
        "UPDATE `mail_folder` SET
            `name` = COALESCE(?, `name`),
            `parent_id` = COALESCE(?, `parent_id`),
            `sort_order` = COALESCE(?, `sort_order`)
         WHERE `id` = ? AND `user_id` = ?",
    )
    .bind(dto.name.as_deref().map(str::trim))
    .bind(dto.parent_id.as_deref().map(str::trim).filter(|s| !s.is_empty()))
    .bind(dto.sort_order)
    .bind(&id)
    .bind(&user.id)
    .execute(&state.db)
    .await?;

    let updated = sqlx::query(
        "SELECT f.`id`, f.`parent_id`, f.`name`, f.`type`, f.`sort_order`, f.`is_system`,
                COUNT(um.`id`) AS total_count,
                COALESCE(SUM(CASE WHEN um.`is_read` = FALSE THEN 1 ELSE 0 END), 0) AS unread_count
         FROM `mail_folder` f
         LEFT JOIN `user_mail` um ON um.`folder_id` = f.`id` AND um.`user_id` = f.`user_id` AND um.`is_deleted` = FALSE
         WHERE f.`id` = ?
         GROUP BY f.`id`",
    )
    .bind(&id)
    .fetch_one(&state.db)
    .await?;

    Ok(Json(MailFolderDto {
        id: updated.try_get("id").unwrap_or_default(),
        parent_id: updated.try_get("parent_id").ok().flatten(),
        name: updated.try_get("name").unwrap_or_default(),
        folder_type: updated.try_get("type").unwrap_or_else(|_| "CUSTOM".to_string()),
        sort_order: updated.try_get("sort_order").unwrap_or(0),
        is_system: updated.try_get("is_system").unwrap_or(false),
        unread_count: updated.try_get("unread_count").unwrap_or(0),
        total_count: updated.try_get("total_count").unwrap_or(0),
        children: Vec::new(),
    }))
}

#[utoipa::path(
    delete,
    path = "/api/mail-folders/{id}",
    tag = "MailFolders",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "편지함 삭제"))
)]
pub async fn delete_folder(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query("SELECT `is_system` FROM `mail_folder` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("편지함을 찾을 수 없습니다.".to_string()))?;

    let is_system: bool = row.try_get("is_system").unwrap_or(false);
    if is_system {
        return Err(AppError::BadRequest(
            "시스템 기본 편지함은 삭제할 수 없습니다.".to_string(),
        ));
    }

    ensure_user_system_folders(&state.db, &user.id).await?;

    // Collect this folder and all descendant folders so child mails are not orphaned
    let all_folders = sqlx::query("SELECT `id`, `parent_id` FROM `mail_folder` WHERE `user_id` = ?")
        .bind(&user.id)
        .fetch_all(&state.db)
        .await?;
    let mut children_map: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
    for f in all_folders {
        let fid: String = f.try_get("id").unwrap_or_default();
        if let Ok(Some(pid)) = f.try_get::<Option<String>, _>("parent_id") {
            children_map.entry(pid).or_default().push(fid);
        }
    }
    let mut folder_ids = vec![id.clone()];
    let mut idx = 0;
    while idx < folder_ids.len() {
        let cur = folder_ids[idx].clone();
        if let Some(kids) = children_map.get(&cur) {
            folder_ids.extend(kids.iter().cloned());
        }
        idx += 1;
    }

    // Move mails in this folder and all descendants to TRASH before deleting
    if let Ok(Some(trash_id)) = sqlx::query_scalar::<_, String>(
        "SELECT `id` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'TRASH' LIMIT 1",
    )
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await
    {
        for fid in &folder_ids {
            let _ = sqlx::query(
                "UPDATE `user_mail` SET `folder_id` = ? WHERE `folder_id` = ? AND `user_id` = ?",
            )
            .bind(&trash_id)
            .bind(fid)
            .bind(&user.id)
            .execute(&state.db)
            .await;
        }
    }

    sqlx::query("DELETE FROM `mail_folder` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;

    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}
