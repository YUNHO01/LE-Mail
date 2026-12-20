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
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDeskTaskDto {
    pub title: String,
    pub lane_id: Option<String>,
    pub notes: Option<String>,
    pub priority: Option<String>,
    pub kind: Option<String>,
    pub due_date: Option<String>,
    pub module_id: Option<String>,
    pub cycle_id: Option<String>,
    pub source_mail_id: Option<String>,
    pub label_ids: Option<Vec<String>>,
    pub assignee_ids: Option<Vec<String>>,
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

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskListQuery {
    pub archived: Option<bool>,
    pub lane_id: Option<String>,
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

async fn hydrate_tasks(state: &AppState, rows: Vec<sqlx::mysql::MySqlRow>) -> Result<Vec<DeskTaskDto>, AppError> {
    let mut tasks = Vec::with_capacity(rows.len());
    for row in rows {
        let task_id: String = row.get("id");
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
                COALESCE(up.is_hidden, FALSE) AS is_hidden
         FROM `desk_projects` p
         LEFT JOIN `desk_project_members` pm ON pm.project_id = p.id AND pm.user_id = ?
         LEFT JOIN `desk_project_user_prefs` up ON up.project_id = p.id AND up.user_id = ?
         WHERE p.tenant_id = ?
           AND (p.owner_id = ? OR pm.user_id IS NOT NULL OR p.visibility = 'tenant'
                OR (p.visibility = 'department' AND p.department_id IS NOT NULL AND p.department_id = ?))
         ORDER BY p.archived ASC, COALESCE(up.is_favorite, FALSE) DESC, p.sort_order ASC, p.created_at DESC",
    )
    .bind(&user.id)
    .bind(&user.id)
    .bind(&user.id)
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
        "SELECT * FROM `desk_lanes` WHERE `project_id` = ? ORDER BY `sort_order` ASC",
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
    if !matches!(body.status.as_str(), "backlog" | "todo" | "doing" | "done") {
        return Err(AppError::BadRequest("유효하지 않은 상태값입니다.".to_string()));
    }
    let lane_id = uuid::Uuid::new_v4().to_string();
    let sort_order = body.sort_order.unwrap_or(99);
    sqlx::query(
        "INSERT INTO `desk_lanes` (`id`, `project_id`, `name`, `status`, `sort_order`) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&lane_id)
    .bind(&project_id)
    .bind(body.name.trim())
    .bind(&body.status)
    .bind(sort_order)
    .execute(&state.db)
    .await?;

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
    let archived = query.archived.unwrap_or(false);
    let rows = if let Some(lane_id) = query.lane_id {
        sqlx::query(
            "SELECT t.*, p.project_key FROM `desk_tasks` t
             INNER JOIN `desk_projects` p ON p.id = t.project_id
             WHERE t.project_id = ? AND t.lane_id = ?
               AND (CASE WHEN ? THEN t.archived_at IS NOT NULL ELSE t.archived_at IS NULL END)
             ORDER BY t.sort_order ASC, t.created_at DESC",
        )
        .bind(&project_id)
        .bind(lane_id)
        .bind(archived)
        .fetch_all(&state.db)
        .await?
    } else {
        sqlx::query(
            "SELECT t.*, p.project_key FROM `desk_tasks` t
             INNER JOIN `desk_projects` p ON p.id = t.project_id
             WHERE t.project_id = ?
               AND (CASE WHEN ? THEN t.archived_at IS NOT NULL ELSE t.archived_at IS NULL END)
             ORDER BY t.sort_order ASC, t.created_at DESC",
        )
        .bind(&project_id)
        .bind(archived)
        .fetch_all(&state.db)
        .await?
    };

    Ok(Json(hydrate_tasks(&state, rows).await?))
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
    let kind = body
        .kind
        .as_deref()
        .map(|k| k.trim())
        .filter(|k| !k.is_empty() && k.len() <= 64)
        .unwrap_or("task")
        .to_string();

    if let Some(ref assignees) = body.assignee_ids {
        validate_project_assignees(&state, &project_id, assignees).await?;
    }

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
    .bind(body.module_id)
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

    if let Some(labels) = body.label_ids {
        for lid in labels {
            sqlx::query("INSERT IGNORE INTO `desk_task_labels` (`task_id`, `label_id`) VALUES (?, ?)")
                .bind(&task_id)
                .bind(lid)
                .execute(&mut *tx)
                .await?;
        }
    }

    tx.commit().await?;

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
            let old_lane_name: String = sqlx::query_scalar(
                "SELECT `name` FROM `desk_lanes` WHERE `id` = ?",
            )
            .bind(&old_lane_id)
            .fetch_optional(&state.db)
            .await?
            .unwrap_or_default();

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
    if let Some(kind) = body.kind {
        let kind = kind.trim().to_string();
        if !kind.is_empty() && kind.len() <= 64 {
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
    } else if let Some(module_id) = body.module_id {
        sqlx::query("UPDATE `desk_tasks` SET `module_id` = ? WHERE `id` = ?")
            .bind(module_id)
            .bind(&task_id)
            .execute(&state.db)
            .await?;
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
    if let Some(labels) = body.label_ids {
        sqlx::query("DELETE FROM `desk_task_labels` WHERE `task_id` = ?")
            .bind(&task_id)
            .execute(&state.db)
            .await?;
        for lid in labels {
            sqlx::query("INSERT IGNORE INTO `desk_task_labels` (`task_id`, `label_id`) VALUES (?, ?)")
                .bind(&task_id)
                .bind(lid)
                .execute(&state.db)
                .await?;
        }
    }
    if let Some(assignees) = body.assignee_ids {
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
         WHERE h.task_id = ? ORDER BY h.created_at DESC",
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
    let rows = sqlx::query("SELECT * FROM `desk_modules` WHERE `project_id` = ? ORDER BY `sort_order` ASC")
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
    sqlx::query("INSERT INTO `desk_modules` (`id`, `project_id`, `name`, `description`) VALUES (?, ?, ?, ?)")
        .bind(&id)
        .bind(&project_id)
        .bind(body.name.trim())
        .bind(&desc)
        .execute(&state.db)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(DeskModuleDto {
            id,
            project_id,
            name: body.name.trim().to_string(),
            description: desc,
            sort_order: 0,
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
    let rows = sqlx::query("SELECT * FROM `desk_cycles` WHERE `project_id` = ? ORDER BY `start_date` DESC")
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
    sqlx::query(
        "INSERT INTO `desk_cycles` (`id`, `project_id`, `name`, `start_date`, `end_date`) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&project_id)
    .bind(body.name.trim())
    .bind(&body.start_date)
    .bind(&body.end_date)
    .execute(&state.db)
    .await?;
    Ok((
        StatusCode::CREATED,
        Json(DeskCycleDto {
            id,
            project_id,
            name: body.name.trim().to_string(),
            start_date: body.start_date,
            end_date: body.end_date,
            sort_order: 0,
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
    let rows = sqlx::query("SELECT * FROM `desk_labels` WHERE `project_id` = ? ORDER BY `sort_order` ASC")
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
    let color = body.color.unwrap_or_else(|| "blue".to_string());
    sqlx::query("INSERT INTO `desk_labels` (`id`, `project_id`, `name`, `color`) VALUES (?, ?, ?, ?)")
        .bind(&id)
        .bind(&project_id)
        .bind(body.name.trim())
        .bind(&color)
        .execute(&state.db)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(DeskLabelDto {
            id,
            project_id,
            name: body.name.trim().to_string(),
            color,
            sort_order: 0,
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
        Query(TaskListQuery { archived: Some(false), lane_id: None }),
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
            label_ids: None,
            assignee_ids: None,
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
         WHERE u.`tenant_id` = ? AND u.`is_active` = TRUE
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
        if matches!(status.as_str(), "backlog" | "todo" | "doing" | "done") {
            sqlx::query("UPDATE `desk_lanes` SET `status` = ? WHERE `id` = ?")
                .bind(status)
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
    let file_size = u64::try_from(bytes.len()).unwrap_or(0);
    let add_bytes = i64::try_from(file_size).unwrap_or(i64::MAX);

    crate::services::entitlement::check_storage_quota(&state, &user.tenant_id, add_bytes).await?;

    let id = uuid::Uuid::new_v4().to_string();
    let safe_name = body
        .file_name
        .replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|'], "_");
    let obj_key = crate::services::storage::StorageService::tenant_desk_attachment_key(
        &user.tenant_id,
        &task_id,
        &id,
        &safe_name,
    );
    let storage = state.storage_service().await;
    let storage_path = storage
        .put_object(&obj_key, &bytes, &body.content_type)
        .await?;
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
    .bind(file_size)
    .bind(&storage_path)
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
            file_size,
            created_at: Utc::now().to_rfc3339(),
        }),
    ))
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
                .filter(|s| matches!(*s, "backlog" | "todo" | "doing" | "done"))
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
                        assignee_ids: None,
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
        "SELECT * FROM `desk_task_kinds` WHERE `project_id` = ? ORDER BY `sort_order` ASC, `name` ASC",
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
    let sort_order = body.sort_order.unwrap_or(10);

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
    .execute(&state.db)
    .await?;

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
                let status = if matches!(l.status.as_str(), "backlog" | "todo" | "doing" | "done") {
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
            ("리뷰/QA".to_string(), "doing".to_string(), 3),
            ("완료".to_string(), "done".to_string(), 4),
            ("보류(이슈)".to_string(), "backlog".to_string(), 5),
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
    if let Some(task_list) = body.tasks {
        for (idx, t) in task_list.into_iter().enumerate() {
            if t.title.trim().is_empty() {
                continue;
            }
            let lane_id = t
                .lane_name
                .as_deref()
                .and_then(|n| lane_map.get(&n.trim().to_lowercase()).cloned())
                .or_else(|| default_lane_id.clone());
            let module_id = t
                .module_name
                .as_deref()
                .and_then(|n| module_map.get(&n.trim().to_lowercase()).cloned());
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
            let label_ids = t.label_names.map(|names| {
                names
                    .into_iter()
                    .filter_map(|n| label_map.get(&n.trim().to_lowercase()).cloned())
                    .collect::<Vec<_>>()
            });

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
                    cycle_id,
                    source_mail_id: None,
                    label_ids,
                    assignee_ids: None,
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
            tasks.push(created);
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
