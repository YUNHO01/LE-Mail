use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use base64::Engine as _;
use chrono::{DateTime, NaiveDate, NaiveDateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::sync::OnceLock;
use utoipa::ToSchema;

static DESK_EVENT_TX: OnceLock<tokio::sync::broadcast::Sender<String>> = OnceLock::new();

fn get_desk_tx() -> &'static tokio::sync::broadcast::Sender<String> {
    DESK_EVENT_TX.get_or_init(|| {
        let (tx, _) = tokio::sync::broadcast::channel(256);
        tx
    })
}

fn publish_desk_event(project_id: &str, event_type: &str, actor_user_id: &str) {
    let payload = serde_json::json!({
        "type": event_type,
        "projectId": project_id,
        "actorUserId": actor_user_id,
        "timestamp": Utc::now().to_rfc3339(),
    })
    .to_string();
    let _ = get_desk_tx().send(payload);
}

fn row_dt_iso(row: &sqlx::mysql::MySqlRow, col: &str) -> String {
    if let Ok(Some(dt)) = row.try_get::<Option<DateTime<Utc>>, _>(col) {
        return dt.to_rfc3339();
    }
    if let Ok(Some(n)) = row.try_get::<Option<NaiveDateTime>, _>(col) {
        return DateTime::<Utc>::from_naive_utc_and_offset(n, Utc).to_rfc3339();
    }
    Utc::now().to_rfc3339()
}

fn row_opt_dt_iso(row: &sqlx::mysql::MySqlRow, col: &str) -> Option<String> {
    if let Ok(Some(dt)) = row.try_get::<Option<DateTime<Utc>>, _>(col) {
        return Some(dt.to_rfc3339());
    }
    if let Ok(Some(n)) = row.try_get::<Option<NaiveDateTime>, _>(col) {
        return Some(DateTime::<Utc>::from_naive_utc_and_offset(n, Utc).to_rfc3339());
    }
    None
}

fn date_to_opt_str(d: Option<NaiveDate>) -> Option<String> {
    d.map(|v| v.format("%Y-%m-%d").to_string())
}

fn is_valid_desk_status(s: &str) -> bool {
    matches!(s, "backlog" | "todo" | "doing" | "review" | "blocked" | "done")
}

#[derive(Clone, Copy)]
enum DeskMetaTable {
    Lanes,
    Modules,
    Cycles,
    Labels,
    TaskKinds,
}

impl DeskMetaTable {
    fn as_str(self) -> &'static str {
        match self {
            Self::Lanes => "desk_lanes",
            Self::Modules => "desk_modules",
            Self::Cycles => "desk_cycles",
            Self::Labels => "desk_labels",
            Self::TaskKinds => "desk_task_kinds",
        }
    }
}

async fn next_project_sort_order(
    tx: &mut sqlx::Transaction<'_, sqlx::MySql>,
    table: DeskMetaTable,
    project_id: &str,
) -> Result<i32, AppError> {
    let sql = format!(
        "SELECT COALESCE(MAX(`sort_order`), -1) + 1 FROM `{}` WHERE `project_id` = ? FOR UPDATE",
        table.as_str()
    );
    let next: i32 = sqlx::query_scalar(&sql)
        .bind(project_id)
        .fetch_one(&mut **tx)
        .await?;
    Ok(next)
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskProjectDto {
    pub id: String,
    pub tenant_id: String,
    pub name: String,
    pub project_key: String,
    pub notes: String,
    pub visibility: String,
    pub department_id: Option<String>,
    pub owner_id: String,
    pub next_number: i32,
    pub icon: String,
    pub color: String,
    pub theme_colors: Vec<String>,
    pub theme_mode: String,
    pub theme_intensity: i32,
    pub theme_grain: i32,
    pub archived: bool,
    pub sort_order: i32,
    pub created_at: String,
    pub updated_at: String,
    pub my_role: Option<String>,
    pub is_favorite: bool,
    pub is_hidden: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub total_tasks: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub done_tasks: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub progress_pct: Option<i32>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDeskProjectPreferenceDto {
    pub is_favorite: Option<bool>,
    pub is_hidden: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskProjectDto {
    pub name: String,
    pub project_key: Option<String>,
    pub notes: Option<String>,
    pub visibility: Option<String>,
    pub department_id: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDeskProjectDto {
    pub name: Option<String>,
    pub notes: Option<String>,
    pub visibility: Option<String>,
    pub department_id: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub theme_colors: Option<Vec<String>>,
    pub theme_mode: Option<String>,
    pub theme_intensity: Option<i32>,
    pub theme_grain: Option<i32>,
    pub archived: Option<bool>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskProjectMemberDto {
    pub id: String,
    pub project_id: String,
    pub user_id: String,
    pub user_name: Option<String>,
    pub user_email: Option<String>,
    pub role: String,
    pub created_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpsertDeskMemberDto {
    pub user_id: String,
    pub role: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskLaneDto {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub status: String,
    pub sort_order: i32,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskLaneDto {
    pub name: String,
    pub status: String,
    pub sort_order: Option<i32>,
}

#[allow(dead_code)]
#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDeskLaneDto {
    pub name: Option<String>,
    pub status: Option<String>,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskTaskDto {
    pub id: String,
    pub tenant_id: String,
    pub project_id: String,
    pub project_key: Option<String>,
    pub lane_id: String,
    pub task_number: i32,
    pub title: String,
    pub notes: String,
    pub status: String,
    pub priority: String,
    pub kind: String,
    pub due_date: Option<String>,
    pub module_id: Option<String>,
    pub cycle_id: Option<String>,
    pub source_mail_id: Option<String>,
    pub created_by: String,
    pub sort_order: i32,
    pub label_ids: Vec<String>,
    pub assignee_ids: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
    pub completed_at: Option<String>,
    pub archived_at: Option<String>,
    pub has_open_blockers: bool,
    pub open_blocker_count: i64,
    pub attachment_count: i64,
}

#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskTaskAttachmentDto {
    pub file_name: String,
    pub content_type: Option<String>,
    pub content_base64: Option<String>,
    #[serde(alias = "content")]
    pub content_text: Option<String>,
}

#[derive(Debug, Default, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskTaskDto {
    pub title: String,
    pub lane_id: Option<String>,
    pub notes: Option<String>,
    pub priority: Option<String>,
    pub kind: Option<String>,
    pub due_date: Option<String>,
    pub module_id: Option<String>,
    pub module_name: Option<String>,
    pub cycle_id: Option<String>,
    pub source_mail_id: Option<String>,
    pub label_ids: Option<Vec<String>>,
    pub label_names: Option<Vec<String>>,
    pub assignee_ids: Option<Vec<String>>,
    pub kind_name: Option<String>,
    pub blocked_by_task_ids: Option<Vec<String>>,
    pub blocks_task_ids: Option<Vec<String>>,
    pub relates_to_task_ids: Option<Vec<String>>,
    pub attachments: Option<Vec<CreateDeskTaskAttachmentDto>>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDeskTaskDto {
    pub title: Option<String>,
    pub notes: Option<String>,
    pub lane_id: Option<String>,
    pub priority: Option<String>,
    pub kind: Option<String>,
    pub due_date: Option<String>,
    pub clear_due_date: Option<bool>,
    pub module_id: Option<String>,
    pub clear_module_id: Option<bool>,
    pub cycle_id: Option<String>,
    pub clear_cycle_id: Option<bool>,
    pub sort_order: Option<i32>,
    pub label_ids: Option<Vec<String>>,
    pub assignee_ids: Option<Vec<String>>,
    pub kind_name: Option<String>,
    pub module_name: Option<String>,
    pub label_names: Option<Vec<String>>,
    pub blocked_by_task_ids: Option<Vec<String>>,
    pub blocks_task_ids: Option<Vec<String>>,
    pub relates_to_task_ids: Option<Vec<String>>,
    pub ignore_blockers: Option<bool>,
    pub enforce_blockers: Option<bool>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskTaskCommentDto {
    pub id: String,
    pub task_id: String,
    pub user_id: String,
    pub user_name: Option<String>,
    pub content: String,
    pub mentions: Vec<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskCommentDto {
    pub content: String,
    pub mentions: Option<Vec<String>>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDeskCommentDto {
    pub content: String,
    pub mentions: Option<Vec<String>>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskTaskChangeDto {
    pub id: String,
    pub task_id: String,
    pub actor_user_id: String,
    pub actor_user_name: Option<String>,
    pub field: String,
    pub old_value: String,
    pub new_value: String,
    pub created_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskHomeResponse {
    pub overdue: Vec<DeskTaskDto>,
    pub due_this_week: Vec<DeskTaskDto>,
    pub in_progress: Vec<DeskTaskDto>,
    pub my_assigned: Vec<DeskTaskDto>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskListQuery {
    pub archived: Option<bool>,
    pub lane_id: Option<String>,
    pub cycle_id: Option<String>,
    pub module_id: Option<String>,
    pub status: Option<String>,
    pub query: Option<String>,
    pub assignee_id: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
    pub compact: Option<bool>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskCompactTaskDto {
    pub id: String,
    pub project_key: Option<String>,
    pub task_number: i32,
    pub title: String,
    pub status: String,
    pub lane_id: String,
    pub priority: String,
    pub cycle_id: Option<String>,
    pub module_id: Option<String>,
    pub assignee_ids: Vec<String>,
    pub due_date: Option<String>,
    pub has_open_blockers: bool,
    pub open_blocker_count: i64,
    pub attachment_count: i64,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskTaskListPagedResponse {
    pub items: Vec<serde_json::Value>,
    pub total: i64,
    pub limit: i64,
    pub offset: i64,
    pub has_more: bool,
}

#[derive(Debug, Deserialize)]
pub struct SearchQuery {
    pub q: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskSearchResponse {
    pub projects: Vec<DeskProjectDto>,
    pub tasks: Vec<DeskTaskDto>,
}

fn suggest_project_key(name: &str) -> String {
    let words: Vec<&str> = name
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|w| !w.is_empty())
        .collect();
    let raw: String = match words.as_slice() {
        [] => String::new(),
        [w] => w.chars().take(3).collect(),
        ws => ws.iter().filter_map(|w| w.chars().next()).collect(),
    };
    let key: String = raw.to_ascii_uppercase().chars().take(5).collect();
    if key.starts_with(|c: char| c.is_ascii_alphabetic()) {
        key
    } else {
        "PRJ".to_string()
    }
}

async fn get_user_department_id(state: &AppState, user_id: &str) -> Option<String> {
    sqlx::query_scalar::<_, Option<String>>("SELECT `department_id` FROM `user` WHERE `id` = ?")
        .bind(user_id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
        .flatten()
}

async fn resolve_project_role(
    state: &AppState,
    project_id: &str,
    user: &AuthUser,
) -> Result<String, AppError> {
    let row = sqlx::query(
        "SELECT `tenant_id`, `owner_id`, `visibility`, `department_id` FROM `desk_projects` WHERE `id` = ?",
    )
    .bind(project_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("프로젝트를 찾을 수 없습니다.".to_string()))?;

    let tenant_id: String = row.get("tenant_id");
    if tenant_id != user.tenant_id {
        return Err(AppError::Forbidden("접근 권한이 없습니다.".to_string()));
    }

    let owner_id: String = row.get("owner_id");
    if owner_id == user.id {
        return Ok("owner".to_string());
    }

    if let Some(member_role) = sqlx::query_scalar::<_, String>(
        "SELECT `role` FROM `desk_project_members` WHERE `project_id` = ? AND `user_id` = ?",
    )
    .bind(project_id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?
    {
        return Ok(member_role);
    }

    let visibility: String = row.get("visibility");
    if visibility == "tenant" {
        return Ok("viewer".to_string());
    }
    if visibility == "department" {
        let proj_dept: Option<String> = row.get("department_id");
        let user_dept = get_user_department_id(state, &user.id).await;
        if proj_dept.is_some() && proj_dept == user_dept {
            return Ok("viewer".to_string());
        }
    }

    Err(AppError::Forbidden("이 프로젝트에 접근할 권한이 없습니다.".to_string()))
}

fn require_write_role(role: &str) -> Result<(), AppError> {
    if role == "owner" || role == "member" {
        Ok(())
    } else {
        Err(AppError::Forbidden("수정 권한이 없습니다 (읽기 전용).".to_string()))
    }
}

fn require_owner_role(role: &str) -> Result<(), AppError> {
    if role == "owner" {
        Ok(())
    } else {
        Err(AppError::Forbidden("프로젝트 소유자만 수행할 수 있습니다.".to_string()))
    }
}

async fn require_project_not_archived(
    state: &AppState,
    project_id: &str,
) -> Result<(), AppError> {
    let archived: Option<bool> =
        sqlx::query_scalar("SELECT `archived` FROM `desk_projects` WHERE `id` = ?")
            .bind(project_id)
            .fetch_optional(&state.db)
            .await?;
    if archived == Some(true) {
        return Err(AppError::Forbidden(
            "보관된 프로젝트는 읽기 전용입니다.".to_string(),
        ));
    }
    Ok(())
}

async fn validate_project_assignees(
    state: &AppState,
    project_id: &str,
    assignee_ids: &[String],
) -> Result<(), AppError> {
    if assignee_ids.is_empty() {
        return Ok(());
    }
    let owner_id: Option<String> =
        sqlx::query_scalar("SELECT `owner_id` FROM `desk_projects` WHERE `id` = ?")
            .bind(project_id)
            .fetch_optional(&state.db)
            .await?;
    let member_ids: Vec<String> = sqlx::query_scalar(
        "SELECT `user_id` FROM `desk_project_members` WHERE `project_id` = ? AND `role` IN ('owner', 'member')",
    )
    .bind(project_id)
    .fetch_all(&state.db)
    .await?;

    let mut allowed: std::collections::HashSet<String> = member_ids.into_iter().collect();
    if let Some(oid) = owner_id {
        allowed.insert(oid);
    }

    for uid in assignee_ids {
        if !allowed.contains(uid) {
            return Err(AppError::BadRequest(
                "프로젝트 소유자 또는 멤버(쓰기 권한)만 담당자로 지정할 수 있습니다.".to_string(),
            ));
        }
    }
    Ok(())
}

async fn record_task_change(
    state: &AppState,
    task_id: &str,
    actor_user_id: &str,
    field: &str,
    old_value: &str,
    new_value: &str,
) -> Result<(), AppError> {
    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `desk_task_changes` (`id`, `task_id`, `actor_user_id`, `field`, `old_value`, `new_value`) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(id)
    .bind(task_id)
    .bind(actor_user_id)
    .bind(field)
    .bind(old_value)
    .bind(new_value)
    .execute(&state.db)
    .await?;
    Ok(())
}

async fn fetch_open_blocker_counts(
    state: &AppState,
    task_ids: &[String],
) -> std::collections::HashMap<String, i64> {
    let mut map = std::collections::HashMap::new();
    if task_ids.is_empty() {
        return map;
    }
    let mut qb = sqlx::QueryBuilder::new(
        "SELECT r.target_task_id, COUNT(*) AS cnt
         FROM `task_relations` r
         INNER JOIN `desk_tasks` s ON s.id = r.source_task_id
         WHERE r.relation_type = 'blocks'
           AND s.archived_at IS NULL
           AND s.status <> 'done'
           AND r.target_task_id IN (",
    );
    let mut sep = qb.separated(", ");
    for id in task_ids {
        sep.push_bind(id);
    }
    sep.push_unseparated(") GROUP BY r.target_task_id");
    if let Ok(rows) = qb.build().fetch_all(&state.db).await {
        for r in rows {
            let tid: String = r.get("target_task_id");
            let cnt: i64 = r.try_get("cnt").unwrap_or(0);
            map.insert(tid, cnt);
        }
    }
    map
}

async fn fetch_attachment_counts(
    state: &AppState,
    task_ids: &[String],
) -> std::collections::HashMap<String, i64> {
    let mut map = std::collections::HashMap::new();
    if task_ids.is_empty() {
        return map;
    }
    let mut qb = sqlx::QueryBuilder::new(
        "SELECT `task_id`, COUNT(*) AS cnt
         FROM `desk_task_attachments`
         WHERE `task_id` IN (",
    );
    let mut sep = qb.separated(", ");
    for id in task_ids {
        sep.push_bind(id);
    }
    sep.push_unseparated(") GROUP BY `task_id`");
    if let Ok(rows) = qb.build().fetch_all(&state.db).await {
        for r in rows {
            let tid: String = r.get("task_id");
            let cnt: i64 = r.try_get("cnt").unwrap_or(0);
            map.insert(tid, cnt);
        }
    }
    map
}

async fn list_open_blocker_labels(state: &AppState, task_id: &str) -> Result<Vec<String>, AppError> {
    let rows = sqlx::query(
        "SELECT p.project_key, s.task_number, s.title, s.status
         FROM `task_relations` r
         INNER JOIN `desk_tasks` s ON s.id = r.source_task_id
         INNER JOIN `desk_projects` p ON p.id = s.project_id
         WHERE r.target_task_id = ?
           AND r.relation_type = 'blocks'
           AND s.archived_at IS NULL
           AND s.status <> 'done'
         ORDER BY s.task_number ASC",
    )
    .bind(task_id)
    .fetch_all(&state.db)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| {
            let pkey: String = r.get("project_key");
            let num: i32 = r.get("task_number");
            let title: String = r.get("title");
            let status: String = r.get("status");
            format!("{pkey}-{num} {title} ({status})")
        })
        .collect())
}

async fn hydrate_tasks(state: &AppState, rows: Vec<sqlx::mysql::MySqlRow>) -> Result<Vec<DeskTaskDto>, AppError> {
    let task_ids: Vec<String> = rows.iter().map(|r| r.get::<String, _>("id")).collect();
    let blocker_counts = fetch_open_blocker_counts(state, &task_ids).await;
    let attachment_counts = fetch_attachment_counts(state, &task_ids).await;
    let mut tasks = Vec::with_capacity(rows.len());
    for row in rows {
        let task_id: String = row.get("id");
        let open_blocker_count = *blocker_counts.get(&task_id).unwrap_or(&0);
        let attachment_count = *attachment_counts.get(&task_id).unwrap_or(&0);
        let label_ids: Vec<String> = sqlx::query_scalar(
            "SELECT `label_id` FROM `desk_task_labels` WHERE `task_id` = ?",
        )
        .bind(&task_id)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();

        let assignee_ids: Vec<String> = sqlx::query_scalar(
            "SELECT `user_id` FROM `desk_task_assignees` WHERE `task_id` = ?",
        )
        .bind(&task_id)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();

        tasks.push(DeskTaskDto {
            id: task_id,
            tenant_id: row.get("tenant_id"),
            project_id: row.get("project_id"),
            project_key: row.try_get("project_key").ok(),
            lane_id: row.get("lane_id"),
            task_number: row.get("task_number"),
            title: row.get("title"),
            notes: row.get::<Option<String>, _>("notes").unwrap_or_default(),
            status: row.get("status"),
            priority: row.get("priority"),
            kind: row.get("kind"),
            due_date: date_to_opt_str(row.get("due_date")),
            module_id: row.get("module_id"),
            cycle_id: row.get("cycle_id"),
            source_mail_id: row.get("source_mail_id"),
            created_by: row.get("created_by"),
            sort_order: row.get("sort_order"),
            label_ids,
            assignee_ids,
            created_at: row_dt_iso(&row, "created_at"),
            updated_at: row_dt_iso(&row, "updated_at"),
            completed_at: row_opt_dt_iso(&row, "completed_at"),
            archived_at: row_opt_dt_iso(&row, "archived_at"),
            has_open_blockers: open_blocker_count > 0,
            open_blocker_count,
            attachment_count,
        });
    }
    Ok(tasks)
}

fn row_to_project(row: &sqlx::mysql::MySqlRow, my_role: Option<String>) -> DeskProjectDto {
    let theme_colors: Vec<String> = row
        .try_get::<Option<String>, _>("theme_colors")
        .ok()
        .flatten()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default();

    let total_tasks = row.try_get::<i64, _>("total_tasks").ok();
    let done_tasks = row.try_get::<i64, _>("done_tasks").ok();
    let progress_pct = match (total_tasks, done_tasks) {
        (Some(total), Some(done)) => {
            if total > 0 {
                Some(((done as f64 / total as f64) * 100.0).round() as i32)
            } else {
                Some(0)
            }
        }
        _ => None,
    };

    DeskProjectDto {
        id: row.get("id"),
        tenant_id: row.get("tenant_id"),
        name: row.get("name"),
        project_key: row.get("project_key"),
        notes: row.get::<Option<String>, _>("notes").unwrap_or_default(),
        visibility: row.get("visibility"),
        department_id: row.get("department_id"),
        owner_id: row.get("owner_id"),
        next_number: row.get("next_number"),
        icon: row.get("icon"),
        color: row.get("color"),
        theme_colors,
        theme_mode: row.get("theme_mode"),
        theme_intensity: row.get("theme_intensity"),
        theme_grain: row.get("theme_grain"),
        archived: row.get("archived"),
        sort_order: row.get("sort_order"),
        created_at: row_dt_iso(row, "created_at"),
        updated_at: row_dt_iso(row, "updated_at"),
        my_role,
        is_favorite: row.try_get::<bool, _>("is_favorite").unwrap_or(false),
        is_hidden: row.try_get::<bool, _>("is_hidden").unwrap_or(false),
        total_tasks,
        done_tasks,
        progress_pct,
    }
}

#[utoipa::path(
    get,
    path = "/api/desk/home",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "내 업무 홈 요약", body = DeskHomeResponse))
)]
pub async fn get_desk_home(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<DeskHomeResponse>, AppError> {
    let user_dept = get_user_department_id(&state, &user.id).await;
    let base_filter = "
        SELECT t.*, p.project_key FROM `desk_tasks` t
        INNER JOIN `desk_projects` p ON p.id = t.project_id
        LEFT JOIN `desk_project_members` pm ON pm.project_id = p.id AND pm.user_id = ?
        WHERE t.tenant_id = ?
          AND t.archived_at IS NULL
          AND p.archived = FALSE
          AND (
            p.owner_id = ?
            OR pm.user_id IS NOT NULL
            OR p.visibility = 'tenant'
            OR (p.visibility = 'department' AND p.department_id IS NOT NULL AND p.department_id = ?)
          )
    ";

    let overdue_sql = format!(
        "{base_filter} AND t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date < CURDATE() ORDER BY t.due_date ASC LIMIT 50"
    );
    let overdue_rows = sqlx::query(&overdue_sql)
        .bind(&user.id)
        .bind(&user.tenant_id)
        .bind(&user.id)
        .bind(&user_dept)
        .fetch_all(&state.db)
        .await?;

    let week_sql = format!(
        "{base_filter} AND t.status != 'done' AND t.due_date IS NOT NULL AND t.due_date >= CURDATE() AND t.due_date <= DATE_ADD(CURDATE(), INTERVAL 7 DAY) ORDER BY t.due_date ASC LIMIT 50"
    );
    let week_rows = sqlx::query(&week_sql)
        .bind(&user.id)
        .bind(&user.tenant_id)
        .bind(&user.id)
        .bind(&user_dept)
        .fetch_all(&state.db)
        .await?;

    let doing_sql = format!(
        "{base_filter} AND t.status = 'doing' ORDER BY t.updated_at DESC LIMIT 50"
    );
    let doing_rows = sqlx::query(&doing_sql)
        .bind(&user.id)
        .bind(&user.tenant_id)
        .bind(&user.id)
        .bind(&user_dept)
        .fetch_all(&state.db)
        .await?;

    let assigned_sql = format!(
        "{base_filter} AND t.status != 'done' AND EXISTS (SELECT 1 FROM `desk_task_assignees` dta WHERE dta.task_id = t.id AND dta.user_id = ?) ORDER BY t.updated_at DESC LIMIT 50"
    );
    let assigned_rows = sqlx::query(&assigned_sql)
        .bind(&user.id)
        .bind(&user.tenant_id)
        .bind(&user.id)
        .bind(&user_dept)
        .bind(&user.id)
        .fetch_all(&state.db)
        .await?;

    Ok(Json(DeskHomeResponse {
        overdue: hydrate_tasks(&state, overdue_rows).await?,
        due_this_week: hydrate_tasks(&state, week_rows).await?,
        in_progress: hydrate_tasks(&state, doing_rows).await?,
        my_assigned: hydrate_tasks(&state, assigned_rows).await?,
    }))
}

#[utoipa::path(
    get,
    path = "/api/desk/search",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 및 업무 통합 검색", body = DeskSearchResponse))
)]
pub async fn search_desk(
    user: AuthUser,
    Query(query): Query<SearchQuery>,
    State(state): State<AppState>,
) -> Result<Json<DeskSearchResponse>, AppError> {
    let q = query.q.unwrap_or_default().trim().to_string();
    if q.is_empty() {
        return Ok(Json(DeskSearchResponse {
            projects: Vec::new(),
            tasks: Vec::new(),
        }));
    }
    let like = format!("%{q}%");
    let user_dept = get_user_department_id(&state, &user.id).await;

    let proj_rows = sqlx::query(
        "SELECT p.*, COALESCE(pm.role, IF(p.owner_id = ?, 'owner', 'viewer')) AS my_role
         FROM `desk_projects` p
         LEFT JOIN `desk_project_members` pm ON pm.project_id = p.id AND pm.user_id = ?
         WHERE p.tenant_id = ? AND p.archived = FALSE
           AND (p.owner_id = ? OR pm.user_id IS NOT NULL OR p.visibility = 'tenant'
                OR (p.visibility = 'department' AND p.department_id IS NOT NULL AND p.department_id = ?))
           AND (p.name LIKE ? OR p.project_key LIKE ?)
         ORDER BY p.sort_order ASC LIMIT 20",
    )
    .bind(&user.id)
    .bind(&user.id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&user_dept)
    .bind(&like)
    .bind(&like)
    .fetch_all(&state.db)
    .await?;

    let projects = proj_rows
        .iter()
        .map(|r| row_to_project(r, r.try_get("my_role").ok()))
        .collect();

    let task_rows = sqlx::query(
        "SELECT t.*, p.project_key
         FROM `desk_tasks` t
         INNER JOIN `desk_projects` p ON p.id = t.project_id
         LEFT JOIN `desk_project_members` pm ON pm.project_id = p.id AND pm.user_id = ?
         WHERE t.tenant_id = ? AND t.archived_at IS NULL AND p.archived = FALSE
           AND (p.owner_id = ? OR pm.user_id IS NOT NULL OR p.visibility = 'tenant'
                OR (p.visibility = 'department' AND p.department_id IS NOT NULL AND p.department_id = ?))
           AND (t.title LIKE ? OR t.notes LIKE ? OR CONCAT(p.project_key, '-', t.task_number) LIKE ?)
         ORDER BY t.updated_at DESC LIMIT 30",
    )
    .bind(&user.id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&user_dept)
    .bind(&like)
    .bind(&like)
    .bind(&like)
    .fetch_all(&state.db)
    .await?;

    Ok(Json(DeskSearchResponse {
        projects,
        tasks: hydrate_tasks(&state, task_rows).await?,
    }))
}

#[utoipa::path(
    get,
    path = "/api/desk/projects",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "접근 가능한 프로젝트 목록 조회", body = Vec<DeskProjectDto>))
)]
pub async fn list_projects(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskProjectDto>>, AppError> {
    let user_dept = get_user_department_id(&state, &user.id).await;
    let rows = sqlx::query(
        "SELECT p.*,
                COALESCE(pm.role, IF(p.owner_id = ?, 'owner', 'viewer')) AS my_role,
                COALESCE(up.is_favorite, FALSE) AS is_favorite,
                COALESCE(up.is_hidden, FALSE) AS is_hidden,
                COALESCE(ts.total_tasks, 0) AS total_tasks,
                COALESCE(ts.done_tasks, 0) AS done_tasks
         FROM `desk_projects` p
         LEFT JOIN `desk_project_members` pm ON pm.project_id = p.id AND pm.user_id = ?
         LEFT JOIN `desk_project_user_prefs` up ON up.project_id = p.id AND up.user_id = ?
         LEFT JOIN (
             SELECT `project_id`,
                    COUNT(*) AS total_tasks,
                    COUNT(CASE WHEN `status` = 'done' THEN 1 END) AS done_tasks
             FROM `desk_tasks`
             WHERE `tenant_id` = ? AND `archived_at` IS NULL
             GROUP BY `project_id`
         ) ts ON ts.project_id = p.id
         WHERE p.tenant_id = ?
           AND (p.owner_id = ? OR pm.user_id IS NOT NULL OR p.visibility = 'tenant'
                OR (p.visibility = 'department' AND p.department_id IS NOT NULL AND p.department_id = ?))
         ORDER BY p.archived ASC, COALESCE(up.is_favorite, FALSE) DESC, p.sort_order ASC, p.created_at DESC",
    )
    .bind(&user.id)
    .bind(&user.id)
    .bind(&user.id)
    .bind(&user.tenant_id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&user_dept)
    .fetch_all(&state.db)
    .await?;

    let list = rows
        .iter()
        .map(|r| row_to_project(r, r.try_get("my_role").ok()))
        .collect();
    Ok(Json(list))
}

#[utoipa::path(
    post,
    path = "/api/desk/projects",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = CreateDeskProjectDto,
    responses((status = 201, description = "프로젝트 생성", body = DeskProjectDto))
)]
pub async fn create_project(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<CreateDeskProjectDto>,
) -> Result<(StatusCode, Json<DeskProjectDto>), AppError> {
    let name = body.name.trim();
    if name.is_empty() {
        return Err(AppError::BadRequest("프로젝트 이름을 입력해 주세요.".to_string()));
    }

    let base_key = body
        .project_key
        .as_deref()
        .map(|k| k.trim().to_ascii_uppercase())
        .filter(|k| !k.is_empty())
        .unwrap_or_else(|| suggest_project_key(name));

    let valid_key = (1..=5).contains(&base_key.len())
        && base_key.starts_with(|c: char| c.is_ascii_alphabetic())
        && base_key.chars().all(|c| c.is_ascii_alphanumeric());
    if !valid_key {
        return Err(AppError::BadRequest(
            "프로젝트 키는 영문 대문자로 시작하는 1~5자리 영숫자여야 합니다.".to_string(),
        ));
    }

    let visibility = body
        .visibility
        .as_deref()
        .filter(|v| matches!(*v, "private" | "department" | "tenant"))
        .unwrap_or("private")
        .to_string();

    let dept_id = if visibility == "department" {
        body.department_id.or(get_user_department_id(&state, &user.id).await)
    } else {
        None
    };

    let project_id = uuid::Uuid::new_v4().to_string();
    let icon = body.icon.unwrap_or_else(|| "folder".to_string());
    let color = body.color.unwrap_or_else(|| "indigo".to_string());
    let notes = body.notes.unwrap_or_default();

    sqlx::query(
        "INSERT INTO `desk_projects` (`id`, `tenant_id`, `name`, `project_key`, `notes`, `visibility`, `department_id`, `owner_id`, `icon`, `color`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&project_id)
    .bind(&user.tenant_id)
    .bind(name)
    .bind(&base_key)
    .bind(&notes)
    .bind(&visibility)
    .bind(&dept_id)
    .bind(&user.id)
    .bind(&icon)
    .bind(&color)
    .execute(&state.db)
    .await
    .map_err(|e| {
        if let sqlx::Error::Database(ref db_err) = e {
            if db_err.code().as_deref() == Some("23000") {
                return AppError::Conflict(format!("프로젝트 키 '{base_key}'가 이미 사용 중입니다."));
            }
        }
        AppError::from(e)
    })?;

    // 소유자를 멤버로 등록
    let member_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `desk_project_members` (`id`, `project_id`, `user_id`, `role`) VALUES (?, ?, ?, 'owner')",
    )
    .bind(member_id)
    .bind(&project_id)
    .bind(&user.id)
    .execute(&state.db)
    .await?;

    // 기본 4개 레인 생성 (한글)
    let default_lanes = [
        ("백로그", "backlog", 0),
        ("할 일", "todo", 1),
        ("진행 중", "doing", 2),
        ("완료", "done", 3),
    ];
    for (lane_name, status, sort_order) in default_lanes {
        let lane_id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO `desk_lanes` (`id`, `project_id`, `name`, `status`, `sort_order`) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(lane_id)
        .bind(&project_id)
        .bind(lane_name)
        .bind(status)
        .bind(sort_order)
        .execute(&state.db)
        .await?;
    }

    // 기본 4개 업무 유형 생성
    seed_default_task_kinds(&state, &project_id).await?;

    let row = sqlx::query("SELECT * FROM `desk_projects` WHERE `id` = ?")
        .bind(&project_id)
        .fetch_one(&state.db)
        .await?;

    Ok((
        StatusCode::CREATED,
        Json(row_to_project(&row, Some("owner".to_string()))),
    ))
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 상세 조회 (ID 또는 키)", body = DeskProjectDto))
)]
pub async fn get_project(
    user: AuthUser,
    Path(id_or_key): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<DeskProjectDto>, AppError> {
    let row = sqlx::query(
        "SELECT p.*,
                COALESCE(up.is_favorite, FALSE) AS is_favorite,
                COALESCE(up.is_hidden, FALSE) AS is_hidden
         FROM `desk_projects` p
         LEFT JOIN `desk_project_user_prefs` up ON up.project_id = p.id AND up.user_id = ?
         WHERE (p.id = ? OR p.project_key = ?) AND p.tenant_id = ?
         LIMIT 1",
    )
    .bind(&user.id)
    .bind(&id_or_key)
    .bind(id_or_key.to_ascii_uppercase())
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("프로젝트를 찾을 수 없습니다.".to_string()))?;

    let project_id: String = row.get("id");
    let role = resolve_project_role(&state, &project_id, &user).await?;
    Ok(Json(row_to_project(&row, Some(role))))
}

#[utoipa::path(
    put,
    path = "/api/desk/projects/{id}/preference",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = UpdateDeskProjectPreferenceDto,
    responses((status = 200, description = "사용자별 프로젝트 즐겨찾기/숨김 설정 변경", body = DeskProjectDto))
)]
pub async fn update_project_preference(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<UpdateDeskProjectPreferenceDto>,
) -> Result<Json<DeskProjectDto>, AppError> {
    let role = resolve_project_role(&state, &project_id, &user).await?;

    let existing: Option<(bool, bool)> = sqlx::query_as(
        "SELECT `is_favorite`, `is_hidden` FROM `desk_project_user_prefs` WHERE `user_id` = ? AND `project_id` = ?",
    )
    .bind(&user.id)
    .bind(&project_id)
    .fetch_optional(&state.db)
    .await?;

    let (prev_fav, prev_hidden) = existing.unwrap_or((false, false));
    let next_fav = body.is_favorite.unwrap_or(prev_fav);
    let next_hidden = body.is_hidden.unwrap_or(prev_hidden);

    let pref_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `desk_project_user_prefs` (`id`, `tenant_id`, `user_id`, `project_id`, `is_favorite`, `is_hidden`)
         VALUES (?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE `is_favorite` = VALUES(`is_favorite`), `is_hidden` = VALUES(`is_hidden`)",
    )
    .bind(&pref_id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&project_id)
    .bind(next_fav)
    .bind(next_hidden)
    .execute(&state.db)
    .await?;

    let row = sqlx::query(
        "SELECT p.*,
                COALESCE(up.is_favorite, FALSE) AS is_favorite,
                COALESCE(up.is_hidden, FALSE) AS is_hidden
         FROM `desk_projects` p
         LEFT JOIN `desk_project_user_prefs` up ON up.project_id = p.id AND up.user_id = ?
         WHERE p.id = ?",
    )
    .bind(&user.id)
    .bind(&project_id)
    .fetch_one(&state.db)
    .await?;

    Ok(Json(row_to_project(&row, Some(role))))
}

#[utoipa::path(
    patch,
    path = "/api/desk/projects/{id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = UpdateDeskProjectDto,
    responses((status = 200, description = "프로젝트 수정", body = DeskProjectDto))
)]
pub async fn update_project(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<UpdateDeskProjectDto>,
) -> Result<Json<DeskProjectDto>, AppError> {
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_owner_role(&role)?;
    if body.archived != Some(false) {
        require_project_not_archived(&state, &project_id).await?;
    }

    if let Some(name) = body.name {
        sqlx::query("UPDATE `desk_projects` SET `name` = ? WHERE `id` = ?")
            .bind(name.trim())
            .bind(&project_id)
            .execute(&state.db)
            .await?;
    }
    if let Some(notes) = body.notes {
        sqlx::query("UPDATE `desk_projects` SET `notes` = ? WHERE `id` = ?")
            .bind(notes)
            .bind(&project_id)
            .execute(&state.db)
            .await?;
    }
    if let Some(vis) = body.visibility {
        if matches!(vis.as_str(), "private" | "department" | "tenant") {
            sqlx::query("UPDATE `desk_projects` SET `visibility` = ? WHERE `id` = ?")
                .bind(vis)
                .bind(&project_id)
                .execute(&state.db)
                .await?;
        }
    }
    if let Some(dept_id) = body.department_id {
        sqlx::query("UPDATE `desk_projects` SET `department_id` = ? WHERE `id` = ?")
            .bind(dept_id)
            .bind(&project_id)
            .execute(&state.db)
            .await?;
    }
    if let Some(icon) = body.icon {
        sqlx::query("UPDATE `desk_projects` SET `icon` = ? WHERE `id` = ?")
            .bind(icon)
            .bind(&project_id)
            .execute(&state.db)
            .await?;
    }
    if let Some(color) = body.color {
        sqlx::query("UPDATE `desk_projects` SET `color` = ? WHERE `id` = ?")
            .bind(color)
            .bind(&project_id)
            .execute(&state.db)
            .await?;
    }
    if let Some(theme_colors) = body.theme_colors {
        let json_str = serde_json::to_string(&theme_colors).unwrap_or_else(|_| "[]".to_string());
        sqlx::query("UPDATE `desk_projects` SET `theme_colors` = ? WHERE `id` = ?")
            .bind(json_str)
            .bind(&project_id)
            .execute(&state.db)
            .await?;
    }
    if let Some(theme_mode) = body.theme_mode {
        if matches!(theme_mode.as_str(), "auto" | "light" | "dark") {
            sqlx::query("UPDATE `desk_projects` SET `theme_mode` = ? WHERE `id` = ?")
                .bind(theme_mode)
                .bind(&project_id)
                .execute(&state.db)
                .await?;
        }
    }
    if let Some(intensity) = body.theme_intensity {
        sqlx::query("UPDATE `desk_projects` SET `theme_intensity` = ? WHERE `id` = ?")
            .bind(intensity.clamp(0, 100))
            .bind(&project_id)
            .execute(&state.db)
            .await?;
    }
    if let Some(grain) = body.theme_grain {
        sqlx::query("UPDATE `desk_projects` SET `theme_grain` = ? WHERE `id` = ?")
            .bind(grain.clamp(0, 100))
            .bind(&project_id)
            .execute(&state.db)
            .await?;
    }
    if let Some(archived) = body.archived {
        sqlx::query("UPDATE `desk_projects` SET `archived` = ? WHERE `id` = ?")
            .bind(archived)
            .bind(&project_id)
            .execute(&state.db)
            .await?;
    }

    let row = sqlx::query("SELECT * FROM `desk_projects` WHERE `id` = ?")
        .bind(&project_id)
        .fetch_one(&state.db)
        .await?;
    Ok(Json(row_to_project(&row, Some(role))))
}

#[utoipa::path(
    delete,
    path = "/api/desk/projects/{id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "프로젝트 영구 삭제 (원 소유자 전용)"))
)]
pub async fn delete_project(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;

    let proj_row = sqlx::query("SELECT `tenant_id`, `owner_id` FROM `desk_projects` WHERE `id` = ?")
        .bind(&project_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("프로젝트를 찾을 수 없습니다.".to_string()))?;

    let tenant_id: String = proj_row.get("tenant_id");
    let owner_id: String = proj_row.get("owner_id");
    if owner_id != user.id {
        return Err(AppError::Forbidden(
            "프로젝트 원 소유자만 삭제할 수 있습니다.".to_string(),
        ));
    }

    // 삭제 전 프로젝트 소속 모든 첨부파일 조회 (물리 파일 정리 및 스토리지 용량 차감용)
    let attachment_rows = sqlx::query(
        "SELECT a.storage_path, a.file_size
         FROM `desk_task_attachments` a
         INNER JOIN `desk_tasks` t ON t.id = a.task_id
         WHERE t.project_id = ?",
    )
    .bind(&project_id)
    .fetch_all(&state.db)
    .await?;

    let mut storage_paths: Vec<String> = Vec::with_capacity(attachment_rows.len());
    let mut total_bytes: i64 = 0;
    for r in &attachment_rows {
        let path: String = r.get("storage_path");
        let size: u64 = r.get("file_size");
        storage_paths.push(path);
        total_bytes = total_bytes.saturating_add(i64::try_from(size).unwrap_or(0));
    }
    let total_files = i64::try_from(storage_paths.len()).unwrap_or(0);

    // desk_tasks.lane_id -> desk_lanes(id) ON DELETE RESTRICT 제약 충돌 방지를 위해 업무 선삭제
    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM `desk_tasks` WHERE `project_id` = ?")
        .bind(&project_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM `desk_projects` WHERE `id` = ?")
        .bind(&project_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    if !storage_paths.is_empty() {
        let storage = state.storage_service().await;
        for path in storage_paths {
            let _ = storage.delete_object(&path).await;
        }
    }
    if total_bytes > 0 || total_files > 0 {
        let _ = crate::services::entitlement::adjust_service_storage_usage(
            &state,
            &tenant_id,
            "desk",
            -total_bytes,
            -total_files,
        )
        .await;
    }

    publish_desk_event(&project_id, "project.deleted", &user.id);
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/members",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 멤버 목록", body = Vec<DeskProjectMemberDto>))
)]
pub async fn list_members(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskProjectMemberDto>>, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    let rows = sqlx::query(
        "SELECT pm.*, u.name AS user_name, u.email AS user_email
         FROM `desk_project_members` pm
         INNER JOIN `user` u ON u.id = pm.user_id
         WHERE pm.project_id = ?
         ORDER BY pm.created_at ASC",
    )
    .bind(&project_id)
    .fetch_all(&state.db)
    .await?;

    let members = rows
        .into_iter()
        .map(|r| DeskProjectMemberDto {
            id: r.get("id"),
            project_id: r.get("project_id"),
            user_id: r.get("user_id"),
            user_name: r.try_get("user_name").ok(),
            user_email: r.try_get("user_email").ok(),
            role: r.get("role"),
            created_at: row_dt_iso(&r, "created_at"),
        })
        .collect();
    Ok(Json(members))
}

#[utoipa::path(
    post,
    path = "/api/desk/projects/{id}/members",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = UpsertDeskMemberDto,
    responses((status = 200, description = "프로젝트 멤버 추가/권한 변경"))
)]
pub async fn upsert_member(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<UpsertDeskMemberDto>,
) -> Result<StatusCode, AppError> {
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_owner_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    if !matches!(body.role.as_str(), "owner" | "member" | "viewer") {
        return Err(AppError::BadRequest("유효하지 않은 역할입니다.".to_string()));
    }

    let owner_id: String =
        sqlx::query_scalar("SELECT `owner_id` FROM `desk_projects` WHERE `id` = ?")
            .bind(&project_id)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::NotFound("프로젝트를 찾을 수 없습니다.".to_string()))?;

    if body.user_id == owner_id && body.role != "owner" {
        return Err(AppError::BadRequest(
            "프로젝트 원 소유자의 권한은 변경할 수 없습니다.".to_string(),
        ));
    }
    if body.user_id == user.id && body.role != "owner" {
        return Err(AppError::BadRequest(
            "본인의 소유자 권한은 직접 변경할 수 없습니다.".to_string(),
        ));
    }

    let target_exists: Option<String> =
        sqlx::query_scalar("SELECT `id` FROM `user` WHERE `id` = ? AND `tenant_id` = ?")
            .bind(&body.user_id)
            .bind(&user.tenant_id)
            .fetch_optional(&state.db)
            .await?;
    if target_exists.is_none() {
        return Err(AppError::NotFound("대상 사용자를 찾을 수 없습니다.".to_string()));
    }

    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `desk_project_members` (`id`, `project_id`, `user_id`, `role`)
         VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE `role` = VALUES(`role`)",
    )
    .bind(id)
    .bind(&project_id)
    .bind(&body.user_id)
    .bind(&body.role)
    .execute(&state.db)
    .await?;
    publish_desk_event(&project_id, "member.updated", &user.id);
    Ok(StatusCode::OK)
}

#[utoipa::path(
    delete,
    path = "/api/desk/projects/{id}/members/{user_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "프로젝트 멤버 제거"))
)]
pub async fn delete_member(
    user: AuthUser,
    Path((project_id, target_user_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_owner_role(&role)?;

    let owner_id: String =
        sqlx::query_scalar("SELECT `owner_id` FROM `desk_projects` WHERE `id` = ?")
            .bind(&project_id)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::NotFound("프로젝트를 찾을 수 없습니다.".to_string()))?;

    if target_user_id == owner_id {
        return Err(AppError::BadRequest(
            "프로젝트 원 소유자는 제거할 수 없습니다.".to_string(),
        ));
    }
    if target_user_id == user.id {
        return Err(AppError::BadRequest(
            "본인은 프로젝트에서 제거할 수 없습니다.".to_string(),
        ));
    }

    sqlx::query("DELETE FROM `desk_project_members` WHERE `project_id` = ? AND `user_id` = ?")
        .bind(&project_id)
        .bind(&target_user_id)
        .execute(&state.db)
        .await?;

    sqlx::query(
        "DELETE dta FROM `desk_task_assignees` dta
         INNER JOIN `desk_tasks` t ON t.id = dta.task_id
         WHERE t.project_id = ? AND dta.user_id = ?",
    )
    .bind(&project_id)
    .bind(&target_user_id)
    .execute(&state.db)
    .await?;

    publish_desk_event(&project_id, "member.deleted", &user.id);
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/lanes",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 레인 목록", body = Vec<DeskLaneDto>))
)]
pub async fn list_lanes(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskLaneDto>>, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    let rows = sqlx::query(
        "SELECT * FROM `desk_lanes` WHERE `project_id` = ? ORDER BY `sort_order` ASC, `created_at` ASC, `id` ASC",
    )
    .bind(&project_id)
    .fetch_all(&state.db)
    .await?;

    let lanes = rows
        .into_iter()
        .map(|r| DeskLaneDto {
            id: r.get("id"),
            project_id: r.get("project_id"),
            name: r.get("name"),
            status: r.get("status"),
            sort_order: r.get("sort_order"),
        })
        .collect();
    Ok(Json(lanes))
}

#[utoipa::path(
    post,
    path = "/api/desk/projects/{id}/lanes",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = CreateDeskLaneDto,
    responses((status = 201, description = "레인 생성", body = DeskLaneDto))
)]
pub async fn create_lane(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<CreateDeskLaneDto>,
) -> Result<(StatusCode, Json<DeskLaneDto>), AppError> {
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    if !is_valid_desk_status(body.status.as_str()) {
        return Err(AppError::BadRequest("유효하지 않은 상태값입니다.".to_string()));
    }
    let lane_id = uuid::Uuid::new_v4().to_string();
    let mut tx = state.db.begin().await?;
    let sort_order = match body.sort_order {
        Some(v) => v,
        None => next_project_sort_order(&mut tx, DeskMetaTable::Lanes, &project_id).await?,
    };
    sqlx::query(
        "INSERT INTO `desk_lanes` (`id`, `project_id`, `name`, `status`, `sort_order`) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&lane_id)
    .bind(&project_id)
    .bind(body.name.trim())
    .bind(&body.status)
    .bind(sort_order)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok((
        StatusCode::CREATED,
        Json(DeskLaneDto {
            id: lane_id,
            project_id,
            name: body.name.trim().to_string(),
            status: body.status,
            sort_order,
        }),
    ))
}

fn push_task_filters<'a>(
    qb: &mut sqlx::QueryBuilder<'a, sqlx::MySql>,
    project_id: &'a str,
    query: &'a TaskListQuery,
    trimmed_q: &'a Option<String>,
) {
    let archived = query.archived.unwrap_or(false);
    qb.push(" WHERE t.project_id = ");
    qb.push_bind(project_id);
    if archived {
        qb.push(" AND t.archived_at IS NOT NULL");
    } else {
        qb.push(" AND t.archived_at IS NULL");
    }
    if let Some(ref lane_id) = query.lane_id {
        if !lane_id.trim().is_empty() {
            qb.push(" AND t.lane_id = ");
            qb.push_bind(lane_id.trim());
        }
    }
    if let Some(ref cycle_id) = query.cycle_id {
        if !cycle_id.trim().is_empty() {
            qb.push(" AND t.cycle_id = ");
            qb.push_bind(cycle_id.trim());
        }
    }
    if let Some(ref module_id) = query.module_id {
        if !module_id.trim().is_empty() {
            qb.push(" AND t.module_id = ");
            qb.push_bind(module_id.trim());
        }
    }
    if let Some(ref status) = query.status {
        if !status.trim().is_empty() {
            qb.push(" AND t.status = ");
            qb.push_bind(status.trim());
        }
    }
    if let Some(ref pattern) = trimmed_q {
        qb.push(" AND (t.title LIKE ");
        qb.push_bind(pattern.as_str());
        qb.push(" OR COALESCE(t.notes, '') LIKE ");
        qb.push_bind(pattern.as_str());
        qb.push(" OR EXISTS (SELECT 1 FROM `desk_projects` pk WHERE pk.id = t.project_id AND CONCAT(pk.project_key, '-', t.task_number) LIKE ");
        qb.push_bind(pattern.as_str());
        qb.push(") OR CAST(t.task_number AS CHAR) LIKE ");
        qb.push_bind(pattern.as_str());
        qb.push(")");
    }
    if let Some(ref assignee_id) = query.assignee_id {
        if !assignee_id.trim().is_empty() {
            qb.push(" AND EXISTS (SELECT 1 FROM `desk_task_assignees` a WHERE a.task_id = t.id AND a.user_id = ");
            qb.push_bind(assignee_id.trim());
            qb.push(")");
        }
    }
}

pub async fn query_project_tasks_paged(
    user: AuthUser,
    project_id: String,
    query: TaskListQuery,
    state: AppState,
) -> Result<DeskTaskListPagedResponse, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    let limit = query.limit.unwrap_or(50).clamp(1, 200);
    let offset = query.offset.unwrap_or(0).max(0);
    let compact = query.compact.unwrap_or(false);
    let trimmed_q = query
        .query
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let mut count_qb = sqlx::QueryBuilder::new("SELECT COUNT(*) FROM `desk_tasks` t");
    push_task_filters(&mut count_qb, &project_id, &query, &trimmed_q);
    let total: i64 = count_qb.build_query_scalar().fetch_one(&state.db).await?;

    let mut rows_qb = sqlx::QueryBuilder::new(
        "SELECT t.*, p.project_key FROM `desk_tasks` t INNER JOIN `desk_projects` p ON p.id = t.project_id",
    );
    push_task_filters(&mut rows_qb, &project_id, &query, &trimmed_q);
    rows_qb.push(" ORDER BY t.sort_order ASC, t.created_at DESC LIMIT ");
    rows_qb.push_bind(limit);
    rows_qb.push(" OFFSET ");
    rows_qb.push_bind(offset);

    let rows = rows_qb.build().fetch_all(&state.db).await?;
    let full_tasks = hydrate_tasks(&state, rows).await?;
    let count = full_tasks.len() as i64;
    let items: Vec<serde_json::Value> = if compact {
        full_tasks
            .into_iter()
            .map(|t| {
                serde_json::to_value(DeskCompactTaskDto {
                    id: t.id,
                    project_key: t.project_key,
                    task_number: t.task_number,
                    title: t.title,
                    status: t.status,
                    lane_id: t.lane_id,
                    priority: t.priority,
                    cycle_id: t.cycle_id,
                    module_id: t.module_id,
                    assignee_ids: t.assignee_ids,
                    due_date: t.due_date,
                    has_open_blockers: t.has_open_blockers,
                    open_blocker_count: t.open_blocker_count,
                    attachment_count: t.attachment_count,
                })
                .unwrap_or_default()
            })
            .collect()
    } else {
        full_tasks
            .into_iter()
            .map(|t| serde_json::to_value(t).unwrap_or_default())
            .collect()
    };

    Ok(DeskTaskListPagedResponse {
        items,
        total,
        limit,
        offset,
        has_more: offset + count < total,
    })
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/tasks/paged",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 업무 목록 페이지네이션/검색 조회", body = DeskTaskListPagedResponse))
)]
pub async fn list_tasks_paged(
    user: AuthUser,
    Path(project_id): Path<String>,
    Query(query): Query<TaskListQuery>,
    State(state): State<AppState>,
) -> Result<Json<DeskTaskListPagedResponse>, AppError> {
    Ok(Json(query_project_tasks_paged(user, project_id, query, state).await?))
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/tasks",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 업무 목록 조회", body = Vec<DeskTaskDto>))
)]
pub async fn list_tasks(
    user: AuthUser,
    Path(project_id): Path<String>,
    Query(query): Query<TaskListQuery>,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskTaskDto>>, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    let trimmed_q = query
        .query
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));
    let mut rows_qb = sqlx::QueryBuilder::new(
        "SELECT t.*, p.project_key FROM `desk_tasks` t INNER JOIN `desk_projects` p ON p.id = t.project_id",
    );
    push_task_filters(&mut rows_qb, &project_id, &query, &trimmed_q);
    rows_qb.push(" ORDER BY t.sort_order ASC, t.created_at DESC");
    if let Some(lim) = query.limit {
        rows_qb.push(" LIMIT ");
        rows_qb.push_bind(lim.clamp(1, 200));
        if let Some(off) = query.offset {
            rows_qb.push(" OFFSET ");
            rows_qb.push_bind(off.max(0));
        }
    }
    let rows = rows_qb.build().fetch_all(&state.db).await?;
    Ok(Json(hydrate_tasks(&state, rows).await?))
}

#[utoipa::path(
    get,
    path = "/api/desk/tasks/{task_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "업무 단건 조회", body = DeskTaskDto))
)]
pub async fn get_task(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<DeskTaskDto>, AppError> {
    let row = sqlx::query(
        "SELECT t.*, p.project_key FROM `desk_tasks` t INNER JOIN `desk_projects` p ON p.id = t.project_id WHERE t.id = ? LIMIT 1",
    )
    .bind(&task_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let project_id: String = row.get("project_id");
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    let mut list = hydrate_tasks(&state, vec![row]).await?;
    let dto = list
        .pop()
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    Ok(Json(dto))
}

#[utoipa::path(
    post,
    path = "/api/desk/projects/{id}/tasks",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = CreateDeskTaskDto,
    responses((status = 201, description = "업무 생성", body = DeskTaskDto))
)]
pub async fn create_task(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<CreateDeskTaskDto>,
) -> Result<(StatusCode, Json<DeskTaskDto>), AppError> {
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    let title = body.title.trim();
    if title.is_empty() {
        return Err(AppError::BadRequest("업무 제목을 입력해 주세요.".to_string()));
    }

    // 레인 결정 (미지정 시 첫 번째 레인)
    let lane_row = if let Some(lid) = body.lane_id {
        sqlx::query("SELECT `id`, `status` FROM `desk_lanes` WHERE `id` = ? AND `project_id` = ?")
            .bind(lid)
            .bind(&project_id)
            .fetch_optional(&state.db)
            .await?
    } else {
        sqlx::query("SELECT `id`, `status` FROM `desk_lanes` WHERE `project_id` = ? ORDER BY `sort_order` ASC LIMIT 1")
            .bind(&project_id)
            .fetch_optional(&state.db)
            .await?
    }
    .ok_or_else(|| AppError::BadRequest("유효한 레인을 찾을 수 없습니다.".to_string()))?;

    let lane_id: String = lane_row.get("id");
    let status: String = lane_row.get("status");
    let priority = body
        .priority
        .as_deref()
        .filter(|p| matches!(*p, "none" | "low" | "medium" | "high" | "urgent"))
        .unwrap_or("none")
        .to_string();
    if let Some(ref assignees) = body.assignee_ids {
        validate_project_assignees(&state, &project_id, assignees).await?;
    }

    let decoded_attachments = decode_task_attachments(&body.attachments)?;
    if !decoded_attachments.is_empty() {
        let total_add_bytes: i64 = decoded_attachments
            .iter()
            .fold(0i64, |acc, (_, _, bytes)| {
                acc.saturating_add(i64::try_from(bytes.len()).unwrap_or(i64::MAX))
            });
        crate::services::entitlement::check_storage_quota(&state, &user.tenant_id, total_add_bytes)
            .await?;
    }

    let kind = resolve_or_create_task_kind(
        &state,
        &project_id,
        body.kind.as_deref(),
        body.kind_name.as_deref(),
    )
    .await?;
    let resolved_module_id = resolve_or_create_module(
        &state,
        &project_id,
        body.module_id,
        body.module_name.as_deref(),
    )
    .await?;
    let resolved_label_ids = resolve_or_create_labels(
        &state,
        &project_id,
        body.label_ids,
        body.label_names,
    )
    .await?;

    let mut tx = state.db.begin().await?;
    let next_num: i32 = sqlx::query_scalar(
        "SELECT `next_number` FROM `desk_projects` WHERE `id` = ? FOR UPDATE",
    )
    .bind(&project_id)
    .fetch_one(&mut *tx)
    .await?;

    sqlx::query("UPDATE `desk_projects` SET `next_number` = `next_number` + 1 WHERE `id` = ?")
        .bind(&project_id)
        .execute(&mut *tx)
        .await?;

    let task_id = uuid::Uuid::new_v4().to_string();
    let completed_at = if status == "done" {
        Some(Utc::now().naive_utc())
    } else {
        None
    };

    sqlx::query(
        "INSERT INTO `desk_tasks` (`id`, `tenant_id`, `project_id`, `lane_id`, `task_number`, `title`, `notes`, `status`, `priority`, `kind`, `due_date`, `module_id`, `cycle_id`, `source_mail_id`, `created_by`, `completed_at`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&task_id)
    .bind(&user.tenant_id)
    .bind(&project_id)
    .bind(&lane_id)
    .bind(next_num)
    .bind(title)
    .bind(body.notes.unwrap_or_default())
    .bind(&status)
    .bind(&priority)
    .bind(&kind)
    .bind(body.due_date)
    .bind(resolved_module_id)
    .bind(body.cycle_id)
    .bind(body.source_mail_id)
    .bind(&user.id)
    .bind(completed_at)
    .execute(&mut *tx)
    .await?;

    if let Some(assignees) = body.assignee_ids {
        for uid in assignees {
            sqlx::query("INSERT IGNORE INTO `desk_task_assignees` (`task_id`, `user_id`) VALUES (?, ?)")
                .bind(&task_id)
                .bind(uid)
                .execute(&mut *tx)
                .await?;
        }
    }

    for lid in resolved_label_ids {
        sqlx::query("INSERT IGNORE INTO `desk_task_labels` (`task_id`, `label_id`) VALUES (?, ?)")
            .bind(&task_id)
            .bind(lid)
            .execute(&mut *tx)
            .await?;
    }

    tx.commit().await?;

    let _ = record_task_change(&state, &task_id, &user.id, "status_code", "", &status).await;

    let mut auto_edges: Vec<(String, String, &'static str)> = Vec::new();
    if let Some(ref ids) = body.blocked_by_task_ids {
        for blocker_id in ids {
            let b = blocker_id.trim();
            if !b.is_empty() {
                auto_edges.push((b.to_string(), task_id.clone(), "blocks"));
            }
        }
    }
    if let Some(ref ids) = body.blocks_task_ids {
        for target_id in ids {
            let t = target_id.trim();
            if !t.is_empty() {
                auto_edges.push((task_id.clone(), t.to_string(), "blocks"));
            }
        }
    }
    if let Some(ref ids) = body.relates_to_task_ids {
        for rel_id in ids {
            let r = rel_id.trim();
            if !r.is_empty() {
                auto_edges.push((task_id.clone(), r.to_string(), "relates_to"));
            }
        }
    }
    for (src, tgt, rel_type) in auto_edges {
        if let Err(err) = insert_task_relation_checked(&state, &user, &src, &tgt, rel_type, true).await {
            let _ = sqlx::query("DELETE FROM `desk_tasks` WHERE `id` = ?")
                .bind(&task_id)
                .execute(&state.db)
                .await;
            return Err(err);
        }
    }

    for (file_name, content_type, bytes) in decoded_attachments {
        save_task_attachment_bytes(
            &state,
            &user.tenant_id,
            &user.id,
            &task_id,
            &file_name,
            &content_type,
            &bytes,
        )
        .await?;
    }

    let _ = record_task_change(&state, &task_id, &user.id, "생성", "", title).await;
    publish_desk_event(&project_id, "task.created", &user.id);

    let row = sqlx::query(
        "SELECT t.*, p.project_key FROM `desk_tasks` t INNER JOIN `desk_projects` p ON p.id = t.project_id WHERE t.id = ?",
    )
    .bind(&task_id)
    .fetch_one(&state.db)
    .await?;

    let mut list = hydrate_tasks(&state, vec![row]).await?;
    Ok((StatusCode::CREATED, Json(list.remove(0))))
}

#[utoipa::path(
    patch,
    path = "/api/desk/tasks/{task_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = UpdateDeskTaskDto,
    responses((status = 200, description = "업무 수정 및 레인 이동", body = DeskTaskDto))
)]
pub async fn update_task(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<UpdateDeskTaskDto>,
) -> Result<Json<DeskTaskDto>, AppError> {
    let existing = sqlx::query("SELECT * FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;

    let project_id: String = existing.get("project_id");
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;

    if let Some(ref assignees) = body.assignee_ids {
        let existing_assignees: std::collections::HashSet<String> = sqlx::query_scalar::<_, String>(
            "SELECT `user_id` FROM `desk_task_assignees` WHERE `task_id` = ?",
        )
        .bind(&task_id)
        .fetch_all(&state.db)
        .await?
        .into_iter()
        .collect();
        let added_assignees: Vec<String> = assignees
            .iter()
            .filter(|uid| !existing_assignees.contains(*uid))
            .cloned()
            .collect();
        validate_project_assignees(&state, &project_id, &added_assignees).await?;
    }

    if let Some(title) = body.title {
        let old_title: String = existing.get("title");
        let trimmed = title.trim().to_string();
        if !trimmed.is_empty() && trimmed != old_title {
            sqlx::query("UPDATE `desk_tasks` SET `title` = ? WHERE `id` = ?")
                .bind(&trimmed)
                .bind(&task_id)
                .execute(&state.db)
                .await?;
            let _ = record_task_change(&state, &task_id, &user.id, "제목", &old_title, &trimmed).await;
        }
    }
    if let Some(notes) = body.notes {
        let old_notes: String = existing.get::<Option<String>, _>("notes").unwrap_or_default();
        if notes != old_notes {
            sqlx::query("UPDATE `desk_tasks` SET `notes` = ? WHERE `id` = ?")
                .bind(&notes)
                .bind(&task_id)
                .execute(&state.db)
                .await?;
            let _ = record_task_change(&state, &task_id, &user.id, "노트", "(이전 내용)", "(수정됨)").await;
        }
    }
    if let Some(new_lane_id) = body.lane_id {
        let old_lane_id: String = existing.get("lane_id");
        if new_lane_id != old_lane_id {
            let lane_row = sqlx::query(
                "SELECT `name`, `status` FROM `desk_lanes` WHERE `id` = ? AND `project_id` = ?",
            )
            .bind(&new_lane_id)
            .bind(&project_id)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::BadRequest("유효한 레인이 아닙니다.".to_string()))?;
            let new_status: String = lane_row.get("status");
            let new_lane_name: String = lane_row.get("name");
            if body.enforce_blockers.unwrap_or(false)
                && !body.ignore_blockers.unwrap_or(false)
                && matches!(new_status.as_str(), "doing" | "review" | "done")
            {
                let open_blockers = list_open_blocker_labels(&state, &task_id).await?;
                if !open_blockers.is_empty() {
                    return Err(AppError::BadRequest(format!(
                        "선행 미완료 업무로 인해 '{new_lane_name}'({new_status}) 상태로 이동할 수 없습니다: {}. 강제 이동이 필요하면 ignoreBlockers: true를 지정하세요.",
                        open_blockers.join(", ")
                    )));
                }
            }
            let old_lane_name: String = sqlx::query_scalar(
                "SELECT `name` FROM `desk_lanes` WHERE `id` = ?",
            )
            .bind(&old_lane_id)
            .fetch_optional(&state.db)
            .await?
            .unwrap_or_default();

            let old_status: String = existing.get("status");
            let completed_at = if new_status == "done" {
                Some(Utc::now().naive_utc())
            } else {
                None
            };
            sqlx::query(
                "UPDATE `desk_tasks` SET `lane_id` = ?, `status` = ?, `completed_at` = ? WHERE `id` = ?",
            )
            .bind(&new_lane_id)
            .bind(&new_status)
            .bind(completed_at)
            .bind(&task_id)
            .execute(&state.db)
            .await?;
            let _ = record_task_change(&state, &task_id, &user.id, "상태", &old_lane_name, &new_lane_name).await;
            if old_status != new_status {
                let _ = record_task_change(&state, &task_id, &user.id, "status_code", &old_status, &new_status).await;
            }
        }
    }
    if let Some(priority) = body.priority {
        if matches!(priority.as_str(), "none" | "low" | "medium" | "high" | "urgent") {
            let old_p: String = existing.get("priority");
            if priority != old_p {
                sqlx::query("UPDATE `desk_tasks` SET `priority` = ? WHERE `id` = ?")
                    .bind(&priority)
                    .bind(&task_id)
                    .execute(&state.db)
                    .await?;
                let _ = record_task_change(&state, &task_id, &user.id, "우선순위", &old_p, &priority).await;
            }
        }
    }
    let has_kind_name = body
        .kind_name
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);
    if has_kind_name {
        let old_k: String = existing.get("kind");
        let resolved_k = resolve_or_create_task_kind(
            &state,
            &project_id,
            body.kind.as_deref(),
            body.kind_name.as_deref(),
        )
        .await?;
        if resolved_k != old_k {
            sqlx::query("UPDATE `desk_tasks` SET `kind` = ? WHERE `id` = ?")
                .bind(&resolved_k)
                .bind(&task_id)
                .execute(&state.db)
                .await?;
            let _ = record_task_change(&state, &task_id, &user.id, "유형", &old_k, &resolved_k).await;
        }
    } else if let Some(kind) = body.kind {
        let kind = kind.trim().to_string();
        if !kind.is_empty() && kind.chars().count() <= 64 {
            let old_k: String = existing.get("kind");
            if kind != old_k {
                sqlx::query("UPDATE `desk_tasks` SET `kind` = ? WHERE `id` = ?")
                    .bind(&kind)
                    .bind(&task_id)
                    .execute(&state.db)
                    .await?;
                let _ = record_task_change(&state, &task_id, &user.id, "유형", &old_k, &kind).await;
            }
        }
    }
    if body.clear_due_date.unwrap_or(false) {
        sqlx::query("UPDATE `desk_tasks` SET `due_date` = NULL WHERE `id` = ?")
            .bind(&task_id)
            .execute(&state.db)
            .await?;
    } else if let Some(due_date) = body.due_date {
        sqlx::query("UPDATE `desk_tasks` SET `due_date` = ? WHERE `id` = ?")
            .bind(due_date)
            .bind(&task_id)
            .execute(&state.db)
            .await?;
    }
    if let Some(sort_order) = body.sort_order {
        sqlx::query("UPDATE `desk_tasks` SET `sort_order` = ? WHERE `id` = ?")
            .bind(sort_order)
            .bind(&task_id)
            .execute(&state.db)
            .await?;
    }
    if body.clear_module_id.unwrap_or(false) {
        sqlx::query("UPDATE `desk_tasks` SET `module_id` = NULL WHERE `id` = ?")
            .bind(&task_id)
            .execute(&state.db)
            .await?;
    } else if body.module_id.is_some() || body.module_name.is_some() {
        if let Some(resolved_mid) = resolve_or_create_module(
            &state,
            &project_id,
            body.module_id,
            body.module_name.as_deref(),
        )
        .await?
        {
            sqlx::query("UPDATE `desk_tasks` SET `module_id` = ? WHERE `id` = ?")
                .bind(resolved_mid)
                .bind(&task_id)
                .execute(&state.db)
                .await?;
        }
    }
    if body.clear_cycle_id.unwrap_or(false) {
        sqlx::query("UPDATE `desk_tasks` SET `cycle_id` = NULL WHERE `id` = ?")
            .bind(&task_id)
            .execute(&state.db)
            .await?;
    } else if let Some(cycle_id) = body.cycle_id {
        sqlx::query("UPDATE `desk_tasks` SET `cycle_id` = ? WHERE `id` = ?")
            .bind(cycle_id)
            .bind(&task_id)
            .execute(&state.db)
            .await?;
    }
    if body.label_ids.is_some() || body.label_names.is_some() {
        let base_label_ids = if body.label_ids.is_some() {
            body.label_ids
        } else {
            let existing_labels: Vec<String> = sqlx::query_scalar::<_, String>(
                "SELECT `label_id` FROM `desk_task_labels` WHERE `task_id` = ?",
            )
            .bind(&task_id)
            .fetch_all(&state.db)
            .await?;
            Some(existing_labels)
        };
        let resolved_labels = resolve_or_create_labels(
            &state,
            &project_id,
            base_label_ids,
            body.label_names,
        )
        .await?;
        sqlx::query("DELETE FROM `desk_task_labels` WHERE `task_id` = ?")
            .bind(&task_id)
            .execute(&state.db)
            .await?;
        for lid in resolved_labels {
            sqlx::query("INSERT IGNORE INTO `desk_task_labels` (`task_id`, `label_id`) VALUES (?, ?)")
                .bind(&task_id)
                .bind(lid)
                .execute(&state.db)
                .await?;
        }
    }
    if let Some(assignees) = body.assignee_ids {
        sqlx::query("DELETE FROM `desk_task_assignees` WHERE `task_id` = ?")
            .bind(&task_id)
            .execute(&state.db)
            .await?;
        for uid in assignees {
            sqlx::query("INSERT IGNORE INTO `desk_task_assignees` (`task_id`, `user_id`) VALUES (?, ?)")
                .bind(&task_id)
                .bind(uid)
                .execute(&state.db)
                .await?;
        }
    }
    let mut auto_edges: Vec<(String, String, &'static str)> = Vec::new();
    if let Some(ref ids) = body.blocked_by_task_ids {
        for blocker_id in ids {
            let b = blocker_id.trim();
            if !b.is_empty() {
                auto_edges.push((b.to_string(), task_id.clone(), "blocks"));
            }
        }
    }
    if let Some(ref ids) = body.blocks_task_ids {
        for target_id in ids {
            let t = target_id.trim();
            if !t.is_empty() {
                auto_edges.push((task_id.clone(), t.to_string(), "blocks"));
            }
        }
    }
    if let Some(ref ids) = body.relates_to_task_ids {
        for rel_id in ids {
            let r = rel_id.trim();
            if !r.is_empty() {
                auto_edges.push((task_id.clone(), r.to_string(), "relates_to"));
            }
        }
    }
    for (src, tgt, rel_type) in auto_edges {
        insert_task_relation_checked(&state, &user, &src, &tgt, rel_type, true).await?;
    }
    publish_desk_event(&project_id, "task.updated", &user.id);

    let row = sqlx::query(
        "SELECT t.*, p.project_key FROM `desk_tasks` t INNER JOIN `desk_projects` p ON p.id = t.project_id WHERE t.id = ?",
    )
    .bind(&task_id)
    .fetch_one(&state.db)
    .await?;
    let mut list = hydrate_tasks(&state, vec![row]).await?;
    Ok(Json(list.remove(0)))
}

#[utoipa::path(
    post,
    path = "/api/desk/tasks/{task_id}/archive",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "업무 보관"))
)]
pub async fn archive_task(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    sqlx::query("UPDATE `desk_tasks` SET `archived_at` = NOW() WHERE `id` = ?")
        .bind(&task_id)
        .execute(&state.db)
        .await?;
    let _ = record_task_change(&state, &task_id, &user.id, "보관", "활성", "보관됨").await;
    Ok(StatusCode::OK)
}

#[utoipa::path(
    post,
    path = "/api/desk/tasks/{task_id}/restore",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "보관된 업무 복원"))
)]
pub async fn restore_task(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    sqlx::query("UPDATE `desk_tasks` SET `archived_at` = NULL WHERE `id` = ?")
        .bind(&task_id)
        .execute(&state.db)
        .await?;
    let _ = record_task_change(&state, &task_id, &user.id, "복원", "보관됨", "활성").await;
    Ok(StatusCode::OK)
}

#[utoipa::path(
    delete,
    path = "/api/desk/tasks/{task_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses(
        (status = 204, description = "보관된 업무 영구 삭제"),
        (status = 400, description = "보관되지 않은 업무 삭제 불가")
    )
)]
pub async fn delete_task(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let row = sqlx::query(
        "SELECT `project_id`, `tenant_id`, (`archived_at` IS NOT NULL) AS `is_archived` FROM `desk_tasks` WHERE `id` = ?",
    )
    .bind(&task_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;

    let project_id: String = row.get("project_id");
    let tenant_id: String = row.get("tenant_id");
    let is_archived: i64 = row.get("is_archived");

    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;

    if is_archived == 0 {
        return Err(AppError::BadRequest(
            "보관된 업무만 영구 삭제할 수 있습니다.".to_string(),
        ));
    }

    let attachment_rows = sqlx::query(
        "SELECT `storage_path`, `file_size` FROM `desk_task_attachments` WHERE `task_id` = ?",
    )
    .bind(&task_id)
    .fetch_all(&state.db)
    .await?;

    let mut storage_paths: Vec<String> = Vec::with_capacity(attachment_rows.len());
    let mut total_bytes: i64 = 0;
    for r in &attachment_rows {
        let path: String = r.get("storage_path");
        let size: u64 = r.get("file_size");
        storage_paths.push(path);
        total_bytes = total_bytes.saturating_add(i64::try_from(size).unwrap_or(0));
    }
    let total_files = i64::try_from(storage_paths.len()).unwrap_or(0);

    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM `desk_pins` WHERE `kind` = 'task' AND `item_id` = ?")
        .bind(&task_id)
        .execute(&mut *tx)
        .await?;
    sqlx::query("DELETE FROM `desk_tasks` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&task_id)
        .bind(&tenant_id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;

    if !storage_paths.is_empty() {
        let storage = state.storage_service().await;
        for path in storage_paths {
            let _ = storage.delete_object(&path).await;
        }
    }
    if total_bytes > 0 || total_files > 0 {
        let _ = crate::services::entitlement::adjust_service_storage_usage(
            &state,
            &tenant_id,
            "desk",
            -total_bytes,
            -total_files,
        )
        .await;
    }

    publish_desk_event(&project_id, "task.deleted", &user.id);
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    get,
    path = "/api/desk/tasks/{task_id}/comments",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "업무 댓글 목록", body = Vec<DeskTaskCommentDto>))
)]
pub async fn list_comments(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskTaskCommentDto>>, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let _ = resolve_project_role(&state, &project_id, &user).await?;

    let rows = sqlx::query(
        "SELECT c.*, u.name AS user_name FROM `desk_task_comments` c
         INNER JOIN `user` u ON u.id = c.user_id
         WHERE c.task_id = ? ORDER BY c.created_at ASC",
    )
    .bind(&task_id)
    .fetch_all(&state.db)
    .await?;

    let comments = rows
        .into_iter()
        .map(|r| DeskTaskCommentDto {
            id: r.get("id"),
            task_id: r.get("task_id"),
            user_id: r.get("user_id"),
            user_name: r.try_get("user_name").ok(),
            content: r.get("content"),
            mentions: r
                .try_get::<Option<String>, _>("mentions")
                .ok()
                .flatten()
                .and_then(|s| serde_json::from_str(&s).ok())
                .unwrap_or_default(),
            created_at: row_dt_iso(&r, "created_at"),
            updated_at: row_dt_iso(&r, "updated_at"),
        })
        .collect();
    Ok(Json(comments))
}

#[utoipa::path(
    post,
    path = "/api/desk/tasks/{task_id}/comments",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = CreateDeskCommentDto,
    responses((status = 201, description = "업무 댓글 등록", body = DeskTaskCommentDto))
)]
pub async fn create_comment(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<CreateDeskCommentDto>,
) -> Result<(StatusCode, Json<DeskTaskCommentDto>), AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    require_project_not_archived(&state, &project_id).await?;

    let content = body.content.trim().to_string();
    if content.is_empty() {
        return Err(AppError::BadRequest("댓글 내용을 입력해 주세요.".to_string()));
    }
    let mentions = body.mentions.unwrap_or_default();
    let comment_id = uuid::Uuid::new_v4().to_string();

    let mentions_json = serde_json::to_string(&mentions).unwrap_or_else(|_| "[]".to_string());
    sqlx::query(
        "INSERT INTO `desk_task_comments` (`id`, `task_id`, `user_id`, `content`, `mentions`) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&comment_id)
    .bind(&task_id)
    .bind(&user.id)
    .bind(&content)
    .bind(mentions_json)
    .execute(&state.db)
    .await?;

    let now = Utc::now().to_rfc3339();
    Ok((
        StatusCode::CREATED,
        Json(DeskTaskCommentDto {
            id: comment_id,
            task_id,
            user_id: user.id,
            user_name: Some(user.name),
            content,
            mentions,
            created_at: now.clone(),
            updated_at: now,
        }),
    ))
}

#[utoipa::path(
    put,
    path = "/api/desk/tasks/{task_id}/comments/{comment_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = UpdateDeskCommentDto,
    responses((status = 200, description = "업무 댓글 수정", body = DeskTaskCommentDto))
)]
pub async fn update_comment(
    user: AuthUser,
    Path((task_id, comment_id)): Path<(String, String)>,
    State(state): State<AppState>,
    Json(body): Json<UpdateDeskCommentDto>,
) -> Result<Json<DeskTaskCommentDto>, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_project_not_archived(&state, &project_id).await?;

    let existing = sqlx::query(
        "SELECT c.`user_id`, c.`mentions`, c.`created_at`, u.`name` AS `user_name`
         FROM `desk_task_comments` c
         LEFT JOIN `user` u ON u.`id` = c.`user_id`
         WHERE c.`id` = ? AND c.`task_id` = ?",
    )
    .bind(&comment_id)
    .bind(&task_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("댓글을 찾을 수 없습니다.".to_string()))?;

    let author_id: String = existing.get("user_id");
    let is_admin = matches!(user.role.as_str(), "SYSTEM_ADMIN" | "TENANT_ADMIN" | "PLATFORM_ADMIN");
    if author_id != user.id && role != "owner" && !is_admin {
        return Err(AppError::Forbidden("본인이 작성한 댓글만 수정할 수 있습니다.".to_string()));
    }

    let content = body.content.trim().to_string();
    if content.is_empty() {
        return Err(AppError::BadRequest("댓글 내용을 입력해 주세요.".to_string()));
    }

    let mentions = match body.mentions {
        Some(m) => m,
        None => existing
            .try_get::<Option<String>, _>("mentions")
            .ok()
            .flatten()
            .and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
            .unwrap_or_default(),
    };
    let mentions_json = serde_json::to_string(&mentions).unwrap_or_else(|_| "[]".to_string());

    sqlx::query(
        "UPDATE `desk_task_comments` SET `content` = ?, `mentions` = ?, `updated_at` = CURRENT_TIMESTAMP WHERE `id` = ? AND `task_id` = ?",
    )
    .bind(&content)
    .bind(&mentions_json)
    .bind(&comment_id)
    .bind(&task_id)
    .execute(&state.db)
    .await?;

    let created_at = existing
        .try_get::<chrono::DateTime<Utc>, _>("created_at")
        .map(|d| d.to_rfc3339())
        .unwrap_or_else(|_| Utc::now().to_rfc3339());
    let updated_at = Utc::now().to_rfc3339();
    let user_name: Option<String> = existing.try_get("user_name").ok().flatten();

    Ok(Json(DeskTaskCommentDto {
        id: comment_id,
        task_id,
        user_id: author_id,
        user_name,
        content,
        mentions,
        created_at,
        updated_at,
    }))
}

#[utoipa::path(
    delete,
    path = "/api/desk/tasks/{task_id}/comments/{comment_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "업무 댓글 삭제"))
)]
pub async fn delete_comment(
    user: AuthUser,
    Path((task_id, comment_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_project_not_archived(&state, &project_id).await?;

    let author_id: String = sqlx::query_scalar(
        "SELECT `user_id` FROM `desk_task_comments` WHERE `id` = ? AND `task_id` = ?",
    )
    .bind(&comment_id)
    .bind(&task_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("댓글을 찾을 수 없습니다.".to_string()))?;

    let is_admin = matches!(user.role.as_str(), "SYSTEM_ADMIN" | "TENANT_ADMIN" | "PLATFORM_ADMIN");
    if author_id != user.id && role != "owner" && !is_admin {
        return Err(AppError::Forbidden("본인이 작성한 댓글만 삭제할 수 있습니다.".to_string()));
    }

    sqlx::query("DELETE FROM `desk_task_comments` WHERE `id` = ? AND `task_id` = ?")
        .bind(&comment_id)
        .bind(&task_id)
        .execute(&state.db)
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    get,
    path = "/api/desk/tasks/{task_id}/history",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "업무 변경 이력 조회", body = Vec<DeskTaskChangeDto>))
)]
pub async fn list_history(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskTaskChangeDto>>, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let _ = resolve_project_role(&state, &project_id, &user).await?;

    let rows = sqlx::query(
        "SELECT h.*, u.name AS actor_user_name FROM `desk_task_changes` h
         INNER JOIN `user` u ON u.id = h.actor_user_id
         WHERE h.task_id = ? AND h.field <> 'status_code' ORDER BY h.created_at DESC",
    )
    .bind(&task_id)
    .fetch_all(&state.db)
    .await?;

    let changes = rows
        .into_iter()
        .map(|r| DeskTaskChangeDto {
            id: r.get("id"),
            task_id: r.get("task_id"),
            actor_user_id: r.get("actor_user_id"),
            actor_user_name: r.try_get("actor_user_name").ok(),
            field: r.get("field"),
            old_value: r.get::<Option<String>, _>("old_value").unwrap_or_default(),
            new_value: r.get::<Option<String>, _>("new_value").unwrap_or_default(),
            created_at: row_dt_iso(&r, "created_at"),
        })
        .collect();
    Ok(Json(changes))
}

// ============================================================================
// Phase 3: Modules, Cycles, Labels, Pins, Export / Import
// ============================================================================

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskModuleDto {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub description: String,
    pub sort_order: i32,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskModuleDto {
    pub name: String,
    pub description: Option<String>,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskCycleDto {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub start_date: String,
    pub end_date: String,
    pub sort_order: i32,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskCycleDto {
    pub name: String,
    pub start_date: String,
    pub end_date: String,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskLabelDto {
    pub id: String,
    pub project_id: String,
    pub name: String,
    pub color: String,
    pub sort_order: i32,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskLabelDto {
    pub name: String,
    pub color: Option<String>,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskPinDto {
    pub id: String,
    pub user_id: String,
    pub project_id: String,
    pub kind: String,
    pub item_id: String,
    pub sort_order: i32,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskPinDto {
    pub project_id: String,
    pub kind: String,
    pub item_id: String,
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/modules",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "모듈 목록 조회", body = Vec<DeskModuleDto>))
)]
pub async fn list_modules(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskModuleDto>>, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    let rows = sqlx::query(
        "SELECT * FROM `desk_modules` WHERE `project_id` = ? ORDER BY `sort_order` ASC, `created_at` ASC, `id` ASC",
    )
        .bind(&project_id)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(
        rows.into_iter()
            .map(|r| DeskModuleDto {
                id: r.get("id"),
                project_id: r.get("project_id"),
                name: r.get("name"),
                description: r.get::<Option<String>, _>("description").unwrap_or_default(),
                sort_order: r.get("sort_order"),
            })
            .collect(),
    ))
}

#[utoipa::path(
    post,
    path = "/api/desk/projects/{id}/modules",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = CreateDeskModuleDto,
    responses((status = 201, description = "모듈 생성", body = DeskModuleDto))
)]
pub async fn create_module(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<CreateDeskModuleDto>,
) -> Result<(StatusCode, Json<DeskModuleDto>), AppError> {
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    let id = uuid::Uuid::new_v4().to_string();
    let desc = body.description.unwrap_or_default();
    let mut tx = state.db.begin().await?;
    let sort_order = match body.sort_order {
        Some(v) => v,
        None => next_project_sort_order(&mut tx, DeskMetaTable::Modules, &project_id).await?,
    };
    sqlx::query("INSERT INTO `desk_modules` (`id`, `project_id`, `name`, `description`, `sort_order`) VALUES (?, ?, ?, ?, ?)")
        .bind(&id)
        .bind(&project_id)
        .bind(body.name.trim())
        .bind(&desc)
        .bind(sort_order)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok((
        StatusCode::CREATED,
        Json(DeskModuleDto {
            id,
            project_id,
            name: body.name.trim().to_string(),
            description: desc,
            sort_order,
        }),
    ))
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/cycles",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사이클 목록 조회", body = Vec<DeskCycleDto>))
)]
pub async fn list_cycles(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskCycleDto>>, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    let rows = sqlx::query(
        "SELECT * FROM `desk_cycles` WHERE `project_id` = ? ORDER BY `sort_order` ASC, `start_date` ASC, `created_at` ASC, `id` ASC",
    )
        .bind(&project_id)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(
        rows.into_iter()
            .map(|r| DeskCycleDto {
                id: r.get("id"),
                project_id: r.get("project_id"),
                name: r.get("name"),
                start_date: date_to_opt_str(Some(r.get("start_date"))).unwrap_or_default(),
                end_date: date_to_opt_str(Some(r.get("end_date"))).unwrap_or_default(),
                sort_order: r.get("sort_order"),
            })
            .collect(),
    ))
}

#[utoipa::path(
    post,
    path = "/api/desk/projects/{id}/cycles",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = CreateDeskCycleDto,
    responses((status = 201, description = "사이클 생성", body = DeskCycleDto))
)]
pub async fn create_cycle(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<CreateDeskCycleDto>,
) -> Result<(StatusCode, Json<DeskCycleDto>), AppError> {
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    let id = uuid::Uuid::new_v4().to_string();
    let mut tx = state.db.begin().await?;
    let sort_order = match body.sort_order {
        Some(v) => v,
        None => next_project_sort_order(&mut tx, DeskMetaTable::Cycles, &project_id).await?,
    };
    sqlx::query(
        "INSERT INTO `desk_cycles` (`id`, `project_id`, `name`, `start_date`, `end_date`, `sort_order`) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(body.name.trim())
    .bind(&body.start_date)
    .bind(&body.end_date)
    .bind(sort_order)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok((
        StatusCode::CREATED,
        Json(DeskCycleDto {
            id,
            project_id,
            name: body.name.trim().to_string(),
            start_date: body.start_date,
            end_date: body.end_date,
            sort_order,
        }),
    ))
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/labels",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "라벨 목록 조회", body = Vec<DeskLabelDto>))
)]
pub async fn list_labels(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskLabelDto>>, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    let rows = sqlx::query(
        "SELECT * FROM `desk_labels` WHERE `project_id` = ? ORDER BY `sort_order` ASC, `created_at` ASC, `id` ASC",
    )
        .bind(&project_id)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(
        rows.into_iter()
            .map(|r| DeskLabelDto {
                id: r.get("id"),
                project_id: r.get("project_id"),
                name: r.get("name"),
                color: r.get("color"),
                sort_order: r.get("sort_order"),
            })
            .collect(),
    ))
}

#[utoipa::path(
    post,
    path = "/api/desk/projects/{id}/labels",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = CreateDeskLabelDto,
    responses((status = 201, description = "라벨 생성", body = DeskLabelDto))
)]
pub async fn create_label(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<CreateDeskLabelDto>,
) -> Result<(StatusCode, Json<DeskLabelDto>), AppError> {
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    let id = uuid::Uuid::new_v4().to_string();
    let color = body.color.unwrap_or_else(|| "#0071e3".to_string());
    let mut tx = state.db.begin().await?;
    let sort_order = match body.sort_order {
        Some(v) => v,
        None => next_project_sort_order(&mut tx, DeskMetaTable::Labels, &project_id).await?,
    };
    sqlx::query("INSERT INTO `desk_labels` (`id`, `project_id`, `name`, `color`, `sort_order`) VALUES (?, ?, ?, ?, ?)")
        .bind(&id)
        .bind(&project_id)
        .bind(body.name.trim())
        .bind(&color)
        .bind(sort_order)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok((
        StatusCode::CREATED,
        Json(DeskLabelDto {
            id,
            project_id,
            name: body.name.trim().to_string(),
            color,
            sort_order,
        }),
    ))
}

#[utoipa::path(
    get,
    path = "/api/desk/pins",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "고정 핀 목록 조회", body = Vec<DeskPinDto>))
)]
pub async fn list_pins(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskPinDto>>, AppError> {
    let rows = sqlx::query("SELECT * FROM `desk_pins` WHERE `user_id` = ? ORDER BY `sort_order` ASC")
        .bind(&user.id)
        .fetch_all(&state.db)
        .await?;
    Ok(Json(
        rows.into_iter()
            .map(|r| DeskPinDto {
                id: r.get("id"),
                user_id: r.get("user_id"),
                project_id: r.get("project_id"),
                kind: r.get("kind"),
                item_id: r.get("item_id"),
                sort_order: r.get("sort_order"),
            })
            .collect(),
    ))
}

#[utoipa::path(
    post,
    path = "/api/desk/pins",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = CreateDeskPinDto,
    responses((status = 201, description = "사이드바 핀 고정", body = DeskPinDto))
)]
pub async fn create_pin(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<CreateDeskPinDto>,
) -> Result<(StatusCode, Json<DeskPinDto>), AppError> {
    let _ = resolve_project_role(&state, &body.project_id, &user).await?;
    if !matches!(body.kind.as_str(), "task" | "cycle" | "module") {
        return Err(AppError::BadRequest("유효하지 않은 핀 유형입니다.".to_string()));
    }
    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT IGNORE INTO `desk_pins` (`id`, `user_id`, `project_id`, `kind`, `item_id`) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.id)
    .bind(&body.project_id)
    .bind(&body.kind)
    .bind(&body.item_id)
    .execute(&state.db)
    .await?;
    Ok((
        StatusCode::CREATED,
        Json(DeskPinDto {
            id,
            user_id: user.id,
            project_id: body.project_id,
            kind: body.kind,
            item_id: body.item_id,
            sort_order: 0,
        }),
    ))
}

#[utoipa::path(
    delete,
    path = "/api/desk/pins/{pin_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "핀 해제"))
)]
pub async fn delete_pin(
    user: AuthUser,
    Path(pin_id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    sqlx::query("DELETE FROM `desk_pins` WHERE `id` = ? AND `user_id` = ?")
        .bind(pin_id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/export",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 JSON 내보내기"))
)]
pub async fn export_project_json(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let role = resolve_project_role(&state, &project_id, &user).await?;
    let proj_row = sqlx::query("SELECT * FROM `desk_projects` WHERE `id` = ?")
        .bind(&project_id)
        .fetch_one(&state.db)
        .await?;
    let project = row_to_project(&proj_row, Some(role));
    let lanes = list_lanes(user.clone(), Path(project_id.clone()), State(state.clone())).await?.0;
    let modules = list_modules(user.clone(), Path(project_id.clone()), State(state.clone())).await?.0;
    let cycles = list_cycles(user.clone(), Path(project_id.clone()), State(state.clone())).await?.0;
    let labels = list_labels(user.clone(), Path(project_id.clone()), State(state.clone())).await?.0;
    let tasks = list_tasks(
        user,
        Path(project_id),
        Query(TaskListQuery { archived: Some(false), ..Default::default() }),
        State(state),
    )
    .await?
    .0;

    Ok(Json(serde_json::json!({
        "formatVersion": 1,
        "exportedAt": Utc::now().to_rfc3339(),
        "project": project,
        "lanes": lanes,
        "modules": modules,
        "cycles": cycles,
        "labels": labels,
        "tasks": tasks,
    })))
}

// ============================================================================
// Phase 4: Mail-to-Task, Attachments (Quota), Real-time SSE
// ============================================================================

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FromMailInlineImageDto {
    pub file_name: Option<String>,
    pub data_url: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FromMailTaskDto {
    pub project_id: String,
    pub title: String,
    pub notes: Option<String>,
    pub source_mail_id: String,
    pub priority: Option<String>,
    pub due_date: Option<String>,
    pub lane_id: Option<String>,
    pub attachment_ids: Option<Vec<String>>,
    pub inline_images: Option<Vec<FromMailInlineImageDto>>,
}

fn sanitize_desk_filename(name: &str) -> String {
    let cleaned: String = name
        .trim()
        .replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");
    if cleaned.is_empty() {
        "file".to_string()
    } else {
        cleaned
    }
}

fn parse_image_data_url(data_url: &str, default_name: &str) -> Result<(String, String, Vec<u8>), AppError> {
    let trimmed = data_url.trim();
    let rest = trimmed
        .strip_prefix("data:")
        .ok_or_else(|| AppError::BadRequest("유효한 이미지 데이터 URL이 아닙니다.".to_string()))?;
    let (meta, b64) = rest
        .split_once(',')
        .ok_or_else(|| AppError::BadRequest("유효한 이미지 데이터 URL이 아닙니다.".to_string()))?;
    let mime_type = meta
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_lowercase();
    if !mime_type.starts_with("image/") {
        return Err(AppError::BadRequest("이미지 형식만 본문 이미지로 등록할 수 있습니다.".to_string()));
    }
    if !meta.to_lowercase().contains(";base64") {
        return Err(AppError::BadRequest("Base64 인코딩된 이미지만 지원됩니다.".to_string()));
    }
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(b64.trim())
        .map_err(|_| AppError::BadRequest("잘못된 Base64 이미지 데이터입니다.".to_string()))?;
    if bytes.len() > 25 * 1024 * 1024 {
        return Err(AppError::BadRequest("이미지 크기는 최대 25 MB까지 첨부할 수 있습니다.".to_string()));
    }
    let ext = match mime_type.as_str() {
        "image/jpeg" | "image/jpg" => "jpg",
        "image/png" => "png",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/svg+xml" => "svg",
        _ => "png",
    };
    let file_name = if default_name.contains('.') {
        sanitize_desk_filename(default_name)
    } else {
        format!("{}.{}", sanitize_desk_filename(default_name), ext)
    };
    Ok((file_name, mime_type, bytes))
}

fn escape_html_text(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn plain_notes_to_html(notes: &str) -> String {
    let trimmed = notes.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    trimmed
        .lines()
        .map(|line| {
            let escaped = escape_html_text(line);
            if escaped.is_empty() {
                "<p><br></p>".to_string()
            } else {
                format!("<p>{}</p>", escaped)
            }
        })
        .collect::<Vec<_>>()
        .join("")
}

#[utoipa::path(
    post,
    path = "/api/desk/tasks/from-mail",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = FromMailTaskDto,
    responses((status = 201, description = "메일에서 칸반 업무 생성", body = DeskTaskDto))
)]
pub async fn create_task_from_mail(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<FromMailTaskDto>,
) -> Result<(StatusCode, Json<DeskTaskDto>), AppError> {
    let role = resolve_project_role(&state, &body.project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &body.project_id).await?;

    // 1. 메일 첨부파일 메타 조회 및 권한 검증
    let mut mail_atts: Vec<(String, String, u64, String)> = Vec::new();
    if let Some(ref raw_ids) = body.attachment_ids {
        let mut seen = std::collections::HashSet::new();
        for att_id in raw_ids {
            let trimmed_id = att_id.trim();
            if trimmed_id.is_empty() || !seen.insert(trimmed_id.to_string()) {
                continue;
            }
            let row = sqlx::query(
                "SELECT a.`filename`, a.`content_type`, a.`size_bytes`, a.`storage_path`
                 FROM `mail_attachment` a
                 INNER JOIN `user_mail` um ON um.`message_id` = a.`message_id`
                 WHERE um.`user_id` = ? AND a.`id` = ?
                   AND (a.`message_id` = ? OR um.`id` = ?)
                 LIMIT 1",
            )
            .bind(&user.id)
            .bind(trimmed_id)
            .bind(&body.source_mail_id)
            .bind(&body.source_mail_id)
            .fetch_optional(&state.db)
            .await?;

            if let Some(r) = row {
                let fname: String = r.try_get("filename").unwrap_or_else(|_| "attachment".to_string());
                let ctype: String = r
                    .try_get("content_type")
                    .unwrap_or_else(|_| "application/octet-stream".to_string());
                let size_i64: i64 = r.try_get("size_bytes").unwrap_or(0);
                let size_u64 = u64::try_from(size_i64.max(0)).unwrap_or(0);
                let spath: String = r.try_get("storage_path").unwrap_or_default();
                if !spath.is_empty() {
                    mail_atts.push((fname, ctype, size_u64, spath));
                }
            }
        }
    }

    // 2. 본문 인라인 이미지 디코딩
    let mut decoded_inline_imgs: Vec<(String, String, Vec<u8>)> = Vec::new();
    if let Some(ref imgs) = body.inline_images {
        for (idx, img) in imgs.iter().enumerate() {
            let default_name = img
                .file_name
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| format!("mail-inline-{}", idx + 1));
            decoded_inline_imgs.push(parse_image_data_url(&img.data_url, &default_name)?);
        }
    }

    // 3. 테넌트 통합 스토리지 용량 사전 검증
    let total_add_bytes: i64 = mail_atts
        .iter()
        .map(|(_, _, sz, _)| i64::try_from(*sz).unwrap_or(0))
        .sum::<i64>()
        + decoded_inline_imgs
            .iter()
            .map(|(_, _, b)| i64::try_from(b.len()).unwrap_or(0))
            .sum::<i64>();
    if total_add_bytes > 0 {
        crate::services::entitlement::check_storage_quota(&state, &user.tenant_id, total_add_bytes).await?;
    }

    let lane_id = if body.lane_id.is_some() {
        body.lane_id
    } else {
        sqlx::query_scalar::<_, String>(
            "SELECT `id` FROM `desk_lanes` WHERE `project_id` = ? AND `status` = 'todo' ORDER BY `sort_order` ASC LIMIT 1",
        )
        .bind(&body.project_id)
        .fetch_optional(&state.db)
        .await?
    };

    let (status, Json(mut task)) = create_task(
        user.clone(),
        Path(body.project_id),
        State(state.clone()),
        Json(CreateDeskTaskDto {
            title: body.title,
            lane_id,
            notes: body.notes,
            priority: Some(body.priority.unwrap_or_else(|| "medium".to_string())),
            kind: Some("task".to_string()),
            due_date: body.due_date,
            module_id: None,
            cycle_id: None,
            source_mail_id: Some(body.source_mail_id),
            ..Default::default()
        }),
    )
    .await?;

    // 4. 메일 첨부파일 및 본문 인라인 이미지를 Desk 스토리지로 복사/등록
    if !mail_atts.is_empty() || !decoded_inline_imgs.is_empty() {
        let storage = state.storage_service().await;
        let mut saved_bytes: i64 = 0;
        let mut saved_count: i64 = 0;
        let mut inline_img_tags: Vec<String> = Vec::new();

        for (fname, ctype, _sz, src_path) in mail_atts {
            if let Ok(bytes) = storage.get_object(&src_path).await {
                let actual_size = u64::try_from(bytes.len()).unwrap_or(0);
                let att_id = uuid::Uuid::new_v4().to_string();
                let safe_name = sanitize_desk_filename(&fname);
                let obj_key = crate::services::storage::StorageService::tenant_desk_attachment_key(
                    &user.tenant_id,
                    &task.id,
                    &att_id,
                    &safe_name,
                );
                if let Ok(dest_path) = storage.put_object(&obj_key, &bytes, &ctype).await {
                    if sqlx::query(
                        "INSERT INTO `desk_task_attachments` (`id`, `tenant_id`, `task_id`, `uploaded_by`, `file_name`, `content_type`, `file_size`, `storage_path`)
                         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                    )
                    .bind(&att_id)
                    .bind(&user.tenant_id)
                    .bind(&task.id)
                    .bind(&user.id)
                    .bind(&fname)
                    .bind(&ctype)
                    .bind(actual_size)
                    .bind(&dest_path)
                    .execute(&state.db)
                    .await
                    .is_ok()
                    {
                        saved_bytes += i64::try_from(actual_size).unwrap_or(0);
                        saved_count += 1;
                    }
                }
            }
        }

        for (fname, mime_type, bytes) in decoded_inline_imgs {
            let actual_size = u64::try_from(bytes.len()).unwrap_or(0);
            let att_id = uuid::Uuid::new_v4().to_string();
            let safe_name = sanitize_desk_filename(&fname);
            let obj_key = crate::services::storage::StorageService::tenant_desk_attachment_key(
                &user.tenant_id,
                &task.id,
                &att_id,
                &safe_name,
            );
            if let Ok(dest_path) = storage.put_object(&obj_key, &bytes, &mime_type).await {
                if sqlx::query(
                    "INSERT INTO `desk_task_attachments` (`id`, `tenant_id`, `task_id`, `uploaded_by`, `file_name`, `content_type`, `file_size`, `storage_path`)
                     VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(&att_id)
                .bind(&user.tenant_id)
                .bind(&task.id)
                .bind(&user.id)
                .bind(&fname)
                .bind(&mime_type)
                .bind(actual_size)
                .bind(&dest_path)
                .execute(&state.db)
                .await
                .is_ok()
                {
                    saved_bytes += i64::try_from(actual_size).unwrap_or(0);
                    saved_count += 1;
                    inline_img_tags.push(format!(
                        "<p><img src=\"/api/desk/attachments/{}/download\" alt=\"{}\"></p>",
                        att_id,
                        escape_html_text(&fname)
                    ));
                }
            }
        }

        if saved_count > 0 {
            crate::services::entitlement::adjust_service_storage_usage(
                &state,
                &user.tenant_id,
                "desk",
                saved_bytes,
                saved_count,
            )
            .await;
        }

        if !inline_img_tags.is_empty() {
            let base_html = plain_notes_to_html(&task.notes);
            let combined = if base_html.is_empty() {
                inline_img_tags.join("")
            } else {
                format!("{}<hr>{}", base_html, inline_img_tags.join(""))
            };
            let _ = sqlx::query("UPDATE `desk_tasks` SET `notes` = ? WHERE `id` = ?")
                .bind(&combined)
                .bind(&task.id)
                .execute(&state.db)
                .await;
            task.notes = combined;
        }
    }

    Ok((status, Json(task)))
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskTaskAttachmentDto {
    pub id: String,
    pub tenant_id: String,
    pub task_id: String,
    pub uploaded_by: String,
    pub file_name: String,
    pub content_type: String,
    pub file_size: u64,
    pub created_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RegisterDeskAttachmentDto {
    pub file_name: String,
    pub content_type: String,
    pub file_size: u64,
    pub storage_path: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskProjectAttachmentDto {
    pub id: String,
    pub tenant_id: String,
    pub task_id: String,
    pub uploaded_by: String,
    pub uploaded_by_name: Option<String>,
    pub file_name: String,
    pub content_type: String,
    pub file_size: u64,
    pub created_at: String,
    pub task_number: i32,
    pub task_title: String,
    pub task_status: String,
    pub task_archived_at: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ProjectAttachmentQuery {
    pub include_archived: Option<bool>,
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/attachments",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 첨부파일 전체 목록", body = Vec<DeskProjectAttachmentDto>))
)]
pub async fn list_project_attachments(
    user: AuthUser,
    Path(project_id): Path<String>,
    Query(query): Query<ProjectAttachmentQuery>,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskProjectAttachmentDto>>, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    let include_archived = query.include_archived.unwrap_or(false);

    let sql = if include_archived {
        "SELECT a.id, a.tenant_id, a.task_id, a.uploaded_by, u.name AS uploaded_by_name,
                a.file_name, a.content_type, a.file_size, a.created_at,
                t.task_number, t.title AS task_title, t.status AS task_status, t.archived_at AS task_archived_at
         FROM `desk_task_attachments` a
         INNER JOIN `desk_tasks` t ON t.id = a.task_id
         LEFT JOIN `user` u ON u.id = a.uploaded_by
         WHERE t.project_id = ?
         ORDER BY a.created_at DESC"
    } else {
        "SELECT a.id, a.tenant_id, a.task_id, a.uploaded_by, u.name AS uploaded_by_name,
                a.file_name, a.content_type, a.file_size, a.created_at,
                t.task_number, t.title AS task_title, t.status AS task_status, t.archived_at AS task_archived_at
         FROM `desk_task_attachments` a
         INNER JOIN `desk_tasks` t ON t.id = a.task_id
         LEFT JOIN `user` u ON u.id = a.uploaded_by
         WHERE t.project_id = ? AND t.archived_at IS NULL
         ORDER BY a.created_at DESC"
    };

    let rows = sqlx::query(sql)
        .bind(&project_id)
        .fetch_all(&state.db)
        .await?;

    Ok(Json(
        rows.into_iter()
            .map(|r| DeskProjectAttachmentDto {
                id: r.get("id"),
                tenant_id: r.get("tenant_id"),
                task_id: r.get("task_id"),
                uploaded_by: r.get("uploaded_by"),
                uploaded_by_name: r.try_get::<Option<String>, _>("uploaded_by_name").ok().flatten(),
                file_name: r.get("file_name"),
                content_type: r.get("content_type"),
                file_size: r.get("file_size"),
                created_at: row_dt_iso(&r, "created_at"),
                task_number: r.get("task_number"),
                task_title: r.get("task_title"),
                task_status: r.get("task_status"),
                task_archived_at: row_opt_dt_iso(&r, "task_archived_at"),
            })
            .collect(),
    ))
}

#[utoipa::path(
    get,
    path = "/api/desk/tasks/{task_id}/attachments",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "업무 첨부파일 목록", body = Vec<DeskTaskAttachmentDto>))
)]
pub async fn list_attachments(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskTaskAttachmentDto>>, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let _ = resolve_project_role(&state, &project_id, &user).await?;

    let rows = sqlx::query("SELECT * FROM `desk_task_attachments` WHERE `task_id` = ? ORDER BY `created_at` DESC")
        .bind(&task_id)
        .fetch_all(&state.db)
        .await?;

    Ok(Json(
        rows.into_iter()
            .map(|r| DeskTaskAttachmentDto {
                id: r.get("id"),
                tenant_id: r.get("tenant_id"),
                task_id: r.get("task_id"),
                uploaded_by: r.get("uploaded_by"),
                file_name: r.get("file_name"),
                content_type: r.get("content_type"),
                file_size: r.get("file_size"),
                created_at: row_dt_iso(&r, "created_at"),
            })
            .collect(),
    ))
}

#[utoipa::path(
    post,
    path = "/api/desk/tasks/{task_id}/attachments",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = RegisterDeskAttachmentDto,
    responses((status = 201, description = "업무 첨부파일 등록 (테넌트 통합 용량 검증)", body = DeskTaskAttachmentDto))
)]
pub async fn register_attachment(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<RegisterDeskAttachmentDto>,
) -> Result<(StatusCode, Json<DeskTaskAttachmentDto>), AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;

    let add_bytes = i64::try_from(body.file_size).unwrap_or(i64::MAX);
    crate::services::entitlement::check_storage_quota(&state, &user.tenant_id, add_bytes).await?;

    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `desk_task_attachments` (`id`, `tenant_id`, `task_id`, `uploaded_by`, `file_name`, `content_type`, `file_size`, `storage_path`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&task_id)
    .bind(&user.id)
    .bind(&body.file_name)
    .bind(&body.content_type)
    .bind(body.file_size)
    .bind(&body.storage_path)
    .execute(&state.db)
    .await?;

    crate::services::entitlement::adjust_service_storage_usage(
        &state,
        &user.tenant_id,
        "desk",
        add_bytes,
        1,
    )
    .await;

    Ok((
        StatusCode::CREATED,
        Json(DeskTaskAttachmentDto {
            id,
            tenant_id: user.tenant_id,
            task_id,
            uploaded_by: user.id,
            file_name: body.file_name,
            content_type: body.content_type,
            file_size: body.file_size,
            created_at: Utc::now().to_rfc3339(),
        }),
    ))
}

#[utoipa::path(
    delete,
    path = "/api/desk/attachments/{attachment_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "업무 첨부파일 삭제 및 스토리지 용량 차감"))
)]
pub async fn delete_attachment(
    user: AuthUser,
    Path(attachment_id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let row = sqlx::query(
        "SELECT a.tenant_id, a.file_size, a.storage_path, t.project_id
         FROM `desk_task_attachments` a
         INNER JOIN `desk_tasks` t ON t.id = a.task_id
         WHERE a.id = ?",
    )
    .bind(&attachment_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("첨부파일을 찾을 수 없습니다.".to_string()))?;

    let project_id: String = row.get("project_id");
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;

    let file_size: u64 = row.get("file_size");
    let storage_path: String = row.get("storage_path");
    sqlx::query("DELETE FROM `desk_task_attachments` WHERE `id` = ?")
        .bind(&attachment_id)
        .execute(&state.db)
        .await?;

    let storage = state.storage_service().await;
    let _ = storage.delete_object(&storage_path).await;

    let sub_bytes = -(i64::try_from(file_size).unwrap_or(0));
    let _ = crate::services::entitlement::adjust_service_storage_usage(
        &state,
        &user.tenant_id,
        "desk",
        sub_bytes,
        -1,
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}

pub async fn desk_events_sse(
    _user: AuthUser,
) -> axum::response::Sse<impl tokio_stream::Stream<Item = Result<axum::response::sse::Event, std::convert::Infallible>>> {
    let mut rx = get_desk_tx().subscribe();
    let stream = async_stream::stream! {
        let mut interval = tokio::time::interval(std::time::Duration::from_secs(20));
        loop {
            tokio::select! {
                _ = interval.tick() => {
                    yield Ok(axum::response::sse::Event::default().event("ping").data("ok"));
                }
                msg = rx.recv() => {
                    if let Ok(payload) = msg {
                        yield Ok(axum::response::sse::Event::default().event("desk_update").data(payload));
                    }
                }
            }
        }
    };
    axum::response::Sse::new(stream).keep_alive(axum::response::sse::KeepAlive::default())
}

// ============================================================================
// Gap Fix: Lane/Module/Cycle/Label Update & Delete, Users, Import, Upload/Download
// ============================================================================

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskUserDto {
    pub id: String,
    pub name: String,
    pub email: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub company: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub department: Option<String>,
}

#[utoipa::path(
    get,
    path = "/api/desk/users",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "테넌트 내 임직원 목록 조회", body = Vec<DeskUserDto>))
)]
pub async fn list_desk_users(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskUserDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT u.`id`, u.`name`, u.`email`, t.`name` AS `tenant_name`, d.`name` AS `department_name`
         FROM `user` u
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         LEFT JOIN `tenants` t ON t.`id` = u.`tenant_id`
         WHERE u.`tenant_id` = ? AND u.`is_active` = TRUE AND u.`role` <> 'PLATFORM_ADMIN'
         ORDER BY u.`name` ASC",
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    Ok(Json(
        rows.into_iter()
            .map(|r| DeskUserDto {
                id: r.get("id"),
                name: r.get("name"),
                email: r.get("email"),
                company: r.try_get::<Option<String>, _>("tenant_name").ok().flatten(),
                department: r.try_get::<Option<String>, _>("department_name").ok().flatten(),
            })
            .collect(),
    ))
}

#[utoipa::path(
    patch,
    path = "/api/desk/lanes/{lane_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = UpdateDeskLaneDto,
    responses((status = 200, description = "레인 수정", body = DeskLaneDto))
)]
pub async fn update_lane(
    user: AuthUser,
    Path(lane_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<UpdateDeskLaneDto>,
) -> Result<Json<DeskLaneDto>, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_lanes` WHERE `id` = ?")
        .bind(&lane_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("레인을 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;

    if let Some(name) = body.name {
        sqlx::query("UPDATE `desk_lanes` SET `name` = ? WHERE `id` = ?")
            .bind(name.trim())
            .bind(&lane_id)
            .execute(&state.db)
            .await?;
    }
    if let Some(status) = body.status {
        if is_valid_desk_status(status.as_str()) {
            sqlx::query("UPDATE `desk_lanes` SET `status` = ? WHERE `id` = ?")
                .bind(&status)
                .bind(&lane_id)
                .execute(&state.db)
                .await?;
            sqlx::query("UPDATE `desk_tasks` SET `status` = ? WHERE `lane_id` = ?")
                .bind(&status)
                .bind(&lane_id)
                .execute(&state.db)
                .await?;
        }
    }
    if let Some(sort_order) = body.sort_order {
        sqlx::query("UPDATE `desk_lanes` SET `sort_order` = ? WHERE `id` = ?")
            .bind(sort_order)
            .bind(&lane_id)
            .execute(&state.db)
            .await?;
    }
    publish_desk_event(&project_id, "lane.updated", &user.id);

    let r = sqlx::query("SELECT * FROM `desk_lanes` WHERE `id` = ?")
        .bind(&lane_id)
        .fetch_one(&state.db)
        .await?;
    Ok(Json(DeskLaneDto {
        id: r.get("id"),
        project_id: r.get("project_id"),
        name: r.get("name"),
        status: r.get("status"),
        sort_order: r.get("sort_order"),
    }))
}

#[utoipa::path(
    delete,
    path = "/api/desk/lanes/{lane_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "레인 삭제"))
)]
pub async fn delete_lane(
    user: AuthUser,
    Path(lane_id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_lanes` WHERE `id` = ?")
        .bind(&lane_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("레인을 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;

    let task_cnt: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `desk_tasks` WHERE `lane_id` = ?")
        .bind(&lane_id)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    if task_cnt > 0 {
        return Err(AppError::BadRequest("업무가 남아있는 레인은 삭제할 수 없습니다.".to_string()));
    }

    sqlx::query("DELETE FROM `desk_lanes` WHERE `id` = ?")
        .bind(&lane_id)
        .execute(&state.db)
        .await?;
    publish_desk_event(&project_id, "lane.updated", &user.id);
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    delete,
    path = "/api/desk/modules/{module_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "모듈 삭제"))
)]
pub async fn delete_module(
    user: AuthUser,
    Path(module_id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_modules` WHERE `id` = ?")
        .bind(&module_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("모듈을 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    sqlx::query("DELETE FROM `desk_modules` WHERE `id` = ?")
        .bind(&module_id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    delete,
    path = "/api/desk/cycles/{cycle_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "사이클 삭제"))
)]
pub async fn delete_cycle(
    user: AuthUser,
    Path(cycle_id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_cycles` WHERE `id` = ?")
        .bind(&cycle_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("사이클을 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    sqlx::query("DELETE FROM `desk_cycles` WHERE `id` = ?")
        .bind(&cycle_id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    delete,
    path = "/api/desk/labels/{label_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "라벨 삭제"))
)]
pub async fn delete_label(
    user: AuthUser,
    Path(label_id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_labels` WHERE `id` = ?")
        .bind(&label_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("라벨을 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    sqlx::query("DELETE FROM `desk_labels` WHERE `id` = ?")
        .bind(&label_id)
        .execute(&state.db)
        .await?;
    Ok(StatusCode::NO_CONTENT)
}

pub(crate) fn infer_attachment_content_type(file_name: &str) -> &'static str {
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
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "xlsx" => "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "docx" => "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "pptx" => "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        _ => "application/octet-stream",
    }
}

fn decode_task_attachments(
    attachments: &Option<Vec<CreateDeskTaskAttachmentDto>>,
) -> Result<Vec<(String, String, Vec<u8>)>, AppError> {
    let Some(items) = attachments.as_ref() else {
        return Ok(Vec::new());
    };
    let mut decoded = Vec::with_capacity(items.len());
    for item in items {
        let file_name = item.file_name.trim().to_string();
        if file_name.is_empty() {
            return Err(AppError::BadRequest(
                "첨부파일명(fileName)은 필수입니다.".to_string(),
            ));
        }
        let raw_base64 = item
            .content_base64
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let raw_text = item
            .content_text
            .as_deref()
            .filter(|s| !s.is_empty());

        let bytes = if let Some(b64) = raw_base64 {
            base64::engine::general_purpose::STANDARD
                .decode(b64)
                .map_err(|_| AppError::BadRequest("잘못된 Base64 파일 데이터입니다.".to_string()))?
        } else if let Some(text) = raw_text {
            text.as_bytes().to_vec()
        } else {
            return Err(AppError::BadRequest(
                "첨부파일에는 contentText 또는 contentBase64 중 하나를 반드시 전달해야 합니다."
                    .to_string(),
            ));
        };

        let content_type = item
            .content_type
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| infer_attachment_content_type(&file_name).to_string());

        decoded.push((file_name, content_type, bytes));
    }
    Ok(decoded)
}

async fn save_task_attachment_bytes(
    state: &AppState,
    tenant_id: &str,
    uploaded_by: &str,
    task_id: &str,
    file_name: &str,
    content_type: &str,
    bytes: &[u8],
) -> Result<DeskTaskAttachmentDto, AppError> {
    let file_size = u64::try_from(bytes.len()).unwrap_or(0);
    let add_bytes = i64::try_from(file_size).unwrap_or(i64::MAX);

    let id = uuid::Uuid::new_v4().to_string();
    let safe_name = file_name.replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");
    let obj_key = crate::services::storage::StorageService::tenant_desk_attachment_key(
        tenant_id,
        task_id,
        &id,
        &safe_name,
    );
    let storage = state.storage_service().await;
    let storage_path = storage.put_object(&obj_key, bytes, content_type).await?;
    sqlx::query(
        "INSERT INTO `desk_task_attachments` (`id`, `tenant_id`, `task_id`, `uploaded_by`, `file_name`, `content_type`, `file_size`, `storage_path`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(task_id)
    .bind(uploaded_by)
    .bind(file_name)
    .bind(content_type)
    .bind(file_size)
    .bind(&storage_path)
    .execute(&state.db)
    .await?;

    crate::services::entitlement::adjust_service_storage_usage(
        state,
        tenant_id,
        "desk",
        add_bytes,
        1,
    )
    .await;

    Ok(DeskTaskAttachmentDto {
        id,
        tenant_id: tenant_id.to_string(),
        task_id: task_id.to_string(),
        uploaded_by: uploaded_by.to_string(),
        file_name: file_name.to_string(),
        content_type: content_type.to_string(),
        file_size,
        created_at: Utc::now().to_rfc3339(),
    })
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UploadDeskAttachmentDto {
    pub file_name: String,
    pub content_type: String,
    pub content_base64: String,
}

#[utoipa::path(
    post,
    path = "/api/desk/tasks/{task_id}/attachments/upload",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = UploadDeskAttachmentDto,
    responses((status = 201, description = "업무 첨부파일 바이너리 업로드", body = DeskTaskAttachmentDto))
)]
pub async fn upload_attachment(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<UploadDeskAttachmentDto>,
) -> Result<(StatusCode, Json<DeskTaskAttachmentDto>), AppError> {
    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;

    let bytes = base64::engine::general_purpose::STANDARD
        .decode(body.content_base64.trim())
        .map_err(|_| AppError::BadRequest("잘못된 Base64 파일 데이터입니다.".to_string()))?;
    let add_bytes = i64::try_from(bytes.len()).unwrap_or(i64::MAX);
    crate::services::entitlement::check_storage_quota(&state, &user.tenant_id, add_bytes).await?;

    let dto = save_task_attachment_bytes(
        &state,
        &user.tenant_id,
        &user.id,
        &task_id,
        &body.file_name,
        &body.content_type,
        &bytes,
    )
    .await?;

    Ok((StatusCode::CREATED, Json(dto)))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AttachFromDriveDeskDto {
    pub drive_item_ids: Vec<String>,
}

#[utoipa::path(
    post,
    path = "/api/desk/tasks/{task_id}/attachments/from-drive",
    tag = "Desk",
    security(("bearerAuth" = [])),
    params(("task_id" = String, Path, description = "업무 ID")),
    request_body = AttachFromDriveDeskDto,
    responses((status = 201, description = "드라이브 파일 업무 첨부 완료", body = Vec<DeskTaskAttachmentDto>))
)]
pub async fn upload_attachments_from_drive(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<AttachFromDriveDeskDto>,
) -> Result<(StatusCode, Json<Vec<DeskTaskAttachmentDto>>), AppError> {
    if body.drive_item_ids.is_empty() {
        return Err(AppError::BadRequest("첨부할 드라이브 파일을 선택하세요.".to_string()));
    }
    if body.drive_item_ids.len() > 20 {
        return Err(AppError::BadRequest("한 번에 최대 20개의 드라이브 파일만 첨부할 수 있습니다.".to_string()));
    }

    let project_id: String = sqlx::query_scalar("SELECT `project_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;

    let mut loaded_files = Vec::with_capacity(body.drive_item_ids.len());
    let mut total_bytes: i64 = 0;
    for item_id in &body.drive_item_ids {
        let trimmed = item_id.trim();
        if trimmed.is_empty() {
            continue;
        }
        let file = crate::routes::drive::load_drive_file_for_user(&state, &user, trimmed).await?;
        if file.bytes.len() > 25 * 1024 * 1024 {
            return Err(AppError::BadRequest(format!(
                "{}: 파일 크기가 최대 허용 용량(25 MB)을 초과했습니다.",
                file.name
            )));
        }
        total_bytes = total_bytes.saturating_add(i64::try_from(file.bytes.len()).unwrap_or(i64::MAX));
        loaded_files.push(file);
    }

    if loaded_files.is_empty() {
        return Err(AppError::BadRequest("유효한 드라이브 파일이 없습니다.".to_string()));
    }

    crate::services::entitlement::check_storage_quota(&state, &user.tenant_id, total_bytes).await?;

    let mut created = Vec::with_capacity(loaded_files.len());
    for file in loaded_files {
        let dto = save_task_attachment_bytes(
            &state,
            &user.tenant_id,
            &user.id,
            &task_id,
            &file.name,
            &file.mime_type,
            &file.bytes,
        )
        .await?;
        created.push(dto);
    }

    Ok((StatusCode::CREATED, Json(created)))
}

pub struct DeskAttachmentPayload {
    pub task_id: String,
    pub file_name: String,
    pub content_type: String,
    pub bytes: Vec<u8>,
}

pub async fn fetch_attachment_for_user(
    state: &AppState,
    user: &AuthUser,
    attachment_id: &str,
) -> Result<DeskAttachmentPayload, AppError> {
    let row = sqlx::query(
        "SELECT a.task_id, a.file_name, a.content_type, a.storage_path, t.project_id
         FROM `desk_task_attachments` a
         INNER JOIN `desk_tasks` t ON t.id = a.task_id
         WHERE a.id = ?",
    )
    .bind(attachment_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("첨부파일을 찾을 수 없습니다.".to_string()))?;

    let project_id: String = row.get("project_id");
    let _ = resolve_project_role(state, &project_id, user).await?;

    let task_id: String = row.get("task_id");
    let storage_path: String = row.get("storage_path");
    let file_name: String = row.get("file_name");
    let content_type: String = row.get("content_type");
    let storage = state.storage_service().await;
    let bytes = storage
        .get_object(&storage_path)
        .await
        .map_err(|_| AppError::NotFound("스토리지에서 파일을 찾을 수 없습니다.".to_string()))?;

    Ok(DeskAttachmentPayload {
        task_id,
        file_name,
        content_type,
        bytes,
    })
}

#[utoipa::path(
    get,
    path = "/api/desk/attachments/{attachment_id}/download",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "업무 첨부파일 다운로드"))
)]
pub async fn download_attachment(
    user: AuthUser,
    Path(attachment_id): Path<String>,
    State(state): State<AppState>,
) -> Result<axum::response::Response, AppError> {
    let payload = fetch_attachment_for_user(&state, &user, &attachment_id).await?;
    let file_name = payload.file_name;
    let content_type = payload.content_type;

    let mut resp = axum::response::Response::new(axum::body::Body::from(payload.bytes));
    if let Ok(val) = axum::http::HeaderValue::from_str(&content_type) {
        resp.headers_mut().insert(axum::http::header::CONTENT_TYPE, val);
    }
    let disposition_type = if content_type.starts_with("image/") {
        "inline"
    } else {
        "attachment"
    };
    if let Ok(disp) = axum::http::HeaderValue::from_str(&format!("{disposition_type}; filename=\"{file_name}\"")) {
        resp.headers_mut().insert(axum::http::header::CONTENT_DISPOSITION, disp);
    }
    Ok(resp)
}

#[utoipa::path(
    post,
    path = "/api/desk/import",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = serde_json::Value,
    responses((status = 201, description = "OpenBoard 호환 JSON 가져오기", body = DeskProjectDto))
)]
pub async fn import_project_json(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<(StatusCode, Json<DeskProjectDto>), AppError> {
    let proj_val = body.get("project").unwrap_or(&body);
    let name = proj_val
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("가져온 프로젝트")
        .to_string();
    let notes = proj_val
        .get("notes")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let raw_key = proj_val
        .get("projectKey")
        .or_else(|| proj_val.get("key"))
        .and_then(|v| v.as_str())
        .map(|s| format!("{}I", s.chars().take(4).collect::<String>()));

    let icon = proj_val
        .get("icon")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let color = proj_val
        .get("color")
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    let (_, Json(created_proj)) = create_project(
        user.clone(),
        State(state.clone()),
        Json(CreateDeskProjectDto {
            name,
            project_key: raw_key,
            notes,
            visibility: Some("private".to_string()),
            department_id: None,
            icon,
            color,
        }),
    )
    .await?;

    let mut lane_id_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut lane_name_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut lane_status_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();

    if let Some(lanes_arr) = body.get("lanes").and_then(|v| v.as_array()).filter(|a| !a.is_empty()) {
        // create_project가 생성한 기본 레인을 제거하고 JSON의 레인 구성을 그대로 복원
        sqlx::query("DELETE FROM `desk_lanes` WHERE `project_id` = ?")
            .bind(&created_proj.id)
            .execute(&state.db)
            .await?;

        for (idx, l) in lanes_arr.iter().enumerate() {
            let lane_name = l
                .get("name")
                .and_then(|v| v.as_str())
                .map(|s| s.trim())
                .filter(|s| !s.is_empty())
                .unwrap_or("레인")
                .to_string();
            let status = l
                .get("status")
                .and_then(|v| v.as_str())
                .filter(|s| is_valid_desk_status(s))
                .unwrap_or("todo")
                .to_string();
            let sort_order = l
                .get("sortOrder")
                .or_else(|| l.get("sort_order"))
                .and_then(|v| v.as_i64())
                .map(|n| n as i32)
                .unwrap_or(idx as i32);

            let new_lane_id = uuid::Uuid::new_v4().to_string();
            sqlx::query(
                "INSERT INTO `desk_lanes` (`id`, `project_id`, `name`, `status`, `sort_order`) VALUES (?, ?, ?, ?, ?)",
            )
            .bind(&new_lane_id)
            .bind(&created_proj.id)
            .bind(&lane_name)
            .bind(&status)
            .bind(sort_order)
            .execute(&state.db)
            .await?;

            if let Some(old_id) = l.get("id").and_then(|v| v.as_str()) {
                lane_id_map.insert(old_id.to_string(), new_lane_id.clone());
            }
            lane_name_map.entry(lane_name).or_insert_with(|| new_lane_id.clone());
            lane_status_map.entry(status).or_insert(new_lane_id);
        }
    } else {
        let default_lanes = list_lanes(
            user.clone(),
            Path(created_proj.id.clone()),
            State(state.clone()),
        )
        .await?
        .0;
        for l in default_lanes {
            lane_name_map.entry(l.name).or_insert_with(|| l.id.clone());
            lane_status_map.entry(l.status).or_insert(l.id);
        }
    }

    let mut module_id_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    if let Some(mods_arr) = body.get("modules").and_then(|v| v.as_array()) {
        for m in mods_arr {
            if let Some(mod_name) = m.get("name").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty()) {
                if let Ok((_, Json(created_mod))) = create_module(
                    user.clone(),
                    Path(created_proj.id.clone()),
                    State(state.clone()),
                    Json(CreateDeskModuleDto {
                        name: mod_name.to_string(),
                        description: m.get("description").and_then(|v| v.as_str()).map(|s| s.to_string()),
                        sort_order: m.get("sortOrder").or_else(|| m.get("sort_order")).and_then(|v| v.as_i64()).map(|v| v as i32),
                    }),
                )
                .await
                {
                    if let Some(old_id) = m.get("id").and_then(|v| v.as_str()) {
                        module_id_map.insert(old_id.to_string(), created_mod.id);
                    }
                }
            }
        }
    }

    let mut cycle_id_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    if let Some(cycles_arr) = body.get("cycles").and_then(|v| v.as_array()) {
        for c in cycles_arr {
            let cyc_name = c.get("name").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty());
            let start_date = c.get("startDate").or_else(|| c.get("start_date")).and_then(|v| v.as_str()).filter(|s| !s.is_empty());
            let end_date = c.get("endDate").or_else(|| c.get("end_date")).and_then(|v| v.as_str()).filter(|s| !s.is_empty());
            if let (Some(cyc_name), Some(start_date), Some(end_date)) = (cyc_name, start_date, end_date) {
                if let Ok((_, Json(created_cyc))) = create_cycle(
                    user.clone(),
                    Path(created_proj.id.clone()),
                    State(state.clone()),
                    Json(CreateDeskCycleDto {
                        name: cyc_name.to_string(),
                        start_date: start_date.to_string(),
                        end_date: end_date.to_string(),
                        sort_order: c.get("sortOrder").or_else(|| c.get("sort_order")).and_then(|v| v.as_i64()).map(|v| v as i32),
                    }),
                )
                .await
                {
                    if let Some(old_id) = c.get("id").and_then(|v| v.as_str()) {
                        cycle_id_map.insert(old_id.to_string(), created_cyc.id);
                    }
                }
            }
        }
    }

    let mut label_id_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    if let Some(labels_arr) = body.get("labels").and_then(|v| v.as_array()) {
        for lbl in labels_arr {
            if let Some(lbl_name) = lbl.get("name").and_then(|v| v.as_str()).map(|s| s.trim()).filter(|s| !s.is_empty()) {
                if let Ok((_, Json(created_lbl))) = create_label(
                    user.clone(),
                    Path(created_proj.id.clone()),
                    State(state.clone()),
                    Json(CreateDeskLabelDto {
                        name: lbl_name.to_string(),
                        color: lbl.get("color").and_then(|v| v.as_str()).map(|s| s.to_string()),
                        sort_order: lbl.get("sortOrder").or_else(|| lbl.get("sort_order")).and_then(|v| v.as_i64()).map(|v| v as i32),
                    }),
                )
                .await
                {
                    if let Some(old_id) = lbl.get("id").and_then(|v| v.as_str()) {
                        label_id_map.insert(old_id.to_string(), created_lbl.id);
                    }
                }
            }
        }
    }

    if let Some(tasks_arr) = body.get("tasks").and_then(|v| v.as_array()) {
        for t in tasks_arr {
            if let Some(title) = t.get("title").and_then(|v| v.as_str()) {
                let resolved_lane_id = t
                    .get("laneId")
                    .or_else(|| t.get("lane_id"))
                    .and_then(|v| v.as_str())
                    .and_then(|id| lane_id_map.get(id))
                    .cloned()
                    .or_else(|| {
                        t.get("laneName")
                            .or_else(|| t.get("lane_name"))
                            .and_then(|v| v.as_str())
                            .and_then(|n| lane_name_map.get(n.trim()))
                            .cloned()
                    })
                    .or_else(|| {
                        t.get("status")
                            .and_then(|v| v.as_str())
                            .and_then(|s| lane_status_map.get(s))
                            .cloned()
                    });

                let resolved_module_id = t
                    .get("moduleId")
                    .or_else(|| t.get("module_id"))
                    .and_then(|v| v.as_str())
                    .and_then(|id| module_id_map.get(id))
                    .cloned();

                let resolved_cycle_id = t
                    .get("cycleId")
                    .or_else(|| t.get("cycle_id"))
                    .and_then(|v| v.as_str())
                    .and_then(|id| cycle_id_map.get(id))
                    .cloned();

                let resolved_label_ids = t
                    .get("labelIds")
                    .or_else(|| t.get("label_ids"))
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_str())
                            .filter_map(|id| label_id_map.get(id).cloned())
                            .collect::<Vec<_>>()
                    })
                    .or_else(|| {
                        t.get("labels").and_then(|v| v.as_array()).map(|arr| {
                            arr.iter()
                                .filter_map(|v| {
                                    v.as_str()
                                        .or_else(|| v.get("id").and_then(|id| id.as_str()))
                                })
                                .filter_map(|id| label_id_map.get(id).cloned())
                                .collect::<Vec<_>>()
                        })
                    })
                    .filter(|v| !v.is_empty());

                let _ = create_task(
                    user.clone(),
                    Path(created_proj.id.clone()),
                    State(state.clone()),
                    Json(CreateDeskTaskDto {
                        title: title.to_string(),
                        lane_id: resolved_lane_id,
                        notes: t.get("notes").and_then(|v| v.as_str()).map(|s| s.to_string()),
                        priority: t.get("priority").and_then(|v| v.as_str()).map(|s| s.to_string()),
                        kind: t.get("kind").and_then(|v| v.as_str()).map(|s| s.to_string()),
                        due_date: t
                            .get("dueDate")
                            .or_else(|| t.get("due_date"))
                            .and_then(|v| v.as_str())
                            .map(|s| s.to_string()),
                        module_id: resolved_module_id,
                        cycle_id: resolved_cycle_id,
                        source_mail_id: None,
                        label_ids: resolved_label_ids,
                        ..Default::default()
                    }),
                )
                .await;
            }
        }
    }

    Ok((StatusCode::CREATED, Json(created_proj)))
}

// ============================================================================
// Project Task Kinds (업무 유형 관리)
// ============================================================================

#[derive(Debug, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskTaskKindDto {
    pub id: String,
    pub project_id: String,
    pub code: String,
    pub name: String,
    pub color: String,
    pub is_default: bool,
    pub sort_order: i32,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskTaskKindDto {
    pub name: String,
    pub color: Option<String>,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDeskTaskKindDto {
    pub name: Option<String>,
    pub color: Option<String>,
    pub sort_order: Option<i32>,
}

async fn seed_default_task_kinds(state: &AppState, project_id: &str) -> Result<(), AppError> {
    let defaults = [
        ("task", "업무", "#64748b", true, 0),
        ("bug", "버그", "#dc2626", false, 1),
        ("feature", "기능", "#0071e3", false, 2),
        ("improvement", "개선", "#059669", false, 3),
    ];
    for (code, name, color, is_default, sort_order) in defaults {
        let id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT IGNORE INTO `desk_task_kinds` (`id`, `project_id`, `code`, `name`, `color`, `is_default`, `sort_order`)
             VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(id)
        .bind(project_id)
        .bind(code)
        .bind(name)
        .bind(color)
        .bind(is_default)
        .bind(sort_order)
        .execute(&state.db)
        .await?;
    }
    Ok(())
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/kinds",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 업무 유형 목록 조회", body = Vec<DeskTaskKindDto>))
)]
pub async fn list_task_kinds(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<DeskTaskKindDto>>, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    let cnt: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `desk_task_kinds` WHERE `project_id` = ?")
        .bind(&project_id)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);
    if cnt == 0 {
        seed_default_task_kinds(&state, &project_id).await?;
    }

    let rows = sqlx::query(
        "SELECT * FROM `desk_task_kinds` WHERE `project_id` = ? ORDER BY `sort_order` ASC, `created_at` ASC, `name` ASC",
    )
    .bind(&project_id)
    .fetch_all(&state.db)
    .await?;

    Ok(Json(
        rows.into_iter()
            .map(|r| DeskTaskKindDto {
                id: r.get("id"),
                project_id: r.get("project_id"),
                code: r.get("code"),
                name: r.get("name"),
                color: r.get("color"),
                is_default: r.get("is_default"),
                sort_order: r.get("sort_order"),
            })
            .collect(),
    ))
}

#[utoipa::path(
    post,
    path = "/api/desk/projects/{id}/kinds",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = CreateDeskTaskKindDto,
    responses((status = 201, description = "업무 유형 추가", body = DeskTaskKindDto))
)]
pub async fn create_task_kind(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<CreateDeskTaskKindDto>,
) -> Result<(StatusCode, Json<DeskTaskKindDto>), AppError> {
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_owner_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;
    let name = body.name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::BadRequest("유형 이름을 입력해 주세요.".to_string()));
    }
    let id = uuid::Uuid::new_v4().to_string();
    let code = format!("custom_{}", &id[..8]);
    let color = body.color.unwrap_or_else(|| "#0071e3".to_string());
    let mut tx = state.db.begin().await?;
    let sort_order = match body.sort_order {
        Some(v) => v,
        None => next_project_sort_order(&mut tx, DeskMetaTable::TaskKinds, &project_id).await?,
    };

    sqlx::query(
        "INSERT INTO `desk_task_kinds` (`id`, `project_id`, `code`, `name`, `color`, `is_default`, `sort_order`)
         VALUES (?, ?, ?, ?, ?, FALSE, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(&code)
    .bind(&name)
    .bind(&color)
    .bind(sort_order)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok((
        StatusCode::CREATED,
        Json(DeskTaskKindDto {
            id,
            project_id,
            code,
            name,
            color,
            is_default: false,
            sort_order,
        }),
    ))
}

#[utoipa::path(
    patch,
    path = "/api/desk/kinds/{kind_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = UpdateDeskTaskKindDto,
    responses((status = 200, description = "업무 유형 수정", body = DeskTaskKindDto))
)]
pub async fn update_task_kind(
    user: AuthUser,
    Path(kind_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<UpdateDeskTaskKindDto>,
) -> Result<Json<DeskTaskKindDto>, AppError> {
    let project_id: String =
        sqlx::query_scalar("SELECT `project_id` FROM `desk_task_kinds` WHERE `id` = ?")
            .bind(&kind_id)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::NotFound("업무 유형을 찾을 수 없습니다.".to_string()))?;
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_owner_role(&role)?;

    if let Some(name) = body.name {
        let trimmed = name.trim();
        if !trimmed.is_empty() {
            sqlx::query("UPDATE `desk_task_kinds` SET `name` = ? WHERE `id` = ?")
                .bind(trimmed)
                .bind(&kind_id)
                .execute(&state.db)
                .await?;
        }
    }
    if let Some(color) = body.color {
        sqlx::query("UPDATE `desk_task_kinds` SET `color` = ? WHERE `id` = ?")
            .bind(color)
            .bind(&kind_id)
            .execute(&state.db)
            .await?;
    }
    if let Some(sort_order) = body.sort_order {
        sqlx::query("UPDATE `desk_task_kinds` SET `sort_order` = ? WHERE `id` = ?")
            .bind(sort_order)
            .bind(&kind_id)
            .execute(&state.db)
            .await?;
    }

    let r = sqlx::query("SELECT * FROM `desk_task_kinds` WHERE `id` = ?")
        .bind(&kind_id)
        .fetch_one(&state.db)
        .await?;
    Ok(Json(DeskTaskKindDto {
        id: r.get("id"),
        project_id: r.get("project_id"),
        code: r.get("code"),
        name: r.get("name"),
        color: r.get("color"),
        is_default: r.get("is_default"),
        sort_order: r.get("sort_order"),
    }))
}

#[utoipa::path(
    delete,
    path = "/api/desk/kinds/{kind_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "업무 유형 삭제 (사용 중인 업무는 기본 '업무'로 이관)"))
)]
pub async fn delete_task_kind(
    user: AuthUser,
    Path(kind_id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let row = sqlx::query("SELECT `project_id`, `code`, `is_default` FROM `desk_task_kinds` WHERE `id` = ?")
        .bind(&kind_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무 유형을 찾을 수 없습니다.".to_string()))?;

    let project_id: String = row.get("project_id");
    let code: String = row.get("code");
    let is_default: bool = row.get("is_default");

    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_owner_role(&role)?;

    if is_default || code == "task" {
        return Err(AppError::BadRequest("기본 '업무' 유형은 삭제할 수 없습니다.".to_string()));
    }

    sqlx::query("UPDATE `desk_tasks` SET `kind` = 'task' WHERE `project_id` = ? AND `kind` = ?")
        .bind(&project_id)
        .bind(&code)
        .execute(&state.db)
        .await?;

    sqlx::query("DELETE FROM `desk_task_kinds` WHERE `id` = ?")
        .bind(&kind_id)
        .execute(&state.db)
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

// ============================================================================
// Project Bootstrap (일괄 프로젝트·메타·업무 생성)
// ============================================================================

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapDeskTaskKindDto {
    pub code: Option<String>,
    pub name: String,
    pub color: Option<String>,
    pub is_default: Option<bool>,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapDeskTaskItemDto {
    pub title: String,
    pub notes: Option<String>,
    pub lane_name: Option<String>,
    pub priority: Option<String>,
    pub kind: Option<String>,
    pub due_date: Option<String>,
    pub module_name: Option<String>,
    pub cycle_name: Option<String>,
    pub label_names: Option<Vec<String>>,
    pub sort_order: Option<i32>,
    pub assignee_ids: Option<Vec<String>>,
    pub blocked_by_titles: Option<Vec<String>>,
    pub relates_to_titles: Option<Vec<String>>,
    pub attachments: Option<Vec<CreateDeskTaskAttachmentDto>>,
}

async fn resolve_or_create_task_kind(
    state: &AppState,
    project_id: &str,
    kind: Option<&str>,
    kind_name: Option<&str>,
) -> Result<String, AppError> {
    let target_name = kind_name
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && s.chars().count() <= 80);
    let target_code = kind
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && s.chars().count() <= 64);

    if target_name.is_none() && target_code.is_none() {
        return Ok("task".to_string());
    }

    let lookup = target_name.or(target_code).unwrap();
    let lookup_lower = lookup.to_lowercase();
    if let Some(existing_code) = sqlx::query_scalar::<_, String>(
        "SELECT `code` FROM `desk_task_kinds` WHERE `project_id` = ? AND (LOWER(`code`) = ? OR LOWER(`name`) = ?) LIMIT 1",
    )
    .bind(project_id)
    .bind(&lookup_lower)
    .bind(&lookup_lower)
    .fetch_optional(&state.db)
    .await?
    {
        return Ok(existing_code);
    }

    if target_name.is_none() {
        if let Some(code_str) = target_code {
            let cnt: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `desk_task_kinds` WHERE `project_id` = ?")
                .bind(project_id)
                .fetch_one(&state.db)
                .await
                .unwrap_or(0);
            if cnt == 0 && matches!(code_str, "task" | "bug" | "feature" | "improvement") {
                seed_default_task_kinds(state, project_id).await?;
                return Ok(code_str.to_string());
            }
        }
    }

    let mut tx = state.db.begin().await?;
    let sort_order = next_project_sort_order(&mut tx, DeskMetaTable::TaskKinds, project_id).await?;
    let id = uuid::Uuid::new_v4().to_string();
    let code = format!("custom_{}", &id[..8]);
    let name = target_name.or(target_code).unwrap();
    sqlx::query(
        "INSERT INTO `desk_task_kinds` (`id`, `project_id`, `code`, `name`, `color`, `is_default`, `sort_order`)
         VALUES (?, ?, ?, ?, '#0071e3', FALSE, ?)",
    )
    .bind(&id)
    .bind(project_id)
    .bind(&code)
    .bind(name)
    .bind(sort_order)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(code)
}

async fn resolve_or_create_module(
    state: &AppState,
    project_id: &str,
    module_id: Option<String>,
    module_name: Option<&str>,
) -> Result<Option<String>, AppError> {
    if let Some(mid) = module_id {
        if !mid.trim().is_empty() {
            return Ok(Some(mid));
        }
    }
    let Some(name) = module_name
        .map(|s| s.trim())
        .filter(|s| !s.is_empty() && s.chars().count() <= 150)
    else {
        return Ok(None);
    };
    let lower = name.to_lowercase();
    if let Some(existing_id) = sqlx::query_scalar::<_, String>(
        "SELECT `id` FROM `desk_modules` WHERE `project_id` = ? AND LOWER(TRIM(`name`)) = ? LIMIT 1",
    )
    .bind(project_id)
    .bind(&lower)
    .fetch_optional(&state.db)
    .await?
    {
        return Ok(Some(existing_id));
    }
    let mut tx = state.db.begin().await?;
    let sort_order = next_project_sort_order(&mut tx, DeskMetaTable::Modules, project_id).await?;
    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `desk_modules` (`id`, `project_id`, `name`, `description`, `sort_order`) VALUES (?, ?, ?, '', ?)",
    )
    .bind(&id)
    .bind(project_id)
    .bind(name)
    .bind(sort_order)
    .execute(&mut *tx)
    .await?;
    tx.commit().await?;
    Ok(Some(id))
}

async fn resolve_or_create_labels(
    state: &AppState,
    project_id: &str,
    label_ids: Option<Vec<String>>,
    label_names: Option<Vec<String>>,
) -> Result<Vec<String>, AppError> {
    let mut result: Vec<String> = label_ids.unwrap_or_default();
    let Some(names) = label_names else {
        return Ok(result);
    };
    for raw in names {
        let name = raw.trim();
        if name.is_empty() || name.chars().count() > 80 {
            continue;
        }
        let lower = name.to_lowercase();
        let lid = if let Some(existing_id) = sqlx::query_scalar::<_, String>(
            "SELECT `id` FROM `desk_labels` WHERE `project_id` = ? AND LOWER(TRIM(`name`)) = ? LIMIT 1",
        )
        .bind(project_id)
        .bind(&lower)
        .fetch_optional(&state.db)
        .await?
        {
            existing_id
        } else {
            let mut tx = state.db.begin().await?;
            let sort_order = next_project_sort_order(&mut tx, DeskMetaTable::Labels, project_id).await?;
            let id = uuid::Uuid::new_v4().to_string();
            sqlx::query(
                "INSERT INTO `desk_labels` (`id`, `project_id`, `name`, `color`, `sort_order`) VALUES (?, ?, ?, '#0071e3', ?)",
            )
            .bind(&id)
            .bind(project_id)
            .bind(name)
            .bind(sort_order)
            .execute(&mut *tx)
            .await?;
            tx.commit().await?;
            id
        };
        if !result.contains(&lid) {
            result.push(lid);
        }
    }
    Ok(result)
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapDeskProjectDto {
    pub name: String,
    pub project_key: Option<String>,
    pub notes: Option<String>,
    pub visibility: Option<String>,
    pub department_id: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub lanes: Option<Vec<CreateDeskLaneDto>>,
    pub task_kinds: Option<Vec<BootstrapDeskTaskKindDto>>,
    pub cycles: Option<Vec<CreateDeskCycleDto>>,
    pub modules: Option<Vec<CreateDeskModuleDto>>,
    pub labels: Option<Vec<CreateDeskLabelDto>>,
    pub tasks: Option<Vec<BootstrapDeskTaskItemDto>>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BootstrapDeskProjectResponse {
    pub project: DeskProjectDto,
    pub lanes: Vec<DeskLaneDto>,
    pub task_kinds: Vec<DeskTaskKindDto>,
    pub cycles: Vec<DeskCycleDto>,
    pub modules: Vec<DeskModuleDto>,
    pub labels: Vec<DeskLabelDto>,
    pub tasks: Vec<DeskTaskDto>,
}

#[utoipa::path(
    post,
    path = "/api/desk/projects/bootstrap",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = BootstrapDeskProjectDto,
    responses((status = 201, description = "프로젝트·레인·업무유형·사이클·모듈·라벨·업무 일괄 생성", body = BootstrapDeskProjectResponse))
)]
pub async fn bootstrap_project(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<BootstrapDeskProjectDto>,
) -> Result<(StatusCode, Json<BootstrapDeskProjectResponse>), AppError> {
    let (_, Json(project)) = create_project(
        user.clone(),
        State(state.clone()),
        Json(CreateDeskProjectDto {
            name: body.name,
            project_key: body.project_key,
            notes: body.notes,
            visibility: body.visibility,
            department_id: body.department_id,
            icon: body.icon,
            color: body.color,
        }),
    )
    .await?;

    let project_id = project.id.clone();

    // 1) 레인 구성: 지정된 레인이 있으면 교체, 없으면 AI 제품개발 표준 6단계 레인으로 교체
    let lane_defs: Vec<(String, String, i32)> = match body.lanes {
        Some(list) if !list.is_empty() => list
            .into_iter()
            .enumerate()
            .map(|(idx, l)| {
                let status = if is_valid_desk_status(l.status.as_str()) {
                    l.status
                } else {
                    "backlog".to_string()
                };
                (l.name.trim().to_string(), status, l.sort_order.unwrap_or(idx as i32))
            })
            .filter(|(name, _, _)| !name.is_empty())
            .collect(),
        _ => vec![
            ("백로그(검토대기)".to_string(), "backlog".to_string(), 0),
            ("구현대기".to_string(), "todo".to_string(), 1),
            ("구현중".to_string(), "doing".to_string(), 2),
            ("리뷰/QA".to_string(), "review".to_string(), 3),
            ("완료".to_string(), "done".to_string(), 4),
            ("보류(이슈)".to_string(), "blocked".to_string(), 5),
        ],
    };

    sqlx::query("DELETE FROM `desk_lanes` WHERE `project_id` = ?")
        .bind(&project_id)
        .execute(&state.db)
        .await?;

    let mut lanes: Vec<DeskLaneDto> = Vec::with_capacity(lane_defs.len());
    let mut lane_map = std::collections::HashMap::<String, String>::new();
    for (lane_name, status, sort_order) in lane_defs {
        let lane_id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO `desk_lanes` (`id`, `project_id`, `name`, `status`, `sort_order`) VALUES (?, ?, ?, ?, ?)",
        )
        .bind(&lane_id)
        .bind(&project_id)
        .bind(&lane_name)
        .bind(&status)
        .bind(sort_order)
        .execute(&state.db)
        .await?;
        lane_map.insert(lane_name.to_lowercase(), lane_id.clone());
        lanes.push(DeskLaneDto {
            id: lane_id,
            project_id: project_id.clone(),
            name: lane_name,
            status,
            sort_order,
        });
    }

    // 2) 업무 유형 구성: 지정된 목록이 있으면 교체 (기본 'task' 폴백 보장)
    if let Some(kinds) = body.task_kinds {
        if !kinds.is_empty() {
            sqlx::query("DELETE FROM `desk_task_kinds` WHERE `project_id` = ?")
                .bind(&project_id)
                .execute(&state.db)
                .await?;
            let mut has_default = false;
            for (idx, k) in kinds.into_iter().enumerate() {
                let kname = k.name.trim().to_string();
                if kname.is_empty() {
                    continue;
                }
                let raw_code = k
                    .code
                    .as_deref()
                    .map(|c| c.trim().to_ascii_lowercase())
                    .filter(|c| !c.is_empty())
                    .unwrap_or_else(|| format!("kind_{}", idx + 1));
                let color = k.color.unwrap_or_else(|| "#64748b".to_string());
                let is_def = k.is_default.unwrap_or(false) && !has_default;
                if is_def {
                    has_default = true;
                }
                let sort_order = k.sort_order.unwrap_or(idx as i32);
                let kid = uuid::Uuid::new_v4().to_string();
                sqlx::query(
                    "INSERT IGNORE INTO `desk_task_kinds` (`id`, `project_id`, `code`, `name`, `color`, `is_default`, `sort_order`)
                     VALUES (?, ?, ?, ?, ?, ?, ?)",
                )
                .bind(&kid)
                .bind(&project_id)
                .bind(&raw_code)
                .bind(&kname)
                .bind(&color)
                .bind(is_def)
                .bind(sort_order)
                .execute(&state.db)
                .await?;
            }
        }
    }
    let Json(task_kinds) = list_task_kinds(
        user.clone(),
        Path(project_id.clone()),
        State(state.clone()),
    )
    .await?;
    let mut kind_code_map = std::collections::HashMap::<String, String>::new();
    for tk in &task_kinds {
        kind_code_map.insert(tk.code.to_lowercase(), tk.code.clone());
        kind_code_map.insert(tk.name.to_lowercase(), tk.code.clone());
    }

    // 3) 사이클 생성
    let mut cycles: Vec<DeskCycleDto> = Vec::new();
    let mut cycle_map = std::collections::HashMap::<String, String>::new();
    if let Some(cycle_list) = body.cycles {
        for c in cycle_list {
            if c.name.trim().is_empty() {
                continue;
            }
            let (_, Json(created)) = create_cycle(
                user.clone(),
                Path(project_id.clone()),
                State(state.clone()),
                Json(c),
            )
            .await?;
            cycle_map.insert(created.name.to_lowercase(), created.id.clone());
            cycles.push(created);
        }
    }

    // 4) 모듈 생성
    let mut modules: Vec<DeskModuleDto> = Vec::new();
    let mut module_map = std::collections::HashMap::<String, String>::new();
    if let Some(module_list) = body.modules {
        for m in module_list {
            if m.name.trim().is_empty() {
                continue;
            }
            let (_, Json(created)) = create_module(
                user.clone(),
                Path(project_id.clone()),
                State(state.clone()),
                Json(m),
            )
            .await?;
            module_map.insert(created.name.to_lowercase(), created.id.clone());
            modules.push(created);
        }
    }

    // 5) 라벨 생성
    let mut labels: Vec<DeskLabelDto> = Vec::new();
    let mut label_map = std::collections::HashMap::<String, String>::new();
    if let Some(label_list) = body.labels {
        for l in label_list {
            if l.name.trim().is_empty() {
                continue;
            }
            let (_, Json(created)) = create_label(
                user.clone(),
                Path(project_id.clone()),
                State(state.clone()),
                Json(l),
            )
            .await?;
            label_map.insert(created.name.to_lowercase(), created.id.clone());
            labels.push(created);
        }
    }

    // 6) 업무 일괄 생성
    let default_lane_id = lanes.first().map(|l| l.id.clone());
    let mut tasks: Vec<DeskTaskDto> = Vec::new();
    let mut title_to_task_id = std::collections::HashMap::<String, String>::new();
    let mut pending_relations: Vec<(String, Vec<String>, Vec<String>)> = Vec::new();
    if let Some(task_list) = body.tasks {
        for (idx, t) in task_list.into_iter().enumerate() {
            if t.title.trim().is_empty() {
                continue;
            }
            let blocked_by_titles = t.blocked_by_titles.unwrap_or_default();
            let relates_to_titles = t.relates_to_titles.unwrap_or_default();
            let lane_id = t
                .lane_name
                .as_deref()
                .and_then(|n| lane_map.get(&n.trim().to_lowercase()).cloned())
                .or_else(|| default_lane_id.clone());
            let module_id = t
                .module_name
                .as_deref()
                .and_then(|n| module_map.get(&n.trim().to_lowercase()).cloned());
            let module_name_fallback = if module_id.is_none() { t.module_name.clone() } else { None };
            let cycle_id = t
                .cycle_name
                .as_deref()
                .and_then(|n| cycle_map.get(&n.trim().to_lowercase()).cloned());
            let kind = t
                .kind
                .as_deref()
                .map(|k| {
                    kind_code_map
                        .get(&k.trim().to_lowercase())
                        .cloned()
                        .unwrap_or_else(|| k.trim().to_string())
                });
            let mut unresolved_label_names: Vec<String> = Vec::new();
            let label_ids = t.label_names.map(|names| {
                names
                    .into_iter()
                    .filter_map(|n| {
                        let trimmed = n.trim();
                        if trimmed.is_empty() {
                            return None;
                        }
                        if let Some(id) = label_map.get(&trimmed.to_lowercase()) {
                            Some(id.clone())
                        } else {
                            unresolved_label_names.push(trimmed.to_string());
                            None
                        }
                    })
                    .collect::<Vec<_>>()
            });
            let assignee_ids = match t.assignee_ids {
                Some(list) if !list.is_empty() => Some(list),
                _ => Some(vec![user.id.clone()]),
            };

            let (_, Json(mut created)) = create_task(
                user.clone(),
                Path(project_id.clone()),
                State(state.clone()),
                Json(CreateDeskTaskDto {
                    title: t.title,
                    lane_id,
                    notes: t.notes,
                    priority: t.priority,
                    kind,
                    due_date: t.due_date,
                    module_id,
                    module_name: module_name_fallback,
                    cycle_id,
                    label_ids,
                    label_names: if unresolved_label_names.is_empty() {
                        None
                    } else {
                        Some(unresolved_label_names)
                    },
                    assignee_ids,
                    attachments: t.attachments,
                    ..Default::default()
                }),
            )
            .await?;

            let desired_sort = t.sort_order.unwrap_or(idx as i32);
            sqlx::query("UPDATE `desk_tasks` SET `sort_order` = ? WHERE `id` = ?")
                .bind(desired_sort)
                .bind(&created.id)
                .execute(&state.db)
                .await?;
            created.sort_order = desired_sort;
            title_to_task_id.insert(created.title.trim().to_lowercase(), created.id.clone());
            if !blocked_by_titles.is_empty() || !relates_to_titles.is_empty() {
                pending_relations.push((created.id.clone(), blocked_by_titles, relates_to_titles));
            }
            tasks.push(created);
        }
    }

    // 6-1) 2-pass 선행/후행·연관 관계 일괄 등록
    for (task_id, blocked_by_titles, relates_to_titles) in pending_relations {
        for title_ref in blocked_by_titles {
            let key = title_ref.trim().to_lowercase();
            if key.is_empty() {
                continue;
            }
            let blocker_id = title_to_task_id.get(&key).ok_or_else(|| {
                AppError::BadRequest(format!("선행 업무 제목을 찾을 수 없습니다: {}", title_ref))
            })?;
            insert_task_relation_checked(&state, &user, blocker_id, &task_id, "blocks", true).await?;
        }
        for title_ref in relates_to_titles {
            let key = title_ref.trim().to_lowercase();
            if key.is_empty() {
                continue;
            }
            let rel_id = title_to_task_id.get(&key).ok_or_else(|| {
                AppError::BadRequest(format!("연관 업무 제목을 찾을 수 없습니다: {}", title_ref))
            })?;
            insert_task_relation_checked(&state, &user, &task_id, rel_id, "relates_to", true).await?;
        }
    }

    publish_desk_event(&project_id, "project_bootstrapped", &user.id);

    Ok((
        StatusCode::CREATED,
        Json(BootstrapDeskProjectResponse {
            project,
            lanes,
            task_kinds,
            cycles,
            modules,
            labels,
            tasks,
        }),
    ))
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskTaskRelationItemDto {
    pub id: String,
    pub source_task_id: String,
    pub target_task_id: String,
    pub relation_type: String,
    pub related_task_id: String,
    pub related_project_key: Option<String>,
    pub related_task_number: i32,
    pub related_title: String,
    pub related_status: String,
    pub related_archived: bool,
    pub created_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskTaskRelationsSummaryDto {
    pub blocking: Vec<DeskTaskRelationItemDto>,
    pub blocked_by: Vec<DeskTaskRelationItemDto>,
    pub relates_to: Vec<DeskTaskRelationItemDto>,
    pub has_open_blockers: bool,
    pub open_blocker_count: usize,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskTaskRelationDto {
    pub target_task_id: String,
    pub relation_type: Option<String>,
}

fn has_blocks_path(
    adj: &std::collections::HashMap<String, Vec<String>>,
    start: &str,
    goal: &str,
) -> bool {
    let mut stack = vec![start.to_string()];
    let mut visited = std::collections::HashSet::new();
    while let Some(curr) = stack.pop() {
        if curr == goal {
            return true;
        }
        if !visited.insert(curr.clone()) {
            continue;
        }
        if let Some(neighbors) = adj.get(&curr) {
            for next in neighbors {
                if !visited.contains(next) {
                    stack.push(next.clone());
                }
            }
        }
    }
    false
}

#[utoipa::path(
    get,
    path = "/api/desk/tasks/{id}/relations",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "업무 선행/후행/연관 관계 조회", body = DeskTaskRelationsSummaryDto))
)]
pub async fn list_task_relations(
    user: AuthUser,
    Path(task_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<DeskTaskRelationsSummaryDto>, AppError> {
    let task_row = sqlx::query("SELECT `project_id`, `tenant_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let project_id: String = task_row.get("project_id");
    let tenant_id: String = task_row.get("tenant_id");
    let _ = resolve_project_role(&state, &project_id, &user).await?;

    let rows = sqlx::query(
        "SELECT r.id, r.source_task_id, r.target_task_id, r.relation_type, r.created_at,
                CASE WHEN r.source_task_id = ? THEN t_tgt.id ELSE t_src.id END AS related_task_id,
                CASE WHEN r.source_task_id = ? THEN p_tgt.project_key ELSE p_src.project_key END AS related_project_key,
                CASE WHEN r.source_task_id = ? THEN t_tgt.task_number ELSE t_src.task_number END AS related_task_number,
                CASE WHEN r.source_task_id = ? THEN t_tgt.title ELSE t_src.title END AS related_title,
                CASE WHEN r.source_task_id = ? THEN t_tgt.status ELSE t_src.status END AS related_status,
                CASE WHEN r.source_task_id = ? THEN (t_tgt.archived_at IS NOT NULL) ELSE (t_src.archived_at IS NOT NULL) END AS related_archived
         FROM `task_relations` r
         INNER JOIN `desk_tasks` t_src ON t_src.id = r.source_task_id
         INNER JOIN `desk_projects` p_src ON p_src.id = t_src.project_id
         INNER JOIN `desk_tasks` t_tgt ON t_tgt.id = r.target_task_id
         INNER JOIN `desk_projects` p_tgt ON p_tgt.id = t_tgt.project_id
         WHERE r.tenant_id = ?
           AND (r.source_task_id = ? OR r.target_task_id = ?)
         ORDER BY r.created_at ASC",
    )
    .bind(&task_id)
    .bind(&task_id)
    .bind(&task_id)
    .bind(&task_id)
    .bind(&task_id)
    .bind(&task_id)
    .bind(&tenant_id)
    .bind(&task_id)
    .bind(&task_id)
    .fetch_all(&state.db)
    .await?;

    let mut blocking = Vec::new();
    let mut blocked_by = Vec::new();
    let mut relates_to = Vec::new();
    let mut open_blocker_count = 0usize;

    for r in rows {
        let source_task_id: String = r.get("source_task_id");
        let target_task_id: String = r.get("target_task_id");
        let relation_type: String = r.get("relation_type");
        let related_archived: bool = r.try_get::<i64, _>("related_archived").unwrap_or(0) != 0;
        let related_status: String = r.get("related_status");
        let item = DeskTaskRelationItemDto {
            id: r.get("id"),
            source_task_id: source_task_id.clone(),
            target_task_id: target_task_id.clone(),
            relation_type: relation_type.clone(),
            related_task_id: r.get("related_task_id"),
            related_project_key: r.try_get("related_project_key").ok(),
            related_task_number: r.get("related_task_number"),
            related_title: r.get("related_title"),
            related_status: related_status.clone(),
            related_archived,
            created_at: row_dt_iso(&r, "created_at"),
        };
        match relation_type.as_str() {
            "blocks" => {
                if source_task_id == task_id {
                    blocking.push(item);
                } else {
                    if !related_archived && related_status != "done" {
                        open_blocker_count += 1;
                    }
                    blocked_by.push(item);
                }
            }
            _ => relates_to.push(item),
        }
    }

    Ok(Json(DeskTaskRelationsSummaryDto {
        blocking,
        blocked_by,
        relates_to,
        has_open_blockers: open_blocker_count > 0,
        open_blocker_count,
    }))
}

async fn insert_task_relation_checked(
    state: &AppState,
    user: &AuthUser,
    source_task_id: &str,
    target_task_id: &str,
    relation_type: &str,
    ignore_duplicate: bool,
) -> Result<DeskTaskRelationItemDto, AppError> {
    let target_task_id = target_task_id.trim().to_string();
    if target_task_id.is_empty() {
        return Err(AppError::BadRequest("대상 업무 ID가 필요합니다.".to_string()));
    }
    if source_task_id == target_task_id {
        return Err(AppError::BadRequest("자기 자신을 참조할 수 없습니다.".to_string()));
    }
    if !matches!(relation_type, "blocks" | "relates_to") {
        return Err(AppError::BadRequest("유효하지 않은 관계 유형입니다. (blocks | relates_to)".to_string()));
    }

    let src_row = sqlx::query(
        "SELECT `project_id`, `tenant_id`, `archived_at` FROM `desk_tasks` WHERE `id` = ?",
    )
    .bind(source_task_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("원본 업무를 찾을 수 없습니다.".to_string()))?;
    let src_project_id: String = src_row.get("project_id");
    let src_tenant_id: String = src_row.get("tenant_id");
    let src_archived: Option<NaiveDateTime> = src_row.get("archived_at");

    let role = resolve_project_role(state, &src_project_id, user).await?;
    require_write_role(&role)?;
    require_project_not_archived(state, &src_project_id).await?;

    let tgt_row = sqlx::query(
        "SELECT t.`project_id`, t.`tenant_id`, t.`task_number`, t.`title`, t.`status`, t.`archived_at`, p.`project_key`
         FROM `desk_tasks` t
         INNER JOIN `desk_projects` p ON p.id = t.project_id
         WHERE t.`id` = ?",
    )
    .bind(&target_task_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::BadRequest("대상 업무를 찾을 수 없습니다.".to_string()))?;
    let tgt_project_id: String = tgt_row.get("project_id");
    let tgt_tenant_id: String = tgt_row.get("tenant_id");
    let tgt_archived: Option<NaiveDateTime> = tgt_row.get("archived_at");

    if src_tenant_id != tgt_tenant_id || src_project_id != tgt_project_id {
        return Err(AppError::BadRequest(
            "동일 테넌트 및 프로젝트 내의 업무만 연결할 수 있습니다.".to_string(),
        ));
    }
    if src_archived.is_some() || tgt_archived.is_some() {
        return Err(AppError::BadRequest(
            "보관된 업무에는 새 관계를 등록할 수 없습니다.".to_string(),
        ));
    }

    if relation_type == "blocks" {
        let edge_rows = sqlx::query(
            "SELECT r.`source_task_id`, r.`target_task_id`
             FROM `task_relations` r
             INNER JOIN `desk_tasks` s ON s.id = r.source_task_id
             WHERE r.`tenant_id` = ? AND s.`project_id` = ? AND r.`relation_type` = 'blocks'",
        )
        .bind(&src_tenant_id)
        .bind(&src_project_id)
        .fetch_all(&state.db)
        .await?;

        let mut adj: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
        for er in edge_rows {
            let s: String = er.get("source_task_id");
            let t: String = er.get("target_task_id");
            adj.entry(s).or_default().push(t);
        }
        if has_blocks_path(&adj, &target_task_id, source_task_id) {
            return Err(AppError::BadRequest(
                "순환 참조가 발생하여 선행/후행 관계를 등록할 수 없습니다.".to_string(),
            ));
        }
    }

    let id = uuid::Uuid::new_v4().to_string();
    let res = sqlx::query(
        "INSERT INTO `task_relations` (`id`, `tenant_id`, `source_task_id`, `target_task_id`, `relation_type`)
         VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&src_tenant_id)
    .bind(source_task_id)
    .bind(&target_task_id)
    .bind(relation_type)
    .execute(&state.db)
    .await;

    if let Err(e) = res {
        if let sqlx::Error::Database(ref db_err) = e {
            if db_err.code().as_deref() == Some("1062") {
                if ignore_duplicate {
                    return Ok(DeskTaskRelationItemDto {
                        id,
                        source_task_id: source_task_id.to_string(),
                        target_task_id: target_task_id.clone(),
                        relation_type: relation_type.to_string(),
                        related_task_id: target_task_id,
                        related_project_key: tgt_row.try_get("project_key").ok(),
                        related_task_number: tgt_row.get("task_number"),
                        related_title: tgt_row.get("title"),
                        related_status: tgt_row.get("status"),
                        related_archived: false,
                        created_at: Utc::now().to_rfc3339(),
                    });
                }
                return Err(AppError::BadRequest("이미 등록된 업무 관계입니다.".to_string()));
            }
        }
        return Err(e.into());
    }

    publish_desk_event(&src_project_id, "task.relation_created", &user.id);

    Ok(DeskTaskRelationItemDto {
        id,
        source_task_id: source_task_id.to_string(),
        target_task_id: target_task_id.clone(),
        relation_type: relation_type.to_string(),
        related_task_id: target_task_id,
        related_project_key: tgt_row.try_get("project_key").ok(),
        related_task_number: tgt_row.get("task_number"),
        related_title: tgt_row.get("title"),
        related_status: tgt_row.get("status"),
        related_archived: false,
        created_at: Utc::now().to_rfc3339(),
    })
}

#[utoipa::path(
    post,
    path = "/api/desk/tasks/{id}/relations",
    tag = "Desk",
    security(("bearerAuth" = [])),
    request_body = CreateDeskTaskRelationDto,
    responses((status = 201, description = "업무 관계 등록", body = DeskTaskRelationItemDto))
)]
pub async fn create_task_relation(
    user: AuthUser,
    Path(source_task_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<CreateDeskTaskRelationDto>,
) -> Result<(StatusCode, Json<DeskTaskRelationItemDto>), AppError> {
    let relation_type = body.relation_type.as_deref().unwrap_or("blocks").trim();
    let item = insert_task_relation_checked(
        &state,
        &user,
        &source_task_id,
        &body.target_task_id,
        relation_type,
        false,
    )
    .await?;
    Ok((StatusCode::CREATED, Json(item)))
}

#[utoipa::path(
    delete,
    path = "/api/desk/tasks/{id}/relations/{relation_id}",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "업무 관계 삭제"))
)]
pub async fn delete_task_relation(
    user: AuthUser,
    Path((task_id, relation_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let task_row = sqlx::query("SELECT `project_id`, `tenant_id` FROM `desk_tasks` WHERE `id` = ?")
        .bind(&task_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("업무를 찾을 수 없습니다.".to_string()))?;
    let project_id: String = task_row.get("project_id");
    let tenant_id: String = task_row.get("tenant_id");
    let role = resolve_project_role(&state, &project_id, &user).await?;
    require_write_role(&role)?;
    require_project_not_archived(&state, &project_id).await?;

    let affected = sqlx::query(
        "DELETE FROM `task_relations`
         WHERE `id` = ? AND `tenant_id` = ? AND (`source_task_id` = ? OR `target_task_id` = ?)",
    )
    .bind(&relation_id)
    .bind(&tenant_id)
    .bind(&task_id)
    .bind(&task_id)
    .execute(&state.db)
    .await?
    .rows_affected();

    if affected == 0 {
        return Err(AppError::NotFound("업무 관계를 찾을 수 없습니다.".to_string()));
    }

    publish_desk_event(&project_id, "task.relation_deleted", &user.id);
    Ok(StatusCode::NO_CONTENT)
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskProjectBlockerRefDto {
    pub task_id: String,
    pub project_key: String,
    pub task_number: i32,
    pub title: String,
    pub status: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskProjectBlockedTaskDto {
    pub task_id: String,
    pub project_key: String,
    pub task_number: i32,
    pub title: String,
    pub status: String,
    pub blockers: Vec<DeskProjectBlockerRefDto>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskProjectTopBlockerDto {
    pub task_id: String,
    pub project_key: String,
    pub task_number: i32,
    pub title: String,
    pub status: String,
    pub blocked_count: usize,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskProjectRelationsSummaryDto {
    pub project_id: String,
    pub blocked_task_count: usize,
    pub total_active_block_edges: usize,
    pub blocked_tasks: Vec<DeskProjectBlockedTaskDto>,
    pub top_blockers: Vec<DeskProjectTopBlockerDto>,
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/relations",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 내 활성 선행/후행 블로커 요약 조회", body = DeskProjectRelationsSummaryDto))
)]
pub async fn get_project_relations(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<DeskProjectRelationsSummaryDto>, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;

    let rows = sqlx::query(
        "SELECT r.source_task_id, r.target_task_id,
                s.task_number AS src_num, s.title AS src_title, s.status AS src_status, (s.archived_at IS NOT NULL) AS src_archived,
                t.task_number AS tgt_num, t.title AS tgt_title, t.status AS tgt_status, (t.archived_at IS NOT NULL) AS tgt_archived,
                p.project_key, p.tenant_id
         FROM `task_relations` r
         INNER JOIN `desk_tasks` s ON s.id = r.source_task_id
         INNER JOIN `desk_tasks` t ON t.id = r.target_task_id
         INNER JOIN `desk_projects` p ON p.id = s.project_id
         WHERE s.project_id = ? AND t.project_id = ? AND r.relation_type = 'blocks'
         ORDER BY t.task_number ASC, s.task_number ASC",
    )
    .bind(&project_id)
    .bind(&project_id)
    .fetch_all(&state.db)
    .await?;

    let mut blocked_map: std::collections::BTreeMap<String, DeskProjectBlockedTaskDto> =
        std::collections::BTreeMap::new();
    let mut blocker_counts: std::collections::HashMap<String, DeskProjectTopBlockerDto> =
        std::collections::HashMap::new();
    let mut total_active_block_edges = 0usize;

    for r in rows {
        let src_archived: bool = r.try_get::<i64, _>("src_archived").unwrap_or(0) != 0;
        let tgt_archived: bool = r.try_get::<i64, _>("tgt_archived").unwrap_or(0) != 0;
        let src_status: String = r.get("src_status");
        let tgt_status: String = r.get("tgt_status");
        if src_archived || tgt_archived || src_status == "done" || tgt_status == "done" {
            continue;
        }
        total_active_block_edges += 1;

        let src_id: String = r.get("source_task_id");
        let tgt_id: String = r.get("target_task_id");
        let pkey: String = r.get("project_key");
        let src_num: i32 = r.get("src_num");
        let tgt_num: i32 = r.get("tgt_num");
        let src_title: String = r.get("src_title");
        let tgt_title: String = r.get("tgt_title");

        let entry = blocked_map.entry(tgt_id.clone()).or_insert_with(|| DeskProjectBlockedTaskDto {
            task_id: tgt_id,
            project_key: pkey.clone(),
            task_number: tgt_num,
            title: tgt_title,
            status: tgt_status,
            blockers: Vec::new(),
        });
        entry.blockers.push(DeskProjectBlockerRefDto {
            task_id: src_id.clone(),
            project_key: pkey.clone(),
            task_number: src_num,
            title: src_title.clone(),
            status: src_status.clone(),
        });

        let top_entry = blocker_counts.entry(src_id.clone()).or_insert_with(|| DeskProjectTopBlockerDto {
            task_id: src_id,
            project_key: pkey,
            task_number: src_num,
            title: src_title,
            status: src_status,
            blocked_count: 0,
        });
        top_entry.blocked_count += 1;
    }

    let mut blocked_tasks: Vec<DeskProjectBlockedTaskDto> = blocked_map.into_values().collect();
    blocked_tasks.sort_by_key(|b| b.task_number);

    let mut top_blockers: Vec<DeskProjectTopBlockerDto> = blocker_counts.into_values().collect();
    top_blockers.sort_by(|a, b| b.blocked_count.cmp(&a.blocked_count).then(a.task_number.cmp(&b.task_number)));

    Ok(Json(DeskProjectRelationsSummaryDto {
        project_id,
        blocked_task_count: blocked_tasks.len(),
        total_active_block_edges,
        blocked_tasks,
        top_blockers,
    }))
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskProjectWorkflowEdgeDto {
    pub id: String,
    pub source_task_id: String,
    pub target_task_id: String,
    pub relation_type: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskProjectWorkflowDto {
    pub project_id: String,
    pub edges: Vec<DeskProjectWorkflowEdgeDto>,
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/workflow",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 워크플로우 전체 관계 엣지 조회 (완료 포함, 보관 제외)", body = DeskProjectWorkflowDto))
)]
pub async fn get_project_workflow(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<DeskProjectWorkflowDto>, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;

    let rows = sqlx::query(
        "SELECT r.id, r.source_task_id, r.target_task_id, r.relation_type
         FROM `task_relations` r
         INNER JOIN `desk_tasks` s ON s.id = r.source_task_id
         INNER JOIN `desk_tasks` t ON t.id = r.target_task_id
         WHERE s.project_id = ? AND t.project_id = ?
           AND s.archived_at IS NULL AND t.archived_at IS NULL
         ORDER BY r.created_at ASC",
    )
    .bind(&project_id)
    .bind(&project_id)
    .fetch_all(&state.db)
    .await?;

    let edges = rows
        .into_iter()
        .map(|r| DeskProjectWorkflowEdgeDto {
            id: r.get("id"),
            source_task_id: r.get("source_task_id"),
            target_task_id: r.get("target_task_id"),
            relation_type: r.get("relation_type"),
        })
        .collect();

    Ok(Json(DeskProjectWorkflowDto { project_id, edges }))
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskStatusCountsDto {
    pub backlog: i64,
    pub todo: i64,
    pub doing: i64,
    pub review: i64,
    pub blocked: i64,
    pub done: i64,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DeskProjectMetricsDto {
    pub project_id: String,
    pub total_tasks: i64,
    pub done_tasks: i64,
    pub status_counts: DeskStatusCountsDto,
    pub total_doing_seconds: i64,
    pub total_review_seconds: i64,
    pub total_blocked_seconds: i64,
    pub avg_cycle_time_seconds: i64,
    pub avg_review_time_seconds: i64,
    pub avg_blocked_time_seconds: i64,
    pub avg_lead_time_seconds: i64,
}

#[utoipa::path(
    get,
    path = "/api/desk/projects/{id}/metrics",
    tag = "Desk",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "프로젝트 상태 분포 및 Cycle/Review/Blocked 체류시간 집계", body = DeskProjectMetricsDto))
)]
pub async fn get_project_metrics(
    user: AuthUser,
    Path(project_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<DeskProjectMetricsDto>, AppError> {
    let _ = resolve_project_role(&state, &project_id, &user).await?;
    let task_rows = sqlx::query(
        "SELECT `id`, `status`, `created_at`, `completed_at`
         FROM `desk_tasks`
         WHERE `project_id` = ? AND `archived_at` IS NULL",
    )
    .bind(&project_id)
    .fetch_all(&state.db)
    .await?;

    let mut counts = DeskStatusCountsDto {
        backlog: 0,
        todo: 0,
        doing: 0,
        review: 0,
        blocked: 0,
        done: 0,
    };
    let mut task_meta: std::collections::HashMap<String, (String, i64, Option<i64>)> =
        std::collections::HashMap::with_capacity(task_rows.len());
    for r in &task_rows {
        let tid: String = r.get("id");
        let st: String = r.get("status");
        match st.as_str() {
            "backlog" => counts.backlog += 1,
            "todo" => counts.todo += 1,
            "doing" => counts.doing += 1,
            "review" => counts.review += 1,
            "blocked" => counts.blocked += 1,
            "done" => counts.done += 1,
            _ => counts.backlog += 1,
        }
        let created_ts = r
            .try_get::<Option<DateTime<Utc>>, _>("created_at")
            .ok()
            .flatten()
            .map(|d| d.timestamp())
            .or_else(|| {
                r.try_get::<Option<NaiveDateTime>, _>("created_at")
                    .ok()
                    .flatten()
                    .map(|n| DateTime::<Utc>::from_naive_utc_and_offset(n, Utc).timestamp())
            })
            .unwrap_or_else(|| Utc::now().timestamp());
        let completed_ts = r
            .try_get::<Option<DateTime<Utc>>, _>("completed_at")
            .ok()
            .flatten()
            .map(|d| d.timestamp())
            .or_else(|| {
                r.try_get::<Option<NaiveDateTime>, _>("completed_at")
                    .ok()
                    .flatten()
                    .map(|n| DateTime::<Utc>::from_naive_utc_and_offset(n, Utc).timestamp())
            });
        task_meta.insert(tid, (st, created_ts, completed_ts));
    }

    let change_rows = sqlx::query(
        "SELECT c.task_id, c.old_value, c.new_value, c.created_at
         FROM `desk_task_changes` c
         INNER JOIN `desk_tasks` t ON t.id = c.task_id
         WHERE t.project_id = ? AND t.archived_at IS NULL AND c.field = 'status_code'
         ORDER BY c.task_id ASC, c.created_at ASC",
    )
    .bind(&project_id)
    .fetch_all(&state.db)
    .await?;

    let mut logs_by_task: std::collections::HashMap<String, Vec<(String, String, i64)>> =
        std::collections::HashMap::new();
    for r in change_rows {
        let tid: String = r.get("task_id");
        let old_v: String = r.get::<Option<String>, _>("old_value").unwrap_or_default();
        let new_v: String = r.get::<Option<String>, _>("new_value").unwrap_or_default();
        let ts = r
            .try_get::<Option<DateTime<Utc>>, _>("created_at")
            .ok()
            .flatten()
            .map(|d| d.timestamp())
            .or_else(|| {
                r.try_get::<Option<NaiveDateTime>, _>("created_at")
                    .ok()
                    .flatten()
                    .map(|n| DateTime::<Utc>::from_naive_utc_and_offset(n, Utc).timestamp())
            })
            .unwrap_or_else(|| Utc::now().timestamp());
        logs_by_task.entry(tid).or_default().push((old_v, new_v, ts));
    }

    let now_ts = Utc::now().timestamp();
    let mut total_doing_seconds: i64 = 0;
    let mut total_review_seconds: i64 = 0;
    let mut total_blocked_seconds: i64 = 0;
    let mut total_lead_seconds: i64 = 0;
    let mut cycle_sample_count: i64 = 0;
    let mut review_sample_count: i64 = 0;
    let mut blocked_sample_count: i64 = 0;
    let mut lead_sample_count: i64 = 0;

    for (tid, (cur_status, created_ts, completed_ts)) in &task_meta {
        let end_ts = completed_ts.unwrap_or(now_ts).max(*created_ts);
        let mut t_doing: i64 = 0;
        let mut t_review: i64 = 0;
        let mut t_blocked: i64 = 0;
        let mut t_todo: i64 = 0;

        if let Some(logs) = logs_by_task.get(tid) {
            let mut cur_st = if !logs[0].0.is_empty() {
                logs[0].0.clone()
            } else {
                logs[0].1.clone()
            };
            let mut prev_ts = *created_ts;
            for (_old_v, new_v, ts) in logs {
                let delta = (*ts - prev_ts).max(0);
                match cur_st.as_str() {
                    "todo" => t_todo += delta,
                    "doing" => t_doing += delta,
                    "review" => t_review += delta,
                    "blocked" => t_blocked += delta,
                    _ => {}
                }
                cur_st = new_v.clone();
                prev_ts = *ts;
            }
            let tail = (end_ts - prev_ts).max(0);
            match cur_st.as_str() {
                "todo" => t_todo += tail,
                "doing" => t_doing += tail,
                "review" => t_review += tail,
                "blocked" => t_blocked += tail,
                _ => {}
            }
        } else {
            let delta = (end_ts - *created_ts).max(0);
            match cur_status.as_str() {
                "todo" => t_todo += delta,
                "doing" => t_doing += delta,
                "review" => t_review += delta,
                "blocked" => t_blocked += delta,
                _ => {}
            }
        }

        total_doing_seconds += t_doing;
        total_review_seconds += t_review;
        total_blocked_seconds += t_blocked;
        if t_doing + t_review > 0 {
            cycle_sample_count += 1;
        }
        if t_review > 0 {
            review_sample_count += 1;
        }
        if t_blocked > 0 {
            blocked_sample_count += 1;
        }
        let lead = t_todo + t_doing + t_review + t_blocked;
        if lead > 0 {
            total_lead_seconds += lead;
            lead_sample_count += 1;
        }
    }

    let total_tasks = task_meta.len() as i64;
    Ok(Json(DeskProjectMetricsDto {
        project_id,
        total_tasks,
        done_tasks: counts.done,
        status_counts: counts,
        total_doing_seconds,
        total_review_seconds,
        total_blocked_seconds,
        avg_cycle_time_seconds: if cycle_sample_count > 0 {
            (total_doing_seconds + total_review_seconds) / cycle_sample_count
        } else {
            0
        },
        avg_review_time_seconds: if review_sample_count > 0 {
            total_review_seconds / review_sample_count
        } else {
            0
        },
        avg_blocked_time_seconds: if blocked_sample_count > 0 {
            total_blocked_seconds / blocked_sample_count
        } else {
            0
        },
        avg_lead_time_seconds: if lead_sample_count > 0 {
            total_lead_seconds / lead_sample_count
        } else {
            0
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use axum::http::Request;
    use tower::ServiceExt;

    struct DeskTestEnv {
        app: axum::Router,
        db: sqlx::MySqlPool,
        jwt_secret: String,
        prefix: String,
    }

    impl DeskTestEnv {
        async fn try_new() -> Option<Self> {
            crate::config::load_dotenv();
            let cfg = crate::config::AppConfig::from_env();
            let opts = sqlx::mysql::MySqlConnectOptions::new()
                .host(&cfg.database.host)
                .port(cfg.database.port)
                .username(&cfg.database.username)
                .password(&cfg.database.password)
                .database(&cfg.database.database);
            let pool = match sqlx::mysql::MySqlPoolOptions::new()
                .max_connections(10)
                .acquire_timeout(std::time::Duration::from_secs(2))
                .connect_with(opts)
                .await
            {
                Ok(p) => p,
                Err(e) => {
                    eprintln!("[DBRD] DB connect skipped: {e}");
                    return None;
                }
            };
            if let Err(e) = crate::db::sync_schema(&pool).await {
                eprintln!("[DBRD] sync_schema failed: {e}");
                return None;
            }
            let crypto = std::sync::Arc::new(crate::crypto::CryptoService::new());
            let storage = std::sync::Arc::new(tokio::sync::RwLock::new(
                crate::services::storage::StorageService::from_db_or_env(
                    &pool,
                    &crypto,
                    &cfg.smtp.archive_dir,
                )
                .await,
            ));
            let (metrics_tx, _metrics_rx) = tokio::sync::mpsc::channel(64);
            let state = AppState {
                config: cfg.clone(),
                db: pool.clone(),
                redis: None,
                crypto,
                storage,
                metrics_tx,
            };
            let app = crate::routes::api_router().with_state(state);
            let prefix = format!("dbrd-{}", &uuid::Uuid::new_v4().to_string()[..8]);
            Some(Self {
                app,
                db: pool,
                jwt_secret: cfg.auth.jwt_secret,
                prefix,
            })
        }

        fn mint_jwt(&self, user_id: &str, tenant_id: &str, email: &str, role: &str) -> String {
            use crate::middleware::auth::JwtClaims;
            use jsonwebtoken::{encode, EncodingKey, Header};
            let claims = JwtClaims {
                sub: user_id.to_string(),
                tenant_id: tenant_id.to_string(),
                email: email.to_string(),
                role: role.to_string(),
                exp: (Utc::now() + chrono::Duration::hours(1)).timestamp() as usize,
                is_mcp: false,
                scopes: Vec::new(),
                client_id: None,
            };
            encode(
                &Header::default(),
                &claims,
                &EncodingKey::from_secret(self.jwt_secret.as_bytes()),
            )
            .expect("JWT encode failed")
        }

        async fn seed_user(&self, tag: &str, tenant_id: &str) -> (String, String) {
            let uid = format!("{}-u-{}", self.prefix, tag);
            let email = format!("{}-{}@test.local", self.prefix, tag);
            sqlx::query(
                "INSERT INTO `user` (`id`, `tenant_id`, `email`, `password_hash`, `name`, `role`, `is_active`)
                 VALUES (?, ?, ?, 'hash', ?, 'USER', TRUE)",
            )
            .bind(&uid)
            .bind(tenant_id)
            .bind(&email)
            .bind(format!("Test {}", tag))
            .execute(&self.db)
            .await
            .expect("seed user");
            let tok = self.mint_jwt(&uid, tenant_id, &email, "USER");
            (uid, tok)
        }

        async fn send_json(
            &self,
            method: axum::http::Method,
            path: &str,
            token: &str,
            body: Option<serde_json::Value>,
        ) -> (StatusCode, serde_json::Value) {
            let builder = Request::builder()
                .method(method)
                .uri(path)
                .header("Authorization", format!("Bearer {token}"))
                .header("Content-Type", "application/json");
            let req_body = match body {
                Some(b) => Body::from(b.to_string()),
                None => Body::empty(),
            };
            let req = builder.body(req_body).unwrap();
            let resp = self.app.clone().oneshot(req).await.unwrap();
            let status = resp.status();
            let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX)
                .await
                .unwrap();
            let json = serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null);
            (status, json)
        }

        async fn cleanup(&self) {
            let pattern = format!("{}%", self.prefix);
            let _ = sqlx::query("DELETE FROM `desk_projects` WHERE `id` LIKE ? OR `owner_id` LIKE ?")
                .bind(&pattern)
                .bind(&pattern)
                .execute(&self.db)
                .await;
            let _ = sqlx::query("DELETE FROM `user` WHERE `id` LIKE ?")
                .bind(&pattern)
                .execute(&self.db)
                .await;
        }
    }

    #[tokio::test]
    async fn test_db_integration_dbrd1_sort_order_and_backfill() {
        let Some(env) = DeskTestEnv::try_new().await else {
            return;
        };
        let (_uid, tok) = env.seed_user("1", crate::db::DEFAULT_TENANT_ID).await;

        let key = format!("T{}", &env.prefix[env.prefix.len() - 4..].to_ascii_uppercase());
        let (status, proj) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/projects/bootstrap",
                &tok,
                Some(serde_json::json!({
                    "name": format!("{} Project", env.prefix),
                    "projectKey": key,
                    "cycles": [
                        { "name": "Cycle 1", "startDate": "2026-01-01", "endDate": "2026-01-14" },
                        { "name": "Cycle 2", "startDate": "2026-01-15", "endDate": "2026-01-28" },
                        { "name": "Cycle 3", "startDate": "2026-02-01", "endDate": "2026-02-14" }
                    ],
                    "modules": [
                        { "name": "Mod A" },
                        { "name": "Mod B" }
                    ],
                    "labels": [
                        { "name": "Lbl 1" },
                        { "name": "Lbl 2" }
                    ]
                })),
            )
            .await;
        assert_eq!(status, StatusCode::CREATED, "bootstrap failed: {proj}");
        let pid = proj["project"]["id"].as_str().unwrap().to_string();

        let (st, cycles) = env
            .send_json(axum::http::Method::GET, &format!("/desk/projects/{pid}/cycles"), &tok, None)
            .await;
        assert_eq!(st, StatusCode::OK);
        let c_arr = cycles.as_array().unwrap();
        assert_eq!(c_arr.len(), 3);
        assert_eq!(c_arr[0]["name"], "Cycle 1");
        assert_eq!(c_arr[0]["sortOrder"], 0);
        assert_eq!(c_arr[1]["name"], "Cycle 2");
        assert_eq!(c_arr[1]["sortOrder"], 1);
        assert_eq!(c_arr[2]["name"], "Cycle 3");
        assert_eq!(c_arr[2]["sortOrder"], 2);

        // Simulate legacy all-zero sort_order and verify backfill_desk_sort_orders fixes it
        sqlx::query("UPDATE `desk_cycles` SET `sort_order` = 0 WHERE `project_id` = ?")
            .bind(&pid)
            .execute(&env.db)
            .await
            .unwrap();
        crate::db::sync_schema(&env.db).await.unwrap();

        let (st2, cycles2) = env
            .send_json(axum::http::Method::GET, &format!("/desk/projects/{pid}/cycles"), &tok, None)
            .await;
        assert_eq!(st2, StatusCode::OK);
        let c2 = cycles2.as_array().unwrap();
        assert_eq!(c2[0]["sortOrder"], 0);
        assert_eq!(c2[1]["sortOrder"], 1);
        assert_eq!(c2[2]["sortOrder"], 2);

        env.cleanup().await;
    }

    #[tokio::test]
    async fn test_db_integration_dbrd2_filters_pagination_compact() {
        let Some(env) = DeskTestEnv::try_new().await else {
            return;
        };
        let (uid1, tok1) = env.seed_user("a", crate::db::DEFAULT_TENANT_ID).await;
        let (uid2, _tok2) = env.seed_user("b", crate::db::DEFAULT_TENANT_ID).await;

        let key = format!("F{}", &env.prefix[env.prefix.len() - 4..].to_ascii_uppercase());
        let (st, proj) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/projects/bootstrap",
                &tok1,
                Some(serde_json::json!({
                    "name": format!("{} Filter", env.prefix),
                    "projectKey": key,
                    "visibility": "tenant"
                })),
            )
            .await;
        assert_eq!(st, StatusCode::CREATED);
        let pid = proj["project"]["id"].as_str().unwrap().to_string();

        let (mst, mres) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/projects/{pid}/members"),
                &tok1,
                Some(serde_json::json!({ "userId": uid2, "role": "member" })),
            )
            .await;
        assert_eq!(mst, StatusCode::OK, "add member failed: {mres}");

        let long_notes = "Very long body notes ".repeat(50);
        for i in 1..=3 {
            let assignees = if i <= 2 { vec![uid1.clone()] } else { vec![uid2.clone()] };
            let (cst, created) = env
                .send_json(
                    axum::http::Method::POST,
                    &format!("/desk/projects/{pid}/tasks"),
                    &tok1,
                    Some(serde_json::json!({
                        "title": format!("Alpha task {i}"),
                        "notes": long_notes,
                        "assigneeIds": assignees
                    })),
                )
                .await;
            assert_eq!(cst, StatusCode::CREATED, "create task failed: {created}");
        }

        // Test query + assigneeId + pagination + limit clamping
        let (pst, paged) = env
            .send_json(
                axum::http::Method::GET,
                &format!("/desk/projects/{pid}/tasks/paged?query=%20Alpha%20&assigneeId={uid1}&limit=1&offset=0&compact=true"),
                &tok1,
                None,
            )
            .await;
        assert_eq!(pst, StatusCode::OK, "paged failed: {paged}");
        assert_eq!(paged["total"], 2);
        assert_eq!(paged["limit"], 1);
        assert_eq!(paged["offset"], 0);
        assert_eq!(paged["hasMore"], true);
        let items = paged["items"].as_array().unwrap();
        assert_eq!(items.len(), 1);
        assert!(items[0].get("notes").is_none(), "compact mode must exclude notes");
        assert!(items[0].get("projectKey").is_some());
        assert!(items[0].get("assigneeIds").is_some());

        // Test limit upper bound clamp (999 -> 200)
        let (lst, clamped) = env
            .send_json(
                axum::http::Method::GET,
                &format!("/desk/projects/{pid}/tasks/paged?limit=999"),
                &tok1,
                None,
            )
            .await;
        assert_eq!(lst, StatusCode::OK);
        assert_eq!(clamped["limit"], 200);
        assert_eq!(clamped["total"], 3);
        assert_eq!(clamped["hasMore"], false);

        env.cleanup().await;
    }

    #[tokio::test]
    async fn test_db_integration_dbrd3_status_enum_and_metrics() {
        let Some(env) = DeskTestEnv::try_new().await else {
            return;
        };
        let (_uid, tok) = env.seed_user("s3", crate::db::DEFAULT_TENANT_ID).await;
        let key = format!("S{}", &env.prefix[env.prefix.len() - 4..].to_ascii_uppercase());
        let (st, proj) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/projects/bootstrap",
                &tok,
                Some(serde_json::json!({
                    "name": format!("{} Status", env.prefix),
                    "projectKey": key
                })),
            )
            .await;
        assert_eq!(st, StatusCode::CREATED);
        let pid = proj["project"]["id"].as_str().unwrap().to_string();
        let lanes = proj["lanes"].as_array().unwrap();
        let review_lane = lanes.iter().find(|l| l["name"] == "리뷰/QA").unwrap();
        let blocked_lane = lanes.iter().find(|l| l["name"] == "보류(이슈)").unwrap();
        assert_eq!(review_lane["status"], "review");
        assert_eq!(blocked_lane["status"], "blocked");

        let review_lane_id = review_lane["id"].as_str().unwrap();
        let blocked_lane_id = blocked_lane["id"].as_str().unwrap();
        let (t1_st, t1) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/projects/{pid}/tasks"),
                &tok,
                Some(serde_json::json!({ "title": "Blocked task", "laneId": blocked_lane_id })),
            )
            .await;
        assert_eq!(t1_st, StatusCode::CREATED);
        assert_eq!(t1["status"], "blocked");

        let t1_id = t1["id"].as_str().unwrap();
        // Move task to review lane -> status syncs to review and logs status_code change
        let (mv_st, mv) = env
            .send_json(
                axum::http::Method::PATCH,
                &format!("/desk/tasks/{t1_id}"),
                &tok,
                Some(serde_json::json!({ "laneId": review_lane_id })),
            )
            .await;
        assert_eq!(mv_st, StatusCode::OK);
        assert_eq!(mv["status"], "review");

        let (m_st, metrics) = env
            .send_json(axum::http::Method::GET, &format!("/desk/projects/{pid}/metrics"), &tok, None)
            .await;
        assert_eq!(m_st, StatusCode::OK);
        assert_eq!(metrics["statusCounts"]["review"], 1);
        assert_eq!(metrics["statusCounts"]["blocked"], 0);

        env.cleanup().await;
    }

    #[tokio::test]
    async fn test_db_integration_dbrd4_task_relations_and_dag() {
        let Some(env) = DeskTestEnv::try_new().await else {
            return;
        };
        let (_uid, tok) = env.seed_user("r4", crate::db::DEFAULT_TENANT_ID).await;
        let key1 = format!("R{}", &env.prefix[env.prefix.len() - 4..].to_ascii_uppercase());
        let key2 = format!("X{}", &env.prefix[env.prefix.len() - 4..].to_ascii_uppercase());

        let (_, p1) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/projects/bootstrap",
                &tok,
                Some(serde_json::json!({ "name": format!("{} R1", env.prefix), "projectKey": key1 })),
            )
            .await;
        let (_, p2) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/projects/bootstrap",
                &tok,
                Some(serde_json::json!({ "name": format!("{} R2", env.prefix), "projectKey": key2 })),
            )
            .await;
        let pid1 = p1["project"]["id"].as_str().unwrap().to_string();
        let pid2 = p2["project"]["id"].as_str().unwrap().to_string();
        let done_lane1 = p1["lanes"]
            .as_array()
            .unwrap()
            .iter()
            .find(|l| l["status"] == "done")
            .unwrap()["id"]
            .as_str()
            .unwrap()
            .to_string();

        let (_, ta) = env.send_json(axum::http::Method::POST, &format!("/desk/projects/{pid1}/tasks"), &tok, Some(serde_json::json!({ "title": "Task A" }))).await;
        let (_, tb) = env.send_json(axum::http::Method::POST, &format!("/desk/projects/{pid1}/tasks"), &tok, Some(serde_json::json!({ "title": "Task B" }))).await;
        let (_, tc) = env.send_json(axum::http::Method::POST, &format!("/desk/projects/{pid1}/tasks"), &tok, Some(serde_json::json!({ "title": "Task C" }))).await;
        let (_, td) = env.send_json(axum::http::Method::POST, &format!("/desk/projects/{pid2}/tasks"), &tok, Some(serde_json::json!({ "title": "Task D" }))).await;

        let a_id = ta["id"].as_str().unwrap();
        let b_id = tb["id"].as_str().unwrap();
        let c_id = tc["id"].as_str().unwrap();
        let d_id = td["id"].as_str().unwrap();

        // A blocks B, B blocks C
        let (s1, _) = env.send_json(axum::http::Method::POST, &format!("/desk/tasks/{a_id}/relations"), &tok, Some(serde_json::json!({ "targetTaskId": b_id, "relationType": "blocks" }))).await;
        assert_eq!(s1, StatusCode::CREATED);
        let (s2, _) = env.send_json(axum::http::Method::POST, &format!("/desk/tasks/{b_id}/relations"), &tok, Some(serde_json::json!({ "targetTaskId": c_id, "relationType": "blocks" }))).await;
        assert_eq!(s2, StatusCode::CREATED);

        // Cycle C blocks A -> 400
        let (cyc_st, _) = env.send_json(axum::http::Method::POST, &format!("/desk/tasks/{c_id}/relations"), &tok, Some(serde_json::json!({ "targetTaskId": a_id, "relationType": "blocks" }))).await;
        assert_eq!(cyc_st, StatusCode::BAD_REQUEST);

        // Self-reference -> 400
        let (self_st, _) = env.send_json(axum::http::Method::POST, &format!("/desk/tasks/{a_id}/relations"), &tok, Some(serde_json::json!({ "targetTaskId": a_id, "relationType": "blocks" }))).await;
        assert_eq!(self_st, StatusCode::BAD_REQUEST);

        // Cross-project -> 400
        let (cross_st, _) = env.send_json(axum::http::Method::POST, &format!("/desk/tasks/{a_id}/relations"), &tok, Some(serde_json::json!({ "targetTaskId": d_id, "relationType": "blocks" }))).await;
        assert_eq!(cross_st, StatusCode::BAD_REQUEST);

        // Check C's relations -> hasOpenBlockers = true
        let (g_st, rels) = env.send_json(axum::http::Method::GET, &format!("/desk/tasks/{c_id}/relations"), &tok, None).await;
        assert_eq!(g_st, StatusCode::OK);
        assert_eq!(rels["hasOpenBlockers"], true);
        assert_eq!(rels["openBlockerCount"], 1);

        // Complete B -> C's hasOpenBlockers = false
        let (done_st, _) = env.send_json(axum::http::Method::PATCH, &format!("/desk/tasks/{b_id}"), &tok, Some(serde_json::json!({ "laneId": done_lane1 }))).await;
        assert_eq!(done_st, StatusCode::OK);
        let (_, rels2) = env.send_json(axum::http::Method::GET, &format!("/desk/tasks/{c_id}/relations"), &tok, None).await;
        assert_eq!(rels2["hasOpenBlockers"], false);
        assert_eq!(rels2["openBlockerCount"], 0);

        env.cleanup().await;
    }

    #[tokio::test]
    async fn test_db_integration_dbrd5_e2e_regression_and_payload_reduction() {
        let Some(env) = DeskTestEnv::try_new().await else {
            return;
        };
        let (uid, tok) = env.seed_user("e2e", crate::db::DEFAULT_TENANT_ID).await;
        let key = format!("E{}", &env.prefix[env.prefix.len() - 4..].to_ascii_uppercase());

        let (st, proj) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/projects/bootstrap",
                &tok,
                Some(serde_json::json!({
                    "name": format!("{} E2E", env.prefix),
                    "projectKey": key,
                    "cycles": [
                        { "name": "Cycle 1", "startDate": "2026-01-01", "endDate": "2026-01-14" },
                        { "name": "Cycle 2", "startDate": "2026-01-15", "endDate": "2026-01-28" }
                    ],
                    "modules": [{ "name": "Core" }],
                    "labels": [{ "name": "P0" }]
                })),
            )
            .await;
        assert_eq!(st, StatusCode::CREATED);
        let pid = proj["project"]["id"].as_str().unwrap().to_string();
        let lanes = proj["lanes"].as_array().unwrap();
        let blocked_lane = lanes.iter().find(|l| l["status"] == "blocked").unwrap()["id"].as_str().unwrap().to_string();
        let review_lane = lanes.iter().find(|l| l["status"] == "review").unwrap()["id"].as_str().unwrap().to_string();
        let done_lane = lanes.iter().find(|l| l["status"] == "done").unwrap()["id"].as_str().unwrap().to_string();

        let rich_notes = "<p><strong>현상</strong>: 상세 본문 테스트 데이터.</p>".repeat(20);
        let mut task_ids = Vec::new();
        for i in 1..=10 {
            let (_, t) = env
                .send_json(
                    axum::http::Method::POST,
                    &format!("/desk/projects/{pid}/tasks"),
                    &tok,
                    Some(serde_json::json!({
                        "title": format!("Regression Task {i}"),
                        "notes": rich_notes,
                        "assigneeIds": [uid]
                    })),
                )
                .await;
            task_ids.push(t["id"].as_str().unwrap().to_string());
        }

        // Full vs compact payload size comparison
        let (_, full_res) = env
            .send_json(
                axum::http::Method::GET,
                &format!("/desk/projects/{pid}/tasks/paged?limit=50&compact=false"),
                &tok,
                None,
            )
            .await;
        let (_, compact_res) = env
            .send_json(
                axum::http::Method::GET,
                &format!("/desk/projects/{pid}/tasks/paged?limit=50&compact=true"),
                &tok,
                None,
            )
            .await;
        let full_bytes = full_res.to_string().len();
        let compact_bytes = compact_res.to_string().len();
        assert!(
            compact_bytes * 2 < full_bytes,
            "expected >=50% reduction, full={full_bytes}, compact={compact_bytes}"
        );

        // Status transitions + relation + comment
        let t0 = &task_ids[0];
        let t1 = &task_ids[1];
        env.send_json(axum::http::Method::PATCH, &format!("/desk/tasks/{t0}"), &tok, Some(serde_json::json!({ "laneId": blocked_lane }))).await;
        env.send_json(axum::http::Method::PATCH, &format!("/desk/tasks/{t0}"), &tok, Some(serde_json::json!({ "laneId": review_lane }))).await;
        env.send_json(axum::http::Method::PATCH, &format!("/desk/tasks/{t0}"), &tok, Some(serde_json::json!({ "laneId": done_lane }))).await;

        let (r_st, _) = env.send_json(axum::http::Method::POST, &format!("/desk/tasks/{t0}/relations"), &tok, Some(serde_json::json!({ "targetTaskId": t1, "relationType": "blocks" }))).await;
        assert_eq!(r_st, StatusCode::CREATED);
        let (cyc_st, _) = env.send_json(axum::http::Method::POST, &format!("/desk/tasks/{t1}/relations"), &tok, Some(serde_json::json!({ "targetTaskId": t0, "relationType": "blocks" }))).await;
        assert_eq!(cyc_st, StatusCode::BAD_REQUEST);

        let (c_st, _) = env.send_json(axum::http::Method::POST, &format!("/desk/tasks/{t0}/comments"), &tok, Some(serde_json::json!({ "content": "E2E regression ok" }))).await;
        assert_eq!(c_st, StatusCode::CREATED);

        let (m_st, metrics) = env.send_json(axum::http::Method::GET, &format!("/desk/projects/{pid}/metrics"), &tok, None).await;
        assert_eq!(m_st, StatusCode::OK);
        assert_eq!(metrics["doneTasks"], 1);

        env.cleanup().await;
    }

    #[tokio::test]
    async fn test_db_integration_dbrd8_delete_archived_task() {
        let Some(env) = DeskTestEnv::try_new().await else {
            return;
        };
        let (_uid, tok) = env.seed_user("d8", crate::db::DEFAULT_TENANT_ID).await;
        let (_uid2, tok2) = env.seed_user("d8v", crate::db::DEFAULT_TENANT_ID).await;
        let key = format!("D{}", &env.prefix[env.prefix.len() - 4..].to_ascii_uppercase());

        let (_, proj) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/projects/bootstrap",
                &tok,
                Some(serde_json::json!({
                    "name": format!("{} DeleteTask", env.prefix),
                    "projectKey": key
                })),
            )
            .await;
        let pid = proj["project"]["id"].as_str().unwrap().to_string();

        let (cst, created) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/projects/{pid}/tasks"),
                &tok,
                Some(serde_json::json!({ "title": "To delete" })),
            )
            .await;
        assert_eq!(cst, StatusCode::CREATED);
        let tid = created["id"].as_str().unwrap();

        // Active (non-archived) task cannot be deleted -> 400
        let (bad_st, _) = env
            .send_json(axum::http::Method::DELETE, &format!("/desk/tasks/{tid}"), &tok, None)
            .await;
        assert_eq!(bad_st, StatusCode::BAD_REQUEST);

        // Archive task
        let (arch_st, _) = env
            .send_json(axum::http::Method::POST, &format!("/desk/tasks/{tid}/archive"), &tok, None)
            .await;
        assert_eq!(arch_st, StatusCode::OK);

        // Non-member cannot delete -> 403/404
        let (unauth_st, _) = env
            .send_json(axum::http::Method::DELETE, &format!("/desk/tasks/{tid}"), &tok2, None)
            .await;
        assert!(unauth_st == StatusCode::FORBIDDEN || unauth_st == StatusCode::NOT_FOUND);

        // Owner deletes archived task -> 204
        let (del_st, _) = env
            .send_json(axum::http::Method::DELETE, &format!("/desk/tasks/{tid}"), &tok, None)
            .await;
        assert_eq!(del_st, StatusCode::NO_CONTENT);

        // Second delete -> 404
        let (nf_st, _) = env
            .send_json(axum::http::Method::DELETE, &format!("/desk/tasks/{tid}"), &tok, None)
            .await;
        assert_eq!(nf_st, StatusCode::NOT_FOUND);

        env.cleanup().await;
    }

    #[tokio::test]
    async fn test_db_integration_dbrd11_mcp_auto_relations() {
        let Some(env) = DeskTestEnv::try_new().await else {
            return;
        };
        let (_uid, tok) = env.seed_user("r11", crate::db::DEFAULT_TENANT_ID).await;
        let key = format!("M{}", &env.prefix[env.prefix.len() - 4..].to_ascii_uppercase());

        // 1. Bootstrap with blockedByTitles & relatesToTitles
        let (bst, proj) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/projects/bootstrap",
                &tok,
                Some(serde_json::json!({
                    "name": format!("{} AutoRel", env.prefix),
                    "projectKey": key,
                    "tasks": [
                        { "title": "Task Step 1" },
                        { "title": "Task Step 2", "blockedByTitles": ["Task Step 1"], "relatesToTitles": ["Task Step 1"] }
                    ]
                })),
            )
            .await;
        assert_eq!(bst, StatusCode::CREATED, "bootstrap failed: {proj}");
        let pid = proj["project"]["id"].as_str().unwrap();
        let t1_id = proj["tasks"][0]["id"].as_str().unwrap();
        let t2_id = proj["tasks"][1]["id"].as_str().unwrap();

        let (rst, rels) = env
            .send_json(axum::http::Method::GET, &format!("/desk/tasks/{t2_id}/relations"), &tok, None)
            .await;
        assert_eq!(rst, StatusCode::OK);
        assert_eq!(rels["hasOpenBlockers"], true);
        assert_eq!(rels["openBlockerCount"], 1);
        assert_eq!(rels["relatesTo"].as_array().unwrap().len(), 1);

        // 2. create_task with blockedByTaskIds
        let (cst, t3) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/projects/{pid}/tasks"),
                &tok,
                Some(serde_json::json!({
                    "title": "Task Step 3",
                    "blockedByTaskIds": [t2_id],
                    "relatesToTaskIds": [t1_id]
                })),
            )
            .await;
        assert_eq!(cst, StatusCode::CREATED, "create_task failed: {t3}");
        let t3_id = t3["id"].as_str().unwrap();
        let (_, rels3) = env
            .send_json(axum::http::Method::GET, &format!("/desk/tasks/{t3_id}/relations"), &tok, None)
            .await;
        assert_eq!(rels3["hasOpenBlockers"], true);
        assert_eq!(rels3["blockedBy"][0]["relatedTaskId"], t2_id);

        // 3. Bootstrap with cycle -> 400
        let key2 = format!("C{}", &env.prefix[env.prefix.len() - 4..].to_ascii_uppercase());
        let (cyc_st, _) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/projects/bootstrap",
                &tok,
                Some(serde_json::json!({
                    "name": format!("{} Cycle", env.prefix),
                    "projectKey": key2,
                    "tasks": [
                        { "title": "A", "blockedByTitles": ["B"] },
                        { "title": "B", "blockedByTitles": ["A"] }
                    ]
                })),
            )
            .await;
        assert_eq!(cyc_st, StatusCode::BAD_REQUEST);

        env.cleanup().await;
    }

    #[tokio::test]
    async fn test_db_integration_dbrd13_and_dbrd14_auto_assignee_and_metadata() {
        let Some(env) = DeskTestEnv::try_new().await else {
            return;
        };
        let (uid, tok) = env.seed_user("r14", crate::db::DEFAULT_TENANT_ID).await;
        let key = format!("A{}", &env.prefix[env.prefix.len() - 4..].to_ascii_uppercase());

        // DBRD-13 + DBRD-14: bootstrap_project auto-assigns caller & creates undeclared module/label
        let (bst, proj) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/projects/bootstrap",
                &tok,
                Some(serde_json::json!({
                    "name": format!("{} AutoMeta", env.prefix),
                    "projectKey": key,
                    "tasks": [
                        {
                            "title": "Auto Task 1",
                            "moduleName": "UndeclaredModule",
                            "labelNames": ["UndeclaredLabel"]
                        }
                    ]
                })),
            )
            .await;
        assert_eq!(bst, StatusCode::CREATED, "bootstrap failed: {proj}");
        let pid = proj["project"]["id"].as_str().unwrap();
        let t0 = &proj["tasks"][0];
        assert_eq!(t0["assigneeIds"][0], uid);
        assert!(t0["moduleId"].as_str().is_some());
        assert_eq!(t0["labelIds"].as_array().unwrap().len(), 1);

        // DBRD-14: create_task with kindName, moduleName, labelNames
        let (cst, t2) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/projects/{pid}/tasks"),
                &tok,
                Some(serde_json::json!({
                    "title": "Auto Task 2",
                    "kindName": "인프라",
                    "moduleName": "NewMod",
                    "labelNames": ["NewLbl", "UndeclaredLabel"]
                })),
            )
            .await;
        assert_eq!(cst, StatusCode::CREATED, "create_task failed: {t2}");
        assert!(t2["kind"].as_str().unwrap().starts_with("custom_"));
        assert!(t2["moduleId"].as_str().is_some());
        assert_eq!(t2["labelIds"].as_array().unwrap().len(), 2);

        // Verify labels weren't duplicated
        let (_, lbls) = env
            .send_json(axum::http::Method::GET, &format!("/desk/projects/{pid}/labels"), &tok, None)
            .await;
        assert_eq!(lbls.as_array().unwrap().len(), 2);
        assert_eq!(lbls[0]["color"], "#0071e3");

        // DBRD-20: update_task with labelNames only (preserves existing + creates Korean >27 chars label), kindName, moduleName
        let t2_id = t2["id"].as_str().unwrap();
        let long_ko_label = "한국어긴라벨테스트이름삼십자이상정상등록검증라벨입니다";
        assert!(long_ko_label.chars().count() <= 80 && long_ko_label.len() > 80);
        let (ust, t2_upd) = env
            .send_json(
                axum::http::Method::PATCH,
                &format!("/desk/tasks/{t2_id}"),
                &tok,
                Some(serde_json::json!({
                    "kindName": "보안",
                    "moduleName": "UpdatedMod",
                    "labelNames": [long_ko_label, "NewLbl"]
                })),
            )
            .await;
        assert_eq!(ust, StatusCode::OK, "update_task failed: {t2_upd}");
        assert!(t2_upd["kind"].as_str().unwrap().starts_with("custom_"));
        assert_ne!(t2_upd["moduleId"], t2["moduleId"]);
        assert_eq!(t2_upd["labelIds"].as_array().unwrap().len(), 3);

        // Verify labelIds + labelNames together replaces with resolved union
        let existing_lbl_id = t2_upd["labelIds"][0].as_str().unwrap().to_string();
        let (ust2, t2_rep) = env
            .send_json(
                axum::http::Method::PATCH,
                &format!("/desk/tasks/{t2_id}"),
                &tok,
                Some(serde_json::json!({
                    "labelIds": [existing_lbl_id],
                    "labelNames": ["ReplacedLbl"]
                })),
            )
            .await;
        assert_eq!(ust2, StatusCode::OK, "update_task replace failed: {t2_rep}");
        assert_eq!(t2_rep["labelIds"].as_array().unwrap().len(), 2);

        env.cleanup().await;
    }

    #[tokio::test]
    async fn test_db_integration_dbrd15_project_relations_summary() {
        let Some(env) = DeskTestEnv::try_new().await else {
            return;
        };
        let (_uid, tok) = env.seed_user("r15", crate::db::DEFAULT_TENANT_ID).await;
        let key = format!("O{}", &env.prefix[env.prefix.len() - 4..].to_ascii_uppercase());

        let (_, proj) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/projects/bootstrap",
                &tok,
                Some(serde_json::json!({
                    "name": format!("{} OverviewRel", env.prefix),
                    "projectKey": key,
                    "tasks": [
                        { "title": "Blocker 1" },
                        { "title": "Blocked A", "blockedByTitles": ["Blocker 1"] },
                        { "title": "Blocked B", "blockedByTitles": ["Blocker 1"] }
                    ]
                })),
            )
            .await;
        let pid = proj["project"]["id"].as_str().unwrap();
        let blocker_id = proj["tasks"][0]["id"].as_str().unwrap();
        let done_lane = proj["lanes"].as_array().unwrap().iter().find(|l| l["status"] == "done").unwrap()["id"].as_str().unwrap();

        let (st, summary) = env
            .send_json(axum::http::Method::GET, &format!("/desk/projects/{pid}/relations"), &tok, None)
            .await;
        assert_eq!(st, StatusCode::OK);
        assert_eq!(summary["blockedTaskCount"], 2);
        assert_eq!(summary["totalActiveBlockEdges"], 2);
        assert_eq!(summary["topBlockers"][0]["blockedCount"], 2);

        // DBRD-19: list_tasks / compact include hasOpenBlockers & openBlockerCount
        let (lst, paged) = env
            .send_json(
                axum::http::Method::GET,
                &format!("/desk/projects/{pid}/tasks/paged?compact=true"),
                &tok,
                None,
            )
            .await;
        assert_eq!(lst, StatusCode::OK);
        let blocked_a_id = proj["tasks"][1]["id"].as_str().unwrap();
        let blocked_b_id = proj["tasks"][2]["id"].as_str().unwrap();
        let item_a = paged["items"]
            .as_array()
            .unwrap()
            .iter()
            .find(|i| i["id"] == blocked_a_id)
            .unwrap();
        assert_eq!(item_a["hasOpenBlockers"], true);
        assert_eq!(item_a["openBlockerCount"], 1);

        let doing_lane = proj["lanes"].as_array().unwrap().iter().find(|l| l["status"] == "doing").unwrap()["id"].as_str().unwrap();
        // DBRD-19: enforceBlockers rejects moving blocked task to doing unless ignoreBlockers=true
        let (err_st, err_body) = env
            .send_json(
                axum::http::Method::PATCH,
                &format!("/desk/tasks/{blocked_a_id}"),
                &tok,
                Some(serde_json::json!({ "laneId": doing_lane, "enforceBlockers": true })),
            )
            .await;
        assert_eq!(err_st, StatusCode::BAD_REQUEST, "expected blocker error: {err_body}");
        assert!(err_body.to_string().contains("Blocker 1"));

        let (ok_force_st, _) = env
            .send_json(
                axum::http::Method::PATCH,
                &format!("/desk/tasks/{blocked_a_id}"),
                &tok,
                Some(serde_json::json!({ "laneId": doing_lane, "enforceBlockers": true, "ignoreBlockers": true })),
            )
            .await;
        assert_eq!(ok_force_st, StatusCode::OK);

        // DBRD-19: update_task supports relatesToTaskIds / blocksTaskIds & rejects DAG cycles
        let (rel_st, _) = env
            .send_json(
                axum::http::Method::PATCH,
                &format!("/desk/tasks/{blocked_a_id}"),
                &tok,
                Some(serde_json::json!({ "relatesToTaskIds": [blocked_b_id] })),
            )
            .await;
        assert_eq!(rel_st, StatusCode::OK);
        let (cyc_st, _) = env
            .send_json(
                axum::http::Method::PATCH,
                &format!("/desk/tasks/{blocker_id}"),
                &tok,
                Some(serde_json::json!({ "blockedByTaskIds": [blocked_a_id] })),
            )
            .await;
        assert_eq!(cyc_st, StatusCode::BAD_REQUEST);

        // Complete blocker -> active blocked tasks become 0, while /workflow still retains completed edges
        env.send_json(axum::http::Method::PATCH, &format!("/desk/tasks/{blocker_id}"), &tok, Some(serde_json::json!({ "laneId": done_lane }))).await;
        let (_, summary2) = env
            .send_json(axum::http::Method::GET, &format!("/desk/projects/{pid}/relations"), &tok, None)
            .await;
        assert_eq!(summary2["blockedTaskCount"], 0);

        let (wst, wf) = env
            .send_json(axum::http::Method::GET, &format!("/desk/projects/{pid}/workflow"), &tok, None)
            .await;
        assert_eq!(wst, StatusCode::OK);
        assert_eq!(wf["edges"].as_array().unwrap().len(), 3);

        // Archive one blocked task -> /workflow excludes archived edge (2 edges connected to blocked_a removed)
        env.send_json(axum::http::Method::POST, &format!("/desk/tasks/{blocked_a_id}/archive"), &tok, None).await;
        let (_, wf2) = env
            .send_json(axum::http::Method::GET, &format!("/desk/projects/{pid}/workflow"), &tok, None)
            .await;
        assert_eq!(wf2["edges"].as_array().unwrap().len(), 1);

        env.cleanup().await;
    }

    #[test]
    fn decode_task_attachments_validates_and_infers_mime() {
        use base64::Engine as _;
        let png_b64 = base64::engine::general_purpose::STANDARD.encode(b"\x89PNG\r\n\x1a\n");
        let parsed: CreateDeskTaskDto = serde_json::from_value(serde_json::json!({
            "title": "Test",
            "attachments": [
                { "fileName": "shot.png", "contentBase64": png_b64 },
                { "fileName": "note.md", "content": "# Hello" }
            ]
        }))
        .unwrap();
        let decoded = decode_task_attachments(&parsed.attachments).unwrap();
        assert_eq!(decoded.len(), 2);
        assert_eq!(decoded[0].0, "shot.png");
        assert_eq!(decoded[0].1, "image/png");
        assert_eq!(decoded[1].0, "note.md");
        assert_eq!(decoded[1].1, "text/markdown; charset=utf-8");
        assert_eq!(decoded[1].2, b"# Hello");

        let bad_b64: CreateDeskTaskDto = serde_json::from_value(serde_json::json!({
            "title": "Bad",
            "attachments": [{ "fileName": "a.png", "contentBase64": "not-valid-base64!!!" }]
        }))
        .unwrap();
        assert!(decode_task_attachments(&bad_b64.attachments).is_err());

        let missing_body: CreateDeskTaskDto = serde_json::from_value(serde_json::json!({
            "title": "Empty",
            "attachments": [{ "fileName": "a.txt" }]
        }))
        .unwrap();
        assert!(decode_task_attachments(&missing_body.attachments).is_err());
    }
}
