use crate::error::AppError;
use crate::middleware::auth::{AdminUser, AuthUser};
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::HashMap;
use utoipa::ToSchema;

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DepartmentDto {
    pub id: String,
    pub tenant_id: Option<String>,
    pub tenant_name: Option<String>,
    pub code: Option<String>,
    pub parent_id: Option<String>,
    pub name: String,
    pub depth: i32,
    pub path: Option<String>,
    pub sort_order: i32,
    pub manager_employee_id: Option<String>,
    pub manager_name: Option<String>,
    pub is_active: bool,
    pub is_root: bool,
    pub user_count: i64,
    pub total_user_count: i64,
    #[schema(no_recursion)]
    pub children: Vec<DepartmentDto>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DepartmentTreeQuery {
    pub include_inactive: Option<String>,
    pub include_shared: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDepartmentDto {
    pub name: String,
    pub code: Option<String>,
    pub parent_id: Option<String>,
    pub sort_order: Option<i32>,
    pub manager_employee_id: Option<String>,
    pub is_active: Option<bool>,
}

fn deserialize_double_option<'de, T, D>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Deserialize::deserialize(deserializer).map(Some)
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDepartmentDto {
    pub name: Option<String>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    #[schema(value_type = Option<String>)]
    pub code: Option<Option<String>>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    #[schema(value_type = Option<String>)]
    pub parent_id: Option<Option<String>>,
    pub sort_order: Option<i32>,
    #[serde(default, deserialize_with = "deserialize_double_option")]
    #[schema(value_type = Option<String>)]
    pub manager_employee_id: Option<Option<String>>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct MoveDepartmentDto {
    #[serde(alias = "parentId")]
    pub target_parent_id: Option<String>,
    #[serde(alias = "sortOrder")]
    pub target_index: Option<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct OrgRankDto {
    pub id: String,
    pub level: i32,
    pub name: String,
    pub code: String,
    pub description: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct OrgTitleDto {
    pub id: String,
    pub sort_order: i32,
    pub name: String,
    pub description: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateOrgRankDto {
    pub level: i32,
    pub name: String,
    pub code: String,
    pub description: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateOrgRankDto {
    pub level: Option<i32>,
    pub name: Option<String>,
    pub code: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateOrgTitleDto {
    pub sort_order: Option<i32>,
    pub name: String,
    pub description: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateOrgTitleDto {
    pub sort_order: Option<i32>,
    pub name: Option<String>,
    pub description: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BulkIdsDto {
    pub ids: Vec<String>,
}

#[utoipa::path(
    get,
    path = "/api/org/departments",
    tag = "Org",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "부서 목록 조회", body = Vec<DepartmentDto>))
)]
pub async fn list_departments(
    user: AuthUser,
    State(state): State<AppState>,
    axum::extract::Query(q): axum::extract::Query<std::collections::HashMap<String, String>>,
) -> Result<Json<Vec<DepartmentDto>>, AppError> {
    let include_inactive = q.get("includeInactive").is_some_and(|v| v == "true" || v == "1");
    let sql = if include_inactive {
        "SELECT d.`id`, d.`tenant_id`, t.`name` AS tenant_name, d.`code`, d.`parent_id`, d.`name`, d.`depth`, d.`path`, d.`sort_order`, d.`manager_employee_id`, d.`is_active`, d.`is_root`
         FROM `department` d
         LEFT JOIN `tenants` t ON t.`id` = d.`tenant_id`
         WHERE d.`tenant_id` = ? ORDER BY d.`depth` ASC, d.`sort_order` ASC, d.`name` ASC"
    } else {
        "SELECT d.`id`, d.`tenant_id`, t.`name` AS tenant_name, d.`code`, d.`parent_id`, d.`name`, d.`depth`, d.`path`, d.`sort_order`, d.`manager_employee_id`, d.`is_active`, d.`is_root`
         FROM `department` d
         LEFT JOIN `tenants` t ON t.`id` = d.`tenant_id`
         WHERE d.`tenant_id` = ? AND d.`is_active` = TRUE ORDER BY d.`depth` ASC, d.`sort_order` ASC, d.`name` ASC"
    };
    let rows = sqlx::query(sql)
        .bind(&user.tenant_id)
        .fetch_all(&state.db)
        .await?;

    let count_rows = sqlx::query(
        "SELECT `department_id`, COUNT(*) AS cnt FROM `user` WHERE `tenant_id` = ? AND `is_active` = TRUE AND `department_id` IS NOT NULL GROUP BY `department_id`",
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut count_map: HashMap<String, i64> = HashMap::new();
    for cr in count_rows {
        if let Ok(did) = cr.try_get::<String, _>("department_id") {
            count_map.insert(did, cr.try_get("cnt").unwrap_or(0));
        }
    }

    let mgr_rows = sqlx::query(
        "SELECT `employee_id`, `name` FROM `user` WHERE `tenant_id` = ? AND `employee_id` IS NOT NULL",
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();
    let mut mgr_map: HashMap<String, String> = HashMap::new();
    for mr in mgr_rows {
        if let (Ok(emp), Ok(mname)) = (mr.try_get::<String, _>("employee_id"), mr.try_get::<String, _>("name")) {
            mgr_map.insert(emp, mname);
        }
    }

    let items = rows
        .into_iter()
        .map(|r| {
            let id: String = r.try_get("id").unwrap_or_default();
            let user_count = count_map.get(&id).copied().unwrap_or(0);
            let manager_employee_id: Option<String> = r.try_get("manager_employee_id").ok().flatten();
            let manager_name = manager_employee_id.as_ref().and_then(|emp| mgr_map.get(emp).cloned());
            DepartmentDto {
                id,
                tenant_id: r.try_get("tenant_id").ok(),
                tenant_name: r.try_get("tenant_name").ok().flatten(),
                code: r.try_get("code").ok().flatten(),
                parent_id: r.try_get("parent_id").ok().flatten(),
                name: r.try_get("name").unwrap_or_default(),
                depth: r.try_get("depth").unwrap_or(0),
                path: r.try_get("path").ok().flatten(),
                sort_order: r.try_get("sort_order").unwrap_or(0),
                manager_employee_id,
                manager_name,
                is_active: r.try_get("is_active").unwrap_or(true),
                is_root: r.try_get("is_root").unwrap_or(false),
                user_count,
                total_user_count: user_count,
                children: Vec::new(),
            }
        })
        .collect();

    Ok(Json(items))
}

/// Cycle-safe tree assembly for departments.
/// When `include_inactive` is false, inactive departments and all of their descendants are excluded
/// instead of promoting orphaned active children to root.
fn build_department_tree(flat_all: Vec<DepartmentDto>, include_inactive: bool) -> Vec<DepartmentDto> {
    let mut inactive_ids: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut parent_lookup: HashMap<String, Option<String>> = HashMap::new();
    for d in &flat_all {
        parent_lookup.insert(d.id.clone(), d.parent_id.clone());
        if !d.is_active {
            inactive_ids.insert(d.id.clone());
        }
    }

    let has_inactive_ancestor = |id: &str| -> bool {
        let mut cur = parent_lookup.get(id).and_then(|p| p.as_deref());
        let mut seen = std::collections::HashSet::new();
        while let Some(pid) = cur {
            if !seen.insert(pid) {
                break;
            }
            if inactive_ids.contains(pid) {
                return true;
            }
            cur = parent_lookup.get(pid).and_then(|p| p.as_deref());
        }
        false
    };

    let filtered: Vec<DepartmentDto> = if include_inactive {
        flat_all
    } else {
        flat_all
            .into_iter()
            .filter(|d| d.is_active && !has_inactive_ancestor(&d.id))
            .collect()
    };

    let mut children_map: HashMap<String, Vec<DepartmentDto>> = HashMap::new();
    let mut id_set: std::collections::HashSet<String> = std::collections::HashSet::new();
    for item in &filtered {
        id_set.insert(item.id.clone());
        if let Some(ref pid) = item.parent_id {
            if pid != &item.id {
                children_map.entry(pid.clone()).or_default().push(item.clone());
            }
        }
    }

    fn attach_children(
        mut node: DepartmentDto,
        map: &mut HashMap<String, Vec<DepartmentDto>>,
        visited: &mut std::collections::HashSet<String>,
        depth_guard: usize,
    ) -> DepartmentDto {
        if depth_guard >= 64 || !visited.insert(node.id.clone()) {
            node.total_user_count = node.user_count;
            return node;
        }
        if let Some(kids) = map.remove(&node.id) {
            let mut attached = Vec::with_capacity(kids.len());
            for k in kids {
                if !visited.contains(&k.id) {
                    attached.push(attach_children(k, map, visited, depth_guard + 1));
                }
            }
            node.children = attached;
        }
        let sub_sum: i64 = node.children.iter().map(|c| c.total_user_count).sum();
        node.total_user_count = node.user_count + sub_sum;
        node
    }

    let mut visited = std::collections::HashSet::new();
    filtered
        .into_iter()
        .filter(|d| {
            d.parent_id
                .as_ref()
                .is_none_or(|pid| !id_set.contains(pid))
        })
        .map(|d| attach_children(d, &mut children_map, &mut visited, 0))
        .collect()
}

#[utoipa::path(
    get,
    path = "/api/org/departments/tree",
    tag = "Org",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "부서 트리 조회", body = Vec<DepartmentDto>))
)]
pub async fn get_department_tree(
    user: AuthUser,
    State(state): State<AppState>,
    Query(q): Query<DepartmentTreeQuery>,
) -> Result<Json<Vec<DepartmentDto>>, AppError> {
    let include_inactive = q
        .include_inactive
        .as_deref()
        .is_some_and(|v| v == "true" || v == "1");
    let include_shared = q
        .include_shared
        .as_deref()
        .is_some_and(|v| v == "true" || v == "1");

    let target_tenants = if include_shared {
        crate::services::org_sharing::get_visible_tenant_ids(&state.db, &user.tenant_id).await?
    } else {
        vec![user.tenant_id.clone()]
    };
    let placeholders = crate::services::org_sharing::sql_in_placeholders(target_tenants.len());

    // Always load all departments for target_tenants so inactive-ancestor filtering never promotes orphans.
    let dept_sql = format!(
        "SELECT d.`id`, d.`tenant_id`, t.`name` AS tenant_name, d.`code`, d.`parent_id`, d.`name`, d.`depth`, d.`path`, d.`sort_order`, d.`manager_employee_id`, d.`is_active`, d.`is_root`
         FROM `department` d
         LEFT JOIN `tenants` t ON t.`id` = d.`tenant_id`
         WHERE d.`tenant_id` IN ({placeholders}) ORDER BY t.`sort_order` ASC, t.`name` ASC, d.`depth` ASC, d.`sort_order` ASC, d.`name` ASC"
    );
    let mut dq = sqlx::query(&dept_sql);
    for tid in &target_tenants {
        dq = dq.bind(tid);
    }
    let rows = dq.fetch_all(&state.db).await?;

    let count_sql = format!(
        "SELECT `department_id`, COUNT(*) AS cnt FROM `user` WHERE `tenant_id` IN ({placeholders}) AND `is_active` = TRUE AND `department_id` IS NOT NULL GROUP BY `department_id`"
    );
    let mut cq = sqlx::query(&count_sql);
    for tid in &target_tenants {
        cq = cq.bind(tid);
    }
    let count_rows = cq.fetch_all(&state.db).await.unwrap_or_default();

    let mut count_map: HashMap<String, i64> = HashMap::new();
    for cr in count_rows {
        if let Ok(did) = cr.try_get::<String, _>("department_id") {
            let cnt: i64 = cr.try_get("cnt").unwrap_or(0);
            count_map.insert(did, cnt);
        }
    }

    let mgr_sql = format!(
        "SELECT `tenant_id`, `employee_id`, `name` FROM `user` WHERE `tenant_id` IN ({placeholders}) AND `employee_id` IS NOT NULL"
    );
    let mut mq = sqlx::query(&mgr_sql);
    for tid in &target_tenants {
        mq = mq.bind(tid);
    }
    let mgr_rows = mq.fetch_all(&state.db).await.unwrap_or_default();
    let mut mgr_map: HashMap<(String, String), String> = HashMap::new();
    for mr in mgr_rows {
        if let (Ok(tid), Ok(emp), Ok(mname)) = (
            mr.try_get::<String, _>("tenant_id"),
            mr.try_get::<String, _>("employee_id"),
            mr.try_get::<String, _>("name"),
        ) {
            mgr_map.insert((tid, emp), mname);
        }
    }

    let flat: Vec<DepartmentDto> = rows
        .into_iter()
        .map(|r| {
            let id: String = r.try_get("id").unwrap_or_default();
            let tid: Option<String> = r.try_get("tenant_id").ok();
            let user_count = count_map.get(&id).copied().unwrap_or(0);
            let manager_employee_id: Option<String> = r.try_get("manager_employee_id").ok().flatten();
            let manager_name = tid
                .as_ref()
                .zip(manager_employee_id.as_ref())
                .and_then(|(t, emp)| mgr_map.get(&(t.clone(), emp.clone())).cloned());
            DepartmentDto {
                id,
                tenant_id: tid,
                tenant_name: r.try_get("tenant_name").ok().flatten(),
                code: r.try_get("code").ok().flatten(),
                parent_id: r.try_get("parent_id").ok().flatten(),
                name: r.try_get("name").unwrap_or_default(),
                depth: r.try_get("depth").unwrap_or(0),
                path: r.try_get("path").ok().flatten(),
                sort_order: r.try_get("sort_order").unwrap_or(0),
                manager_employee_id,
                manager_name,
                is_active: r.try_get("is_active").unwrap_or(true),
                is_root: r.try_get("is_root").unwrap_or(false),
                user_count,
                total_user_count: user_count,
                children: Vec::new(),
            }
        })
        .collect();

    Ok(Json(build_department_tree(flat, include_inactive)))
}

#[utoipa::path(
    delete,
    path = "/api/org/departments/{id}",
    tag = "Org",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "부서 삭제"))
)]
pub async fn delete_department(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let row = sqlx::query("SELECT `is_root` FROM `department` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1")
        .bind(&id)
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("부서를 찾을 수 없습니다.".to_string()))?;
    if row.try_get::<bool, _>("is_root").unwrap_or(false) {
        return Err(AppError::BadRequest("최상위 부서는 삭제할 수 없습니다.".to_string()));
    }
    let child_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `department` WHERE `parent_id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;
    if child_count > 0 {
        return Err(AppError::BadRequest(
            "하위 부서가 존재하여 삭제할 수 없습니다. 하위 부서를 먼저 이동하거나 삭제해 주세요.".to_string(),
        ));
    }
    let member_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `user` WHERE `department_id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;
    if member_count > 0 {
        return Err(AppError::BadRequest(
            "소속 사용자가 존재하여 삭제할 수 없습니다. 사용자를 먼저 이동해 주세요.".to_string(),
        ));
    }

    sqlx::query("DELETE FROM `department` WHERE `id` = ? AND `tenant_id` = ? AND `is_root` = FALSE")
        .bind(&id)
        .bind(tenant_id)
        .execute(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(
    post,
    path = "/api/org/departments",
    tag = "Org",
    security(("bearerAuth" = [])),
    request_body = CreateDepartmentDto,
    responses((status = 201, description = "부서 생성", body = DepartmentDto))
)]
pub async fn create_department(
    admin: AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateDepartmentDto>,
) -> Result<(StatusCode, Json<DepartmentDto>), AppError> {
    let tenant_id = &admin.0.tenant_id;
    let trimmed_name = dto.name.trim().to_string();
    if trimmed_name.is_empty() {
        return Err(AppError::BadRequest("부서 이름을 입력해 주세요.".to_string()));
    }
    let trimmed_code = dto
        .code
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let trimmed_mgr = dto
        .manager_employee_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    if let Some(ref c) = trimmed_code {
        let dup: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `department` WHERE `tenant_id` = ? AND `code` = ?")
            .bind(tenant_id)
            .bind(c)
            .fetch_one(&state.db)
            .await?;
        if dup > 0 {
            return Err(AppError::Conflict(format!("이미 사용 중인 부서 코드({c})입니다.")));
        }
    }

    let id = uuid::Uuid::new_v4().to_string();
    let resolved_parent_id = match dto.parent_id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(pid) => Some(pid.to_string()),
        None => sqlx::query_scalar::<_, String>("SELECT `id` FROM `department` WHERE `tenant_id` = ? AND `is_root` = TRUE LIMIT 1")
            .bind(tenant_id)
            .fetch_optional(&state.db)
            .await?,
    };

    let (depth, path) = if let Some(ref pid) = resolved_parent_id {
        let parent = sqlx::query("SELECT `depth`, `path` FROM `department` WHERE `id` = ? AND `tenant_id` = ?")
            .bind(pid)
            .bind(tenant_id)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::NotFound("상위 부서를 찾을 수 없습니다.".to_string()))?;
        let p_depth: i32 = parent.try_get("depth").unwrap_or(0);
        let p_path: String = parent.try_get("path").unwrap_or_else(|_| format!("/{pid}"));
        (p_depth + 1, format!("{p_path}/{id}"))
    } else {
        (0, format!("/{id}"))
    };

    let sort_order = dto.sort_order.unwrap_or(0);
    let is_active = dto.is_active.unwrap_or(true);
    sqlx::query(
        "INSERT INTO `department` (`id`, `tenant_id`, `code`, `parent_id`, `name`, `depth`, `path`, `sort_order`, `manager_employee_id`, `source`, `is_active`, `is_root`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'LOCAL', ?, FALSE)",
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(&trimmed_code)
    .bind(&resolved_parent_id)
    .bind(&trimmed_name)
    .bind(depth)
    .bind(&path)
    .bind(sort_order)
    .bind(&trimmed_mgr)
    .bind(is_active)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(DepartmentDto {
            id,
            tenant_id: Some(tenant_id.to_string()),
            tenant_name: None,
            code: trimmed_code,
            parent_id: resolved_parent_id,
            name: trimmed_name,
            depth,
            path: Some(path),
            sort_order,
            manager_employee_id: trimmed_mgr,
            manager_name: None,
            is_active,
            is_root: false,
            user_count: 0,
            total_user_count: 0,
            children: Vec::new(),
        }),
    ))
}

async fn fetch_rank_dtos(db: &sqlx::MySqlPool, tenant_id: &str) -> Result<Vec<OrgRankDto>, AppError> {
    let rows = sqlx::query("SELECT `id`, `level`, `name`, `code`, `description` FROM `org_ranks` WHERE `tenant_id` = ? ORDER BY `level` ASC")
        .bind(tenant_id)
        .fetch_all(db)
        .await?;

    Ok(rows
        .into_iter()
        .map(|r| OrgRankDto {
            id: r.try_get("id").unwrap_or_default(),
            level: r.try_get("level").unwrap_or(1),
            name: r.try_get("name").unwrap_or_default(),
            code: r.try_get("code").unwrap_or_default(),
            description: r.try_get("description").ok().flatten(),
        })
        .collect())
}

#[utoipa::path(
    get,
    path = "/api/org/ranks",
    tag = "Org",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "직급 목록 조회", body = Vec<OrgRankDto>))
)]
pub async fn list_ranks(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<OrgRankDto>>, AppError> {
    let items = fetch_rank_dtos(&state.db, &user.tenant_id).await?;
    Ok(Json(items))
}

#[utoipa::path(
    get,
    path = "/api/org/titles",
    tag = "Org",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "직책 목록 조회", body = Vec<OrgTitleDto>))
)]
pub async fn list_titles(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<OrgTitleDto>>, AppError> {
    let rows = sqlx::query("SELECT `id`, `sort_order`, `name`, `description` FROM `org_titles` WHERE `tenant_id` = ? ORDER BY `sort_order` ASC")
        .bind(&user.tenant_id)
        .fetch_all(&state.db)
        .await?;

    let items = rows
        .into_iter()
        .map(|r| OrgTitleDto {
            id: r.try_get("id").unwrap_or_default(),
            sort_order: r.try_get("sort_order").unwrap_or(1),
            name: r.try_get("name").unwrap_or_default(),
            description: r.try_get("description").ok().flatten(),
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/org/ranks",
    tag = "Org",
    security(("bearerAuth" = [])),
    request_body = CreateOrgRankDto,
    responses((status = 201, description = "직급 생성", body = OrgRankDto))
)]
pub async fn create_rank(
    admin: AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateOrgRankDto>,
) -> Result<(StatusCode, Json<OrgRankDto>), AppError> {
    let tenant_id = &admin.0.tenant_id;
    let id = uuid::Uuid::new_v4().to_string();
    let code = dto.code.trim().to_string();
    let name = dto.name.trim().to_string();
    if name.is_empty() || code.is_empty() {
        return Err(AppError::BadRequest("직급 이름과 코드는 필수입니다.".to_string()));
    }
    let dup: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `org_ranks` WHERE `tenant_id` = ? AND `code` = ?")
        .bind(tenant_id)
        .bind(&code)
        .fetch_one(&state.db)
        .await?;
    if dup > 0 {
        return Err(AppError::Conflict(format!("이미 사용 중인 직급 코드({code})입니다.")));
    }
    sqlx::query(
        "INSERT INTO `org_ranks` (`id`, `tenant_id`, `level`, `name`, `code`, `description`) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(dto.level)
    .bind(&name)
    .bind(&code)
    .bind(&dto.description)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(OrgRankDto {
            id,
            level: dto.level,
            name,
            code,
            description: dto.description,
        }),
    ))
}

#[utoipa::path(
    patch,
    path = "/api/org/ranks/{id}",
    tag = "Org",
    security(("bearerAuth" = [])),
    request_body = UpdateOrgRankDto,
    responses((status = 200, description = "직급 수정", body = OrgRankDto))
)]
pub async fn update_rank(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateOrgRankDto>,
) -> Result<Json<OrgRankDto>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let exists: Option<String> = sqlx::query_scalar("SELECT `id` FROM `org_ranks` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1")
        .bind(&id)
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound("직급을 찾을 수 없습니다.".to_string()));
    }

    let trimmed_name = match dto.name {
        Some(ref n) => {
            let t = n.trim().to_string();
            if t.is_empty() {
                return Err(AppError::BadRequest("직급 이름은 비워둘 수 없습니다.".to_string()));
            }
            Some(t)
        }
        None => None,
    };
    let trimmed_code = match dto.code {
        Some(ref c) => {
            let t = c.trim().to_string();
            if t.is_empty() {
                return Err(AppError::BadRequest("직급 코드는 비워둘 수 없습니다.".to_string()));
            }
            let dup: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `org_ranks` WHERE `tenant_id` = ? AND `code` = ? AND `id` <> ?")
                .bind(tenant_id)
                .bind(&t)
                .bind(&id)
                .fetch_one(&state.db)
                .await?;
            if dup > 0 {
                return Err(AppError::Conflict(format!("이미 사용 중인 직급 코드({t})입니다.")));
            }
            Some(t)
        }
        None => None,
    };

    sqlx::query(
        "UPDATE `org_ranks` SET
            `level` = COALESCE(?, `level`),
            `name` = COALESCE(?, `name`),
            `code` = COALESCE(?, `code`),
            `description` = COALESCE(?, `description`)
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(dto.level)
    .bind(&trimmed_name)
    .bind(&trimmed_code)
    .bind(&dto.description)
    .bind(&id)
    .bind(tenant_id)
    .execute(&state.db)
    .await?;

    let r = sqlx::query("SELECT `id`, `level`, `name`, `code`, `description` FROM `org_ranks` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("직급을 찾을 수 없습니다.".to_string()))?;

    Ok(Json(OrgRankDto {
        id: r.try_get("id").unwrap_or_default(),
        level: r.try_get("level").unwrap_or(1),
        name: r.try_get("name").unwrap_or_default(),
        code: r.try_get("code").unwrap_or_default(),
        description: r.try_get("description").ok().flatten(),
    }))
}

async fn bulk_delete_tenant_rows(
    db: &sqlx::MySqlPool,
    table: &str,
    tenant_id: &str,
    ids: &[String],
) -> Result<u64, AppError> {
    if ids.is_empty() {
        return Ok(0);
    }
    let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new(format!(
        "DELETE FROM `{table}` WHERE `tenant_id` = "
    ));
    qb.push_bind(tenant_id);
    qb.push(" AND `id` IN (");
    let mut sep = qb.separated(", ");
    for id in ids {
        sep.push_bind(id);
    }
    sep.push_unseparated(")");
    let res = qb.build().execute(db).await?;
    Ok(res.rows_affected())
}

#[utoipa::path(
    post,
    path = "/api/org/ranks/bulk-delete",
    tag = "Org",
    security(("bearerAuth" = [])),
    request_body = BulkIdsDto,
    responses((status = 200, description = "직급 일괄 삭제"))
)]
pub async fn bulk_delete_ranks(
    admin: AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<BulkIdsDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let deleted = bulk_delete_tenant_rows(&state.db, "org_ranks", &admin.0.tenant_id, &dto.ids).await?;
    Ok(Json(serde_json::json!({ "success": true, "deletedCount": deleted, "deleted": deleted })))
}

#[utoipa::path(
    post,
    path = "/api/org/titles",
    tag = "Org",
    security(("bearerAuth" = [])),
    request_body = CreateOrgTitleDto,
    responses((status = 201, description = "직책 생성", body = OrgTitleDto))
)]
pub async fn create_title(
    admin: AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateOrgTitleDto>,
) -> Result<(StatusCode, Json<OrgTitleDto>), AppError> {
    let tenant_id = &admin.0.tenant_id;
    let id = uuid::Uuid::new_v4().to_string();
    let sort_order = dto.sort_order.unwrap_or(1);
    let name = dto.name.trim().to_string();
    if name.is_empty() {
        return Err(AppError::BadRequest("직책 이름은 필수입니다.".to_string()));
    }
    sqlx::query(
        "INSERT INTO `org_titles` (`id`, `tenant_id`, `sort_order`, `name`, `description`) VALUES (?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(sort_order)
    .bind(&name)
    .bind(&dto.description)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(OrgTitleDto {
            id,
            sort_order,
            name,
            description: dto.description,
        }),
    ))
}

#[utoipa::path(
    patch,
    path = "/api/org/titles/{id}",
    tag = "Org",
    security(("bearerAuth" = [])),
    request_body = UpdateOrgTitleDto,
    responses((status = 200, description = "직책 수정", body = OrgTitleDto))
)]
pub async fn update_title(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateOrgTitleDto>,
) -> Result<Json<OrgTitleDto>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let exists: Option<String> = sqlx::query_scalar("SELECT `id` FROM `org_titles` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1")
        .bind(&id)
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?;
    if exists.is_none() {
        return Err(AppError::NotFound("직책을 찾을 수 없습니다.".to_string()));
    }

    let trimmed_name = match dto.name {
        Some(ref n) => {
            let t = n.trim().to_string();
            if t.is_empty() {
                return Err(AppError::BadRequest("직책 이름은 비워둘 수 없습니다.".to_string()));
            }
            Some(t)
        }
        None => None,
    };

    sqlx::query(
        "UPDATE `org_titles` SET
            `sort_order` = COALESCE(?, `sort_order`),
            `name` = COALESCE(?, `name`),
            `description` = COALESCE(?, `description`)
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(dto.sort_order)
    .bind(&trimmed_name)
    .bind(&dto.description)
    .bind(&id)
    .bind(tenant_id)
    .execute(&state.db)
    .await?;

    let r = sqlx::query("SELECT `id`, `sort_order`, `name`, `description` FROM `org_titles` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("직책을 찾을 수 없습니다.".to_string()))?;

    Ok(Json(OrgTitleDto {
        id: r.try_get("id").unwrap_or_default(),
        sort_order: r.try_get("sort_order").unwrap_or(1),
        name: r.try_get("name").unwrap_or_default(),
        description: r.try_get("description").ok().flatten(),
    }))
}

async fn fetch_department_dto(
    db: &sqlx::MySqlPool,
    tenant_id: &str,
    id: &str,
) -> Result<DepartmentDto, AppError> {
    let r = sqlx::query(
        "SELECT d.`id`, d.`tenant_id`, t.`name` AS tenant_name, d.`code`, d.`parent_id`, d.`name`, d.`depth`, d.`path`, d.`sort_order`, d.`manager_employee_id`, d.`is_active`, d.`is_root`
         FROM `department` d
         LEFT JOIN `tenants` t ON t.`id` = d.`tenant_id`
         WHERE d.`id` = ? AND d.`tenant_id` = ? LIMIT 1",
    )
    .bind(id)
    .bind(tenant_id)
    .fetch_optional(db)
    .await?
    .ok_or_else(|| AppError::NotFound("부서를 찾을 수 없습니다.".to_string()))?;

    let user_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `user` WHERE `tenant_id` = ? AND `department_id` = ? AND `is_active` = TRUE",
    )
    .bind(tenant_id)
    .bind(id)
    .fetch_one(db)
    .await
    .unwrap_or(0);

    let manager_employee_id: Option<String> = r.try_get("manager_employee_id").ok().flatten();
    let manager_name = if let Some(ref emp) = manager_employee_id {
        sqlx::query_scalar::<_, String>(
            "SELECT `name` FROM `user` WHERE `tenant_id` = ? AND `employee_id` = ? LIMIT 1",
        )
        .bind(tenant_id)
        .bind(emp)
        .fetch_optional(db)
        .await
        .ok()
        .flatten()
    } else {
        None
    };

    Ok(DepartmentDto {
        id: r.try_get("id").unwrap_or_default(),
        tenant_id: r.try_get("tenant_id").ok(),
        tenant_name: r.try_get("tenant_name").ok().flatten(),
        code: r.try_get("code").ok().flatten(),
        parent_id: r.try_get("parent_id").ok().flatten(),
        name: r.try_get("name").unwrap_or_default(),
        depth: r.try_get("depth").unwrap_or(0),
        path: r.try_get("path").ok().flatten(),
        sort_order: r.try_get("sort_order").unwrap_or(0),
        manager_employee_id,
        manager_name,
        is_active: r.try_get("is_active").unwrap_or(true),
        is_root: r.try_get("is_root").unwrap_or(false),
        user_count,
        total_user_count: user_count,
        children: Vec::new(),
    })
}

async fn move_department_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::MySql>,
    tenant_id: &str,
    id: &str,
    target_parent_id: Option<&str>,
    target_index: Option<usize>,
) -> Result<(), AppError> {
    let dept_row = sqlx::query(
        "SELECT `is_root`, `path`, `parent_id` FROM `department` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(id)
    .bind(tenant_id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or_else(|| AppError::NotFound("부서를 찾을 수 없습니다.".to_string()))?;

    if dept_row.try_get::<bool, _>("is_root").unwrap_or(false) {
        return Err(AppError::BadRequest("최상위 부서는 이동할 수 없습니다.".to_string()));
    }
    let old_path: String = dept_row.try_get("path").unwrap_or_else(|_| format!("/{id}"));
    let old_parent_id: Option<String> = dept_row.try_get("parent_id").unwrap_or(None);

    let raw_parent = target_parent_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let resolved_parent_id = match raw_parent {
        Some(p) => Some(p),
        None => sqlx::query_scalar::<_, String>(
            "SELECT `id` FROM `department` WHERE `tenant_id` = ? AND `is_root` = TRUE LIMIT 1",
        )
        .bind(tenant_id)
        .fetch_optional(&mut **tx)
        .await?,
    };

    if resolved_parent_id.as_deref() == Some(id) {
        return Err(AppError::BadRequest("자기 자신을 상위 부서로 이동할 수 없습니다.".to_string()));
    }

    let (new_depth, new_path) = if let Some(ref pid) = resolved_parent_id {
        let parent_row = sqlx::query(
            "SELECT `depth`, `path` FROM `department` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
        )
        .bind(pid)
        .bind(tenant_id)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or_else(|| AppError::NotFound("대상 상위 부서를 찾을 수 없습니다.".to_string()))?;
        let p_depth: i32 = parent_row.try_get("depth").unwrap_or(0);
        let p_path: String = parent_row.try_get("path").unwrap_or_else(|_| format!("/{pid}"));
        if p_path == old_path || p_path.starts_with(&format!("{old_path}/")) {
            return Err(AppError::BadRequest("하위 부서로 이동할 수 없습니다.".to_string()));
        }
        (p_depth + 1, format!("{p_path}/{id}"))
    } else {
        (0, format!("/{id}"))
    };

    sqlx::query(
        "UPDATE `department` SET `parent_id` = ?, `depth` = ?, `path` = ? WHERE `id` = ? AND `tenant_id` = ? AND `is_root` = FALSE",
    )
    .bind(&resolved_parent_id)
    .bind(new_depth)
    .bind(&new_path)
    .bind(id)
    .bind(tenant_id)
    .execute(&mut **tx)
    .await?;

    if target_index.is_some() || old_parent_id != resolved_parent_id {
        let mut siblings: Vec<String> = if let Some(ref pid) = resolved_parent_id {
            sqlx::query_scalar::<_, String>(
                "SELECT `id` FROM `department` WHERE `tenant_id` = ? AND `parent_id` = ? AND `id` != ? ORDER BY `sort_order` ASC, `name` ASC",
            )
            .bind(tenant_id)
            .bind(pid)
            .bind(id)
            .fetch_all(&mut **tx)
            .await?
        } else {
            sqlx::query_scalar::<_, String>(
                "SELECT `id` FROM `department` WHERE `tenant_id` = ? AND `parent_id` IS NULL AND `is_root` = FALSE AND `id` != ? ORDER BY `sort_order` ASC, `name` ASC",
            )
            .bind(tenant_id)
            .bind(id)
            .fetch_all(&mut **tx)
            .await?
        };

        if let Some(idx) = target_index {
            let pos = idx.min(siblings.len());
            siblings.insert(pos, id.to_string());
        } else {
            siblings.push(id.to_string());
        }

        for (i, sib_id) in siblings.iter().enumerate() {
            sqlx::query("UPDATE `department` SET `sort_order` = ? WHERE `id` = ? AND `tenant_id` = ?")
                .bind(i as i32)
                .bind(sib_id)
                .bind(tenant_id)
                .execute(&mut **tx)
                .await?;
        }
    }

    // Rebuild depth & path for all descendants atomically inside the same transaction
    let all_depts = sqlx::query("SELECT `id`, `parent_id` FROM `department` WHERE `tenant_id` = ?")
        .bind(tenant_id)
        .fetch_all(&mut **tx)
        .await?;
    let mut children_map: std::collections::HashMap<String, Vec<String>> = std::collections::HashMap::new();
    for d in all_depts {
        let did: String = d.try_get("id").unwrap_or_default();
        if let Ok(Some(pid)) = d.try_get::<Option<String>, _>("parent_id") {
            children_map.entry(pid).or_default().push(did);
        }
    }
    let mut seen = std::collections::HashSet::from([id.to_string()]);
    let mut queue = std::collections::VecDeque::from([(id.to_string(), new_depth, new_path)]);
    while let Some((cur_id, cur_depth, cur_path)) = queue.pop_front() {
        if let Some(kids) = children_map.get(&cur_id) {
            for kid in kids {
                if !seen.insert(kid.clone()) {
                    continue;
                }
                let k_depth = cur_depth + 1;
                let k_path = format!("{cur_path}/{kid}");
                sqlx::query("UPDATE `department` SET `depth` = ?, `path` = ? WHERE `id` = ? AND `tenant_id` = ?")
                    .bind(k_depth)
                    .bind(&k_path)
                    .bind(kid)
                    .bind(tenant_id)
                    .execute(&mut **tx)
                    .await?;
                queue.push_back((kid.clone(), k_depth, k_path));
            }
        }
    }

    Ok(())
}

#[utoipa::path(patch, path = "/api/org/departments/{id}", tag = "Org", security(("bearerAuth" = [])), request_body = UpdateDepartmentDto, responses((status = 200, description = "부서 수정", body = DepartmentDto)))]
pub async fn update_department(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateDepartmentDto>,
) -> Result<Json<DepartmentDto>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let existing = sqlx::query("SELECT `is_root`, `parent_id` FROM `department` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1")
        .bind(&id)
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("부서를 찾을 수 없습니다.".to_string()))?;
    let is_root = existing.try_get::<bool, _>("is_root").unwrap_or(false);
    let current_parent_id: Option<String> = existing.try_get("parent_id").unwrap_or(None);

    let trimmed_name = match dto.name {
        Some(ref n) => {
            let t = n.trim().to_string();
            if t.is_empty() {
                return Err(AppError::BadRequest("부서 이름은 비워둘 수 없습니다.".to_string()));
            }
            Some(t)
        }
        None => None,
    };

    if is_root && (trimmed_name.is_some() || dto.is_active == Some(false) || dto.parent_id.is_some()) {
        return Err(AppError::BadRequest(
            "최상위 부서의 이름, 활성 상태, 상위 부서는 변경할 수 없습니다.".to_string(),
        ));
    }

    let code_patch: Option<Option<String>> = dto.code.map(|opt| {
        opt.as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    });
    if let Some(Some(ref c)) = code_patch {
        let dup: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `department` WHERE `tenant_id` = ? AND `code` = ? AND `id` <> ?")
            .bind(tenant_id)
            .bind(c)
            .bind(&id)
            .fetch_one(&state.db)
            .await?;
        if dup > 0 {
            return Err(AppError::Conflict(format!("이미 사용 중인 부서 코드({c})입니다.")));
        }
    }

    let mgr_patch: Option<Option<String>> = dto.manager_employee_id.map(|opt| {
        opt.as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
    });

    let mut tx = state.db.begin().await?;

    let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new("UPDATE `department` SET ");
    let mut has_set = false;
    if let Some(ref n) = trimmed_name {
        qb.push("`name` = ").push_bind(n);
        has_set = true;
    }
    if let Some(ref c_opt) = code_patch {
        if has_set { qb.push(", "); }
        qb.push("`code` = ").push_bind(c_opt);
        has_set = true;
    }
    if let Some(so) = dto.sort_order {
        if has_set { qb.push(", "); }
        qb.push("`sort_order` = ").push_bind(so);
        has_set = true;
    }
    if let Some(active) = dto.is_active {
        if has_set { qb.push(", "); }
        qb.push("`is_active` = ").push_bind(active);
        has_set = true;
    }
    if let Some(ref m_opt) = mgr_patch {
        if has_set { qb.push(", "); }
        qb.push("`manager_employee_id` = ").push_bind(m_opt);
        has_set = true;
    }
    if has_set {
        qb.push(" WHERE `id` = ").push_bind(&id).push(" AND `tenant_id` = ").push_bind(tenant_id);
        qb.build().execute(&mut *tx).await?;
    }

    if let Some(ref new_parent_opt) = dto.parent_id {
        let normalized_new = new_parent_opt
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        if normalized_new != current_parent_id.as_deref() {
            move_department_in_tx(&mut tx, tenant_id, &id, normalized_new, None).await?;
        }
    }

    tx.commit().await?;

    Ok(Json(fetch_department_dto(&state.db, tenant_id, &id).await?))
}

#[utoipa::path(patch, path = "/api/org/departments/{id}/move", tag = "Org", security(("bearerAuth" = [])), request_body = MoveDepartmentDto, responses((status = 200, description = "부서 이동", body = DepartmentDto)))]
pub async fn move_department(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<MoveDepartmentDto>,
) -> Result<Json<DepartmentDto>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let target_index = dto.target_index.map(|n| n.max(0) as usize);

    let mut tx = state.db.begin().await?;
    move_department_in_tx(&mut tx, tenant_id, &id, dto.target_parent_id.as_deref(), target_index).await?;
    tx.commit().await?;

    Ok(Json(fetch_department_dto(&state.db, tenant_id, &id).await?))
}

#[utoipa::path(post, path = "/api/org/ranks/preset", tag = "Org", security(("bearerAuth" = [])), responses((status = 201, description = "직급 업종 템플릿 추가")))]
pub async fn preset_ranks(
    admin: AdminUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    let tenant_id = &admin.0.tenant_id;
    let preset = body.get("preset").and_then(|v| v.as_str()).unwrap_or("GENERAL");
    let entries: Vec<(i32, &str, &str)> = match preset {
        "PUBLIC_RESEARCH" => vec![
            (10, "연구원", "PR_10"),
            (20, "전임연구원", "PR_20"),
            (30, "선임연구원", "PR_30"),
            (40, "책임연구원", "PR_40"),
            (50, "수석연구원", "PR_50"),
            (60, "연구위원", "PR_60"),
            (70, "소장", "PR_70"),
        ],
        "MANUFACTURING" => vec![
            (10, "사원", "MF_10"),
            (20, "반장", "MF_20"),
            (30, "조장", "MF_30"),
            (40, "직장", "MF_40"),
            (50, "대리", "MF_50"),
            (60, "과장", "MF_60"),
            (70, "차장", "MF_70"),
            (80, "부장", "MF_80"),
            (90, "공장장", "MF_90"),
            (100, "임원", "MF_100"),
        ],
        "IT" => vec![
            (10, "사원", "IT_10"),
            (20, "대리", "IT_20"),
            (30, "과장", "IT_30"),
            (40, "차장", "IT_40"),
            (50, "부장", "IT_50"),
        ],
        _ => vec![
            (10, "인턴", "GEN_10"),
            (20, "사원", "GEN_20"),
            (30, "주임", "GEN_30"),
            (40, "대리", "GEN_40"),
            (50, "과장", "GEN_50"),
            (60, "차장", "GEN_60"),
            (70, "부장", "GEN_70"),
            (80, "이사", "GEN_80"),
            (90, "상무", "GEN_90"),
            (100, "전무", "GEN_100"),
            (110, "대표이사", "GEN_110"),
        ],
    };
    let mut created = 0;
    let mut skipped = 0;
    for (lvl, name, code) in entries {
        let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `org_ranks` WHERE `tenant_id` = ? AND (`code` = ? OR `name` = ?)")
            .bind(tenant_id)
            .bind(code)
            .bind(name)
            .fetch_one(&state.db)
            .await
            .unwrap_or(0);
        if exists == 0 {
            let _ = sqlx::query("INSERT INTO `org_ranks` (`id`, `tenant_id`, `level`, `name`, `code`, `description`) VALUES (?, ?, ?, ?, ?, '프리셋 기본 직급')")
                .bind(uuid::Uuid::new_v4().to_string())
                .bind(tenant_id)
                .bind(lvl)
                .bind(name)
                .bind(code)
                .execute(&state.db)
                .await;
            created += 1;
        } else {
            skipped += 1;
        }
    }
    let items = fetch_rank_dtos(&state.db, tenant_id).await?;
    Ok((StatusCode::CREATED, Json(serde_json::json!({
        "success": true,
        "created": created,
        "addedCount": created,
        "skippedCount": skipped,
        "items": items
    }))))
}

#[utoipa::path(post, path = "/api/org/sync/ams", tag = "Org", security(("bearerAuth" = [])), responses((status = 200, description = "AMS 조직도 동기화 수신")))]
pub async fn sync_ams(
    _admin: AdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let id = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now().to_rfc3339();
    let _ = sqlx::query(
        "INSERT INTO `org_sync_log` (`id`, `sync_type`, `status`, `total_count`, `created_count`, `updated_count`, `deactivated_count`, `skipped_count`, `finished_at`)
         VALUES (?, 'WEBHOOK', 'SUCCESS', 0, 0, 0, 0, 0, NOW())",
    )
    .bind(&id)
    .execute(&state.db)
    .await;

    Ok(Json(serde_json::json!({
        "id": id,
        "syncType": "WEBHOOK",
        "status": "SUCCESS",
        "totalCount": 0,
        "createdCount": 0,
        "updatedCount": 0,
        "deactivatedCount": 0,
        "skippedCount": 0,
        "errorSummary": null,
        "startedAt": now,
        "finishedAt": now,
    })))
}

#[utoipa::path(get, path = "/api/org/sync/logs", tag = "Org", security(("bearerAuth" = [])), responses((status = 200, description = "조직도 동기화 로그")))]
pub async fn list_sync_logs(
    _admin: AdminUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<serde_json::Value>>, AppError> {
    let rows = sqlx::query("SELECT `id`, `sync_type`, `status`, `total_count`, `created_count`, `updated_count`, `deactivated_count`, `skipped_count`, `error_summary`, `started_at`, `finished_at` FROM `org_sync_log` ORDER BY `started_at` DESC LIMIT 50")
        .fetch_all(&state.db)
        .await?;
    let dt_iso = |dt: Option<chrono::NaiveDateTime>| -> Option<String> {
        dt.map(|n| chrono::DateTime::<chrono::Utc>::from_naive_utc_and_offset(n, chrono::Utc).to_rfc3339())
    };
    let items = rows.into_iter().map(|r| serde_json::json!({
        "id": r.try_get::<String, _>("id").unwrap_or_default(),
        "syncType": r.try_get::<String, _>("sync_type").unwrap_or_default(),
        "status": r.try_get::<String, _>("status").unwrap_or_default(),
        "totalCount": r.try_get::<i32, _>("total_count").unwrap_or(0),
        "createdCount": r.try_get::<i32, _>("created_count").unwrap_or(0),
        "updatedCount": r.try_get::<i32, _>("updated_count").unwrap_or(0),
        "deactivatedCount": r.try_get::<i32, _>("deactivated_count").unwrap_or(0),
        "skippedCount": r.try_get::<i32, _>("skipped_count").unwrap_or(0),
        "errorSummary": r.try_get::<Option<String>, _>("error_summary").ok().flatten(),
        "startedAt": dt_iso(r.try_get("started_at").ok().flatten()),
        "finishedAt": dt_iso(r.try_get("finished_at").ok().flatten()),
    })).collect();
    Ok(Json(items))
}

#[utoipa::path(get, path = "/api/org/sync/settings", tag = "Org", security(("bearerAuth" = [])), responses((status = 200, description = "외부 조직도 연동 설정 조회")))]
pub async fn get_sync_settings(
    _admin: AdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let rows = sqlx::query(
        "SELECT `key`, `value` FROM `system_settings` WHERE `key` IN ('AMS_SYNC_ENABLED', 'AMS_API_URL', 'AMS_DEPARTMENTS_API_URL', 'AMS_USERS_API_URL', 'AMS_API_TOKEN', 'AMS_SYNC_INTERVAL_MINUTES', 'AMS_AUTO_PROVISION_MAILBOX', 'AMS_SEND_WELCOME_MAIL')",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut map: HashMap<String, String> = HashMap::new();
    for r in rows {
        let k: String = r.try_get("key").unwrap_or_default();
        if let Ok(Some(v)) = r.try_get::<Option<String>, _>("value") {
            map.insert(k, v);
        }
    }

    let interval = map
        .get("AMS_SYNC_INTERVAL_MINUTES")
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|&n| n >= 5)
        .unwrap_or(60);

    Ok(Json(serde_json::json!({
        "enabled": map.get("AMS_SYNC_ENABLED").is_some_and(|v| v == "true"),
        "apiUrl": map.get("AMS_API_URL").cloned().unwrap_or_default(),
        "departmentsApiUrl": map.get("AMS_DEPARTMENTS_API_URL").cloned().unwrap_or_default(),
        "usersApiUrl": map.get("AMS_USERS_API_URL").cloned().unwrap_or_default(),
        "hasApiToken": map.get("AMS_API_TOKEN").is_some_and(|v| !v.is_empty()),
        "intervalMinutes": interval,
        "autoProvisionMailbox": map.get("AMS_AUTO_PROVISION_MAILBOX").is_none_or(|v| v != "false"),
        "sendWelcomeMail": map.get("AMS_SEND_WELCOME_MAIL").is_none_or(|v| v != "false"),
    })))
}

#[utoipa::path(patch, path = "/api/org/sync/settings", tag = "Org", security(("bearerAuth" = [])), responses((status = 200, description = "외부 조직도 연동 설정 저장")))]
pub async fn update_sync_settings(
    _admin: AdminUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let pairs = [
        ("enabled", "AMS_SYNC_ENABLED", "boolean"),
        ("apiUrl", "AMS_API_URL", "string"),
        ("departmentsApiUrl", "AMS_DEPARTMENTS_API_URL", "string"),
        ("usersApiUrl", "AMS_USERS_API_URL", "string"),
        ("apiToken", "AMS_API_TOKEN", "string"),
        ("intervalMinutes", "AMS_SYNC_INTERVAL_MINUTES", "number"),
        ("autoProvisionMailbox", "AMS_AUTO_PROVISION_MAILBOX", "boolean"),
        ("sendWelcomeMail", "AMS_SEND_WELCOME_MAIL", "boolean"),
    ];

    for (json_key, db_key, val_type) in pairs {
        if let Some(v) = body.get(json_key) {
            if v.is_null() {
                continue;
            }
            let str_val = match v {
                serde_json::Value::String(s) => s.clone(),
                other => other.to_string(),
            };
            let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `system_settings` WHERE `key` = ?")
                .bind(db_key)
                .fetch_one(&state.db)
                .await
                .unwrap_or(0);
            if exists > 0 {
                let _ = sqlx::query("UPDATE `system_settings` SET `value` = ? WHERE `key` = ?")
                    .bind(&str_val)
                    .bind(db_key)
                    .execute(&state.db)
                    .await;
            } else {
                let _ = sqlx::query(
                    "INSERT INTO `system_settings` (`id`, `category`, `key`, `value`, `value_type`) VALUES (?, 'SERVER', ?, ?, ?)",
                )
                .bind(uuid::Uuid::new_v4().to_string())
                .bind(db_key)
                .bind(&str_val)
                .bind(val_type)
                .execute(&state.db)
                .await;
            }
        }
    }

    get_sync_settings(_admin, State(state)).await
}

#[utoipa::path(post, path = "/api/org/sync/pull", tag = "Org", security(("bearerAuth" = [])), responses((status = 200, description = "외부 조직도 즉시 동기화")))]
pub async fn pull_sync(
    _admin: AdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let log_id = uuid::Uuid::new_v4().to_string();
    let started_at = chrono::Utc::now();

    let rows = sqlx::query(
        "SELECT `key`, `value` FROM `system_settings` WHERE `key` IN ('AMS_API_URL', 'AMS_DEPARTMENTS_API_URL', 'AMS_USERS_API_URL', 'AMS_API_TOKEN', 'AMS_AUTO_PROVISION_MAILBOX')",
    )
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let mut cfg: HashMap<String, String> = HashMap::new();
    for r in rows {
        let k: String = r.try_get("key").unwrap_or_default();
        if let Ok(Some(v)) = r.try_get::<Option<String>, _>("value") {
            cfg.insert(k, v);
        }
    }

    let base_url = cfg
        .get("AMS_API_URL")
        .map(|s| s.trim().trim_end_matches('/').to_string())
        .unwrap_or_default();
    if base_url.is_empty() {
        return Err(AppError::BadRequest(
            "AMS 조직도 공통 Base URL이 설정되어 있지 않습니다.".to_string(),
        ));
    }

    let resolve_url = |custom_key: &str, suffix: &str| -> String {
        match cfg.get(custom_key).map(|s| s.trim()).filter(|s| !s.is_empty()) {
            Some(c) if c.starts_with("http://") || c.starts_with("https://") => c.to_string(),
            Some(c) => format!("{base_url}/{}", c.trim_start_matches('/')),
            None => format!("{base_url}{suffix}"),
        }
    };

    let dept_url = resolve_url("AMS_DEPARTMENTS_API_URL", "/departments");
    let user_url = resolve_url("AMS_USERS_API_URL", "/users");
    let auto_provision = cfg
        .get("AMS_AUTO_PROVISION_MAILBOX")
        .is_none_or(|v| v != "false");

    let token = cfg
        .get("AMS_API_TOKEN")
        .map(|v| state.crypto.decrypt(v).unwrap_or_else(|_| v.clone()))
        .unwrap_or_default();

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| AppError::Internal(e.to_string()))?;

    let build_req = |url: &str| {
        let mut req = client.get(url).header("Accept", "application/json");
        if !token.is_empty() {
            req = req
                .header("x-api-key", &token)
                .header("Authorization", format!("Bearer {token}"));
        }
        req
    };

    let dept_res = build_req(&dept_url)
        .send()
        .await
        .map_err(|e| AppError::Internal(format!("AMS 부서 API 연결 실패 ({dept_url}): {e}")))?;
    if !dept_res.status().is_success() {
        let status = dept_res.status();
        let body = dept_res.text().await.unwrap_or_default();
        return Err(AppError::Internal(format!(
            "AMS 부서 API 오류 (HTTP {status}): {}",
            body.chars().take(200).collect::<String>()
        )));
    }
    let raw_depts: Vec<serde_json::Value> = dept_res
        .json()
        .await
        .map_err(|e| AppError::Internal(format!("AMS 부서 응답 파싱 실패: {e}")))?;

    let user_res = build_req(&user_url)
        .send()
        .await
        .map_err(|e| AppError::Internal(format!("AMS 사용자 API 연결 실패 ({user_url}): {e}")))?;
    if !user_res.status().is_success() {
        let status = user_res.status();
        let body = user_res.text().await.unwrap_or_default();
        return Err(AppError::Internal(format!(
            "AMS 사용자 API 오류 (HTTP {status}): {}",
            body.chars().take(200).collect::<String>()
        )));
    }
    let raw_users: Vec<serde_json::Value> = user_res
        .json()
        .await
        .map_err(|e| AppError::Internal(format!("AMS 사용자 응답 파싱 실패: {e}")))?;

    let root_dept_id: Option<String> =
        sqlx::query_scalar("SELECT `id` FROM `department` WHERE `is_root` = TRUE LIMIT 1")
            .fetch_optional(&state.db)
            .await
            .ok()
            .flatten();

    let mut created_count: i32 = 0;
    let mut updated_count: i32 = 0;
    let mut deactivated_count: i32 = 0;
    let mut skipped_count: i32 = 0;
    let mut ams_to_local_dept: HashMap<String, String> = HashMap::new();

    let mut user_emp_by_id: HashMap<String, String> = HashMap::new();
    for u in &raw_users {
        if let (Some(uid), Some(emp)) = (
            u.get("id").and_then(|v| v.as_str()),
            u.get("employeeNumber").and_then(|v| v.as_str()),
        ) {
            user_emp_by_id.insert(uid.to_string(), emp.to_string());
        }
    }

    // 1. Upsert departments
    for d in &raw_depts {
        let Some(ams_id) = d.get("id").and_then(|v| v.as_str()).map(|s| s.to_string()) else {
            continue;
        };
        let Some(name) = d.get("name").and_then(|v| v.as_str()).map(|s| s.to_string()) else {
            continue;
        };
        let code = d.get("code").and_then(|v| v.as_str()).map(|s| s.to_string());
        let sort_order = d.get("order").and_then(|v| v.as_i64()).unwrap_or(0) as i32;
        let is_active = d.get("isActive").and_then(|v| v.as_bool()).unwrap_or(true);
        let manager_emp_id = d
            .get("leaderId")
            .and_then(|v| v.as_str())
            .and_then(|lid| user_emp_by_id.get(lid))
            .cloned();

        let existing: Option<String> = sqlx::query_scalar(
            "SELECT `id` FROM `department` WHERE `ams_dept_id` = ? OR (? IS NOT NULL AND `code` = ?) LIMIT 1",
        )
        .bind(&ams_id)
        .bind(code.as_deref())
        .bind(code.as_deref())
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();

        if let Some(local_id) = existing {
            let _ = sqlx::query(
                "UPDATE `department` SET `ams_dept_id` = ?, `name` = ?, `code` = COALESCE(?, `code`), `sort_order` = ?, `manager_employee_id` = ?, `is_active` = ?, `source` = 'AMS', `last_synced_at` = NOW() WHERE `id` = ?",
            )
            .bind(&ams_id)
            .bind(&name)
            .bind(code.as_deref())
            .bind(sort_order)
            .bind(manager_emp_id.as_deref())
            .bind(is_active)
            .bind(&local_id)
            .execute(&state.db)
            .await;
            ams_to_local_dept.insert(ams_id, local_id);
            updated_count += 1;
        } else {
            let local_id = uuid::Uuid::new_v4().to_string();
            let _ = sqlx::query(
                "INSERT INTO `department` (`id`, `code`, `ams_dept_id`, `name`, `depth`, `path`, `sort_order`, `manager_employee_id`, `source`, `is_active`, `is_root`, `last_synced_at`)
                 VALUES (?, ?, ?, ?, 1, ?, ?, ?, 'AMS', ?, FALSE, NOW())",
            )
            .bind(&local_id)
            .bind(code.as_deref())
            .bind(&ams_id)
            .bind(&name)
            .bind(format!("/{local_id}"))
            .bind(sort_order)
            .bind(manager_emp_id.as_deref())
            .bind(is_active)
            .execute(&state.db)
            .await;
            ams_to_local_dept.insert(ams_id, local_id);
            created_count += 1;
        }
    }

    // 2. Resolve department parent links
    for d in &raw_depts {
        let Some(ams_id) = d.get("id").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(local_id) = ams_to_local_dept.get(ams_id) else {
            continue;
        };
        let parent_ams = d
            .get("parentId")
            .and_then(|v| v.as_str())
            .or_else(|| d.get("parent").and_then(|p| p.get("id")).and_then(|v| v.as_str()));
        let parent_local = parent_ams
            .and_then(|pa| ams_to_local_dept.get(pa).cloned())
            .or_else(|| root_dept_id.clone());
        let _ = sqlx::query("UPDATE `department` SET `parent_id` = ? WHERE `id` = ?")
            .bind(parent_local)
            .bind(local_id)
            .execute(&state.db)
            .await;
    }

    // 3. Upsert employees/users
    for u in &raw_users {
        let Some(emp_no) = u.get("employeeNumber").and_then(|v| v.as_str()) else {
            skipped_count += 1;
            continue;
        };
        let Some(name) = u.get("name").and_then(|v| v.as_str()) else {
            skipped_count += 1;
            continue;
        };
        let ams_uid = u.get("id").and_then(|v| v.as_str());
        let email = u.get("email").and_then(|v| v.as_str()).map(|s| s.to_lowercase());
        let ams_dept_id = u
            .get("departmentId")
            .and_then(|v| v.as_str())
            .or_else(|| u.get("departmentEntity").and_then(|d| d.get("id")).and_then(|v| v.as_str()));
        let local_dept_id = ams_dept_id.and_then(|ad| ams_to_local_dept.get(ad).cloned());
        let position = u
            .get("jobRank")
            .and_then(|jr| jr.get("name"))
            .and_then(|v| v.as_str())
            .or_else(|| u.get("position").and_then(|v| v.as_str()));
        let job_title = u
            .get("jobTitle")
            .and_then(|jt| jt.as_str().or_else(|| jt.get("name").and_then(|v| v.as_str())));
        let mobile = u.get("phoneNumber").and_then(|v| v.as_str());
        let raw_status = u
            .get("employmentStatus")
            .and_then(|v| v.as_str())
            .unwrap_or("ACTIVE")
            .to_uppercase();
        let emp_status = match raw_status.as_str() {
            "RESIGNED" | "RETIRED" | "TERMINATED" => "RESIGNED",
            "ON_LEAVE" | "LEAVE" | "SUSPENDED" => "ON_LEAVE",
            _ => "ACTIVE",
        };
        let is_active = emp_status == "ACTIVE";

        let existing_uid: Option<String> = sqlx::query_scalar(
            "SELECT `id` FROM `user` WHERE (? IS NOT NULL AND `ams_user_id` = ?) OR `employee_id` = ? OR (? IS NOT NULL AND `email` = ?) LIMIT 1",
        )
        .bind(ams_uid)
        .bind(ams_uid)
        .bind(emp_no)
        .bind(email.as_deref())
        .bind(email.as_deref())
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();

        if let Some(uid) = existing_uid {
            let _ = sqlx::query(
                "UPDATE `user` SET `name` = ?, `ams_user_id` = COALESCE(?, `ams_user_id`), `employee_id` = ?, `department_id` = ?, `position` = COALESCE(?, `position`), `job_title` = COALESCE(?, `job_title`), `mobile` = COALESCE(?, `mobile`), `employment_status` = ?, `is_active` = ?, `resigned_at` = CASE WHEN ? THEN NULL ELSE COALESCE(`resigned_at`, NOW()) END, `sync_source` = 'AMS', `last_synced_at` = NOW() WHERE `id` = ?",
            )
            .bind(name)
            .bind(ams_uid)
            .bind(emp_no)
            .bind(&local_dept_id)
            .bind(position)
            .bind(job_title)
            .bind(mobile)
            .bind(emp_status)
            .bind(is_active)
            .bind(is_active)
            .bind(&uid)
            .execute(&state.db)
            .await;
            if let Some(ref em) = email {
                let _ = sqlx::query("UPDATE `mailbox` SET `is_active` = ? WHERE `email` = ?")
                    .bind(is_active)
                    .bind(em)
                    .execute(&state.db)
                    .await;
            }
            if !is_active {
                deactivated_count += 1;
            }
            updated_count += 1;
        } else if auto_provision {
            if let Some(ref em) = email {
                let dom_active = em
                    .split_once('@')
                    .map(|(_, d)| d)
                    .unwrap_or("");
                let domain_ok: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM `domain` WHERE LOWER(`name`) = ? AND `is_active` = TRUE",
                )
                .bind(dom_active)
                .fetch_one(&state.db)
                .await
                .unwrap_or(0);
                if domain_ok == 0 {
                    skipped_count += 1;
                    continue;
                }
                let uid = uuid::Uuid::new_v4().to_string();
                let rand_pw = uuid::Uuid::new_v4().simple().to_string();
                let pw_hash = bcrypt::hash(&rand_pw, 10).unwrap_or_default();
                let _ = sqlx::query(
                    "INSERT INTO `user` (`id`, `email`, `password_hash`, `name`, `role`, `is_active`, `employee_id`, `ams_user_id`, `department_id`, `position`, `job_title`, `mobile`, `sync_source`, `employment_status`, `last_synced_at`)
                     VALUES (?, ?, ?, ?, 'USER', ?, ?, ?, ?, ?, ?, ?, 'AMS', ?, NOW())",
                )
                .bind(&uid)
                .bind(em)
                .bind(&pw_hash)
                .bind(name)
                .bind(is_active)
                .bind(emp_no)
                .bind(ams_uid)
                .bind(&local_dept_id)
                .bind(position)
                .bind(job_title)
                .bind(mobile)
                .bind(emp_status)
                .execute(&state.db)
                .await;

                if let Some((_, dom)) = em.split_once('@') {
                    let _ = sqlx::query(
                        "INSERT IGNORE INTO `mailbox` (`id`, `email`, `domain`, `is_active`) VALUES (?, ?, ?, ?)",
                    )
                    .bind(uuid::Uuid::new_v4().to_string())
                    .bind(em)
                    .bind(dom)
                    .bind(is_active)
                    .execute(&state.db)
                    .await;
                }
                let _ = crate::routes::users::ensure_user_system_folders(&state.db, &uid).await;
                created_count += 1;
            } else {
                skipped_count += 1;
            }
        } else {
            skipped_count += 1;
        }
    }

    let total_count = (raw_depts.len() + raw_users.len()) as i32;
    let finished_at = chrono::Utc::now();

    let _ = sqlx::query(
        "INSERT INTO `org_sync_log` (`id`, `sync_type`, `status`, `total_count`, `created_count`, `updated_count`, `deactivated_count`, `skipped_count`, `started_at`, `finished_at`)
         VALUES (?, 'FULL', 'SUCCESS', ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&log_id)
    .bind(total_count)
    .bind(created_count)
    .bind(updated_count)
    .bind(deactivated_count)
    .bind(skipped_count)
    .bind(started_at.naive_utc())
    .bind(finished_at.naive_utc())
    .execute(&state.db)
    .await;

    Ok(Json(serde_json::json!({
        "id": log_id,
        "syncType": "FULL",
        "status": "SUCCESS",
        "totalCount": total_count,
        "createdCount": created_count,
        "updatedCount": updated_count,
        "deactivatedCount": deactivated_count,
        "skippedCount": skipped_count,
        "errorSummary": null,
        "startedAt": started_at.to_rfc3339(),
        "finishedAt": finished_at.to_rfc3339(),
    })))
}

#[utoipa::path(
    post,
    path = "/api/org/titles/bulk-delete",
    tag = "Org",
    security(("bearerAuth" = [])),
    request_body = BulkIdsDto,
    responses((status = 200, description = "직책 일괄 삭제"))
)]
pub async fn bulk_delete_titles(
    admin: AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<BulkIdsDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let deleted = bulk_delete_tenant_rows(&state.db, "org_titles", &admin.0.tenant_id, &dto.ids).await?;
    Ok(Json(serde_json::json!({ "success": true, "deletedCount": deleted, "deleted": deleted })))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_dept(id: &str, parent_id: Option<&str>, is_active: bool, user_count: i64) -> DepartmentDto {
        DepartmentDto {
            id: id.to_string(),
            tenant_id: Some("t1".to_string()),
            tenant_name: Some("Tenant 1".to_string()),
            code: None,
            parent_id: parent_id.map(str::to_string),
            name: id.to_string(),
            depth: 0,
            path: None,
            sort_order: 0,
            manager_employee_id: None,
            manager_name: None,
            is_active,
            is_root: parent_id.is_none(),
            user_count,
            total_user_count: user_count,
            children: Vec::new(),
        }
    }

    #[test]
    fn tree_excludes_active_children_of_inactive_parent() {
        let flat = vec![
            mk_dept("root", None, true, 1),
            mk_dept("inactive_div", Some("root"), false, 2),
            mk_dept("active_team", Some("inactive_div"), true, 3),
        ];
        let tree = build_department_tree(flat, false);
        assert_eq!(tree.len(), 1);
        assert_eq!(tree[0].id, "root");
        assert!(tree[0].children.is_empty());
        assert_eq!(tree[0].total_user_count, 1);
    }

    #[test]
    fn tree_aggregates_total_user_count_and_guards_cycles() {
        let flat = vec![
            mk_dept("root", None, true, 1),
            mk_dept("div", Some("root"), true, 2),
            mk_dept("team", Some("div"), true, 4),
            mk_dept("cyc_a", Some("cyc_b"), true, 1),
            mk_dept("cyc_b", Some("cyc_a"), true, 1),
        ];
        let tree = build_department_tree(flat, false);
        assert_eq!(tree.len(), 1);
        assert_eq!(tree[0].total_user_count, 7);
        assert_eq!(tree[0].children[0].total_user_count, 6);
    }
}
