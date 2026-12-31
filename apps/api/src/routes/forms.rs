use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::HashMap;
use utoipa::ToSchema;

use crate::error::AppError;
use crate::middleware::auth::AdminUser;
use crate::AppState;

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FormCategoryDto {
    pub id: String,
    pub tenant_id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub sort_order: i32,
    pub is_active: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateFormCategoryDto {
    pub parent_id: Option<String>,
    pub name: String,
    pub sort_order: Option<i32>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFormCategoryDto {
    pub parent_id: Option<String>,
    pub name: Option<String>,
    pub sort_order: Option<i32>,
    pub is_active: Option<bool>,
}

fn row_to_form_category(row: &sqlx::mysql::MySqlRow) -> FormCategoryDto {
    FormCategoryDto {
        id: row.try_get("id").unwrap_or_default(),
        tenant_id: row.try_get("tenant_id").unwrap_or_default(),
        parent_id: row.try_get("parent_id").ok().flatten(),
        name: row.try_get("name").unwrap_or_default(),
        sort_order: row.try_get("sort_order").unwrap_or(0),
        is_active: row.try_get::<i8, _>("is_active").unwrap_or(1) != 0,
        created_at: row.try_get("created_at_iso").unwrap_or_default(),
        updated_at: row.try_get("updated_at_iso").unwrap_or_default(),
    }
}

#[utoipa::path(
    get,
    path = "/api/admin/form-categories",
    tag = "Forms",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "양식 분류 목록 조회", body = Vec<FormCategoryDto>))
)]
pub async fn list_form_categories(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<Vec<FormCategoryDto>>, AppError> {
    let active_only = q.get("activeOnly").map(|v| v == "true").unwrap_or(false);

    let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT `id`, `tenant_id`, `parent_id`, `name`, `sort_order`, `is_active`,
                DATE_FORMAT(`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`,
                DATE_FORMAT(`updated_at`, '%Y-%m-%dT%H:%i:%sZ') AS `updated_at_iso`
         FROM `form_categories` WHERE `tenant_id` = ",
    );
    qb.push_bind(&admin.tenant_id);

    if active_only {
        qb.push(" AND `is_active` = TRUE");
    }
    qb.push(" ORDER BY `sort_order` ASC, `created_at` ASC");

    let rows = qb.build().fetch_all(&state.db).await?;
    Ok(Json(rows.iter().map(row_to_form_category).collect()))
}

#[utoipa::path(
    post,
    path = "/api/admin/form-categories",
    tag = "Forms",
    security(("bearerAuth" = [])),
    request_body = CreateFormCategoryDto,
    responses((status = 201, description = "양식 분류 생성", body = FormCategoryDto))
)]
pub async fn create_form_category(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateFormCategoryDto>,
) -> Result<(StatusCode, Json<FormCategoryDto>), AppError> {
    let name = dto.name.trim().to_string();
    if name.is_empty() || name.len() > 100 {
        return Err(AppError::BadRequest(
            "분류명(name)은 1~100자여야 합니다.".to_string(),
        ));
    }

    let parent_id = dto
        .parent_id
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(String::from);

    if let Some(ref pid) = parent_id {
        let exists: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM `form_categories` WHERE `id` = ? AND `tenant_id` = ?",
        )
        .bind(pid)
        .bind(&admin.tenant_id)
        .fetch_one(&state.db)
        .await?;
        if exists == 0 {
            return Err(AppError::NotFound(
                "상위 양식 분류를 찾을 수 없습니다.".to_string(),
            ));
        }
    }

    let id = uuid::Uuid::new_v4().to_string();
    let sort_order = dto.sort_order.unwrap_or(0);
    let is_active = dto.is_active.unwrap_or(true);

    sqlx::query(
        "INSERT INTO `form_categories` (`id`, `tenant_id`, `parent_id`, `name`, `sort_order`, `is_active`)
         VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .bind(&parent_id)
    .bind(&name)
    .bind(sort_order)
    .bind(is_active)
    .execute(&state.db)
    .await?;

    let row = sqlx::query(
        "SELECT `id`, `tenant_id`, `parent_id`, `name`, `sort_order`, `is_active`,
                DATE_FORMAT(`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`,
                DATE_FORMAT(`updated_at`, '%Y-%m-%dT%H:%i:%sZ') AS `updated_at_iso`
         FROM `form_categories` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_one(&state.db)
    .await?;

    Ok((StatusCode::CREATED, Json(row_to_form_category(&row))))
}

#[utoipa::path(
    patch,
    path = "/api/admin/form-categories/{id}",
    tag = "Forms",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "양식 분류 ID")),
    request_body = UpdateFormCategoryDto,
    responses((status = 200, description = "양식 분류 수정", body = FormCategoryDto))
)]
pub async fn update_form_category(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateFormCategoryDto>,
) -> Result<Json<FormCategoryDto>, AppError> {
    let existing = sqlx::query(
        "SELECT `id`, `parent_id`, `name`, `sort_order`, `is_active`
         FROM `form_categories` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("양식 분류를 찾을 수 없습니다.".to_string()))?;

    let next_name = match dto.name {
        Some(ref n) => {
            let trimmed = n.trim().to_string();
            if trimmed.is_empty() || trimmed.len() > 100 {
                return Err(AppError::BadRequest(
                    "분류명(name)은 1~100자여야 합니다.".to_string(),
                ));
            }
            trimmed
        }
        None => existing.try_get("name").unwrap_or_default(),
    };

    let next_parent_id: Option<String> = match dto.parent_id {
        Some(ref p) => {
            let trimmed = p.trim();
            if trimmed.is_empty() {
                None
            } else {
                if trimmed == id {
                    return Err(AppError::BadRequest(
                        "자기 자신을 상위 분류로 지정할 수 없습니다.".to_string(),
                    ));
                }
                let exists: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM `form_categories` WHERE `id` = ? AND `tenant_id` = ?",
                )
                .bind(trimmed)
                .bind(&admin.tenant_id)
                .fetch_one(&state.db)
                .await?;
                if exists == 0 {
                    return Err(AppError::NotFound(
                        "상위 양식 분류를 찾을 수 없습니다.".to_string(),
                    ));
                }
                Some(trimmed.to_string())
            }
        }
        None => existing.try_get("parent_id").ok().flatten(),
    };

    let next_sort_order = dto
        .sort_order
        .unwrap_or_else(|| existing.try_get("sort_order").unwrap_or(0));
    let next_is_active = dto
        .is_active
        .unwrap_or_else(|| existing.try_get::<i8, _>("is_active").unwrap_or(1) != 0);

    sqlx::query(
        "UPDATE `form_categories`
         SET `parent_id` = ?, `name` = ?, `sort_order` = ?, `is_active` = ?
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&next_parent_id)
    .bind(&next_name)
    .bind(next_sort_order)
    .bind(next_is_active)
    .bind(&id)
    .bind(&admin.tenant_id)
    .execute(&state.db)
    .await?;

    let row = sqlx::query(
        "SELECT `id`, `tenant_id`, `parent_id`, `name`, `sort_order`, `is_active`,
                DATE_FORMAT(`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`,
                DATE_FORMAT(`updated_at`, '%Y-%m-%dT%H:%i:%sZ') AS `updated_at_iso`
         FROM `form_categories` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_one(&state.db)
    .await?;

    Ok(Json(row_to_form_category(&row)))
}

#[utoipa::path(
    delete,
    path = "/api/admin/form-categories/{id}",
    tag = "Forms",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "양식 분류 ID")),
    responses((status = 204, description = "양식 분류 삭제 (연결된 양식의 category_id는 NULL 처리)"))
)]
pub async fn delete_form_category(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, AppError> {
    let exists: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `form_categories` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_one(&state.db)
    .await?;
    if exists == 0 {
        return Err(AppError::NotFound(
            "양식 분류를 찾을 수 없습니다.".to_string(),
        ));
    }

    // 하위 분류가 있는 경우 parent_id를 NULL로 해제하여 고아 참조 방지
    sqlx::query(
        "UPDATE `form_categories` SET `parent_id` = NULL WHERE `parent_id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .execute(&state.db)
    .await?;

    // forms.category_id 는 FK ON DELETE SET NULL로 자동 해제됨
    sqlx::query("DELETE FROM `form_categories` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&admin.tenant_id)
        .execute(&state.db)
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

// ==========================================
// Forms & Form Revisions
// ==========================================

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FormDto {
    pub id: String,
    pub tenant_id: String,
    pub category_id: Option<String>,
    pub category_name: Option<String>,
    pub code: String,
    pub name: String,
    pub description: Option<String>,
    pub status: String,
    pub current_version: i32,
    pub layout_config_json: serde_json::Value,
    pub elements_json: serde_json::Value,
    pub sort_order: i32,
    pub is_active: bool,
    pub created_by: String,
    pub updated_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateFormDto {
    pub category_id: Option<String>,
    pub code: String,
    pub name: String,
    pub description: Option<String>,
    pub layout_config_json: Option<serde_json::Value>,
    pub elements_json: Option<serde_json::Value>,
    pub sort_order: Option<i32>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFormDto {
    pub category_id: Option<String>,
    pub code: Option<String>,
    pub name: Option<String>,
    pub description: Option<String>,
    pub status: Option<String>,
    pub layout_config_json: Option<serde_json::Value>,
    pub elements_json: Option<serde_json::Value>,
    pub sort_order: Option<i32>,
    pub is_active: Option<bool>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FormRevisionDto {
    pub id: String,
    pub tenant_id: String,
    pub form_id: String,
    pub version: i32,
    pub layout_config_json: serde_json::Value,
    pub elements_json: serde_json::Value,
    pub published_by: String,
    pub published_at: String,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FormListResponseDto {
    pub items: Vec<FormDto>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
}

fn validate_form_status(val: &str) -> Result<&'static str, AppError> {
    match val.trim() {
        "DRAFT" => Ok("DRAFT"),
        "PUBLISHED" => Ok("PUBLISHED"),
        "ARCHIVED" => Ok("ARCHIVED"),
        _ => Err(AppError::BadRequest(
            "status는 DRAFT, PUBLISHED, ARCHIVED 중 하나여야 합니다.".to_string(),
        )),
    }
}

fn parse_json_str(raw: Option<String>, fallback: serde_json::Value) -> serde_json::Value {
    raw.and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .unwrap_or(fallback)
}

fn row_to_form(row: &sqlx::mysql::MySqlRow) -> FormDto {
    let layout_raw: Option<String> = row.try_get("layout_config_str").ok().flatten();
    let elements_raw: Option<String> = row.try_get("elements_str").ok().flatten();

    FormDto {
        id: row.try_get("id").unwrap_or_default(),
        tenant_id: row.try_get("tenant_id").unwrap_or_default(),
        category_id: row.try_get("category_id").ok().flatten(),
        category_name: row.try_get("category_name").ok().flatten(),
        code: row.try_get("code").unwrap_or_default(),
        name: row.try_get("name").unwrap_or_default(),
        description: row.try_get("description").ok().flatten(),
        status: row.try_get("status").unwrap_or_else(|_| "DRAFT".to_string()),
        current_version: row.try_get("current_version").unwrap_or(1),
        layout_config_json: parse_json_str(layout_raw, serde_json::json!({})),
        elements_json: parse_json_str(elements_raw, serde_json::json!([])),
        sort_order: row.try_get("sort_order").unwrap_or(0),
        is_active: row.try_get::<i8, _>("is_active").unwrap_or(1) != 0,
        created_by: row.try_get("created_by").unwrap_or_default(),
        updated_by: row.try_get("updated_by").ok().flatten(),
        created_at: row.try_get("created_at_iso").unwrap_or_default(),
        updated_at: row.try_get("updated_at_iso").unwrap_or_default(),
    }
}

fn row_to_form_revision(row: &sqlx::mysql::MySqlRow) -> FormRevisionDto {
    let layout_raw: Option<String> = row.try_get("layout_config_str").ok().flatten();
    let elements_raw: Option<String> = row.try_get("elements_str").ok().flatten();

    FormRevisionDto {
        id: row.try_get("id").unwrap_or_default(),
        tenant_id: row.try_get("tenant_id").unwrap_or_default(),
        form_id: row.try_get("form_id").unwrap_or_default(),
        version: row.try_get("version").unwrap_or(1),
        layout_config_json: parse_json_str(layout_raw, serde_json::json!({})),
        elements_json: parse_json_str(elements_raw, serde_json::json!([])),
        published_by: row.try_get("published_by").unwrap_or_default(),
        published_at: row.try_get("published_at_iso").unwrap_or_default(),
    }
}

const FORM_SELECT_SQL: &str = "SELECT f.`id`, f.`tenant_id`, f.`category_id`, c.`name` AS `category_name`,
        f.`code`, f.`name`, f.`description`, CAST(f.`status` AS CHAR) AS `status`,
        f.`current_version`,
        CAST(f.`layout_config_json` AS CHAR) AS `layout_config_str`,
        CAST(f.`elements_json` AS CHAR) AS `elements_str`,
        f.`sort_order`, f.`is_active`, f.`created_by`, f.`updated_by`,
        DATE_FORMAT(f.`created_at`, '%Y-%m-%dT%H:%i:%sZ') AS `created_at_iso`,
        DATE_FORMAT(f.`updated_at`, '%Y-%m-%dT%H:%i:%sZ') AS `updated_at_iso`
 FROM `forms` f
 LEFT JOIN `form_categories` c ON c.`id` = f.`category_id` AND c.`tenant_id` = f.`tenant_id`";

#[utoipa::path(
    get,
    path = "/api/admin/forms",
    tag = "Forms",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "양식 목록 조회", body = FormListResponseDto))
)]
pub async fn list_forms(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<HashMap<String, String>>,
) -> Result<Json<FormListResponseDto>, AppError> {
    let category_id = q
        .get("categoryId")
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    let status_filter = q
        .get("status")
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    let search = q
        .get("search")
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty());
    let page = q
        .get("page")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(1)
        .max(1);
    let page_size = q
        .get("pageSize")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(10)
        .clamp(1, 100);
    let offset = (page - 1) * page_size;

    let mut count_qb =
        sqlx::QueryBuilder::<sqlx::MySql>::new("SELECT COUNT(*) FROM `forms` f WHERE f.`tenant_id` = ");
    count_qb.push_bind(&admin.tenant_id);

    if let Some(ref cid) = category_id {
        count_qb.push(" AND f.`category_id` = ");
        count_qb.push_bind(cid);
    }
    if let Some(ref st) = status_filter {
        let valid = validate_form_status(st)?;
        count_qb.push(" AND f.`status` = ");
        count_qb.push_bind(valid);
    }
    if let Some(ref kw) = search {
        let pattern = format!("%{kw}%");
        count_qb.push(" AND (f.`name` LIKE ");
        count_qb.push_bind(pattern.clone());
        count_qb.push(" OR f.`code` LIKE ");
        count_qb.push_bind(pattern);
        count_qb.push(")");
    }

    let total: i64 = count_qb.build_query_scalar().fetch_one(&state.db).await?;

    let mut data_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(FORM_SELECT_SQL);
    data_qb.push(" WHERE f.`tenant_id` = ");
    data_qb.push_bind(&admin.tenant_id);

    if let Some(ref cid) = category_id {
        data_qb.push(" AND f.`category_id` = ");
        data_qb.push_bind(cid);
    }
    if let Some(ref st) = status_filter {
        let valid = validate_form_status(st)?;
        data_qb.push(" AND f.`status` = ");
        data_qb.push_bind(valid);
    }
    if let Some(ref kw) = search {
        let pattern = format!("%{kw}%");
        data_qb.push(" AND (f.`name` LIKE ");
        data_qb.push_bind(pattern.clone());
        data_qb.push(" OR f.`code` LIKE ");
        data_qb.push_bind(pattern);
        data_qb.push(")");
    }
    data_qb.push(" ORDER BY f.`sort_order` ASC, f.`updated_at` DESC LIMIT ");
    data_qb.push_bind(page_size);
    data_qb.push(" OFFSET ");
    data_qb.push_bind(offset);

    let rows = data_qb.build().fetch_all(&state.db).await?;
    let items = rows.iter().map(row_to_form).collect();

    Ok(Json(FormListResponseDto {
        items,
        total,
        page,
        page_size,
    }))
}

#[utoipa::path(
    get,
    path = "/api/admin/forms/{id}",
    tag = "Forms",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "양식 ID")),
    responses((status = 200, description = "양식 단건 조회", body = FormDto))
)]
pub async fn get_form(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<FormDto>, AppError> {
    let sql = format!("{FORM_SELECT_SQL} WHERE f.`id` = ? AND f.`tenant_id` = ?");
    let row = sqlx::query(&sql)
        .bind(&id)
        .bind(&admin.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("양식을 찾을 수 없습니다.".to_string()))?;

    Ok(Json(row_to_form(&row)))
}

#[utoipa::path(
    post,
    path = "/api/admin/forms",
    tag = "Forms",
    security(("bearerAuth" = [])),
    request_body = CreateFormDto,
    responses((status = 201, description = "양식 생성", body = FormDto))
)]
pub async fn create_form(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateFormDto>,
) -> Result<(StatusCode, Json<FormDto>), AppError> {
    let code = dto.code.trim().to_uppercase();
    let name = dto.name.trim().to_string();
    if code.is_empty() || code.len() > 64 {
        return Err(AppError::BadRequest(
            "양식 코드(code)는 1~64자여야 합니다.".to_string(),
        ));
    }
    if name.is_empty() || name.len() > 150 {
        return Err(AppError::BadRequest(
            "양식명(name)은 1~150자여야 합니다.".to_string(),
        ));
    }

    let dup: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `forms` WHERE `tenant_id` = ? AND `code` = ?")
            .bind(&admin.tenant_id)
            .bind(&code)
            .fetch_one(&state.db)
            .await?;
    if dup > 0 {
        return Err(AppError::Conflict(format!(
            "이미 존재하는 양식 코드입니다: {code}"
        )));
    }

    let category_id = dto
        .category_id
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(String::from);

    if let Some(ref cid) = category_id {
        let cat_exists: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM `form_categories` WHERE `id` = ? AND `tenant_id` = ?",
        )
        .bind(cid)
        .bind(&admin.tenant_id)
        .fetch_one(&state.db)
        .await?;
        if cat_exists == 0 {
            return Err(AppError::NotFound(
                "양식 분류를 찾을 수 없습니다.".to_string(),
            ));
        }
    }

    let id = uuid::Uuid::new_v4().to_string();
    let layout_val = dto
        .layout_config_json
        .unwrap_or_else(|| serde_json::json!({ "paperSize": "A4", "orientation": "PORTRAIT", "paperMaxWidth": 794, "paddingX": 48, "paddingY": 40, "showBorder": true }));
    let elements_val = dto.elements_json.unwrap_or_else(|| serde_json::json!([]));
    if !elements_val.is_array() {
        return Err(AppError::BadRequest(
            "elementsJson은 JSON 배열이어야 합니다.".to_string(),
        ));
    }

    let layout_str = serde_json::to_string(&layout_val)
        .map_err(|e| AppError::BadRequest(format!("layoutConfigJson 직렬화 오류: {e}")))?;
    let elements_str = serde_json::to_string(&elements_val)
        .map_err(|e| AppError::BadRequest(format!("elementsJson 직렬화 오류: {e}")))?;
    let description = dto
        .description
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
        .map(String::from);
    let sort_order = dto.sort_order.unwrap_or(0);
    let is_active = dto.is_active.unwrap_or(true);

    sqlx::query(
        "INSERT INTO `forms`
         (`id`, `tenant_id`, `category_id`, `code`, `name`, `description`, `status`, `current_version`,
          `layout_config_json`, `elements_json`, `sort_order`, `is_active`, `created_by`)
         VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', 1, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .bind(&category_id)
    .bind(&code)
    .bind(&name)
    .bind(&description)
    .bind(&layout_str)
    .bind(&elements_str)
    .bind(sort_order)
    .bind(is_active)
    .bind(&admin.id)
    .execute(&state.db)
    .await?;

    let sql = format!("{FORM_SELECT_SQL} WHERE f.`id` = ? AND f.`tenant_id` = ?");
    let row = sqlx::query(&sql)
        .bind(&id)
        .bind(&admin.tenant_id)
        .fetch_one(&state.db)
        .await?;

    Ok((StatusCode::CREATED, Json(row_to_form(&row))))
}

#[utoipa::path(
    patch,
    path = "/api/admin/forms/{id}",
    tag = "Forms",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "양식 ID")),
    request_body = UpdateFormDto,
    responses((status = 200, description = "양식 수정", body = FormDto))
)]
pub async fn update_form(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateFormDto>,
) -> Result<Json<FormDto>, AppError> {
    let existing = sqlx::query(
        "SELECT `category_id`, `code`, `name`, `description`, CAST(`status` AS CHAR) AS `status`,
                CAST(`layout_config_json` AS CHAR) AS `layout_config_str`,
                CAST(`elements_json` AS CHAR) AS `elements_str`,
                `sort_order`, `is_active`
         FROM `forms` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("양식을 찾을 수 없습니다.".to_string()))?;

    let existing_code: String = existing.try_get("code").unwrap_or_default();
    let next_code = match dto.code {
        Some(ref c) => {
            let trimmed = c.trim().to_uppercase();
            if trimmed.is_empty() || trimmed.len() > 64 {
                return Err(AppError::BadRequest(
                    "양식 코드(code)는 1~64자여야 합니다.".to_string(),
                ));
            }
            if trimmed != existing_code {
                let dup: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM `forms` WHERE `tenant_id` = ? AND `code` = ? AND `id` != ?",
                )
                .bind(&admin.tenant_id)
                .bind(&trimmed)
                .bind(&id)
                .fetch_one(&state.db)
                .await?;
                if dup > 0 {
                    return Err(AppError::Conflict(format!(
                        "이미 존재하는 양식 코드입니다: {trimmed}"
                    )));
                }
            }
            trimmed
        }
        None => existing_code,
    };

    let next_name = match dto.name {
        Some(ref n) => {
            let trimmed = n.trim().to_string();
            if trimmed.is_empty() || trimmed.len() > 150 {
                return Err(AppError::BadRequest(
                    "양식명(name)은 1~150자여야 합니다.".to_string(),
                ));
            }
            trimmed
        }
        None => existing.try_get("name").unwrap_or_default(),
    };

    let next_category_id: Option<String> = match dto.category_id {
        Some(ref cid) => {
            let trimmed = cid.trim();
            if trimmed.is_empty() {
                None
            } else {
                let cat_exists: i64 = sqlx::query_scalar(
                    "SELECT COUNT(*) FROM `form_categories` WHERE `id` = ? AND `tenant_id` = ?",
                )
                .bind(trimmed)
                .bind(&admin.tenant_id)
                .fetch_one(&state.db)
                .await?;
                if cat_exists == 0 {
                    return Err(AppError::NotFound(
                        "양식 분류를 찾을 수 없습니다.".to_string(),
                    ));
                }
                Some(trimmed.to_string())
            }
        }
        None => existing.try_get("category_id").ok().flatten(),
    };

    let next_description: Option<String> = match dto.description {
        Some(ref d) => {
            let trimmed = d.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        }
        None => existing.try_get("description").ok().flatten(),
    };

    let next_status: String = match dto.status {
        Some(ref st) => validate_form_status(st)?.to_string(),
        None => existing.try_get("status").unwrap_or_else(|_| "DRAFT".to_string()),
    };

    let next_layout_str: String = match dto.layout_config_json {
        Some(ref v) => serde_json::to_string(v)
            .map_err(|e| AppError::BadRequest(format!("layoutConfigJson 직렬화 오류: {e}")))?,
        None => existing
            .try_get::<Option<String>, _>("layout_config_str")
            .ok()
            .flatten()
            .unwrap_or_else(|| "{}".to_string()),
    };

    let next_elements_str: String = match dto.elements_json {
        Some(ref v) => {
            if !v.is_array() {
                return Err(AppError::BadRequest(
                    "elementsJson은 JSON 배열이어야 합니다.".to_string(),
                ));
            }
            serde_json::to_string(v)
                .map_err(|e| AppError::BadRequest(format!("elementsJson 직렬화 오류: {e}")))?
        }
        None => existing
            .try_get::<Option<String>, _>("elements_str")
            .ok()
            .flatten()
            .unwrap_or_else(|| "[]".to_string()),
    };

    let next_sort_order = dto
        .sort_order
        .unwrap_or_else(|| existing.try_get("sort_order").unwrap_or(0));
    let next_is_active = dto
        .is_active
        .unwrap_or_else(|| existing.try_get::<i8, _>("is_active").unwrap_or(1) != 0);

    sqlx::query(
        "UPDATE `forms`
         SET `category_id` = ?, `code` = ?, `name` = ?, `description` = ?, `status` = ?,
             `layout_config_json` = ?, `elements_json` = ?, `sort_order` = ?, `is_active` = ?,
             `updated_by` = ?
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&next_category_id)
    .bind(&next_code)
    .bind(&next_name)
    .bind(&next_description)
    .bind(&next_status)
    .bind(&next_layout_str)
    .bind(&next_elements_str)
    .bind(next_sort_order)
    .bind(next_is_active)
    .bind(&admin.id)
    .bind(&id)
    .bind(&admin.tenant_id)
    .execute(&state.db)
    .await?;

    let sql = format!("{FORM_SELECT_SQL} WHERE f.`id` = ? AND f.`tenant_id` = ?");
    let row = sqlx::query(&sql)
        .bind(&id)
        .bind(&admin.tenant_id)
        .fetch_one(&state.db)
        .await?;

    Ok(Json(row_to_form(&row)))
}

#[utoipa::path(
    delete,
    path = "/api/admin/forms/{id}",
    tag = "Forms",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "양식 ID")),
    responses((status = 204, description = "양식 삭제"))
)]
pub async fn delete_form(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<StatusCode, AppError> {
    let result = sqlx::query("DELETE FROM `forms` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&admin.tenant_id)
        .execute(&state.db)
        .await?;
    if result.rows_affected() == 0 {
        return Err(AppError::NotFound("양식을 찾을 수 없습니다.".to_string()));
    }
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    post,
    path = "/api/admin/forms/{id}/duplicate",
    tag = "Forms",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "복제할 양식 ID")),
    responses((status = 201, description = "양식 복제", body = FormDto))
)]
pub async fn duplicate_form(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<(StatusCode, Json<FormDto>), AppError> {
    let src = sqlx::query(
        "SELECT `category_id`, `code`, `name`, `description`,
                CAST(`layout_config_json` AS CHAR) AS `layout_config_str`,
                CAST(`elements_json` AS CHAR) AS `elements_str`,
                `sort_order`
         FROM `forms` WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("양식을 찾을 수 없습니다.".to_string()))?;

    let src_code: String = src.try_get("code").unwrap_or_default();
    let src_name: String = src.try_get("name").unwrap_or_default();
    let suffix = &uuid::Uuid::new_v4().to_string()[..6].to_uppercase();
    let max_prefix_len = 64usize.saturating_sub(suffix.len() + 1);
    let new_code = format!(
        "{}_{}",
        src_code.chars().take(max_prefix_len).collect::<String>(),
        suffix
    );
    let new_name = format!("{src_name} (복사본)");
    let new_id = uuid::Uuid::new_v4().to_string();

    let category_id: Option<String> = src.try_get("category_id").ok().flatten();
    let description: Option<String> = src.try_get("description").ok().flatten();
    let layout_str: String = src
        .try_get::<Option<String>, _>("layout_config_str")
        .ok()
        .flatten()
        .unwrap_or_else(|| "{}".to_string());
    let elements_str: String = src
        .try_get::<Option<String>, _>("elements_str")
        .ok()
        .flatten()
        .unwrap_or_else(|| "[]".to_string());
    let sort_order: i32 = src.try_get("sort_order").unwrap_or(0);

    sqlx::query(
        "INSERT INTO `forms`
         (`id`, `tenant_id`, `category_id`, `code`, `name`, `description`, `status`, `current_version`,
          `layout_config_json`, `elements_json`, `sort_order`, `is_active`, `created_by`)
         VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', 1, ?, ?, ?, TRUE, ?)",
    )
    .bind(&new_id)
    .bind(&admin.tenant_id)
    .bind(&category_id)
    .bind(&new_code)
    .bind(&new_name)
    .bind(&description)
    .bind(&layout_str)
    .bind(&elements_str)
    .bind(sort_order)
    .bind(&admin.id)
    .execute(&state.db)
    .await?;

    let sql = format!("{FORM_SELECT_SQL} WHERE f.`id` = ? AND f.`tenant_id` = ?");
    let row = sqlx::query(&sql)
        .bind(&new_id)
        .bind(&admin.tenant_id)
        .fetch_one(&state.db)
        .await?;

    Ok((StatusCode::CREATED, Json(row_to_form(&row))))
}

#[utoipa::path(
    post,
    path = "/api/admin/forms/{id}/publish",
    tag = "Forms",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "발행할 양식 ID")),
    responses((status = 200, description = "양식 발행 및 버전 스냅샷 저장", body = FormDto))
)]
pub async fn publish_form(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<FormDto>, AppError> {
    let mut tx = state.db.begin().await?;

    let row = sqlx::query(
        "SELECT `current_version`,
                CAST(`layout_config_json` AS CHAR) AS `layout_config_str`,
                CAST(`elements_json` AS CHAR) AS `elements_str`
         FROM `forms` WHERE `id` = ? AND `tenant_id` = ? FOR UPDATE",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("양식을 찾을 수 없습니다.".to_string()))?;

    let current_ver: i32 = row.try_get("current_version").unwrap_or(1);
    let rev_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `form_revisions` WHERE `form_id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_one(&mut *tx)
    .await?;

    let next_version = if rev_count == 0 {
        current_ver.max(1)
    } else {
        current_ver + 1
    };

    let layout_str: String = row
        .try_get::<Option<String>, _>("layout_config_str")
        .ok()
        .flatten()
        .unwrap_or_else(|| "{}".to_string());
    let elements_str: String = row
        .try_get::<Option<String>, _>("elements_str")
        .ok()
        .flatten()
        .unwrap_or_else(|| "[]".to_string());

    let rev_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `form_revisions`
         (`id`, `tenant_id`, `form_id`, `version`, `layout_config_json`, `elements_json`, `published_by`)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&rev_id)
    .bind(&admin.tenant_id)
    .bind(&id)
    .bind(next_version)
    .bind(&layout_str)
    .bind(&elements_str)
    .bind(&admin.id)
    .execute(&mut *tx)
    .await?;

    sqlx::query(
        "UPDATE `forms`
         SET `status` = 'PUBLISHED', `current_version` = ?, `updated_by` = ?
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(next_version)
    .bind(&admin.id)
    .bind(&id)
    .bind(&admin.tenant_id)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    let sql = format!("{FORM_SELECT_SQL} WHERE f.`id` = ? AND f.`tenant_id` = ?");
    let updated = sqlx::query(&sql)
        .bind(&id)
        .bind(&admin.tenant_id)
        .fetch_one(&state.db)
        .await?;

    Ok(Json(row_to_form(&updated)))
}

#[utoipa::path(
    get,
    path = "/api/admin/forms/{id}/revisions",
    tag = "Forms",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "양식 ID")),
    responses((status = 200, description = "양식 발행 버전 이력 조회", body = Vec<FormRevisionDto>))
)]
pub async fn list_form_revisions(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<Vec<FormRevisionDto>>, AppError> {
    let exists: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `forms` WHERE `id` = ? AND `tenant_id` = ?")
            .bind(&id)
            .bind(&admin.tenant_id)
            .fetch_one(&state.db)
            .await?;
    if exists == 0 {
        return Err(AppError::NotFound("양식을 찾을 수 없습니다.".to_string()));
    }

    let rows = sqlx::query(
        "SELECT `id`, `tenant_id`, `form_id`, `version`,
                CAST(`layout_config_json` AS CHAR) AS `layout_config_str`,
                CAST(`elements_json` AS CHAR) AS `elements_str`,
                `published_by`,
                DATE_FORMAT(`published_at`, '%Y-%m-%dT%H:%i:%sZ') AS `published_at_iso`
         FROM `form_revisions`
         WHERE `form_id` = ? AND `tenant_id` = ?
         ORDER BY `version` DESC",
    )
    .bind(&id)
    .bind(&admin.tenant_id)
    .fetch_all(&state.db)
    .await?;

    Ok(Json(rows.iter().map(row_to_form_revision).collect()))
}

#[utoipa::path(
    post,
    path = "/api/admin/forms/{id}/revisions/{version}/restore",
    tag = "Forms",
    security(("bearerAuth" = [])),
    params(
        ("id" = String, Path, description = "양식 ID"),
        ("version" = i32, Path, description = "복원할 버전 번호")
    ),
    responses((status = 200, description = "특정 버전 스냅샷으로 양식 복원", body = FormDto))
)]
pub async fn restore_form_revision(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path((id, version)): Path<(String, i32)>,
) -> Result<Json<FormDto>, AppError> {
    let rev = sqlx::query(
        "SELECT CAST(`layout_config_json` AS CHAR) AS `layout_config_str`,
                CAST(`elements_json` AS CHAR) AS `elements_str`
         FROM `form_revisions`
         WHERE `form_id` = ? AND `version` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(version)
    .bind(&admin.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("해당 양식 버전을 찾을 수 없습니다.".to_string()))?;

    let layout_str: String = rev
        .try_get::<Option<String>, _>("layout_config_str")
        .ok()
        .flatten()
        .unwrap_or_else(|| "{}".to_string());
    let elements_str: String = rev
        .try_get::<Option<String>, _>("elements_str")
        .ok()
        .flatten()
        .unwrap_or_else(|| "[]".to_string());

    sqlx::query(
        "UPDATE `forms`
         SET `layout_config_json` = ?, `elements_json` = ?, `updated_by` = ?
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&layout_str)
    .bind(&elements_str)
    .bind(&admin.id)
    .bind(&id)
    .bind(&admin.tenant_id)
    .execute(&state.db)
    .await?;

    let sql = format!("{FORM_SELECT_SQL} WHERE f.`id` = ? AND f.`tenant_id` = ?");
    let updated = sqlx::query(&sql)
        .bind(&id)
        .bind(&admin.tenant_id)
        .fetch_one(&state.db)
        .await?;

    Ok(Json(row_to_form(&updated)))
}

