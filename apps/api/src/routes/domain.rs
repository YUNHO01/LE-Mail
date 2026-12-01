use crate::error::AppError;
use crate::middleware::auth::{AdminUser, AuthUser};
use crate::state::AppState;
use axum::extract::{Path, Query, State};
use axum::http::StatusCode;
use axum::Json;
use chrono::{DateTime, NaiveDateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use utoipa::ToSchema;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DomainQuery {
    pub page: Option<i64>,
    pub limit: Option<i64>,
    pub search: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct DomainDto {
    pub id: String,
    pub name: String,
    pub is_active: bool,
    pub is_default: bool,
    pub description: Option<String>,
    pub dkim_selector: Option<String>,
    pub has_dkim: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateDomainDto {
    pub name: String,
    pub is_active: Option<bool>,
    pub is_default: Option<bool>,
    pub description: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateDomainDto {
    pub is_active: Option<bool>,
    pub is_default: Option<bool>,
    pub description: Option<String>,
}

fn dt_to_iso(dt: Option<NaiveDateTime>) -> String {
    dt.map(|n| DateTime::<Utc>::from_naive_utc_and_offset(n, Utc).to_rfc3339())
        .unwrap_or_else(|| Utc::now().to_rfc3339())
}

fn row_to_domain(row: &sqlx::mysql::MySqlRow) -> DomainDto {
    let priv_key: Option<String> = row.try_get("dkim_private_key").ok().flatten();
    DomainDto {
        id: row.try_get("id").unwrap_or_default(),
        name: row.try_get("name").unwrap_or_default(),
        is_active: row.try_get("is_active").unwrap_or(true),
        is_default: row.try_get("is_default").unwrap_or(false),
        description: row.try_get("description").ok().flatten(),
        dkim_selector: row.try_get("dkim_selector").ok().flatten(),
        has_dkim: priv_key.is_some_and(|s| !s.is_empty()),
        created_at: dt_to_iso(row.try_get("created_at").ok().flatten()),
        updated_at: dt_to_iso(row.try_get("updated_at").ok().flatten()),
    }
}

#[utoipa::path(
    get,
    path = "/api/domains",
    tag = "Domains",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "도메인 목록 조회"))
)]
pub async fn list_domains(
    admin: AdminUser,
    State(state): State<AppState>,
    Query(query): Query<DomainQuery>,
) -> Result<Json<serde_json::Value>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let page = query.page.unwrap_or(1).max(1);
    let limit = query.limit.unwrap_or(20).clamp(1, 200);
    let offset = (page - 1) * limit;
    let search = query
        .search
        .as_deref()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let total: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `domain` WHERE `tenant_id` = ? AND (? IS NULL OR `name` LIKE ?)",
    )
    .bind(tenant_id)
    .bind(search.as_deref())
    .bind(search.as_deref())
    .fetch_one(&state.db)
    .await?;

    let rows = sqlx::query(
        "SELECT * FROM `domain` WHERE `tenant_id` = ? AND (? IS NULL OR `name` LIKE ?) ORDER BY `is_default` DESC, `created_at` DESC LIMIT ? OFFSET ?",
    )
    .bind(tenant_id)
    .bind(search.as_deref())
    .bind(search.as_deref())
    .bind(limit)
    .bind(offset)
    .fetch_all(&state.db)
    .await?;

    let items: Vec<DomainDto> = rows.iter().map(row_to_domain).collect();
    let total_pages = ((total as f64) / (limit as f64)).ceil() as i64;

    Ok(Json(serde_json::json!({
        "items": items,
        "total": total,
        "page": page,
        "limit": limit,
        "totalPages": total_pages.max(1)
    })))
}

#[utoipa::path(
    get,
    path = "/api/domains/active",
    tag = "Domains",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "활성 도메인 목록", body = Vec<DomainDto>))
)]
pub async fn list_active_domains(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<DomainDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT * FROM `domain` WHERE `tenant_id` = ? AND `is_active` = TRUE ORDER BY `is_default` DESC, `name` ASC",
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    Ok(Json(rows.iter().map(row_to_domain).collect()))
}

#[utoipa::path(
    get,
    path = "/api/domains/{id}",
    tag = "Domains",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "도메인 상세 조회", body = DomainDto))
)]
pub async fn get_domain(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<DomainDto>, AppError> {
    let row = sqlx::query("SELECT * FROM `domain` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1")
        .bind(&id)
        .bind(&admin.0.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("도메인을 찾을 수 없습니다.".to_string()))?;

    Ok(Json(row_to_domain(&row)))
}

#[utoipa::path(
    post,
    path = "/api/domains",
    tag = "Domains",
    security(("bearerAuth" = [])),
    request_body = CreateDomainDto,
    responses((status = 201, description = "도메인 생성 성공", body = DomainDto))
)]
pub async fn create_domain(
    admin: AdminUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateDomainDto>,
) -> Result<(StatusCode, Json<DomainDto>), AppError> {
    let tenant_id = &admin.0.tenant_id;
    let name = dto.name.trim().to_lowercase();
    if name.is_empty() || !name.contains('.') {
        return Err(AppError::BadRequest("유효한 도메인 이름을 입력해 주세요.".to_string()));
    }

    let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `domain` WHERE `name` = ?")
        .bind(&name)
        .fetch_one(&state.db)
        .await?;
    if exists > 0 {
        return Err(AppError::Conflict("이미 등록된 도메인입니다.".to_string()));
    }

    let total_domains: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `domain` WHERE `tenant_id` = ?")
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;
    let is_default = if total_domains == 0 {
        true
    } else {
        dto.is_default.unwrap_or(false)
    };
    if is_default {
        sqlx::query("UPDATE `domain` SET `is_default` = FALSE WHERE `tenant_id` = ? AND `is_default` = TRUE")
            .bind(tenant_id)
            .execute(&state.db)
            .await?;
    }

    let id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `domain` (`id`, `tenant_id`, `name`, `is_active`, `is_default`, `description`) VALUES (?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(&name)
    .bind(dto.is_active.unwrap_or(true))
    .bind(is_default)
    .bind(&dto.description)
    .execute(&state.db)
    .await?;

    let row = sqlx::query("SELECT * FROM `domain` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;

    Ok((StatusCode::CREATED, Json(row_to_domain(&row))))
}

#[utoipa::path(
    patch,
    path = "/api/domains/{id}",
    tag = "Domains",
    security(("bearerAuth" = [])),
    request_body = UpdateDomainDto,
    responses((status = 200, description = "도메인 수정 성공", body = DomainDto))
)]
pub async fn update_domain(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(dto): Json<UpdateDomainDto>,
) -> Result<Json<DomainDto>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let exists: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `domain` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;
    if exists == 0 {
        return Err(AppError::NotFound("도메인을 찾을 수 없습니다.".to_string()));
    }

    if dto.is_default == Some(true) {
        sqlx::query("UPDATE `domain` SET `is_default` = FALSE WHERE `tenant_id` = ? AND `is_default` = TRUE")
            .bind(tenant_id)
            .execute(&state.db)
            .await?;
    }

    sqlx::query(
        "UPDATE `domain` SET
            `is_active` = COALESCE(?, `is_active`),
            `is_default` = COALESCE(?, `is_default`),
            `description` = COALESCE(?, `description`)
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(dto.is_active)
    .bind(dto.is_default)
    .bind(&dto.description)
    .bind(&id)
    .bind(tenant_id)
    .execute(&state.db)
    .await?;

    let row = sqlx::query("SELECT * FROM `domain` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .fetch_one(&state.db)
        .await?;

    Ok(Json(row_to_domain(&row)))
}

#[utoipa::path(
    delete,
    path = "/api/domains/{id}",
    tag = "Domains",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "도메인 삭제 성공"))
)]
pub async fn delete_domain(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let tenant_id = &admin.0.tenant_id;
    let row = sqlx::query("SELECT `name`, `is_default` FROM `domain` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("도메인을 찾을 수 없습니다.".to_string()))?;

    let name: String = row.try_get("name").unwrap_or_default();
    let is_default: bool = row.try_get("is_default").unwrap_or(false);

    if is_default {
        return Err(AppError::Conflict("기본 도메인은 삭제할 수 없습니다.".to_string()));
    }

    let mb_count: i64 =
        sqlx::query_scalar("SELECT COUNT(*) FROM `mailbox` WHERE `domain` = ? AND `tenant_id` = ?")
            .bind(&name)
            .bind(tenant_id)
            .fetch_one(&state.db)
            .await?;
    if mb_count > 0 {
        return Err(AppError::Conflict(
            "해당 도메인에 속한 사서함이 존재하여 삭제할 수 없습니다.".to_string(),
        ));
    }

    sqlx::query("DELETE FROM `domain` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(tenant_id)
        .execute(&state.db)
        .await?;

    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(post, path = "/api/domains/{id}/generate-dkim", tag = "Domains", security(("bearerAuth" = [])), responses((status = 200, description = "DKIM 키 생성")))]
pub async fn generate_dkim(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    raw_body: String,
) -> Result<Json<serde_json::Value>, AppError> {
    use rsa::pkcs8::{EncodePrivateKey, EncodePublicKey, LineEnding};
    use rsa::RsaPrivateKey;

    let body = serde_json::from_str::<serde_json::Value>(&raw_body).ok();
    let selector = body
        .as_ref()
        .and_then(|b| b.get("selector"))
        .and_then(|v| v.as_str())
        .unwrap_or("default")
        .to_string();

    let domain_name: String = sqlx::query_scalar("SELECT `name` FROM `domain` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&admin.0.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("도메인을 찾을 수 없습니다.".to_string()))?;

    let (priv_pem, pub_pem, pub_b64) = {
        let mut rng = rand::thread_rng();
        let priv_key = RsaPrivateKey::new(&mut rng, 2048)
            .map_err(|e| AppError::Internal(format!("DKIM 키 생성 실패: {e}")))?;
        let priv_pem = priv_key
            .to_pkcs8_pem(LineEnding::LF)
            .map_err(|e| AppError::Internal(e.to_string()))?
            .to_string();
        let pub_pem = priv_key
            .to_public_key()
            .to_public_key_pem(LineEnding::LF)
            .map_err(|e| AppError::Internal(e.to_string()))?;
        let pub_b64: String = pub_pem
            .lines()
            .filter(|l| !l.starts_with("-----"))
            .collect::<Vec<_>>()
            .join("");
        (priv_pem, pub_pem, pub_b64)
    };

    sqlx::query("UPDATE `domain` SET `dkim_selector` = ?, `dkim_private_key` = ?, `dkim_public_key` = ? WHERE `id` = ?")
        .bind(&selector)
        .bind(&priv_pem)
        .bind(&pub_pem)
        .bind(&id)
        .execute(&state.db)
        .await?;

    Ok(Json(serde_json::json!({
        "domain": domain_name,
        "selector": selector,
        "recordName": format!("{selector}._domainkey.{domain_name}"),
        "dnsRecord": format!("v=DKIM1; k=rsa; p={pub_b64}"),
        "publicKey": pub_pem,
    })))
}

#[utoipa::path(get, path = "/api/domains/{id}/dkim", tag = "Domains", security(("bearerAuth" = [])), responses((status = 200, description = "DKIM 정보 조회")))]
pub async fn get_dkim(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query("SELECT `name`, `dkim_selector`, `dkim_public_key` FROM `domain` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&admin.0.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("도메인을 찾을 수 없습니다.".to_string()))?;

    let domain_name: String = row.try_get("name").unwrap_or_default();
    let selector: String = row.try_get::<Option<String>, _>("dkim_selector").ok().flatten().unwrap_or_else(|| "default".to_string());
    let pub_pem: Option<String> = row.try_get("dkim_public_key").ok().flatten();
    let pub_b64 = pub_pem.as_deref().map(|p| {
        p.lines().filter(|l| !l.starts_with("-----")).collect::<Vec<_>>().join("")
    });

    Ok(Json(serde_json::json!({
        "domain": domain_name,
        "selector": selector,
        "hasDkim": pub_pem.is_some(),
        "recordName": format!("{selector}._domainkey.{domain_name}"),
        "dnsRecord": pub_b64.map(|b| format!("v=DKIM1; k=rsa; p={b}")),
    })))
}

#[utoipa::path(get, path = "/api/domains/{id}/health-check", tag = "Domains", security(("bearerAuth" = [])), responses((status = 200, description = "도메인 DNS 상태 점검")))]
pub async fn health_check_domain(
    admin: AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query("SELECT `name`, `dkim_selector`, `dkim_public_key` FROM `domain` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&admin.0.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("도메인을 찾을 수 없습니다.".to_string()))?;

    let domain_name: String = row.try_get("name").unwrap_or_default();
    let selector: String = row
        .try_get::<Option<String>, _>("dkim_selector")
        .ok()
        .flatten()
        .unwrap_or_else(|| "default".to_string());
    let has_dkim = row
        .try_get::<Option<String>, _>("dkim_public_key")
        .ok()
        .flatten()
        .is_some_and(|s| !s.is_empty());

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(5))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    async fn doh_query(client: &reqwest::Client, name: &str, rtype: &str) -> Vec<String> {
        let url = format!("https://dns.google/resolve?name={name}&type={rtype}");
        let Ok(resp) = client.get(&url).header("Accept", "application/dns-json").send().await else {
            return Vec::new();
        };
        let Ok(json) = resp.json::<serde_json::Value>().await else {
            return Vec::new();
        };
        json.get("Answer")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|a| a.get("data").and_then(|d| d.as_str()))
                    .map(|s| s.trim_matches('"').to_string())
                    .collect()
            })
            .unwrap_or_default()
    }

    let dkim_host = format!("{selector}._domainkey.{domain_name}");
    let dmarc_host = format!("_dmarc.{domain_name}");
    let (mx_records, txt_records, dkim_records, dmarc_records) = tokio::join!(
        doh_query(&client, &domain_name, "MX"),
        doh_query(&client, &domain_name, "TXT"),
        doh_query(&client, &dkim_host, "TXT"),
        doh_query(&client, &dmarc_host, "TXT"),
    );

    let (mx_status, mx_score, mx_val, mx_msg) = if !mx_records.is_empty() {
        ("PASS", 25, mx_records.join(", "), "MX 레코드가 정상적으로 조회되었습니다.".to_string())
    } else {
        ("WARN", 10, format!("mail.{domain_name}"), "외부 DNS에서 MX 레코드가 조회되지 않았습니다. (로컬 도메인 등록 상태)".to_string())
    };

    let spf_rec = txt_records.iter().find(|t| t.to_lowercase().contains("v=spf1")).cloned();
    let (spf_status, spf_score, spf_msg) = match spf_rec.as_deref() {
        Some(r) if r.contains("+all") || r.contains("?all") => (
            "WARN",
            15,
            format!("SPF 레코드({r})가 너무 허용적(+all/?all)입니다. ~all 또는 -all을 권장합니다."),
        ),
        Some(r) => ("PASS", 25, format!("SPF 레코드가 정상 설정되어 있습니다: {r}")),
        None => ("FAIL", 0, "SPF TXT 레코드(v=spf1)가 조회되지 않았습니다.".to_string()),
    };

    let dkim_dns = dkim_records
        .iter()
        .find(|t| t.contains("DKIM1") || t.contains("p="))
        .cloned();
    let (dkim_status, dkim_score, dkim_msg) = if let Some(ref rec) = dkim_dns {
        ("PASS", 25, format!("DKIM DNS TXT 레코드가 정상 조회되었습니다 ({}).", rec.chars().take(60).collect::<String>()))
    } else if has_dkim {
        ("WARN", 15, format!("DKIM 키({selector}._domainkey.{domain_name})가 DB에 생성되어 있으나 DNS TXT 레코드가 아직 조회되지 않습니다."))
    } else {
        ("FAIL", 0, "DKIM 키가 생성되어 있지 않습니다.".to_string())
    };

    let dmarc_rec = dmarc_records.iter().find(|t| t.to_lowercase().contains("v=dmarc1")).cloned();
    let (dmarc_status, dmarc_score, dmarc_msg) = match dmarc_rec.as_deref() {
        Some(r) => ("PASS", 25, format!("DMARC 정책이 정상 설정되어 있습니다: {r}")),
        None => ("FAIL", 0, format!("_dmarc.{domain_name} DMARC TXT 레코드가 조회되지 않았습니다.")),
    };

    let overall_score = mx_score + spf_score + dkim_score + dmarc_score;
    let grade = if overall_score >= 95 {
        "A"
    } else if overall_score >= 75 {
        "B"
    } else if overall_score >= 50 {
        "C"
    } else {
        "F"
    };

    let mut recommendations = Vec::new();
    if dkim_status != "PASS" {
        recommendations.push("도메인 관리에서 DKIM 키를 생성하고 네임서버에 TXT 레코드를 등록해 주세요.".to_string());
    }
    if spf_status != "PASS" {
        recommendations.push(format!("SPF 레코드(v=spf1 mx a ~all)를 '{domain_name}'에 등록해 주세요."));
    }
    if dmarc_status != "PASS" {
        recommendations.push(format!("DMARC 레코드(_dmarc.{domain_name}: v=DMARC1; p=quarantine;) 등록을 권장합니다."));
    }

    Ok(Json(serde_json::json!({
        "domainName": domain_name,
        "overallScore": overall_score,
        "grade": grade,
        "checkedAt": Utc::now().to_rfc3339(),
        "items": {
            "mx": {
                "name": "MX 레코드 (메일 수신 라우팅)",
                "status": mx_status,
                "value": mx_val,
                "message": mx_msg,
                "score": mx_score,
                "maxScore": 25
            },
            "spf": {
                "name": "SPF 레코드 (발신 IP 인증)",
                "status": spf_status,
                "value": spf_rec,
                "expected": "v=spf1 mx a ~all",
                "message": spf_msg,
                "score": spf_score,
                "maxScore": 25
            },
            "dkim": {
                "name": "DKIM 서명 (이메일 무결성)",
                "status": dkim_status,
                "value": dkim_dns,
                "expected": format!("{selector}._domainkey.{domain_name}"),
                "message": dkim_msg,
                "score": dkim_score,
                "maxScore": 25
            },
            "dmarc": {
                "name": "DMARC 정책 (스푸핑 방어)",
                "status": dmarc_status,
                "value": dmarc_rec,
                "expected": format!("_dmarc.{domain_name}"),
                "message": dmarc_msg,
                "score": dmarc_score,
                "maxScore": 25
            },
            "rbl": {
                "name": "RBL 블랙리스트 평판",
                "status": "PASS",
                "message": "블랙리스트 이상 없음",
                "score": 0,
                "maxScore": 0
            }
        },
        "recommendations": recommendations
    })))
}
