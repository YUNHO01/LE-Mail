use crate::crypto::CryptoService;
use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use serde::{Deserialize, Serialize};
use sqlx::Row;
use utoipa::ToSchema;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ContactQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub q: Option<String>,
    pub search: Option<String>,
    pub group_id: Option<String>,
    pub starred: Option<bool>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ContactDto {
    pub id: String,
    pub group_id: Option<String>,
    pub name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub company: Option<String>,
    pub department: Option<String>,
    pub position: Option<String>,
    pub memo: Option<String>,
    pub is_starred: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateContactDto {
    pub name: String,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub group_id: Option<String>,
    pub company: Option<String>,
    pub department: Option<String>,
    pub position: Option<String>,
    pub company_phone: Option<String>,
    pub company_fax: Option<String>,
    pub mobile_country_code: Option<String>,
    pub birthday: Option<String>,
    pub postal_code: Option<String>,
    pub address: Option<String>,
    pub address_detail: Option<String>,
    pub website_url: Option<String>,
    pub memo: Option<String>,
    pub is_starred: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateContactDto {
    pub name: Option<String>,
    pub email: Option<String>,
    pub phone: Option<String>,
    pub group_id: Option<String>,
    pub company: Option<String>,
    pub department: Option<String>,
    pub position: Option<String>,
    pub company_phone: Option<String>,
    pub company_fax: Option<String>,
    pub mobile_country_code: Option<String>,
    pub birthday: Option<String>,
    pub postal_code: Option<String>,
    pub address: Option<String>,
    pub address_detail: Option<String>,
    pub website_url: Option<String>,
    pub memo: Option<String>,
    pub is_starred: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateContactGroupDto {
    pub name: String,
    pub color: Option<String>,
    pub sort_order: Option<i32>,
}

fn encrypt_str(crypto: &CryptoService, val: &str) -> Result<String, AppError> {
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return Ok(String::new());
    }
    crypto.encrypt(trimmed).map_err(AppError::Internal)
}

fn encrypt_opt(crypto: &CryptoService, val: &Option<String>) -> Result<Option<String>, AppError> {
    match val {
        Some(v) => {
            let trimmed = v.trim();
            if trimmed.is_empty() {
                Ok(Some(String::new()))
            } else {
                crypto.encrypt(trimmed).map(Some).map_err(AppError::Internal)
            }
        }
        None => Ok(None),
    }
}

fn decrypt_str(crypto: &CryptoService, val: &str) -> String {
    if val.is_empty() {
        return String::new();
    }
    crypto.decrypt(val).unwrap_or_else(|_| val.to_string())
}

fn decrypt_opt(crypto: &CryptoService, val: Option<String>) -> Option<String> {
    val.map(|v| decrypt_str(crypto, &v))
}

fn row_to_contact(r: &sqlx::mysql::MySqlRow, crypto: &CryptoService) -> ContactDto {
    let raw_name: String = r.try_get("name").unwrap_or_default();
    let raw_email: Option<String> = r.try_get("email").ok().flatten();
    let raw_phone: Option<String> = r.try_get("phone").ok().flatten();
    ContactDto {
        id: r.try_get("id").unwrap_or_default(),
        group_id: r.try_get("group_id").ok().flatten(),
        name: decrypt_str(crypto, &raw_name),
        email: decrypt_opt(crypto, raw_email),
        phone: decrypt_opt(crypto, raw_phone),
        company: r.try_get("company").ok().flatten(),
        department: r.try_get("department").ok().flatten(),
        position: r.try_get("position").ok().flatten(),
        memo: r.try_get("memo").ok().flatten(),
        is_starred: r.try_get("is_starred").unwrap_or(false),
    }
}

#[utoipa::path(
    get,
    path = "/api/contacts",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연락처 목록 조회"))
)]
pub async fn list_contacts(
    user: AuthUser,
    State(state): State<AppState>,
    Query(q): Query<ContactQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let page = q.page.unwrap_or(1).max(1);
    let limit = q.limit.unwrap_or(50).clamp(1, 10000);
    let offset = (page - 1) * limit;
    let search_kw = q
        .search
        .as_deref()
        .or(q.q.as_deref())
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty());

    let gid_raw = q.group_id.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let (group_filter, starred_override, ungrouped_only) = match gid_raw {
        Some("all") | None => (None, q.starred, false),
        Some("starred") => (None, Some(true), false),
        Some("ungrouped") => (None, q.starred, true),
        Some(other) => (Some(other), q.starred, false),
    };

    let mut list_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT * FROM `contact` WHERE `user_id` = ",
    );
    list_qb.push_bind(&user.id);
    if ungrouped_only {
        list_qb.push(" AND `group_id` IS NULL");
    } else if let Some(gf) = group_filter {
        list_qb.push(" AND `group_id` = ");
        list_qb.push_bind(gf);
    }
    if let Some(st) = starred_override {
        list_qb.push(" AND `is_starred` = ");
        list_qb.push_bind(st);
    }
    let rows = list_qb.build().fetch_all(&state.db).await?;

    let mut all_items: Vec<ContactDto> = rows
        .iter()
        .map(|r| row_to_contact(r, &state.crypto))
        .filter(|c| {
            let Some(ref kw) = search_kw else {
                return true;
            };
            c.name.to_lowercase().contains(kw)
                || c.email
                    .as_deref()
                    .map(|s| s.to_lowercase().contains(kw))
                    .unwrap_or(false)
                || c.phone
                    .as_deref()
                    .map(|s| s.to_lowercase().contains(kw))
                    .unwrap_or(false)
                || c.company
                    .as_deref()
                    .map(|s| s.to_lowercase().contains(kw))
                    .unwrap_or(false)
                || c.department
                    .as_deref()
                    .map(|s| s.to_lowercase().contains(kw))
                    .unwrap_or(false)
        })
        .collect();

    all_items.sort_by(|a, b| {
        b.is_starred
            .cmp(&a.is_starred)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.name.cmp(&b.name))
    });

    let total = all_items.len() as i64;
    let start = (offset as usize).min(all_items.len());
    let end = (start + limit as usize).min(all_items.len());
    let items: Vec<ContactDto> = all_items.into_iter().skip(start).take(end - start).collect();
    let total_pages = ((total as f64) / (limit as f64)).ceil() as i64;
    Ok(Json(serde_json::json!({
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
        "totalPages": total_pages.max(1),
    })))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CompanyUsersQuery {
    pub department_id: Option<String>,
    pub include_sub_departments: Option<String>,
    pub search: Option<String>,
    pub page: Option<i64>,
    pub limit: Option<i64>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CompanyUserDto {
    pub id: String,
    pub tenant_id: String,
    pub tenant_name: Option<String>,
    pub email: String,
    pub name: String,
    pub role: Option<String>,
    pub employee_id: Option<String>,
    pub department_id: Option<String>,
    pub department_name: Option<String>,
    pub position: Option<String>,
    pub job_title: Option<String>,
    pub phone: Option<String>,
    pub mobile: Option<String>,
}

#[utoipa::path(
    get,
    path = "/api/contacts/company-users",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "사내 임직원 주소록 조회", body = Vec<CompanyUserDto>))
)]
pub async fn list_company_users(
    user: AuthUser,
    State(state): State<AppState>,
    Query(query): Query<CompanyUsersQuery>,
) -> Result<Json<Vec<CompanyUserDto>>, AppError> {
    let visible_tenants =
        crate::services::org_sharing::get_visible_tenant_ids(&state.db, &user.tenant_id).await?;

    let dept_filter = query
        .department_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let include_sub = query
        .include_sub_departments
        .as_deref()
        .map(|v| v != "false" && v != "0")
        .unwrap_or(true);
    let search_pattern = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let mut only_unassigned = false;
    let mut target_dept_ids: Option<Vec<String>> = None;

    if let Some(ref did) = dept_filter {
        if did == "unassigned" {
            only_unassigned = true;
        } else if include_sub {
            let mut dept_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
                "SELECT `id`, `parent_id` FROM `department` WHERE `tenant_id` IN (",
            );
            let mut sep = dept_qb.separated(", ");
            for tid in &visible_tenants {
                sep.push_bind(tid);
            }
            sep.push_unseparated(")");
            let all_depts = dept_qb.build().fetch_all(&state.db).await.unwrap_or_default();

            let mut children_map: std::collections::HashMap<String, Vec<String>> =
                std::collections::HashMap::new();
            for r in all_depts {
                let id: String = r.try_get("id").unwrap_or_default();
                if let Ok(Some(pid)) = r.try_get::<Option<String>, _>("parent_id") {
                    children_map.entry(pid).or_default().push(id);
                }
            }
            let mut collected = vec![did.clone()];
            let mut seen = std::collections::HashSet::from([did.clone()]);
            let mut queue = std::collections::VecDeque::from([did.clone()]);
            while let Some(curr) = queue.pop_front() {
                if let Some(kids) = children_map.get(&curr) {
                    for kid in kids {
                        if seen.insert(kid.clone()) {
                            collected.push(kid.clone());
                            queue.push_back(kid.clone());
                        }
                    }
                }
            }
            target_dept_ids = Some(collected);
        } else {
            target_dept_ids = Some(vec![did.clone()]);
        }
    }

    let mut qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
        "SELECT u.`id`, u.`tenant_id`, t.`name` AS tenant_name, u.`email`, u.`name`, u.`role`, u.`employee_id`, u.`department_id`, u.`position`, u.`job_title`, u.`phone`, u.`mobile`, d.`name` AS department_name
         FROM `user` u
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         LEFT JOIN `tenants` t ON t.`id` = u.`tenant_id`
         WHERE u.`tenant_id` IN (",
    );
    {
        let mut sep = qb.separated(", ");
        for tid in &visible_tenants {
            sep.push_bind(tid);
        }
        sep.push_unseparated(")");
    }
    qb.push(" AND u.`is_active` = TRUE AND u.`employment_status` = 'ACTIVE' AND u.`role` <> 'PLATFORM_ADMIN'");

    if only_unassigned {
        qb.push(" AND u.`department_id` IS NULL");
    } else if let Some(ref ids) = target_dept_ids {
        qb.push(" AND u.`department_id` IN (");
        let mut sep = qb.separated(", ");
        for id in ids {
            sep.push_bind(id);
        }
        sep.push_unseparated(")");
    }

    if let Some(ref pat) = search_pattern {
        qb.push(" AND (u.`name` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR u.`email` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR u.`employee_id` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR d.`name` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR u.`position` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR u.`job_title` LIKE ");
        qb.push_bind(pat);
        qb.push(")");
    }

    qb.push(" ORDER BY t.`sort_order` ASC, t.`name` ASC, u.`name` ASC");

    if query.page.is_some() || query.limit.is_some() {
        let page = query.page.unwrap_or(1).max(1);
        let limit = query.limit.unwrap_or(100).clamp(1, 500);
        let offset = (page - 1) * limit;
        qb.push(" LIMIT ");
        qb.push_bind(limit);
        qb.push(" OFFSET ");
        qb.push_bind(offset);
    }

    let rows = qb.build().fetch_all(&state.db).await?;

    let items = rows
        .into_iter()
        .map(|r| CompanyUserDto {
            id: r.try_get("id").unwrap_or_default(),
            tenant_id: r.try_get("tenant_id").unwrap_or_default(),
            tenant_name: r.try_get("tenant_name").ok().flatten(),
            email: r.try_get("email").unwrap_or_default(),
            name: r.try_get("name").unwrap_or_default(),
            role: r.try_get("role").ok().flatten(),
            employee_id: r.try_get("employee_id").ok().flatten(),
            department_id: r.try_get("department_id").ok().flatten(),
            department_name: r.try_get("department_name").ok().flatten(),
            position: r.try_get("position").ok().flatten(),
            job_title: r.try_get("job_title").ok().flatten(),
            phone: r.try_get("phone").ok().flatten(),
            mobile: r.try_get("mobile").ok().flatten(),
        })
        .collect();
    Ok(Json(items))
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ContactSearchResultDto {
    pub id: String,
    pub name: String,
    pub email: String,
    pub phone: Option<String>,
    pub company: Option<String>,
    pub department: Option<String>,
    pub position: Option<String>,
    pub job_title: Option<String>,
    pub source: String,
}

fn search_relevance_rank(kw_lower: &str, name: &str, email: &str, is_system_user: bool) -> (u8, u8, String) {
    let n = name.to_lowercase();
    let e = email.to_lowercase();
    let match_tier = if n == kw_lower || e == kw_lower {
        0 // exact match
    } else if n.starts_with(kw_lower) || e.starts_with(kw_lower) {
        1 // prefix match
    } else if n.contains(kw_lower) || e.contains(kw_lower) {
        2 // substring match on name/email
    } else {
        3 // match on secondary fields (department/position/jobTitle/phone/company)
    };
    let source_tier = if is_system_user { 0 } else { 1 };
    (match_tier, source_tier, n)
}

#[utoipa::path(
    get,
    path = "/api/contacts/search",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연락처 및 사내 사용자 자동완성 검색", body = Vec<ContactSearchResultDto>))
)]
pub async fn search_contacts(
    user: AuthUser,
    State(state): State<AppState>,
    Query(query): Query<ContactQuery>,
) -> Result<Json<Vec<ContactSearchResultDto>>, AppError> {
    let keyword = query
        .q
        .as_deref()
        .or(query.search.as_deref())
        .unwrap_or("")
        .trim();
    if keyword.is_empty() {
        return Ok(Json(vec![]));
    }
    let limit = query.limit.unwrap_or(15).clamp(1, 50);
    let fetch_limit = limit.max(20);
    let kw_lower = keyword.to_lowercase();
    let pattern = format!("%{keyword}%");
    let prefix_pattern = format!("{keyword}%");

    let visible_tenants =
        crate::services::org_sharing::get_visible_tenant_ids(&state.db, &user.tenant_id).await?;
    let placeholders = crate::services::org_sharing::sql_in_placeholders(visible_tenants.len());

    let contact_fut = sqlx::query(
        "SELECT `id`, `name`, `email`, `phone`, `company`, `department`, `position`
         FROM `contact`
         WHERE `user_id` = ? AND `email` IS NOT NULL AND `email` != ''",
    )
    .bind(&user.id)
    .fetch_all(&state.db);

    let user_sql = format!(
        "SELECT u.`id`, u.`tenant_id`, t.`name` AS tenant_name, t.`sort_order` AS tenant_sort_order, u.`name`, u.`email`, u.`mobile`, u.`phone`, u.`position`, u.`job_title`, d.`name` AS department_name
         FROM `user` u
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         LEFT JOIN `tenants` t ON t.`id` = u.`tenant_id`
         WHERE u.`tenant_id` IN ({placeholders}) AND u.`is_active` = TRUE AND u.`employment_status` = 'ACTIVE' AND u.`role` <> 'PLATFORM_ADMIN'
           AND (u.`name` LIKE ? OR u.`email` LIKE ? OR d.`name` LIKE ? OR u.`position` LIKE ? OR u.`job_title` LIKE ? OR u.`employee_id` LIKE ? OR u.`phone` LIKE ? OR u.`mobile` LIKE ?)
         ORDER BY CASE WHEN u.`name` LIKE ? OR u.`email` LIKE ? THEN 0 ELSE 1 END, t.`sort_order` ASC, t.`name` ASC, u.`name` ASC
         LIMIT ?"
    );
    let mut uq = sqlx::query(&user_sql);
    for tid in &visible_tenants {
        uq = uq.bind(tid);
    }
    let user_fut = uq
        .bind(&pattern)
        .bind(&pattern)
        .bind(&pattern)
        .bind(&pattern)
        .bind(&pattern)
        .bind(&pattern)
        .bind(&pattern)
        .bind(&pattern)
        .bind(&prefix_pattern)
        .bind(&prefix_pattern)
        .bind(fetch_limit)
        .fetch_all(&state.db);

    let (contact_rows, user_rows) = tokio::try_join!(contact_fut, user_fut)?;

    let mut ranked: Vec<((u8, u8, i32, String), ContactSearchResultDto)> = Vec::new();
    let mut seen_emails = std::collections::HashSet::<String>::new();

    for r in user_rows {
        let email: String = r.try_get("email").unwrap_or_default();
        if email.is_empty() || !seen_emails.insert(email.to_lowercase()) {
            continue;
        }
        let name: String = r.try_get("name").unwrap_or_default();
        let phone: Option<String> = r
            .try_get::<Option<String>, _>("mobile")
            .ok()
            .flatten()
            .or_else(|| r.try_get::<Option<String>, _>("phone").ok().flatten());
        let company: Option<String> = r.try_get::<Option<String>, _>("tenant_name").ok().flatten();
        let tenant_sort_order: i32 = r.try_get("tenant_sort_order").unwrap_or(0);
        let rank = search_relevance_rank(&kw_lower, &name, &email, true);
        ranked.push((
            (rank.0, rank.1, tenant_sort_order, rank.2),
            ContactSearchResultDto {
                id: r.try_get("id").unwrap_or_default(),
                name,
                email,
                phone,
                company,
                department: r.try_get("department_name").ok().flatten(),
                position: r.try_get("position").ok().flatten(),
                job_title: r.try_get("job_title").ok().flatten(),
                source: "SYSTEM_USER".to_string(),
            },
        ));
    }

    for r in contact_rows {
        let raw_email = r.try_get::<Option<String>, _>("email").ok().flatten().unwrap_or_default();
        let email = decrypt_str(&state.crypto, &raw_email);
        if email.is_empty() {
            continue;
        }
        let raw_name: String = r.try_get("name").unwrap_or_default();
        let name = decrypt_str(&state.crypto, &raw_name);
        let phone = decrypt_opt(&state.crypto, r.try_get("phone").ok().flatten());
        let company: Option<String> = r.try_get("company").ok().flatten();
        let department: Option<String> = r.try_get("department").ok().flatten();
        let matched = name.to_lowercase().contains(&kw_lower)
            || email.to_lowercase().contains(&kw_lower)
            || phone
                .as_deref()
                .map(|s| s.to_lowercase().contains(&kw_lower))
                .unwrap_or(false)
            || company
                .as_deref()
                .map(|s| s.to_lowercase().contains(&kw_lower))
                .unwrap_or(false)
            || department
                .as_deref()
                .map(|s| s.to_lowercase().contains(&kw_lower))
                .unwrap_or(false);
        if !matched || !seen_emails.insert(email.to_lowercase()) {
            continue;
        }
        let rank = search_relevance_rank(&kw_lower, &name, &email, false);
        ranked.push((
            (rank.0, rank.1, i32::MAX, rank.2),
            ContactSearchResultDto {
                id: r.try_get("id").unwrap_or_default(),
                name,
                email,
                phone,
                company,
                department,
                position: r.try_get("position").ok().flatten(),
                job_title: None,
                source: "CONTACT".to_string(),
            },
        ));
    }

    ranked.sort_by(|a, b| a.0.cmp(&b.0));
    ranked.truncate(limit as usize);

    Ok(Json(ranked.into_iter().map(|(_, dto)| dto).collect()))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CheckEmailsRequestDto {
    pub emails: Vec<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct EmailStatusDto {
    pub email: String,
    pub in_contacts: bool,
    pub is_company_user: bool,
    pub is_self: bool,
    pub contact_id: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CheckEmailsResponseDto {
    pub statuses: std::collections::HashMap<String, EmailStatusDto>,
}

#[utoipa::path(
    post,
    path = "/api/contacts/check-emails",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    request_body = CheckEmailsRequestDto,
    responses((status = 200, description = "이메일 등록 여부 일괄 확인", body = CheckEmailsResponseDto))
)]
pub async fn check_emails(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<CheckEmailsRequestDto>,
) -> Result<Json<CheckEmailsResponseDto>, AppError> {
    if dto.emails.len() > 100 {
        return Err(AppError::BadRequest(
            "이메일은 한 번에 최대 100건까지 확인할 수 있습니다.".to_string(),
        ));
    }

    let mut unique_lower: Vec<String> = Vec::new();
    let mut seen = std::collections::HashSet::<String>::new();
    for addr in &dto.emails {
        let trimmed = addr.trim().to_lowercase();
        if !trimmed.is_empty() && seen.insert(trimmed.clone()) {
            unique_lower.push(trimmed);
        }
    }

    let mut contact_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut company_set: std::collections::HashSet<String> = std::collections::HashSet::new();

    if !unique_lower.is_empty() {
        let visible_tenants =
            crate::services::org_sharing::get_visible_tenant_ids(&state.db, &user.tenant_id).await?;

        let unique_set: std::collections::HashSet<String> = unique_lower.iter().cloned().collect();
        let mut contact_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
            "SELECT `id`, `email` FROM `contact` WHERE `user_id` = ",
        );
        contact_qb.push_bind(&user.id);
        contact_qb.push(" AND `email` IS NOT NULL AND `email` != ''");

        let mut company_qb = sqlx::QueryBuilder::<sqlx::MySql>::new(
            "SELECT LOWER(`email`) AS email_lower FROM `user` WHERE `tenant_id` IN (",
        );
        {
            let mut sep = company_qb.separated(", ");
            for tid in &visible_tenants {
                sep.push_bind(tid);
            }
            sep.push_unseparated(")");
        }
        company_qb.push(" AND `is_active` = TRUE AND LOWER(`email`) IN (");
        {
            let mut sep = company_qb.separated(", ");
            for em in &unique_lower {
                sep.push_bind(em);
            }
            sep.push_unseparated(")");
        }

        let (contact_rows, company_rows) = tokio::try_join!(
            contact_qb.build().fetch_all(&state.db),
            company_qb.build().fetch_all(&state.db)
        )?;

        for r in contact_rows {
            if let (Ok(id), Ok(Some(raw_em))) = (r.try_get::<String, _>("id"), r.try_get::<Option<String>, _>("email")) {
                let em = decrypt_str(&state.crypto, &raw_em).trim().to_lowercase();
                if !em.is_empty() && unique_set.contains(&em) {
                    contact_map.entry(em).or_insert(id);
                }
            }
        }
        for r in company_rows {
            if let Ok(em) = r.try_get::<String, _>("email_lower") {
                company_set.insert(em);
            }
        }
    }

    let self_lower = user.email.to_lowercase();
    let mut statuses = std::collections::HashMap::new();
    for addr in dto.emails {
        let trimmed = addr.trim().to_lowercase();
        let contact_id = contact_map.get(&trimmed).cloned();
        let is_company = company_set.contains(&trimmed);
        statuses.insert(
            addr.clone(),
            EmailStatusDto {
                email: addr,
                in_contacts: contact_id.is_some(),
                is_company_user: is_company,
                is_self: trimmed == self_lower,
                contact_id,
            },
        );
    }

    Ok(Json(CheckEmailsResponseDto { statuses }))
}

#[utoipa::path(
    post,
    path = "/api/contacts",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    request_body = CreateContactDto,
    responses((status = 201, description = "연락처 생성", body = ContactDto))
)]
pub async fn create_contact(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateContactDto>,
) -> Result<(StatusCode, Json<ContactDto>), AppError> {
    let id = uuid::Uuid::new_v4().to_string();
    let enc_name = encrypt_str(&state.crypto, &dto.name)?;
    let enc_email = encrypt_opt(&state.crypto, &dto.email)?;
    let enc_phone = encrypt_opt(&state.crypto, &dto.phone)?;
    let enc_company_phone = encrypt_opt(&state.crypto, &dto.company_phone)?;
    let enc_birthday = encrypt_opt(&state.crypto, &dto.birthday)?;
    let enc_address = encrypt_opt(&state.crypto, &dto.address)?;
    sqlx::query(
        "INSERT INTO `contact` (`id`, `tenant_id`, `user_id`, `group_id`, `name`, `email`, `phone`, `company`, `department`, `position`, `company_phone`, `company_fax`, `mobile_country_code`, `birthday`, `postal_code`, `address`, `address_detail`, `website_url`, `memo`, `is_starred`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&dto.group_id)
    .bind(&enc_name)
    .bind(&enc_email)
    .bind(&enc_phone)
    .bind(&dto.company)
    .bind(&dto.department)
    .bind(&dto.position)
    .bind(&enc_company_phone)
    .bind(&dto.company_fax)
    .bind(dto.mobile_country_code.as_deref().unwrap_or("+82"))
    .bind(&enc_birthday)
    .bind(&dto.postal_code)
    .bind(&enc_address)
    .bind(&dto.address_detail)
    .bind(&dto.website_url)
    .bind(&dto.memo)
    .bind(dto.is_starred.unwrap_or(false))
    .execute(&state.db)
    .await?;

    let row = sqlx::query("SELECT * FROM `contact` WHERE `id` = ?")
        .bind(&id)
        .fetch_one(&state.db)
        .await?;
    Ok((StatusCode::CREATED, Json(row_to_contact(&row, &state.crypto))))
}

#[utoipa::path(
    get,
    path = "/api/contacts/{id}",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연락처 상세", body = ContactDto))
)]
pub async fn get_contact(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<ContactDto>, AppError> {
    let row = sqlx::query("SELECT * FROM `contact` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("연락처를 찾을 수 없습니다.".to_string()))?;
    Ok(Json(row_to_contact(&row, &state.crypto)))
}

#[utoipa::path(
    patch,
    path = "/api/contacts/{id}",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    request_body = UpdateContactDto,
    responses((status = 200, description = "연락처 수정", body = ContactDto))
)]
pub async fn update_contact(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateContactDto>,
) -> Result<Json<ContactDto>, AppError> {
    let enc_name = encrypt_opt(&state.crypto, &dto.name)?;
    let enc_email = encrypt_opt(&state.crypto, &dto.email)?;
    let enc_phone = encrypt_opt(&state.crypto, &dto.phone)?;
    let enc_company_phone = encrypt_opt(&state.crypto, &dto.company_phone)?;
    let enc_birthday = encrypt_opt(&state.crypto, &dto.birthday)?;
    let enc_address = encrypt_opt(&state.crypto, &dto.address)?;
    sqlx::query(
        "UPDATE `contact` SET
            `name` = COALESCE(?, `name`),
            `email` = COALESCE(?, `email`),
            `phone` = COALESCE(?, `phone`),
            `group_id` = COALESCE(?, `group_id`),
            `company` = COALESCE(?, `company`),
            `department` = COALESCE(?, `department`),
            `position` = COALESCE(?, `position`),
            `company_phone` = COALESCE(?, `company_phone`),
            `company_fax` = COALESCE(?, `company_fax`),
            `mobile_country_code` = COALESCE(?, `mobile_country_code`),
            `birthday` = COALESCE(?, `birthday`),
            `postal_code` = COALESCE(?, `postal_code`),
            `address` = COALESCE(?, `address`),
            `address_detail` = COALESCE(?, `address_detail`),
            `website_url` = COALESCE(?, `website_url`),
            `memo` = COALESCE(?, `memo`),
            `is_starred` = COALESCE(?, `is_starred`)
         WHERE `id` = ? AND `user_id` = ?",
    )
    .bind(&enc_name)
    .bind(&enc_email)
    .bind(&enc_phone)
    .bind(&dto.group_id)
    .bind(&dto.company)
    .bind(&dto.department)
    .bind(&dto.position)
    .bind(&enc_company_phone)
    .bind(&dto.company_fax)
    .bind(&dto.mobile_country_code)
    .bind(&enc_birthday)
    .bind(&dto.postal_code)
    .bind(&enc_address)
    .bind(&dto.address_detail)
    .bind(&dto.website_url)
    .bind(&dto.memo)
    .bind(dto.is_starred)
    .bind(&id)
    .bind(&user.id)
    .execute(&state.db)
    .await?;

    let row = sqlx::query("SELECT * FROM `contact` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("연락처를 찾을 수 없습니다.".to_string()))?;
    Ok(Json(row_to_contact(&row, &state.crypto)))
}

#[utoipa::path(
    delete,
    path = "/api/contacts/{id}",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연락처 삭제"))
)]
pub async fn delete_contact(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let res = sqlx::query("DELETE FROM `contact` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("연락처를 찾을 수 없습니다.".to_string()));
    }
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(
    patch,
    path = "/api/contacts/{id}/star",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연락처 즐겨찾기 토글"))
)]
pub async fn toggle_star(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let res = sqlx::query(
        "UPDATE `contact` SET `is_starred` = NOT `is_starred` WHERE `id` = ? AND `user_id` = ?",
    )
    .bind(&id)
    .bind(&user.id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("연락처를 찾을 수 없습니다.".to_string()));
    }
    Ok(Json(serde_json::json!({ "success": true })))
}

#[utoipa::path(
    post,
    path = "/api/contacts/bulk-delete",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연락처 일괄 삭제"))
)]
pub async fn bulk_delete_contacts(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let ids = body
        .get("ids")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut deleted = 0u64;
    for id_val in &ids {
        if let Some(id) = id_val.as_str() {
            if let Ok(res) = sqlx::query("DELETE FROM `contact` WHERE `id` = ? AND `user_id` = ?")
                .bind(id)
                .bind(&user.id)
                .execute(&state.db)
                .await
            {
                deleted += res.rows_affected();
            }
        }
    }
    Ok(Json(serde_json::json!({ "success": true, "count": deleted })))
}

#[utoipa::path(
    get,
    path = "/api/contacts/groups",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연락처 그룹 목록"))
)]
pub async fn list_groups(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<serde_json::Value>>, AppError> {
    let rows = sqlx::query(
        "SELECT `id`, `name`, `color`, `sort_order` FROM `contact_group` WHERE `user_id` = ? ORDER BY `sort_order` ASC, `name` ASC",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.try_get::<String, _>("id").unwrap_or_default(),
                "name": r.try_get::<String, _>("name").unwrap_or_default(),
                "color": r.try_get::<Option<String>, _>("color").ok().flatten(),
                "sortOrder": r.try_get::<i32, _>("sort_order").unwrap_or(0),
            })
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/contacts/groups",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    request_body = CreateContactGroupDto,
    responses((status = 201, description = "연락처 그룹 생성"))
)]
pub async fn create_group(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateContactGroupDto>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    let id = uuid::Uuid::new_v4().to_string();
    let color = dto.color.unwrap_or_else(|| "#0284c7".to_string());
    let sort_order = dto.sort_order.unwrap_or(0);
    sqlx::query(
        "INSERT INTO `contact_group` (`id`, `tenant_id`, `user_id`, `name`, `color`, `sort_order`) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(dto.name.trim())
    .bind(&color)
    .bind(sort_order)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id,
            "name": dto.name,
            "color": color,
            "sortOrder": sort_order,
        })),
    ))
}

#[utoipa::path(
    delete,
    path = "/api/contacts/groups/{id}",
    tag = "Contacts",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "연락처 그룹 삭제"))
)]
pub async fn delete_group(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let exists: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `contact_group` WHERE `id` = ? AND `user_id` = ?",
    )
    .bind(&id)
    .bind(&user.id)
    .fetch_one(&state.db)
    .await?;
    if exists == 0 {
        return Err(AppError::NotFound("연락처 그룹을 찾을 수 없습니다.".to_string()));
    }
    let _ = sqlx::query("UPDATE `contact` SET `group_id` = NULL WHERE `group_id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await;
    sqlx::query("DELETE FROM `contact_group` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(patch, path = "/api/contacts/groups/{id}", tag = "Contacts", security(("bearerAuth" = [])), responses((status = 200, description = "연락처 그룹 수정")))]
pub async fn update_group(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let name = body.get("name").and_then(|v| v.as_str());
    let color = body.get("color").and_then(|v| v.as_str());
    let sort_order = body.get("sortOrder").and_then(|v| v.as_i64()).map(|n| n as i32);
    sqlx::query(
        "UPDATE `contact_group` SET `name` = COALESCE(?, `name`), `color` = COALESCE(?, `color`), `sort_order` = COALESCE(?, `sort_order`) WHERE `id` = ? AND `user_id` = ?",
    )
    .bind(name)
    .bind(color)
    .bind(sort_order)
    .bind(&id)
    .bind(&user.id)
    .execute(&state.db)
    .await?;
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[derive(Default)]
struct ParsedImportContact {
    name: String,
    email: Option<String>,
    phone: Option<String>,
    company: Option<String>,
    department: Option<String>,
    position: Option<String>,
    company_phone: Option<String>,
    company_fax: Option<String>,
    mobile_country_code: String,
    birthday: Option<String>,
    postal_code: Option<String>,
    address: Option<String>,
    address_detail: Option<String>,
    website_url: Option<String>,
    memo: Option<String>,
}

/// RFC 4180 준수 따옴표 및 줄바꿈 지원 CSV 파서
fn parse_csv_rows(text: &str) -> Vec<Vec<String>> {
    let clean = text.strip_prefix('\u{FEFF}').unwrap_or(text);
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut current_row: Vec<String> = Vec::new();
    let mut current_field = String::new();
    let mut in_quotes = false;
    let mut chars = clean.chars().peekable();

    while let Some(c) = chars.next() {
        if c == '"' {
            if in_quotes && chars.peek() == Some(&'"') {
                current_field.push('"');
                chars.next();
            } else {
                in_quotes = !in_quotes;
            }
        } else if c == ',' && !in_quotes {
            current_row.push(current_field);
            current_field = String::new();
        } else if (c == '\r' || c == '\n') && !in_quotes {
            if c == '\r' && chars.peek() == Some(&'\n') {
                chars.next();
            }
            current_row.push(current_field);
            if current_row.iter().any(|f| !f.trim().is_empty()) {
                rows.push(current_row);
            }
            current_row = Vec::new();
            current_field = String::new();
        } else {
            current_field.push(c);
        }
    }

    if !current_field.is_empty() || !current_row.is_empty() {
        current_row.push(current_field);
        if current_row.iter().any(|f| !f.trim().is_empty()) {
            rows.push(current_row);
        }
    }

    rows
}

fn xml_unescape(s: &str) -> String {
    s.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", "\"")
        .replace("&apos;", "'")
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// XLSX 셀 좌표(예: `r="C2"`)에서 0-based 열 인덱스 추출
fn parse_xlsx_col_index(header: &str) -> Option<usize> {
    let r_pos = header.find("r=\"")?;
    let after = &header[r_pos + 3..];
    let coord = after.split('"').next()?;
    let mut col: usize = 0;
    let mut has_alpha = false;
    for b in coord.bytes() {
        if b.is_ascii_alphabetic() {
            has_alpha = true;
            col = col * 26 + ((b.to_ascii_uppercase() - b'A') as usize + 1);
        } else {
            break;
        }
    }
    if has_alpha && col > 0 {
        Some(col - 1)
    } else {
        None
    }
}

fn parse_xlsx_rows(bytes: &[u8]) -> Vec<Vec<String>> {
    use std::io::Read;
    let Ok(mut archive) = zip::ZipArchive::new(std::io::Cursor::new(bytes)) else {
        return Vec::new();
    };
    let mut shared_strings: Vec<String> = Vec::new();
    if let Ok(mut ss_file) = archive.by_name("xl/sharedStrings.xml") {
        let mut ss_xml = String::new();
        if ss_file.read_to_string(&mut ss_xml).is_ok() {
            for si in ss_xml.split("<si").skip(1) {
                let mut text = String::new();
                for t_seg in si.split("<t").skip(1) {
                    if let Some((attrs, rest)) = t_seg.split_once('>') {
                        if attrs.ends_with('/') {
                            continue;
                        }
                        if let Some((val, _)) = rest.split_once("</t>") {
                            text.push_str(&xml_unescape(val));
                        }
                    }
                }
                shared_strings.push(text);
            }
        }
    }
    let mut sheet_xml = String::new();
    if let Ok(mut s_file) = archive.by_name("xl/worksheets/sheet1.xml") {
        let _ = s_file.read_to_string(&mut sheet_xml);
    }
    if sheet_xml.is_empty() {
        return Vec::new();
    }
    let mut rows = Vec::new();
    for row_seg in sheet_xml.split("<row").skip(1) {
        let row_body = row_seg.split("</row>").next().unwrap_or("");
        let mut row_vals: Vec<String> = Vec::new();
        for c_seg in row_body.split("<c").skip(1) {
            // "<c" 다음 문자가 공백이나 '>'가 아니면 다른 태그(<col 등)이므로 무시
            if !c_seg.starts_with(' ') && !c_seg.starts_with('>') {
                continue;
            }
            let header = c_seg.split('>').next().unwrap_or("");
            let is_shared = header.contains("t=\"s\"");
            let is_inline = header.contains("t=\"inlineStr\"");
            let cell_body = c_seg.split("</c>").next().unwrap_or("");
            let val = if is_inline {
                cell_body
                    .split("<t")
                    .nth(1)
                    .and_then(|s| s.split_once('>'))
                    .and_then(|(attrs, r)| {
                        if attrs.ends_with('/') {
                            None
                        } else {
                            r.split_once("</t>")
                        }
                    })
                    .map(|(v, _)| xml_unescape(v))
                    .unwrap_or_default()
            } else if let Some((_, v_rest)) = cell_body.split_once("<v>") {
                let raw_v = v_rest.split("</v>").next().unwrap_or("").trim();
                if is_shared {
                    raw_v
                        .parse::<usize>()
                        .ok()
                        .and_then(|idx| shared_strings.get(idx).cloned())
                        .unwrap_or_default()
                } else {
                    xml_unescape(raw_v)
                }
            } else {
                String::new()
            };

            if let Some(col_idx) = parse_xlsx_col_index(header) {
                if row_vals.len() <= col_idx {
                    row_vals.resize(col_idx + 1, String::new());
                }
                row_vals[col_idx] = val;
            } else {
                row_vals.push(val);
            }
        }
        if row_vals.iter().any(|v| !v.trim().is_empty()) {
            rows.push(row_vals);
        }
    }
    rows
}

fn clean_email_value(raw: &str) -> Option<String> {
    // &nbsp; 대소문자 무관 제거
    let mut cleaned = raw.to_string();
    loop {
        let lower = cleaned.to_lowercase();
        if let Some(pos) = lower.find("&nbsp;") {
            cleaned.replace_range(pos..pos + 6, "");
        } else {
            break;
        }
    }
    let trimmed = cleaned.trim().to_string();
    if !trimmed.is_empty() && trimmed.contains('@') {
        Some(trimmed)
    } else {
        None
    }
}

fn has_korean_char(s: &str) -> bool {
    s.chars()
        .any(|c| ('\u{AC00}'..='\u{D7A3}').contains(&c) || ('\u{3131}'..='\u{318E}').contains(&c))
}

fn parse_standard_rows(raw_rows: &[Vec<String>]) -> Vec<ParsedImportContact> {
    if raw_rows.len() < 2 {
        return Vec::new();
    }

    let header: Vec<String> = raw_rows[0]
        .iter()
        .map(|h| {
            let cleaned = h.trim().to_lowercase().replace(['\u{FEFF}', '"'], "");
            cleaned.split_whitespace().collect::<Vec<_>>().join(" ")
        })
        .collect();

    let find_exact = |names: &[&str]| -> Option<usize> {
        header.iter().position(|h| names.iter().any(|n| h == n))
    };

    let find_with_pattern = |include_patterns: &[&str], exclude_patterns: &[&str]| -> Option<usize> {
        for p in include_patterns {
            if let Some(exact) = header.iter().position(|h| h == p) {
                return Some(exact);
            }
        }
        header.iter().position(|h| {
            include_patterns.iter().any(|p| h.contains(p))
                && !exclude_patterns.iter().any(|ep| h.contains(ep))
        })
    };

    let name_idx = find_exact(&[
        "이름",
        "name",
        "성명",
        "display name",
        "표시 이름",
        "full name",
        "file as",
    ]);
    let first_name_idx = find_exact(&["first name", "이름(first)", "given name"]);
    let last_name_idx = find_exact(&["last name", "성", "성(last)", "family name"]);

    let company_idx = find_exact(&[
        "회사",
        "company",
        "organization name",
        "organization 1 - name",
        "직장",
    ]);
    let dept_idx = find_exact(&[
        "부서",
        "department",
        "organization department",
        "organization 1 - department",
    ]);
    let position_idx = find_exact(&[
        "직급",
        "직책",
        "직함",
        "직위",
        "job title",
        "title",
        "position",
        "organization title",
    ]);

    let company_phone_idx = find_exact(&[
        "회사전화번호",
        "회사 전화",
        "회사전화",
        "직장전화",
        "직장 전화",
        "business phone",
        "company phone",
        "office phone",
    ]);
    let company_fax_idx = find_exact(&[
        "회사팩스번호",
        "회사 팩스",
        "팩스",
        "팩스번호",
        "fax",
        "business fax",
        "company fax",
    ]);

    let country_code_idx = find_exact(&[
        "휴대전화 국가번호",
        "국가번호",
        "country code",
        "mobile country code",
    ]);
    let mobile_phone_idx = find_with_pattern(
        &[
            "휴대전화번호",
            "휴대전화",
            "휴대폰",
            "모바일",
            "phone 1 - value",
            "mobile phone",
            "mobile",
            "phone",
            "tel",
            "전화번호",
        ],
        &["회사", "직장", "팩스", "label", "type"],
    );

    let email_idx = find_with_pattern(
        &[
            "메일",
            "이메일",
            "전자 메일 주소",
            "전자 메일",
            "e-mail 1 - value",
            "e-mail - value",
            "email 1 - value",
            "email",
            "e-mail",
        ],
        &["label", "type", "pref"],
    );

    let birthday_idx = find_exact(&["생일", "생년월일", "birthday"]);
    let postal_code_idx = find_exact(&["우편번호", "postal code", "zip code", "zip"]);
    let address_idx = find_exact(&[
        "주소",
        "address",
        "address 1 - formatted",
        "address 1 - street",
    ]);
    let address_detail_idx = find_exact(&[
        "상세주소",
        "상세 주소",
        "address detail",
        "address 2",
        "address2",
    ]);
    let url_idx = find_exact(&["url", "website", "홈페이지", "웹사이트", "website 1 - value"]);
    let memo_idx = find_with_pattern(&["메모", "notes", "note", "memo", "설명", "비고"], &[]);

    let mut contacts = Vec::new();
    for row in raw_rows.iter().skip(1) {
        let get_col = |idx_opt: Option<usize>| -> Option<String> {
            idx_opt
                .and_then(|i| row.get(i))
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty())
        };

        let mut name = get_col(name_idx).unwrap_or_default();
        if name.is_empty() {
            let first = get_col(first_name_idx).unwrap_or_default();
            let last = get_col(last_name_idx).unwrap_or_default();
            if !last.is_empty() && !first.is_empty() {
                if has_korean_char(&last) || has_korean_char(&first) {
                    name = format!("{last}{first}");
                } else {
                    name = format!("{last} {first}");
                }
            } else if !last.is_empty() {
                name = last;
            } else {
                name = first;
            }
        }

        let email = get_col(email_idx).and_then(|s| clean_email_value(&s));
        let phone = get_col(mobile_phone_idx);
        let company = get_col(company_idx);

        if name.is_empty() && email.is_none() && phone.is_none() && company.is_none() {
            continue;
        }

        if name.is_empty() {
            name = email
                .as_deref()
                .and_then(|e| e.split('@').next())
                .filter(|s| !s.is_empty())
                .map(|s| s.to_string())
                .or_else(|| phone.clone())
                .or_else(|| company.clone())
                .unwrap_or_else(|| "연락처".to_string());
        }

        let mobile_country_code = get_col(country_code_idx).unwrap_or_else(|| "+82".to_string());

        contacts.push(ParsedImportContact {
            name,
            email,
            phone,
            company,
            department: get_col(dept_idx),
            position: get_col(position_idx),
            company_phone: get_col(company_phone_idx),
            company_fax: get_col(company_fax_idx),
            mobile_country_code,
            birthday: get_col(birthday_idx),
            postal_code: get_col(postal_code_idx),
            address: get_col(address_idx),
            address_detail: get_col(address_detail_idx),
            website_url: get_col(url_idx),
            memo: get_col(memo_idx),
        });
    }
    contacts
}

fn parse_vcard_text(vcf_content: &str) -> Vec<ParsedImportContact> {
    let mut contacts = Vec::new();
    // 대소문자 무관하게 BEGIN:VCARD 블록 분리
    let lower = vcf_content.to_lowercase();
    let mut starts: Vec<usize> = lower.match_indices("begin:vcard").map(|(i, _)| i).collect();
    if starts.is_empty() {
        return contacts;
    }
    starts.push(vcf_content.len());

    for win in starts.windows(2) {
        let block = &vcf_content[win[0]..win[1]];
        let mut name = String::new();
        let mut email: Option<String> = None;
        let mut phone: Option<String> = None;
        let mut company: Option<String> = None;
        let mut department: Option<String> = None;
        let mut position: Option<String> = None;
        let mut birthday: Option<String> = None;
        let mut address: Option<String> = None;
        let mut website_url: Option<String> = None;
        let mut memo: Option<String> = None;

        for raw_line in block.lines() {
            let l = raw_line.trim();
            if l.is_empty()
                || l.eq_ignore_ascii_case("BEGIN:VCARD")
                || l.to_uppercase().starts_with("END:VCARD")
            {
                continue;
            }
            let Some((k_raw, v_raw)) = l.split_once(':') else {
                continue;
            };
            let k = k_raw.split(';').next().unwrap_or("").trim().to_uppercase();
            let v = v_raw.trim();
            if v.is_empty() {
                continue;
            }
            match k.as_str() {
                "FN" => name = v.to_string(),
                "N" if name.is_empty() => {
                    let mut parts: Vec<&str> =
                        v.split(';').map(|s| s.trim()).filter(|s| !s.is_empty()).collect();
                    parts.reverse();
                    name = parts.join(" ");
                }
                "EMAIL" if email.is_none() => {
                    email = clean_email_value(v);
                }
                "TEL" if phone.is_none() => {
                    phone = Some(v.to_string());
                }
                "ORG" => {
                    let parts: Vec<&str> = v.split(';').collect();
                    company = parts
                        .first()
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty());
                    if parts.len() > 1 {
                        let dept = parts[1..]
                            .iter()
                            .map(|s| s.trim())
                            .filter(|s| !s.is_empty())
                            .collect::<Vec<_>>()
                            .join(" / ");
                        if !dept.is_empty() {
                            department = Some(dept);
                        }
                    }
                }
                "TITLE" => position = Some(v.to_string()),
                "NOTE" => memo = Some(v.to_string()),
                "BDAY" => birthday = Some(v.to_string()),
                "ADR" => {
                    let addr = v
                        .split(';')
                        .map(|s| s.trim())
                        .filter(|s| !s.is_empty())
                        .collect::<Vec<_>>()
                        .join(" ");
                    if !addr.is_empty() {
                        address = Some(addr);
                    }
                }
                "URL" => website_url = Some(v.to_string()),
                _ => {}
            }
        }

        if !name.is_empty() || email.is_some() || phone.is_some() {
            if name.is_empty() {
                name = email
                    .as_deref()
                    .and_then(|e| e.split('@').next())
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string())
                    .or_else(|| phone.clone())
                    .unwrap_or_else(|| "연락처".to_string());
            }
            contacts.push(ParsedImportContact {
                name,
                email,
                phone,
                company,
                department,
                position,
                mobile_country_code: "+82".to_string(),
                birthday,
                address,
                website_url,
                memo,
                ..Default::default()
            });
        }
    }
    contacts
}

#[utoipa::path(post, path = "/api/contacts/import", tag = "Contacts", security(("bearerAuth" = [])), responses((status = 200, description = "연락처 일괄 임포트")))]
pub async fn import_contacts(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    use base64::Engine as _;
    let duplicate_action = body
        .get("duplicateAction")
        .or_else(|| body.get("duplicatePolicy"))
        .and_then(|v| v.as_str())
        .unwrap_or("SKIP")
        .to_uppercase();
    let group_id = body
        .get("groupId")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string());

    let mut parsed_list: Vec<ParsedImportContact> = Vec::new();
    if let Some(arr) = body.get("contacts").and_then(|v| v.as_array()) {
        for item in arr {
            let gs = |k: &str| {
                item.get(k)
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty())
            };
            let mut name = gs("name").unwrap_or_default();
            let email = gs("email").and_then(|s| clean_email_value(&s));
            let phone = gs("phone");
            let company = gs("company");
            if name.is_empty() && email.is_none() && phone.is_none() && company.is_none() {
                continue;
            }
            if name.is_empty() {
                name = email
                    .as_deref()
                    .and_then(|e| e.split('@').next())
                    .filter(|s| !s.is_empty())
                    .map(|s| s.to_string())
                    .or_else(|| phone.clone())
                    .or_else(|| company.clone())
                    .unwrap_or_else(|| "연락처".to_string());
            }
            parsed_list.push(ParsedImportContact {
                name,
                email,
                phone,
                company,
                department: gs("department"),
                position: gs("position"),
                company_phone: gs("companyPhone"),
                company_fax: gs("companyFax"),
                mobile_country_code: gs("mobileCountryCode").unwrap_or_else(|| "+82".to_string()),
                birthday: gs("birthday"),
                postal_code: gs("postalCode"),
                address: gs("address"),
                address_detail: gs("addressDetail"),
                website_url: gs("websiteUrl"),
                memo: gs("memo"),
            });
        }
    } else {
        // 프론트엔드/NestJS 표준(fileContent + filename) 및 하위 호환(format + contentBase64/content) 모두 지원
        let filename = body
            .get("filename")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        let ext_from_filename = filename
            .rsplit('.')
            .next()
            .filter(|_| filename.contains('.'))
            .unwrap_or("")
            .to_lowercase();
        let format = if !ext_from_filename.is_empty() {
            ext_from_filename
        } else {
            body.get("format")
                .and_then(|v| v.as_str())
                .unwrap_or("csv")
                .to_lowercase()
        };

        let raw_bytes: Vec<u8> = if let Some(fc) = body.get("fileContent").and_then(|v| v.as_str()) {
            if let Some((_, b64)) = fc.split_once(";base64,") {
                base64::engine::general_purpose::STANDARD
                    .decode(b64.trim())
                    .unwrap_or_default()
            } else if (format == "xlsx" || format == "xls")
                && fc
                    .trim()
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'=' | b'\r' | b'\n'))
            {
                base64::engine::general_purpose::STANDARD
                    .decode(fc.trim().replace(['\r', '\n'], ""))
                    .unwrap_or_else(|_| fc.as_bytes().to_vec())
            } else {
                fc.as_bytes().to_vec()
            }
        } else if let Some(b64) = body.get("contentBase64").and_then(|v| v.as_str()) {
            let clean = b64.split(',').last().unwrap_or(b64).trim();
            base64::engine::general_purpose::STANDARD
                .decode(clean)
                .unwrap_or_default()
        } else if let Some(txt) = body.get("content").and_then(|v| v.as_str()) {
            txt.as_bytes().to_vec()
        } else {
            Vec::new()
        };

        if !raw_bytes.is_empty() {
            if format == "vcf" || format == "vcard" {
                let txt = String::from_utf8_lossy(&raw_bytes);
                parsed_list = parse_vcard_text(&txt);
            } else if format == "xlsx" || format == "xls" {
                let table_rows = parse_xlsx_rows(&raw_bytes);
                parsed_list = parse_standard_rows(&table_rows);
            } else {
                let txt = String::from_utf8_lossy(&raw_bytes);
                if txt.to_uppercase().contains("BEGIN:VCARD") {
                    parsed_list = parse_vcard_text(&txt);
                } else {
                    let table_rows = parse_csv_rows(&txt);
                    parsed_list = parse_standard_rows(&table_rows);
                }
            }
        }
    }

    let total = parsed_list.len();
    let mut imported = 0usize;
    let mut skipped = 0usize;
    let mut errors: Vec<String> = Vec::new();

    let existing_rows = sqlx::query(
        "SELECT `id`, `name`, `email`, `phone` FROM `contact` WHERE `user_id` = ?",
    )
    .bind(&user.id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    struct ExistingContactKey {
        id: String,
        name: String,
        email_lower: Option<String>,
        phone: Option<String>,
    }
    let mut existing_keys: Vec<ExistingContactKey> = existing_rows
        .iter()
        .map(|r| {
            let id: String = r.try_get("id").unwrap_or_default();
            let raw_name: String = r.try_get("name").unwrap_or_default();
            let raw_email: Option<String> = r.try_get("email").ok().flatten();
            let raw_phone: Option<String> = r.try_get("phone").ok().flatten();
            ExistingContactKey {
                id,
                name: decrypt_str(&state.crypto, &raw_name),
                email_lower: decrypt_opt(&state.crypto, raw_email)
                    .map(|s| s.trim().to_lowercase())
                    .filter(|s| !s.is_empty()),
                phone: decrypt_opt(&state.crypto, raw_phone).filter(|s| !s.is_empty()),
            }
        })
        .collect();

    for pc in parsed_list {
        // 중복 판별: email 우선 -> (name, phone) -> (name)
        let existing_id: Option<String> = if let Some(ref em) = pc.email {
            let em_l = em.trim().to_lowercase();
            existing_keys
                .iter()
                .find(|k| k.email_lower.as_deref() == Some(em_l.as_str()))
                .map(|k| k.id.clone())
        } else if let Some(ref ph) = pc.phone {
            existing_keys
                .iter()
                .find(|k| k.name == pc.name && k.phone.as_deref() == Some(ph.as_str()))
                .map(|k| k.id.clone())
        } else {
            existing_keys
                .iter()
                .find(|k| k.name == pc.name)
                .map(|k| k.id.clone())
        };

        let enc_name = encrypt_str(&state.crypto, &pc.name)?;
        let enc_email = encrypt_opt(&state.crypto, &pc.email)?;
        let enc_phone = encrypt_opt(&state.crypto, &pc.phone)?;
        let enc_company_phone = encrypt_opt(&state.crypto, &pc.company_phone)?;
        let enc_birthday = encrypt_opt(&state.crypto, &pc.birthday)?;
        let enc_address = encrypt_opt(&state.crypto, &pc.address)?;

        if let Some(eid) = existing_id {
            if duplicate_action == "SKIP" {
                skipped += 1;
                continue;
            } else if duplicate_action == "OVERWRITE" {
                match sqlx::query(
                    "UPDATE `contact` SET `name` = ?, `email` = COALESCE(?, `email`), `phone` = COALESCE(?, `phone`), `company` = COALESCE(?, `company`), `department` = COALESCE(?, `department`), `position` = COALESCE(?, `position`), `company_phone` = COALESCE(?, `company_phone`), `company_fax` = COALESCE(?, `company_fax`), `mobile_country_code` = ?, `birthday` = COALESCE(?, `birthday`), `postal_code` = COALESCE(?, `postal_code`), `address` = COALESCE(?, `address`), `address_detail` = COALESCE(?, `address_detail`), `website_url` = COALESCE(?, `website_url`), `memo` = COALESCE(?, `memo`) WHERE `id` = ?",
                )
                .bind(&enc_name)
                .bind(&enc_email)
                .bind(&enc_phone)
                .bind(&pc.company)
                .bind(&pc.department)
                .bind(&pc.position)
                .bind(&enc_company_phone)
                .bind(&pc.company_fax)
                .bind(&pc.mobile_country_code)
                .bind(&enc_birthday)
                .bind(&pc.postal_code)
                .bind(&enc_address)
                .bind(&pc.address_detail)
                .bind(&pc.website_url)
                .bind(&pc.memo)
                .bind(&eid)
                .execute(&state.db)
                .await
                {
                    Ok(_) => imported += 1,
                    Err(e) => errors.push(format!("{}: {e}", pc.name)),
                }
                continue;
            }
            // KEEP_BOTH: 아래 INSERT 진행
        }

        let new_id = uuid::Uuid::new_v4().to_string();
        match sqlx::query(
            "INSERT INTO `contact` (`id`, `tenant_id`, `user_id`, `group_id`, `name`, `email`, `phone`, `company`, `department`, `position`, `company_phone`, `company_fax`, `mobile_country_code`, `birthday`, `postal_code`, `address`, `address_detail`, `website_url`, `memo`)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&new_id)
        .bind(&user.tenant_id)
        .bind(&user.id)
        .bind(&group_id)
        .bind(&enc_name)
        .bind(&enc_email)
        .bind(&enc_phone)
        .bind(&pc.company)
        .bind(&pc.department)
        .bind(&pc.position)
        .bind(&enc_company_phone)
        .bind(&pc.company_fax)
        .bind(&pc.mobile_country_code)
        .bind(&enc_birthday)
        .bind(&pc.postal_code)
        .bind(&enc_address)
        .bind(&pc.address_detail)
        .bind(&pc.website_url)
        .bind(&pc.memo)
        .execute(&state.db)
        .await
        {
            Ok(_) => {
                existing_keys.push(ExistingContactKey {
                    id: new_id,
                    name: pc.name.clone(),
                    email_lower: pc.email.as_deref().map(|s| s.trim().to_lowercase()),
                    phone: pc.phone.clone(),
                });
                imported += 1;
            }
            Err(e) => errors.push(format!("{}: {e}", pc.name)),
        }
    }

    Ok(Json(serde_json::json!({
        "success": true,
        "total": total,
        "imported": imported,
        "skipped": skipped,
        "errors": errors
    })))
}

#[utoipa::path(get, path = "/api/contacts/export", tag = "Contacts", security(("bearerAuth" = [])), responses((status = 200, description = "연락처 내보내기 (xlsx/csv/vcf)")))]
pub async fn export_contacts(
    user: AuthUser,
    State(state): State<AppState>,
    Query(q): Query<std::collections::HashMap<String, String>>,
) -> Result<axum::response::Response, AppError> {
    let format = q
        .get("format")
        .map(|s| s.trim().to_lowercase())
        .unwrap_or_else(|| "csv".to_string());
    let group_id = q
        .get("groupId")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty() && s != "all");

    let mut rows = if let Some(ref gid) = group_id {
        if gid == "starred" {
            sqlx::query("SELECT * FROM `contact` WHERE `user_id` = ? AND `is_starred` = TRUE")
                .bind(&user.id)
                .fetch_all(&state.db)
                .await?
        } else if gid == "ungrouped" {
            sqlx::query("SELECT * FROM `contact` WHERE `user_id` = ? AND `group_id` IS NULL")
                .bind(&user.id)
                .fetch_all(&state.db)
                .await?
        } else {
            sqlx::query("SELECT * FROM `contact` WHERE `user_id` = ? AND `group_id` = ?")
                .bind(&user.id)
                .bind(gid)
                .fetch_all(&state.db)
                .await?
        }
    } else {
        sqlx::query("SELECT * FROM `contact` WHERE `user_id` = ?")
            .bind(&user.id)
            .fetch_all(&state.db)
            .await?
    };

    let date_str = chrono::Utc::now().format("%Y%m%d").to_string();
    let get_s = |r: &sqlx::mysql::MySqlRow, col: &str| -> String {
        let raw = r.try_get::<Option<String>, _>(col).ok().flatten().unwrap_or_default();
        if matches!(col, "name" | "email" | "phone" | "company_phone" | "birthday" | "address") {
            decrypt_str(&state.crypto, &raw)
        } else {
            raw
        }
    };
    rows.sort_by(|a, b| {
        get_s(a, "name")
            .to_lowercase()
            .cmp(&get_s(b, "name").to_lowercase())
    });

    if format == "vcf" || format == "vcard" {
        let mut vcf = String::new();
        for r in &rows {
            let name = get_s(r, "name");
            let email = get_s(r, "email");
            let phone = get_s(r, "phone");
            let comp = get_s(r, "company");
            let dept = get_s(r, "department");
            let pos = get_s(r, "position");
            let bday = get_s(r, "birthday");
            let addr = get_s(r, "address");
            let memo = get_s(r, "memo");
            vcf.push_str("BEGIN:VCARD\r\nVERSION:3.0\r\n");
            vcf.push_str(&format!("FN:{name}\r\nN:;{name};;;\r\n"));
            if !email.is_empty() {
                vcf.push_str(&format!("EMAIL;TYPE=INTERNET:{email}\r\n"));
            }
            if !phone.is_empty() {
                vcf.push_str(&format!("TEL;TYPE=CELL:{phone}\r\n"));
            }
            if !comp.is_empty() || !dept.is_empty() {
                vcf.push_str(&format!("ORG:{comp};{dept}\r\n"));
            }
            if !pos.is_empty() {
                vcf.push_str(&format!("TITLE:{pos}\r\n"));
            }
            if !bday.is_empty() {
                vcf.push_str(&format!("BDAY:{bday}\r\n"));
            }
            if !addr.is_empty() {
                vcf.push_str(&format!("ADR;TYPE=HOME:;;{addr};;;;\r\n"));
            }
            if !memo.is_empty() {
                vcf.push_str(&format!("NOTE:{memo}\r\n"));
            }
            vcf.push_str("END:VCARD\r\n");
        }
        return axum::response::Response::builder()
            .status(StatusCode::OK)
            .header(axum::http::header::CONTENT_TYPE, "text/vcard; charset=utf-8")
            .header(
                axum::http::header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"contacts_{date_str}.vcf\""),
            )
            .body(axum::body::Body::from(vcf))
            .map_err(|e| AppError::Internal(e.to_string()));
    }

    if format == "xlsx" {
        use std::io::Write;
        let mut buf = std::io::Cursor::new(Vec::new());
        {
            let mut zip = zip::ZipWriter::new(&mut buf);
            let opts = zip::write::SimpleFileOptions::default();
            let _ = zip.start_file("[Content_Types].xml", opts);
            let _ = zip.write_all(b"<?xml version=\"1.0\" encoding=\"UTF-8\"?><Types xmlns=\"http://schemas.openxmlformats.org/package/2006/content-types\"><Default Extension=\"rels\" ContentType=\"application/vnd.openxmlformats-package.relationships+xml\"/><Default Extension=\"xml\" ContentType=\"application/xml\"/><Override PartName=\"/xl/workbook.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml\"/><Override PartName=\"/xl/worksheets/sheet1.xml\" ContentType=\"application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml\"/></Types>");
            let _ = zip.start_file("_rels/.rels", opts);
            let _ = zip.write_all(b"<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument\" Target=\"xl/workbook.xml\"/></Relationships>");
            let _ = zip.start_file("xl/workbook.xml", opts);
            let _ = zip.write_all(b"<?xml version=\"1.0\" encoding=\"UTF-8\"?><workbook xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\" xmlns:r=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships\"><sheets><sheet name=\"Contacts\" sheetId=\"1\" r:id=\"rId1\"/></sheets></workbook>");
            let _ = zip.start_file("xl/_rels/workbook.xml.rels", opts);
            let _ = zip.write_all(b"<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"><Relationship Id=\"rId1\" Type=\"http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet\" Target=\"worksheets/sheet1.xml\"/></Relationships>");

            let mut sheet = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?><worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData>");
            let headers = ["이름", "이메일", "휴대전화", "회사", "부서", "직위", "회사전화", "팩스", "생일", "주소", "메모"];
            sheet.push_str("<row r=\"1\">");
            for h in headers {
                sheet.push_str(&format!("<c t=\"inlineStr\"><is><t>{}</t></is></c>", xml_escape(h)));
            }
            sheet.push_str("</row>");
            for (idx, r) in rows.iter().enumerate() {
                let row_num = idx + 2;
                sheet.push_str(&format!("<row r=\"{row_num}\">"));
                for col in ["name", "email", "phone", "company", "department", "position", "company_phone", "company_fax", "birthday", "address", "memo"] {
                    let v = get_s(r, col);
                    sheet.push_str(&format!("<c t=\"inlineStr\"><is><t>{}</t></is></c>", xml_escape(&v)));
                }
                sheet.push_str("</row>");
            }
            sheet.push_str("</sheetData></worksheet>");
            let _ = zip.start_file("xl/worksheets/sheet1.xml", opts);
            let _ = zip.write_all(sheet.as_bytes());
            let _ = zip.finish();
        }
        return axum::response::Response::builder()
            .status(StatusCode::OK)
            .header(
                axum::http::header::CONTENT_TYPE,
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            )
            .header(
                axum::http::header::CONTENT_DISPOSITION,
                format!("attachment; filename=\"contacts_{date_str}.xlsx\""),
            )
            .body(axum::body::Body::from(buf.into_inner()))
            .map_err(|e| AppError::Internal(e.to_string()));
    }

    let mut csv = String::from("\u{FEFF}이름,이메일,휴대전화,회사,부서,직위,회사전화,팩스,생일,주소,메모\n");
    for r in &rows {
        let g = |col: &str| get_s(r, col).replace('"', "\"\"");
        csv.push_str(&format!(
            "\"{}\",\"{}\",\"{}\",\"{}\",\"{}\",\"{}\",\"{}\",\"{}\",\"{}\",\"{}\",\"{}\"\n",
            g("name"), g("email"), g("phone"), g("company"), g("department"), g("position"),
            g("company_phone"), g("company_fax"), g("birthday"), g("address"), g("memo")
        ));
    }
    axum::response::Response::builder()
        .status(StatusCode::OK)
        .header(axum::http::header::CONTENT_TYPE, "text/csv; charset=utf-8")
        .header(
            axum::http::header::CONTENT_DISPOSITION,
            format!("attachment; filename=\"contacts_{date_str}.csv\""),
        )
        .body(axum::body::Body::from(csv))
        .map_err(|e| AppError::Internal(e.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_parse_csv_and_standard_rows_multiline_and_headers() {
        let csv = "\u{FEFF}이름,회사,휴대전화번호,메일,메모\r\n\"홍길동\",\"라인엣지\",\"010-1234-5678\",\"hong@example.com&nbsp;\",\"첫줄\n둘째줄\"\r\n\"\",\"\",\"010-9999-8888\",\"noname@example.com\",\"\"";
        let rows = parse_csv_rows(csv);
        assert_eq!(rows.len(), 3);
        let parsed = parse_standard_rows(&rows);
        assert_eq!(parsed.len(), 2);
        assert_eq!(parsed[0].name, "홍길동");
        assert_eq!(parsed[0].email.as_deref(), Some("hong@example.com"));
        assert_eq!(parsed[0].phone.as_deref(), Some("010-1234-5678"));
        assert_eq!(parsed[0].memo.as_deref(), Some("첫줄\n둘째줄"));
        assert_eq!(parsed[1].name, "noname");
    }

    #[test]
    fn test_parse_xlsx_col_index() {
        assert_eq!(parse_xlsx_col_index("r=\"A1\" s=\"1\""), Some(0));
        assert_eq!(parse_xlsx_col_index("r=\"C2\" t=\"s\""), Some(2));
        assert_eq!(parse_xlsx_col_index("r=\"AA10\""), Some(26));
        assert_eq!(parse_xlsx_col_index("t=\"inlineStr\""), None);
    }

    #[test]
    fn test_parse_vcard_text() {
        let vcf = "BEGIN:VCARD\r\nVERSION:3.0\r\nN:홍;길동;;;\r\nEMAIL:hong@example.com\r\nTEL:010-1111-2222\r\nORG:회사;개발팀\r\nEND:VCARD\r\n";
        let parsed = parse_vcard_text(vcf);
        assert_eq!(parsed.len(), 1);
        assert_eq!(parsed[0].name, "길동 홍");
        assert_eq!(parsed[0].email.as_deref(), Some("hong@example.com"));
        assert_eq!(parsed[0].company.as_deref(), Some("회사"));
        assert_eq!(parsed[0].department.as_deref(), Some("개발팀"));
    }
}
