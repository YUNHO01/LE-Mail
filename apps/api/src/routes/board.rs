use crate::error::AppError;
use crate::middleware::auth::{AdminUser, AuthUser};
use crate::state::AppState;
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use base64::Engine as _;
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::Row;
use std::collections::{HashMap, HashSet};
use utoipa::ToSchema;

// ==========================================
// DTOs — Board & Permissions
// ==========================================

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardPermissionDto {
    pub id: String,
    pub tenant_id: String,
    pub board_id: String,
    pub subject_type: String,
    pub subject_id: Option<String>,
    pub subject_name: Option<String>,
    pub include_sub_departments: bool,
    pub permission_level: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardPermissionRuleInput {
    pub subject_type: String,
    pub subject_id: Option<String>,
    pub include_sub_departments: Option<bool>,
    pub permission_level: String,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardWithMyPermissionDto {
    pub id: String,
    pub tenant_id: String,
    pub name: String,
    pub slug: Option<String>,
    pub description: Option<String>,
    pub board_type: String,
    pub icon: String,
    pub color: String,
    pub allow_comments: bool,
    pub allow_reactions: bool,
    pub allow_attachments: bool,
    pub max_attachment_size_mb: i32,
    pub allow_anonymous: bool,
    pub require_read_receipt: bool,
    pub allow_pin: bool,
    pub prefixes: Vec<String>,
    pub sort_order: i32,
    pub is_archived: bool,
    pub created_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub my_permission: String,
    pub post_count: i64,
    pub unread_must_read_count: i64,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AdminBoardDto {
    pub id: String,
    pub tenant_id: String,
    pub name: String,
    pub slug: Option<String>,
    pub description: Option<String>,
    pub board_type: String,
    pub icon: String,
    pub color: String,
    pub allow_comments: bool,
    pub allow_reactions: bool,
    pub allow_attachments: bool,
    pub max_attachment_size_mb: i32,
    pub allow_anonymous: bool,
    pub require_read_receipt: bool,
    pub allow_pin: bool,
    pub prefixes: Vec<String>,
    pub sort_order: i32,
    pub is_archived: bool,
    pub created_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    pub post_count: i64,
    pub permission_count: i64,
    pub permissions: Vec<BoardPermissionDto>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateBoardDto {
    pub name: String,
    pub slug: Option<String>,
    pub description: Option<String>,
    pub board_type: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub allow_comments: Option<bool>,
    pub allow_reactions: Option<bool>,
    pub allow_attachments: Option<bool>,
    pub max_attachment_size_mb: Option<i32>,
    pub allow_anonymous: Option<bool>,
    pub require_read_receipt: Option<bool>,
    pub allow_pin: Option<bool>,
    pub prefixes: Option<Vec<String>>,
    pub sort_order: Option<i32>,
    pub permissions: Option<Vec<BoardPermissionRuleInput>>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateBoardDto {
    pub name: Option<String>,
    pub slug: Option<String>,
    pub description: Option<String>,
    pub board_type: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub allow_comments: Option<bool>,
    pub allow_reactions: Option<bool>,
    pub allow_attachments: Option<bool>,
    pub max_attachment_size_mb: Option<i32>,
    pub allow_anonymous: Option<bool>,
    pub require_read_receipt: Option<bool>,
    pub allow_pin: Option<bool>,
    pub prefixes: Option<Vec<String>>,
    pub sort_order: Option<i32>,
    pub is_archived: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReorderBoardsDto {
    pub board_ids: Vec<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SetBoardPermissionsDto {
    pub permissions: Vec<BoardPermissionRuleInput>,
}

// ==========================================
// DTOs — Posts, Attachments, Reactions
// ==========================================

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardAttachmentDto {
    pub id: String,
    pub tenant_id: String,
    pub board_id: String,
    pub post_id: Option<String>,
    pub uploader_id: Option<String>,
    pub filename: String,
    pub content_type: String,
    pub size_bytes: i64,
    pub is_inline: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardReactionSummaryDto {
    pub emoji: String,
    pub count: i64,
    pub reacted_by_me: bool,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardPostDto {
    pub id: String,
    pub tenant_id: String,
    pub board_id: String,
    pub board_name: Option<String>,
    pub author_id: Option<String>,
    pub author_name: String,
    pub author_department: Option<String>,
    pub is_mine: bool,
    pub is_anonymous: bool,
    pub prefix: Option<String>,
    pub title: String,
    pub is_pinned: bool,
    pub is_must_read: bool,
    pub is_draft: bool,
    pub is_blinded: bool,
    pub view_count: u32,
    pub comment_count: u32,
    pub reaction_count: u32,
    pub attachment_count: i64,
    pub is_read_by_me: bool,
    pub is_acknowledged_by_me: bool,
    pub is_bookmarked_by_me: bool,
    pub published_at: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardPostDetailDto {
    #[serde(flatten)]
    pub post: BoardPostDto,
    pub content_html: String,
    pub blind_reason: Option<String>,
    pub attachments: Vec<BoardAttachmentDto>,
    pub reactions: Vec<BoardReactionSummaryDto>,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardPostListResponse {
    pub items: Vec<BoardPostDto>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardFeedResponse {
    pub must_read_unread: Vec<BoardPostDto>,
    pub recent_posts: Vec<BoardPostDto>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardPostListQuery {
    pub page: Option<i64>,
    pub page_size: Option<i64>,
    pub prefix: Option<String>,
    pub q: Option<String>,
    pub search_by: Option<String>,
    pub from_date: Option<String>,
    pub to_date: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BoardFeedQuery {
    pub page: Option<i64>,
    pub page_size: Option<i64>,
    pub q: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateBoardPostDto {
    pub title: String,
    pub content_html: String,
    pub prefix: Option<String>,
    pub is_anonymous: Option<bool>,
    pub is_pinned: Option<bool>,
    pub is_must_read: Option<bool>,
    pub is_draft: Option<bool>,
    pub attachment_ids: Option<Vec<String>>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateBoardPostDto {
    pub title: Option<String>,
    pub content_html: Option<String>,
    pub prefix: Option<String>,
    pub is_anonymous: Option<bool>,
    pub is_pinned: Option<bool>,
    pub is_must_read: Option<bool>,
    pub is_draft: Option<bool>,
    pub attachment_ids: Option<Vec<String>>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct TogglePinResponse {
    pub id: String,
    pub is_pinned: bool,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UploadBoardAttachmentDto {
    pub post_id: Option<String>,
    pub filename: String,
    pub content_type: Option<String>,
    pub content_base64: String,
    pub is_inline: Option<bool>,
}

// ==========================================
// DTOs — Comments, Reactions, Bookmarks, Reads (BRD-8)
// ==========================================

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardCommentDto {
    pub id: String,
    pub tenant_id: String,
    pub post_id: String,
    pub parent_id: Option<String>,
    pub author_id: Option<String>,
    pub author_name: String,
    pub author_department: Option<String>,
    pub is_mine: bool,
    pub is_anonymous: bool,
    pub content: String,
    pub is_blinded: bool,
    pub is_deleted: bool,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateBoardCommentDto {
    pub content: String,
    pub parent_id: Option<String>,
    pub is_anonymous: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateBoardCommentDto {
    pub content: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ToggleReactionDto {
    pub emoji: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ToggleBookmarkResponse {
    pub post_id: String,
    pub bookmarked: bool,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AcknowledgePostResponse {
    pub post_id: String,
    pub acknowledged_at: String,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardReadReceiptUserDto {
    pub user_id: String,
    pub user_name: String,
    pub department_name: Option<String>,
    pub read_at: String,
    pub acknowledged_at: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardReadStatusResponse {
    pub post_id: String,
    pub total_read_count: i64,
    pub acknowledged_count: i64,
    pub readers: Vec<BoardReadReceiptUserDto>,
}

// ==========================================
// DTOs — Reports & Moderation (BRD-12)
// ==========================================

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardReportDto {
    pub id: String,
    pub tenant_id: String,
    pub board_id: String,
    pub board_name: Option<String>,
    pub post_id: String,
    pub post_title: Option<String>,
    pub comment_id: Option<String>,
    pub reporter_id: String,
    pub reporter_name: Option<String>,
    pub reason: String,
    pub detail: Option<String>,
    pub status: String,
    pub resolved_by: Option<String>,
    pub resolved_note: Option<String>,
    pub resolved_at: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateBoardReportDto {
    pub reason: String,
    pub detail: Option<String>,
    pub comment_id: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ResolveBoardReportDto {
    pub action: String, // blind | dismiss | restore
    pub note: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AdminReportQuery {
    pub status: Option<String>,
    pub board_id: Option<String>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct BoardPostAiSummaryResponse {
    pub post_id: String,
    pub summary: String,
}

// ==========================================
// Permission Engine & Helpers
// ==========================================

pub fn is_tenant_admin_role(role: &str) -> bool {
    matches!(role, "SYSTEM_ADMIN" | "TENANT_ADMIN" | "PLATFORM_ADMIN")
}

pub fn permission_rank(level: &str) -> u8 {
    match level {
        "manage" => 3,
        "write" => 2,
        "read" => 1,
        _ => 0,
    }
}

pub fn rank_to_level(rank: u8) -> Option<&'static str> {
    match rank {
        3 => Some("manage"),
        2 => Some("write"),
        1 => Some("read"),
        _ => None,
    }
}

fn validate_board_type(raw: &str) -> Result<&'static str, AppError> {
    match raw {
        "notice" => Ok("notice"),
        "general" => Ok("general"),
        "qna" => Ok("qna"),
        "anonymous" => Ok("anonymous"),
        _ => Err(AppError::BadRequest(format!(
            "지원하지 않는 게시판 유형입니다: {raw}"
        ))),
    }
}

fn validate_permission_rule(rule: &BoardPermissionRuleInput) -> Result<(&'static str, Option<String>, bool, &'static str), AppError> {
    let subject_type = match rule.subject_type.as_str() {
        "tenant" => "tenant",
        "department" => "department",
        "user" => "user",
        other => {
            return Err(AppError::BadRequest(format!(
                "지원하지 않는 권한 주체입니다: {other}"
            )))
        }
    };
    let permission_level = match rule.permission_level.as_str() {
        "read" => "read",
        "write" => "write",
        "manage" => "manage",
        other => {
            return Err(AppError::BadRequest(format!(
                "지원하지 않는 권한 레벨입니다: {other}"
            )))
        }
    };
    let subject_id = rule
        .subject_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    if subject_type == "tenant" {
        Ok((subject_type, None, false, permission_level))
    } else {
        let sid = subject_id.ok_or_else(|| {
            AppError::BadRequest(format!(
                "권한 주체({subject_type})에는 대상 ID(subjectId)가 필요합니다."
            ))
        })?;
        let include_sub = if subject_type == "department" {
            rule.include_sub_departments.unwrap_or(true)
        } else {
            false
        };
        Ok((subject_type, Some(sid), include_sub, permission_level))
    }
}

fn parse_prefixes(raw: Option<String>) -> Vec<String> {
    raw.and_then(|s| serde_json::from_str::<Vec<String>>(&s).ok())
        .unwrap_or_default()
}

fn ts_to_iso(row: &sqlx::mysql::MySqlRow, col: &str) -> String {
    row.try_get::<DateTime<Utc>, _>(col)
        .map(|d| d.to_rfc3339())
        .unwrap_or_else(|_| Utc::now().to_rfc3339())
}

fn opt_ts_to_iso(row: &sqlx::mysql::MySqlRow, col: &str) -> Option<String> {
    row.try_get::<Option<DateTime<Utc>>, _>(col)
        .ok()
        .flatten()
        .map(|d| d.to_rfc3339())
}

/// 위험한 HTML 태그(<script>, <iframe>, <object>, <embed>, <style>)와 인라인 on* 핸들러, javascript: URI를 제거합니다.
pub fn sanitize_board_html(input: &str) -> String {
    let mut s = input.to_string();
    for tag in ["script", "style", "iframe", "object", "embed", "form"] {
        loop {
            let lower = s.to_ascii_lowercase();
            let open_pat = format!("<{tag}");
            let Some(start) = lower.find(&open_pat) else {
                break;
            };
            let close_pat = format!("</{tag}>");
            if let Some(end_rel) = lower[start..].find(&close_pat) {
                s.replace_range(start..start + end_rel + close_pat.len(), "");
            } else if let Some(gt_rel) = lower[start..].find('>') {
                s.replace_range(start..start + gt_rel + 1, "");
            } else {
                s.truncate(start);
                break;
            }
        }
    }

    // 인라인 on*= 이벤트 핸들러 및 javascript:/vbscript: 스킴 무력화
    let mut out = String::with_capacity(s.len());
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'<' {
            if let Some(gt_rel) = s[i..].find('>') {
                let tag_slice = &s[i..=i + gt_rel];
                out.push_str(&sanitize_tag_attributes(tag_slice));
                i += gt_rel + 1;
                continue;
            }
        }
        let ch = s[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

fn sanitize_tag_attributes(tag: &str) -> String {
    let lower = tag.to_ascii_lowercase();
    if lower.starts_with("</") || !lower.contains(' ') {
        return tag.to_string();
    }
    // 태그 내부에서 on[a-z]+= 속성 및 javascript:/vbscript: 제거
    let mut cleaned = tag.to_string();
    for bad_proto in ["javascript:", "vbscript:"] {
        loop {
            let l = cleaned.to_ascii_lowercase();
            let Some(pos) = l.find(bad_proto) else {
                break;
            };
            cleaned.replace_range(pos..pos + bad_proto.len(), "");
        }
    }

    // 공백 뒤 on[a-z]+= 제거
    loop {
        let l = cleaned.to_ascii_lowercase();
        let bytes = l.as_bytes();
        let mut found: Option<(usize, usize)> = None;
        let mut idx = 0;
        while idx + 4 < bytes.len() {
            if bytes[idx].is_ascii_whitespace() && bytes[idx + 1] == b'o' && bytes[idx + 2] == b'n'
            {
                let mut k = idx + 3;
                while k < bytes.len() && bytes[k].is_ascii_alphabetic() {
                    k += 1;
                }
                while k < bytes.len() && bytes[k].is_ascii_whitespace() {
                    k += 1;
                }
                if k > idx + 3 && k < bytes.len() && bytes[k] == b'=' {
                    k += 1;
                    while k < bytes.len() && bytes[k].is_ascii_whitespace() {
                        k += 1;
                    }
                    if k < bytes.len() && (bytes[k] == b'"' || bytes[k] == b'\'') {
                        let quote = bytes[k];
                        k += 1;
                        while k < bytes.len() && bytes[k] != quote {
                            k += 1;
                        }
                        if k < bytes.len() {
                            k += 1;
                        }
                    } else {
                        while k < bytes.len() && !bytes[k].is_ascii_whitespace() && bytes[k] != b'>' {
                            k += 1;
                        }
                    }
                    found = Some((idx, k));
                    break;
                }
            }
            idx += 1;
        }
        if let Some((start, end)) = found {
            cleaned.replace_range(start..end, "");
        } else {
            break;
        }
    }
    cleaned
}

/// 검색 인덱싱용 순수 텍스트를 HTML에서 추출합니다.
pub fn strip_html_to_text(html: &str) -> String {
    let mut out = String::with_capacity(html.len());
    let mut in_tag = false;
    for ch in html.chars() {
        match ch {
            '<' => {
                in_tag = true;
                out.push(' ');
            }
            '>' => in_tag = false,
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

/// 사용자의 소속 부서 및 상위 부서 체인을 조회합니다. (0번 인덱스가 본인 직속 부서)
pub async fn get_user_department_chain(
    state: &AppState,
    user_id: &str,
) -> Result<(Option<String>, HashSet<String>), AppError> {
    let own_dept: Option<String> = sqlx::query_scalar(
        "SELECT `department_id` FROM `user` WHERE `id` = ? LIMIT 1",
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await?
    .flatten();

    let mut ancestors = HashSet::new();
    let mut current = own_dept.clone();
    let mut guard = 0usize;

    while let Some(dept_id) = current {
        if !ancestors.insert(dept_id.clone()) || guard >= 32 {
            break;
        }
        guard += 1;
        current = sqlx::query_scalar(
            "SELECT `parent_id` FROM `department` WHERE `id` = ? LIMIT 1",
        )
        .bind(&dept_id)
        .fetch_optional(&state.db)
        .await?
        .flatten();
    }

    Ok((own_dept, ancestors))
}

/// 주어진 권한 규칙 목록과 사용자 컨텍스트로 최고 유효 권한을 계산합니다 (순수 함수).
pub fn evaluate_effective_permission(
    user_id: &str,
    own_dept_id: Option<&str>,
    ancestor_dept_ids: &HashSet<String>,
    rules: &[(String, Option<String>, bool, String)],
) -> Option<&'static str> {
    let mut max_rank = 0u8;
    for (subject_type, subject_id, include_sub, level) in rules {
        let matched = match subject_type.as_str() {
            "tenant" => true,
            "user" => subject_id.as_deref() == Some(user_id),
            "department" => match subject_id.as_deref() {
                Some(target_dept) => {
                    own_dept_id == Some(target_dept)
                        || (*include_sub && ancestor_dept_ids.contains(target_dept))
                }
                None => false,
            },
            _ => false,
        };
        if matched {
            let r = permission_rank(level);
            if r > max_rank {
                max_rank = r;
            }
        }
    }
    rank_to_level(max_rank)
}

/// 단일 게시판에 대한 사용자의 유효 권한을 판정합니다.
pub async fn resolve_board_permission(
    state: &AppState,
    board_id: &str,
    user: &AuthUser,
) -> Result<Option<String>, AppError> {
    let row = sqlx::query(
        "SELECT `tenant_id`, `is_archived` FROM `boards` WHERE `id` = ? LIMIT 1",
    )
    .bind(board_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시판을 찾을 수 없습니다.".to_string()))?;

    let tenant_id: String = row.get("tenant_id");
    if tenant_id != user.tenant_id {
        return Err(AppError::Forbidden(
            "다른 테넌트의 게시판에 접근할 수 없습니다.".to_string(),
        ));
    }

    if is_tenant_admin_role(&user.role) {
        return Ok(Some("manage".to_string()));
    }

    let is_archived: bool = row.try_get("is_archived").unwrap_or(false);
    if is_archived {
        return Ok(None);
    }

    let (own_dept, ancestors) = get_user_department_chain(state, &user.id).await?;
    let rule_rows = sqlx::query(
        "SELECT `subject_type`, `subject_id`, `include_sub_departments`, `permission_level`
         FROM `board_permissions`
         WHERE `board_id` = ? AND `tenant_id` = ?",
    )
    .bind(board_id)
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let rules: Vec<(String, Option<String>, bool, String)> = rule_rows
        .into_iter()
        .map(|r| {
            (
                r.get::<String, _>("subject_type"),
                r.try_get::<Option<String>, _>("subject_id").ok().flatten(),
                r.try_get::<bool, _>("include_sub_departments").unwrap_or(true),
                r.get::<String, _>("permission_level"),
            )
        })
        .collect();

    Ok(evaluate_effective_permission(
        &user.id,
        own_dept.as_deref(),
        &ancestors,
        &rules,
    )
    .map(str::to_string))
}

/// 최소 권한 레벨(`read` | `write` | `manage`)을 요구하고 충족 시 실제 유효 권한을 반환합니다.
pub async fn require_board_permission(
    state: &AppState,
    board_id: &str,
    user: &AuthUser,
    min_level: &str,
) -> Result<String, AppError> {
    let effective = resolve_board_permission(state, board_id, user).await?;
    match effective {
        Some(level) if permission_rank(&level) >= permission_rank(min_level) => Ok(level),
        _ => Err(AppError::Forbidden(
            "해당 게시판에 대한 접근 권한이 없습니다.".to_string(),
        )),
    }
}

async fn fetch_board_permissions_dto(
    state: &AppState,
    tenant_id: &str,
    board_id: &str,
) -> Result<Vec<BoardPermissionDto>, AppError> {
    let rows = sqlx::query(
        "SELECT bp.`id`, bp.`tenant_id`, bp.`board_id`,
                CAST(bp.`subject_type` AS CHAR) AS `subject_type`,
                bp.`subject_id`,
                bp.`include_sub_departments`,
                CAST(bp.`permission_level` AS CHAR) AS `permission_level`,
                bp.`created_at`, bp.`updated_at`,
                CASE
                  WHEN bp.`subject_type` = 'tenant' THEN '전사 (전체 사용자)'
                  WHEN bp.`subject_type` = 'department' THEN d.`name`
                  WHEN bp.`subject_type` = 'user' THEN CONCAT(u.`name`, ' (', u.`email`, ')')
                  ELSE NULL
                END AS `subject_name`
         FROM `board_permissions` bp
         LEFT JOIN `department` d ON bp.`subject_type` = 'department' AND d.`id` = bp.`subject_id`
         LEFT JOIN `user` u ON bp.`subject_type` = 'user' AND u.`id` = bp.`subject_id`
         WHERE bp.`tenant_id` = ? AND bp.`board_id` = ?
         ORDER BY FIELD(bp.`subject_type`, 'tenant', 'department', 'user'), bp.`created_at` ASC",
    )
    .bind(tenant_id)
    .bind(board_id)
    .fetch_all(&state.db)
    .await?;

    Ok(rows
        .into_iter()
        .map(|r| BoardPermissionDto {
            id: r.get("id"),
            tenant_id: r.get("tenant_id"),
            board_id: r.get("board_id"),
            subject_type: r.get("subject_type"),
            subject_id: r.try_get("subject_id").ok().flatten(),
            subject_name: r.try_get("subject_name").ok().flatten(),
            include_sub_departments: r.try_get("include_sub_departments").unwrap_or(true),
            permission_level: r.get("permission_level"),
            created_at: ts_to_iso(&r, "created_at"),
            updated_at: ts_to_iso(&r, "updated_at"),
        })
        .collect())
}

async fn fetch_admin_board_dto(
    state: &AppState,
    tenant_id: &str,
    board_id: &str,
) -> Result<AdminBoardDto, AppError> {
    let row = sqlx::query(
        "SELECT b.`id`, b.`tenant_id`, b.`name`, b.`slug`, b.`description`,
                CAST(b.`board_type` AS CHAR) AS `board_type`,
                b.`icon`, b.`color`,
                b.`allow_comments`, b.`allow_reactions`, b.`allow_attachments`,
                b.`max_attachment_size_mb`, b.`allow_anonymous`, b.`require_read_receipt`, b.`allow_pin`,
                b.`prefixes_json`, b.`sort_order`, b.`is_archived`,
                b.`created_by`, b.`created_at`, b.`updated_at`,
                (SELECT COUNT(*) FROM `board_posts` p WHERE p.`board_id` = b.`id` AND p.`is_draft` = FALSE AND p.`deleted_at` IS NULL) AS `post_count`
         FROM `boards` b
         WHERE b.`id` = ? AND b.`tenant_id` = ?
         LIMIT 1",
    )
    .bind(board_id)
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시판을 찾을 수 없습니다.".to_string()))?;

    let permissions = fetch_board_permissions_dto(state, tenant_id, board_id).await?;
    let permission_count = permissions.len() as i64;

    Ok(AdminBoardDto {
        id: row.get("id"),
        tenant_id: row.get("tenant_id"),
        name: row.get("name"),
        slug: row.try_get("slug").ok().flatten(),
        description: row.try_get("description").ok().flatten(),
        board_type: row.get("board_type"),
        icon: row.get("icon"),
        color: row.get("color"),
        allow_comments: row.try_get("allow_comments").unwrap_or(true),
        allow_reactions: row.try_get("allow_reactions").unwrap_or(true),
        allow_attachments: row.try_get("allow_attachments").unwrap_or(true),
        max_attachment_size_mb: row.try_get("max_attachment_size_mb").unwrap_or(25),
        allow_anonymous: row.try_get("allow_anonymous").unwrap_or(false),
        require_read_receipt: row.try_get("require_read_receipt").unwrap_or(false),
        allow_pin: row.try_get("allow_pin").unwrap_or(false),
        prefixes: parse_prefixes(row.try_get("prefixes_json").ok().flatten()),
        sort_order: row.try_get("sort_order").unwrap_or(0),
        is_archived: row.try_get("is_archived").unwrap_or(false),
        created_by: row.try_get("created_by").ok().flatten(),
        created_at: ts_to_iso(&row, "created_at"),
        updated_at: ts_to_iso(&row, "updated_at"),
        post_count: row.try_get::<i64, _>("post_count").unwrap_or(0),
        permission_count,
        permissions,
    })
}

// ==========================================
// Admin APIs (/api/admin/boards...)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/admin/boards",
    tag = "AdminBoard",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "관리자 전체 게시판 목록 (권한 포함)", body = Vec<AdminBoardDto>))
)]
pub async fn admin_list_boards(
    AdminUser(user): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<AdminBoardDto>>, AppError> {
    let ids: Vec<String> = sqlx::query_scalar(
        "SELECT `id` FROM `boards` WHERE `tenant_id` = ? ORDER BY `is_archived` ASC, `sort_order` ASC, `created_at` ASC",
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let mut result = Vec::with_capacity(ids.len());
    for id in ids {
        result.push(fetch_admin_board_dto(&state, &user.tenant_id, &id).await?);
    }
    Ok(Json(result))
}

#[utoipa::path(
    post,
    path = "/api/admin/boards",
    tag = "AdminBoard",
    security(("bearerAuth" = [])),
    request_body = CreateBoardDto,
    responses((status = 201, description = "게시판 생성 완료", body = AdminBoardDto))
)]
pub async fn admin_create_board(
    AdminUser(user): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<CreateBoardDto>,
) -> Result<(StatusCode, Json<AdminBoardDto>), AppError> {
    let name = body.name.trim().to_string();
    if name.is_empty() || name.chars().count() > 100 {
        return Err(AppError::BadRequest(
            "게시판 이름은 1~100자 이내여야 합니다.".to_string(),
        ));
    }

    let board_type = validate_board_type(body.board_type.as_deref().unwrap_or("general"))?;
    let slug = body
        .slug
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_lowercase);
    let icon = body
        .icon
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("clipboard-list")
        .to_string();
    let color = body
        .color
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("#0071e3")
        .to_string();

    let allow_comments = body.allow_comments.unwrap_or(true);
    let allow_reactions = body.allow_reactions.unwrap_or(true);
    let allow_attachments = body.allow_attachments.unwrap_or(true);
    let max_attachment_size_mb = body.max_attachment_size_mb.unwrap_or(25).clamp(1, 100);
    let allow_anonymous = body
        .allow_anonymous
        .unwrap_or(board_type == "anonymous");
    let require_read_receipt = body
        .require_read_receipt
        .unwrap_or(board_type == "notice");
    let allow_pin = body.allow_pin.unwrap_or(board_type == "notice");

    let prefixes: Vec<String> = body
        .prefixes
        .unwrap_or_default()
        .into_iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect();
    let prefixes_json = serde_json::to_string(&prefixes).unwrap_or_else(|_| "[]".to_string());

    let sort_order = match body.sort_order {
        Some(v) => v,
        None => {
            let max_order: Option<i32> = sqlx::query_scalar(
                "SELECT MAX(`sort_order`) FROM `boards` WHERE `tenant_id` = ?",
            )
            .bind(&user.tenant_id)
            .fetch_one(&state.db)
            .await?;
            max_order.map(|v| v + 1).unwrap_or(0)
        }
    };

    let mut validated_rules = Vec::new();
    if let Some(rules) = &body.permissions {
        for r in rules {
            validated_rules.push(validate_permission_rule(r)?);
        }
    }

    let board_id = uuid::Uuid::new_v4().to_string();
    let mut tx = state.db.begin().await?;

    sqlx::query(
        "INSERT INTO `boards` (
            `id`, `tenant_id`, `name`, `slug`, `description`, `board_type`,
            `icon`, `color`, `allow_comments`, `allow_reactions`, `allow_attachments`,
            `max_attachment_size_mb`, `allow_anonymous`, `require_read_receipt`, `allow_pin`, `prefixes_json`, `sort_order`, `created_by`
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&board_id)
    .bind(&user.tenant_id)
    .bind(&name)
    .bind(&slug)
    .bind(body.description.as_deref().map(str::trim))
    .bind(board_type)
    .bind(&icon)
    .bind(&color)
    .bind(allow_comments)
    .bind(allow_reactions)
    .bind(allow_attachments)
    .bind(max_attachment_size_mb)
    .bind(allow_anonymous)
    .bind(require_read_receipt)
    .bind(allow_pin)
    .bind(&prefixes_json)
    .bind(sort_order)
    .bind(&user.id)
    .execute(&mut *tx)
    .await?;

    for (subject_type, subject_id, include_sub, perm_level) in validated_rules {
        let perm_id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO `board_permissions` (
                `id`, `tenant_id`, `board_id`, `subject_type`, `subject_id`, `include_sub_departments`, `permission_level`
             ) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&perm_id)
        .bind(&user.tenant_id)
        .bind(&board_id)
        .bind(subject_type)
        .bind(&subject_id)
        .bind(include_sub)
        .bind(perm_level)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    let dto = fetch_admin_board_dto(&state, &user.tenant_id, &board_id).await?;
    Ok((StatusCode::CREATED, Json(dto)))
}

#[utoipa::path(
    put,
    path = "/api/admin/boards/{id}",
    tag = "AdminBoard",
    security(("bearerAuth" = [])),
    request_body = UpdateBoardDto,
    responses((status = 200, description = "게시판 설정 수정 완료", body = AdminBoardDto))
)]
pub async fn admin_update_board(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<UpdateBoardDto>,
) -> Result<Json<AdminBoardDto>, AppError> {
    let existing = fetch_admin_board_dto(&state, &user.tenant_id, &id).await?;

    let name = match body.name {
        Some(n) => {
            let trimmed = n.trim().to_string();
            if trimmed.is_empty() || trimmed.chars().count() > 100 {
                return Err(AppError::BadRequest(
                    "게시판 이름은 1~100자 이내여야 합니다.".to_string(),
                ));
            }
            trimmed
        }
        None => existing.name,
    };
    let slug = match body.slug {
        Some(s) => {
            let t = s.trim().to_lowercase();
            if t.is_empty() { None } else { Some(t) }
        }
        None => existing.slug,
    };
    let description = match body.description {
        Some(d) => Some(d.trim().to_string()),
        None => existing.description,
    };
    let board_type = match body.board_type {
        Some(bt) => validate_board_type(&bt)?.to_string(),
        None => existing.board_type,
    };
    let icon = body
        .icon
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.icon);
    let color = body
        .color
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(existing.color);
    let allow_comments = body.allow_comments.unwrap_or(existing.allow_comments);
    let allow_reactions = body.allow_reactions.unwrap_or(existing.allow_reactions);
    let allow_attachments = body.allow_attachments.unwrap_or(existing.allow_attachments);
    let max_attachment_size_mb = body
        .max_attachment_size_mb
        .unwrap_or(existing.max_attachment_size_mb)
        .clamp(1, 100);
    let allow_anonymous = body.allow_anonymous.unwrap_or(existing.allow_anonymous);
    let require_read_receipt = body
        .require_read_receipt
        .unwrap_or(existing.require_read_receipt);
    let allow_pin = body.allow_pin.unwrap_or(existing.allow_pin);
    let prefixes = match body.prefixes {
        Some(list) => list
            .into_iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect(),
        None => existing.prefixes,
    };
    let prefixes_json = serde_json::to_string(&prefixes).unwrap_or_else(|_| "[]".to_string());
    let sort_order = body.sort_order.unwrap_or(existing.sort_order);
    let is_archived = body.is_archived.unwrap_or(existing.is_archived);

    sqlx::query(
        "UPDATE `boards`
         SET `name` = ?, `slug` = ?, `description` = ?, `board_type` = ?,
             `icon` = ?, `color` = ?, `allow_comments` = ?, `allow_reactions` = ?,
             `allow_attachments` = ?, `max_attachment_size_mb` = ?, `allow_anonymous` = ?, `require_read_receipt` = ?, `allow_pin` = ?,
             `prefixes_json` = ?, `sort_order` = ?, `is_archived` = ?
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&name)
    .bind(&slug)
    .bind(&description)
    .bind(&board_type)
    .bind(&icon)
    .bind(&color)
    .bind(allow_comments)
    .bind(allow_reactions)
    .bind(allow_attachments)
    .bind(max_attachment_size_mb)
    .bind(allow_anonymous)
    .bind(require_read_receipt)
    .bind(allow_pin)
    .bind(&prefixes_json)
    .bind(sort_order)
    .bind(is_archived)
    .bind(&id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await?;

    let updated = fetch_admin_board_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(updated))
}

#[utoipa::path(
    put,
    path = "/api/admin/boards/reorder",
    tag = "AdminBoard",
    security(("bearerAuth" = [])),
    request_body = ReorderBoardsDto,
    responses((status = 200, description = "게시판 순서 변경 완료"))
)]
pub async fn admin_reorder_boards(
    AdminUser(user): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<ReorderBoardsDto>,
) -> Result<Json<serde_json::Value>, AppError> {
    let mut tx = state.db.begin().await?;
    for (idx, board_id) in body.board_ids.iter().enumerate() {
        sqlx::query(
            "UPDATE `boards` SET `sort_order` = ? WHERE `id` = ? AND `tenant_id` = ?",
        )
        .bind(idx as i32)
        .bind(board_id)
        .bind(&user.tenant_id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "success": true })))
}

#[utoipa::path(
    delete,
    path = "/api/admin/boards/{id}",
    tag = "AdminBoard",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "게시판 삭제 완료"))
)]
pub async fn admin_delete_board(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let exists: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `boards` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    if exists.is_none() {
        return Err(AppError::NotFound("게시판을 찾을 수 없습니다.".to_string()));
    }

    // 첨부파일 물리 파일 정리 및 테넌트 스토리지 사용량 회수
    let att_rows = sqlx::query(
        "SELECT `storage_path`, `size_bytes` FROM `board_attachments` WHERE `board_id` = ? AND `tenant_id` = ?",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let storage = state.storage_service().await;
    let mut total_bytes: i64 = 0;
    let mut total_files: i64 = 0;
    for r in att_rows {
        let path: String = r.get("storage_path");
        let size: i64 = r.try_get("size_bytes").unwrap_or(0);
        total_bytes += size;
        total_files += 1;
        let _ = storage.delete_object(&path).await;
    }

    sqlx::query("DELETE FROM `boards` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await?;

    if total_bytes > 0 || total_files > 0 {
        let _ = crate::services::entitlement::adjust_service_storage_usage(
            &state,
            &user.tenant_id,
            "board",
            -total_bytes,
            -total_files,
        )
        .await;
    }

    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    get,
    path = "/api/admin/boards/{id}/permissions",
    tag = "AdminBoard",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "게시판 권한 목록 조회", body = Vec<BoardPermissionDto>))
)]
pub async fn admin_get_board_permissions(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<BoardPermissionDto>>, AppError> {
    let _ = fetch_admin_board_dto(&state, &user.tenant_id, &id).await?;
    let perms = fetch_board_permissions_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(perms))
}

#[utoipa::path(
    put,
    path = "/api/admin/boards/{id}/permissions",
    tag = "AdminBoard",
    security(("bearerAuth" = [])),
    request_body = SetBoardPermissionsDto,
    responses((status = 200, description = "게시판 권한 일괄 저장", body = Vec<BoardPermissionDto>))
)]
pub async fn admin_set_board_permissions(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<SetBoardPermissionsDto>,
) -> Result<Json<Vec<BoardPermissionDto>>, AppError> {
    let exists: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `boards` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    if exists.is_none() {
        return Err(AppError::NotFound("게시판을 찾을 수 없습니다.".to_string()));
    }

    let mut validated = Vec::with_capacity(body.permissions.len());
    for rule in &body.permissions {
        validated.push(validate_permission_rule(rule)?);
    }

    let mut tx = state.db.begin().await?;
    sqlx::query("DELETE FROM `board_permissions` WHERE `board_id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&user.tenant_id)
        .execute(&mut *tx)
        .await?;

    for (subject_type, subject_id, include_sub, perm_level) in validated {
        let perm_id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO `board_permissions` (
                `id`, `tenant_id`, `board_id`, `subject_type`, `subject_id`, `include_sub_departments`, `permission_level`
             ) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&perm_id)
        .bind(&user.tenant_id)
        .bind(&id)
        .bind(subject_type)
        .bind(&subject_id)
        .bind(include_sub)
        .bind(perm_level)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;

    let perms = fetch_board_permissions_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(perms))
}

// ==========================================
// User APIs (/api/boards...)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/boards",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "내가 접근 가능한 사내 게시판 목록", body = Vec<BoardWithMyPermissionDto>))
)]
pub async fn list_my_boards(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<BoardWithMyPermissionDto>>, AppError> {
    let board_rows = sqlx::query(
        "SELECT b.`id`, b.`tenant_id`, b.`name`, b.`slug`, b.`description`,
                CAST(b.`board_type` AS CHAR) AS `board_type`,
                b.`icon`, b.`color`,
                b.`allow_comments`, b.`allow_reactions`, b.`allow_attachments`,
                b.`max_attachment_size_mb`, b.`allow_anonymous`, b.`require_read_receipt`, b.`allow_pin`,
                b.`prefixes_json`, b.`sort_order`, b.`is_archived`,
                b.`created_by`, b.`created_at`, b.`updated_at`,
                (SELECT COUNT(*) FROM `board_posts` p WHERE p.`board_id` = b.`id` AND p.`is_draft` = FALSE AND p.`deleted_at` IS NULL) AS `post_count`,
                (SELECT COUNT(*) FROM `board_posts` p
                 LEFT JOIN `board_post_reads` r ON r.`post_id` = p.`id` AND r.`user_id` = ?
                 WHERE p.`board_id` = b.`id` AND p.`is_must_read` = TRUE AND p.`is_draft` = FALSE
                   AND p.`deleted_at` IS NULL AND p.`is_blinded` = FALSE AND r.`acknowledged_at` IS NULL) AS `unread_must_read_count`
         FROM `boards` b
         WHERE b.`tenant_id` = ? AND b.`is_archived` = FALSE
         ORDER BY b.`sort_order` ASC, b.`created_at` ASC",
    )
    .bind(&user.id)
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let is_admin = is_tenant_admin_role(&user.role);
    let (own_dept, ancestors) = if is_admin {
        (None, HashSet::new())
    } else {
        get_user_department_chain(&state, &user.id).await?
    };

    let mut rules_by_board: HashMap<String, Vec<(String, Option<String>, bool, String)>> =
        HashMap::new();
    if !is_admin {
        let perm_rows = sqlx::query(
            "SELECT `board_id`, CAST(`subject_type` AS CHAR) AS `subject_type`, `subject_id`,
                    `include_sub_departments`, CAST(`permission_level` AS CHAR) AS `permission_level`
             FROM `board_permissions`
             WHERE `tenant_id` = ?",
        )
        .bind(&user.tenant_id)
        .fetch_all(&state.db)
        .await?;

        for r in perm_rows {
            let bid: String = r.get("board_id");
            rules_by_board.entry(bid).or_default().push((
                r.get("subject_type"),
                r.try_get("subject_id").ok().flatten(),
                r.try_get("include_sub_departments").unwrap_or(true),
                r.get("permission_level"),
            ));
        }
    }

    let mut result = Vec::new();
    for row in board_rows {
        let bid: String = row.get("id");
        let effective = if is_admin {
            Some("manage")
        } else {
            let rules = rules_by_board.get(&bid).map(Vec::as_slice).unwrap_or(&[]);
            evaluate_effective_permission(&user.id, own_dept.as_deref(), &ancestors, rules)
        };

        if let Some(my_permission) = effective {
            result.push(BoardWithMyPermissionDto {
                id: bid,
                tenant_id: row.get("tenant_id"),
                name: row.get("name"),
                slug: row.try_get("slug").ok().flatten(),
                description: row.try_get("description").ok().flatten(),
                board_type: row.get("board_type"),
                icon: row.get("icon"),
                color: row.get("color"),
                allow_comments: row.try_get("allow_comments").unwrap_or(true),
                allow_reactions: row.try_get("allow_reactions").unwrap_or(true),
                allow_attachments: row.try_get("allow_attachments").unwrap_or(true),
                max_attachment_size_mb: row.try_get("max_attachment_size_mb").unwrap_or(25),
                allow_anonymous: row.try_get("allow_anonymous").unwrap_or(false),
                require_read_receipt: row.try_get("require_read_receipt").unwrap_or(false),
                allow_pin: row.try_get("allow_pin").unwrap_or(false),
                prefixes: parse_prefixes(row.try_get("prefixes_json").ok().flatten()),
                sort_order: row.try_get("sort_order").unwrap_or(0),
                is_archived: row.try_get("is_archived").unwrap_or(false),
                created_by: row.try_get("created_by").ok().flatten(),
                created_at: ts_to_iso(&row, "created_at"),
                updated_at: ts_to_iso(&row, "updated_at"),
                my_permission: my_permission.to_string(),
                post_count: row.try_get::<i64, _>("post_count").unwrap_or(0),
                unread_must_read_count: row
                    .try_get::<i64, _>("unread_must_read_count")
                    .unwrap_or(0),
            });
        }
    }

    Ok(Json(result))
}

#[utoipa::path(
    get,
    path = "/api/boards/{id}",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "단일 게시판 상세 및 내 권한 조회", body = BoardWithMyPermissionDto))
)]
pub async fn get_board(
    user: AuthUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<BoardWithMyPermissionDto>, AppError> {
    let my_permission = require_board_permission(&state, &id, &user, "read").await?;

    let row = sqlx::query(
        "SELECT b.`id`, b.`tenant_id`, b.`name`, b.`slug`, b.`description`,
                CAST(b.`board_type` AS CHAR) AS `board_type`,
                b.`icon`, b.`color`,
                b.`allow_comments`, b.`allow_reactions`, b.`allow_attachments`,
                b.`max_attachment_size_mb`, b.`allow_anonymous`, b.`require_read_receipt`, b.`allow_pin`,
                b.`prefixes_json`, b.`sort_order`, b.`is_archived`,
                b.`created_by`, b.`created_at`, b.`updated_at`,
                (SELECT COUNT(*) FROM `board_posts` p WHERE p.`board_id` = b.`id` AND p.`is_draft` = FALSE AND p.`deleted_at` IS NULL) AS `post_count`,
                (SELECT COUNT(*) FROM `board_posts` p
                 LEFT JOIN `board_post_reads` r ON r.`post_id` = p.`id` AND r.`user_id` = ?
                 WHERE p.`board_id` = b.`id` AND p.`is_must_read` = TRUE AND p.`is_draft` = FALSE
                   AND p.`deleted_at` IS NULL AND p.`is_blinded` = FALSE AND r.`acknowledged_at` IS NULL) AS `unread_must_read_count`
         FROM `boards` b
         WHERE b.`id` = ? AND b.`tenant_id` = ?
         LIMIT 1",
    )
    .bind(&user.id)
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시판을 찾을 수 없습니다.".to_string()))?;

    Ok(Json(BoardWithMyPermissionDto {
        id: row.get("id"),
        tenant_id: row.get("tenant_id"),
        name: row.get("name"),
        slug: row.try_get("slug").ok().flatten(),
        description: row.try_get("description").ok().flatten(),
        board_type: row.get("board_type"),
        icon: row.get("icon"),
        color: row.get("color"),
        allow_comments: row.try_get("allow_comments").unwrap_or(true),
        allow_reactions: row.try_get("allow_reactions").unwrap_or(true),
        allow_attachments: row.try_get("allow_attachments").unwrap_or(true),
        max_attachment_size_mb: row.try_get("max_attachment_size_mb").unwrap_or(25),
        allow_anonymous: row.try_get("allow_anonymous").unwrap_or(false),
        require_read_receipt: row.try_get("require_read_receipt").unwrap_or(false),
        allow_pin: row.try_get("allow_pin").unwrap_or(false),
        prefixes: parse_prefixes(row.try_get("prefixes_json").ok().flatten()),
        sort_order: row.try_get("sort_order").unwrap_or(0),
        is_archived: row.try_get("is_archived").unwrap_or(false),
        created_by: row.try_get("created_by").ok().flatten(),
        created_at: ts_to_iso(&row, "created_at"),
        updated_at: ts_to_iso(&row, "updated_at"),
        my_permission,
        post_count: row.try_get::<i64, _>("post_count").unwrap_or(0),
        unread_must_read_count: row
            .try_get::<i64, _>("unread_must_read_count")
            .unwrap_or(0),
    }))
}

// ==========================================
// Post Helpers & APIs (BRD-6)
// ==========================================

fn map_post_row(
    row: &sqlx::mysql::MySqlRow,
    current_user_id: &str,
    can_manage: bool,
) -> BoardPostDto {
    let raw_author_id: String = row.get("author_id");
    let is_mine = raw_author_id == current_user_id;
    let is_anonymous: bool = row.try_get("is_anonymous").unwrap_or(false);
    let is_blinded: bool = row.try_get("is_blinded").unwrap_or(false);

    let (author_id, author_name, author_department) = if is_anonymous {
        (None, "익명".to_string(), None)
    } else {
        (
            Some(raw_author_id),
            row.try_get::<Option<String>, _>("author_name")
                .ok()
                .flatten()
                .unwrap_or_else(|| "사용자".to_string()),
            row.try_get::<Option<String>, _>("author_department")
                .ok()
                .flatten(),
        )
    };

    let raw_title: String = row.get("title");
    let title = if is_blinded && !can_manage {
        "관리자에 의해 숨김 처리된 게시물입니다.".to_string()
    } else {
        raw_title
    };

    BoardPostDto {
        id: row.get("id"),
        tenant_id: row.get("tenant_id"),
        board_id: row.get("board_id"),
        board_name: row.try_get::<Option<String>, _>("board_name").ok().flatten(),
        author_id,
        author_name,
        author_department,
        is_mine,
        is_anonymous,
        prefix: row.try_get("prefix").ok().flatten(),
        title,
        is_pinned: row.try_get("is_pinned").unwrap_or(false),
        is_must_read: row.try_get("is_must_read").unwrap_or(false),
        is_draft: row.try_get("is_draft").unwrap_or(false),
        is_blinded,
        view_count: row.try_get::<u32, _>("view_count").unwrap_or(0),
        comment_count: row.try_get::<u32, _>("comment_count").unwrap_or(0),
        reaction_count: row.try_get::<u32, _>("reaction_count").unwrap_or(0),
        attachment_count: row.try_get::<i64, _>("attachment_count").unwrap_or(0),
        is_read_by_me: row.try_get::<i64, _>("is_read_by_me").unwrap_or(0) > 0,
        is_acknowledged_by_me: row.try_get::<i64, _>("is_acknowledged_by_me").unwrap_or(0) > 0,
        is_bookmarked_by_me: row.try_get::<i64, _>("is_bookmarked_by_me").unwrap_or(0) > 0,
        published_at: opt_ts_to_iso(row, "published_at"),
        created_at: ts_to_iso(row, "created_at"),
        updated_at: ts_to_iso(row, "updated_at"),
    }
}

async fn get_accessible_board_ids(
    state: &AppState,
    user: &AuthUser,
) -> Result<Vec<String>, AppError> {
    let board_ids: Vec<String> = sqlx::query_scalar(
        "SELECT `id` FROM `boards` WHERE `tenant_id` = ? AND `is_archived` = FALSE ORDER BY `sort_order` ASC",
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    if is_tenant_admin_role(&user.role) {
        return Ok(board_ids);
    }

    let (own_dept, ancestors) = get_user_department_chain(state, &user.id).await?;
    let perm_rows = sqlx::query(
        "SELECT `board_id`, CAST(`subject_type` AS CHAR) AS `subject_type`, `subject_id`,
                `include_sub_departments`, CAST(`permission_level` AS CHAR) AS `permission_level`
         FROM `board_permissions`
         WHERE `tenant_id` = ?",
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let mut rules_by_board: HashMap<String, Vec<(String, Option<String>, bool, String)>> =
        HashMap::new();
    for r in perm_rows {
        let bid: String = r.get("board_id");
        rules_by_board.entry(bid).or_default().push((
            r.get("subject_type"),
            r.try_get("subject_id").ok().flatten(),
            r.try_get("include_sub_departments").unwrap_or(true),
            r.get("permission_level"),
        ));
    }

    Ok(board_ids
        .into_iter()
        .filter(|bid| {
            let rules = rules_by_board.get(bid).map(Vec::as_slice).unwrap_or(&[]);
            evaluate_effective_permission(&user.id, own_dept.as_deref(), &ancestors, rules)
                .is_some()
        })
        .collect())
}

async fn fetch_post_attachments(
    state: &AppState,
    tenant_id: &str,
    post_id: &str,
) -> Result<Vec<BoardAttachmentDto>, AppError> {
    let rows = sqlx::query(
        "SELECT `id`, `tenant_id`, `board_id`, `post_id`, `uploader_id`,
                `filename`, `content_type`, `size_bytes`, `is_inline`, `created_at`
         FROM `board_attachments`
         WHERE `tenant_id` = ? AND `post_id` = ?
         ORDER BY `created_at` ASC",
    )
    .bind(tenant_id)
    .bind(post_id)
    .fetch_all(&state.db)
    .await?;

    Ok(rows
        .into_iter()
        .map(|r| BoardAttachmentDto {
            id: r.get("id"),
            tenant_id: r.get("tenant_id"),
            board_id: r.get("board_id"),
            post_id: r.try_get("post_id").ok().flatten(),
            uploader_id: r.try_get("uploader_id").ok().flatten(),
            filename: r.get("filename"),
            content_type: r.get("content_type"),
            size_bytes: r.try_get("size_bytes").unwrap_or(0),
            is_inline: r.try_get("is_inline").unwrap_or(false),
            created_at: ts_to_iso(&r, "created_at"),
        })
        .collect())
}

async fn fetch_post_reactions(
    state: &AppState,
    tenant_id: &str,
    post_id: &str,
    user_id: &str,
) -> Result<Vec<BoardReactionSummaryDto>, AppError> {
    let rows = sqlx::query(
        "SELECT `emoji`, COUNT(*) AS `cnt`,
                SUM(CASE WHEN `user_id` = ? THEN 1 ELSE 0 END) AS `mine`
         FROM `board_reactions`
         WHERE `tenant_id` = ? AND `post_id` = ?
         GROUP BY `emoji`
         ORDER BY `cnt` DESC, `emoji` ASC",
    )
    .bind(user_id)
    .bind(tenant_id)
    .bind(post_id)
    .fetch_all(&state.db)
    .await?;

    Ok(rows
        .into_iter()
        .map(|r| BoardReactionSummaryDto {
            emoji: r.get("emoji"),
            count: r.try_get::<i64, _>("cnt").unwrap_or(0),
            reacted_by_me: r.try_get::<i64, _>("mine").unwrap_or(0) > 0,
        })
        .collect())
}

#[utoipa::path(
    get,
    path = "/api/boards/feed",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "접근 가능 게시판 통합 피드 및 미확인 필독 공지", body = BoardFeedResponse))
)]
pub async fn get_board_feed(
    user: AuthUser,
    Query(q): Query<BoardFeedQuery>,
    State(state): State<AppState>,
) -> Result<Json<BoardFeedResponse>, AppError> {
    let page = q.page.unwrap_or(1).max(1);
    let page_size = q.page_size.unwrap_or(20).clamp(1, 100);
    let offset = (page - 1) * page_size;

    let accessible = get_accessible_board_ids(&state, &user).await?;
    if accessible.is_empty() {
        return Ok(Json(BoardFeedResponse {
            must_read_unread: vec![],
            recent_posts: vec![],
            total: 0,
            page,
            page_size,
        }));
    }

    let placeholders = vec!["?"; accessible.len()].join(", ");
    let is_admin = is_tenant_admin_role(&user.role);

    // 1. 미확인 필독 공지
    let must_sql = format!(
        "SELECT p.*, b.`name` AS `board_name`, u.`name` AS `author_name`, d.`name` AS `author_department`,
                (SELECT COUNT(*) FROM `board_attachments` a WHERE a.`post_id` = p.`id` AND a.`is_inline` = FALSE) AS `attachment_count`,
                CASE WHEN r.`id` IS NOT NULL THEN 1 ELSE 0 END AS `is_read_by_me`,
                CASE WHEN r.`acknowledged_at` IS NOT NULL THEN 1 ELSE 0 END AS `is_acknowledged_by_me`,
                CASE WHEN bm.`id` IS NOT NULL THEN 1 ELSE 0 END AS `is_bookmarked_by_me`
         FROM `board_posts` p
         INNER JOIN `boards` b ON b.`id` = p.`board_id`
         LEFT JOIN `user` u ON u.`id` = p.`author_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         LEFT JOIN `board_post_reads` r ON r.`post_id` = p.`id` AND r.`user_id` = ?
         LEFT JOIN `board_bookmarks` bm ON bm.`post_id` = p.`id` AND bm.`user_id` = ?
         WHERE p.`tenant_id` = ? AND p.`board_id` IN ({placeholders})
           AND p.`is_must_read` = TRUE AND p.`is_draft` = FALSE AND p.`deleted_at` IS NULL
           AND p.`is_blinded` = FALSE AND r.`acknowledged_at` IS NULL
         ORDER BY COALESCE(p.`published_at`, p.`created_at`) DESC
         LIMIT 20"
    );
    let mut must_query = sqlx::query(&must_sql)
        .bind(&user.id)
        .bind(&user.id)
        .bind(&user.tenant_id);
    for bid in &accessible {
        must_query = must_query.bind(bid);
    }
    let must_rows = must_query.fetch_all(&state.db).await?;
    let must_read_unread: Vec<BoardPostDto> = must_rows
        .iter()
        .map(|r| map_post_row(r, &user.id, is_admin))
        .collect();

    // 2. 최신글 통합 피드
    let keyword = q
        .q
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let search_clause = if keyword.is_some() {
        " AND (p.`title` LIKE ? OR p.`content_text` LIKE ?)"
    } else {
        ""
    };

    let count_sql = format!(
        "SELECT COUNT(*) FROM `board_posts` p
         WHERE p.`tenant_id` = ? AND p.`board_id` IN ({placeholders})
           AND p.`is_draft` = FALSE AND p.`deleted_at` IS NULL{search_clause}"
    );
    let mut count_q = sqlx::query_scalar::<_, i64>(&count_sql).bind(&user.tenant_id);
    for bid in &accessible {
        count_q = count_q.bind(bid);
    }
    if let Some(ref kw) = keyword {
        count_q = count_q.bind(kw).bind(kw);
    }
    let total = count_q.fetch_one(&state.db).await?;

    let list_sql = format!(
        "SELECT p.*, b.`name` AS `board_name`, u.`name` AS `author_name`, d.`name` AS `author_department`,
                (SELECT COUNT(*) FROM `board_attachments` a WHERE a.`post_id` = p.`id` AND a.`is_inline` = FALSE) AS `attachment_count`,
                CASE WHEN r.`id` IS NOT NULL THEN 1 ELSE 0 END AS `is_read_by_me`,
                CASE WHEN r.`acknowledged_at` IS NOT NULL THEN 1 ELSE 0 END AS `is_acknowledged_by_me`,
                CASE WHEN bm.`id` IS NOT NULL THEN 1 ELSE 0 END AS `is_bookmarked_by_me`
         FROM `board_posts` p
         INNER JOIN `boards` b ON b.`id` = p.`board_id`
         LEFT JOIN `user` u ON u.`id` = p.`author_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         LEFT JOIN `board_post_reads` r ON r.`post_id` = p.`id` AND r.`user_id` = ?
         LEFT JOIN `board_bookmarks` bm ON bm.`post_id` = p.`id` AND bm.`user_id` = ?
         WHERE p.`tenant_id` = ? AND p.`board_id` IN ({placeholders})
           AND p.`is_draft` = FALSE AND p.`deleted_at` IS NULL{search_clause}
         ORDER BY COALESCE(p.`published_at`, p.`created_at`) DESC
         LIMIT ? OFFSET ?"
    );
    let mut list_q = sqlx::query(&list_sql)
        .bind(&user.id)
        .bind(&user.id)
        .bind(&user.tenant_id);
    for bid in &accessible {
        list_q = list_q.bind(bid);
    }
    if let Some(ref kw) = keyword {
        list_q = list_q.bind(kw).bind(kw);
    }
    let list_rows = list_q
        .bind(page_size)
        .bind(offset)
        .fetch_all(&state.db)
        .await?;

    let recent_posts: Vec<BoardPostDto> = list_rows
        .iter()
        .map(|r| map_post_row(r, &user.id, is_admin))
        .collect();

    Ok(Json(BoardFeedResponse {
        must_read_unread,
        recent_posts,
        total,
        page,
        page_size,
    }))
}

#[utoipa::path(
    get,
    path = "/api/boards/{board_id}/posts",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "게시판별 게시글 목록 및 검색", body = BoardPostListResponse))
)]
pub async fn list_board_posts(
    user: AuthUser,
    Path(board_id): Path<String>,
    Query(q): Query<BoardPostListQuery>,
    State(state): State<AppState>,
) -> Result<Json<BoardPostListResponse>, AppError> {
    let perm = require_board_permission(&state, &board_id, &user, "read").await?;
    let can_manage = perm == "manage";

    let page = q.page.unwrap_or(1).max(1);
    let page_size = q.page_size.unwrap_or(20).clamp(1, 100);
    let offset = (page - 1) * page_size;

    let prefix = q.prefix.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let keyword = q
        .q
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));
    let search_by = q.search_by.as_deref().unwrap_or("all");
    let from_date = q.from_date.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let to_date = q.to_date.as_deref().map(str::trim).filter(|s| !s.is_empty());

    let mut where_clause = String::from(
        " WHERE p.`tenant_id` = ? AND p.`board_id` = ? AND p.`is_draft` = FALSE AND p.`deleted_at` IS NULL",
    );
    if prefix.is_some() {
        where_clause.push_str(" AND p.`prefix` = ?");
    }
    if keyword.is_some() {
        match search_by {
            "title" => where_clause.push_str(" AND p.`title` LIKE ?"),
            "author" => where_clause.push_str(" AND p.`is_anonymous` = FALSE AND u.`name` LIKE ?"),
            _ => where_clause.push_str(" AND (p.`title` LIKE ? OR p.`content_text` LIKE ?)"),
        }
    }
    if from_date.is_some() {
        where_clause.push_str(" AND COALESCE(p.`published_at`, p.`created_at`) >= ?");
    }
    if to_date.is_some() {
        where_clause.push_str(" AND COALESCE(p.`published_at`, p.`created_at`) <= CONCAT(?, ' 23:59:59')");
    }

    let count_sql = format!(
        "SELECT COUNT(*) FROM `board_posts` p LEFT JOIN `user` u ON u.`id` = p.`author_id`{where_clause}"
    );
    let mut count_q = sqlx::query_scalar::<_, i64>(&count_sql)
        .bind(&user.tenant_id)
        .bind(&board_id);
    if let Some(p) = prefix {
        count_q = count_q.bind(p);
    }
    if let Some(ref kw) = keyword {
        match search_by {
            "title" | "author" => count_q = count_q.bind(kw),
            _ => count_q = count_q.bind(kw).bind(kw),
        }
    }
    if let Some(fd) = from_date {
        count_q = count_q.bind(fd);
    }
    if let Some(td) = to_date {
        count_q = count_q.bind(td);
    }
    let total = count_q.fetch_one(&state.db).await?;

    let list_sql = format!(
        "SELECT p.*, b.`name` AS `board_name`, u.`name` AS `author_name`, d.`name` AS `author_department`,
                (SELECT COUNT(*) FROM `board_attachments` a WHERE a.`post_id` = p.`id` AND a.`is_inline` = FALSE) AS `attachment_count`,
                CASE WHEN r.`id` IS NOT NULL THEN 1 ELSE 0 END AS `is_read_by_me`,
                CASE WHEN r.`acknowledged_at` IS NOT NULL THEN 1 ELSE 0 END AS `is_acknowledged_by_me`,
                CASE WHEN bm.`id` IS NOT NULL THEN 1 ELSE 0 END AS `is_bookmarked_by_me`
         FROM `board_posts` p
         INNER JOIN `boards` b ON b.`id` = p.`board_id`
         LEFT JOIN `user` u ON u.`id` = p.`author_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         LEFT JOIN `board_post_reads` r ON r.`post_id` = p.`id` AND r.`user_id` = ?
         LEFT JOIN `board_bookmarks` bm ON bm.`post_id` = p.`id` AND bm.`user_id` = ?
         {where_clause}
         ORDER BY p.`is_pinned` DESC, COALESCE(p.`published_at`, p.`created_at`) DESC
         LIMIT ? OFFSET ?"
    );
    let mut list_q = sqlx::query(&list_sql)
        .bind(&user.id)
        .bind(&user.id)
        .bind(&user.tenant_id)
        .bind(&board_id);
    if let Some(p) = prefix {
        list_q = list_q.bind(p);
    }
    if let Some(ref kw) = keyword {
        match search_by {
            "title" | "author" => list_q = list_q.bind(kw),
            _ => list_q = list_q.bind(kw).bind(kw),
        }
    }
    if let Some(fd) = from_date {
        list_q = list_q.bind(fd);
    }
    if let Some(td) = to_date {
        list_q = list_q.bind(td);
    }
    let rows = list_q
        .bind(page_size)
        .bind(offset)
        .fetch_all(&state.db)
        .await?;

    let items: Vec<BoardPostDto> = rows
        .iter()
        .map(|r| map_post_row(r, &user.id, can_manage))
        .collect();

    Ok(Json(BoardPostListResponse {
        items,
        total,
        page,
        page_size,
    }))
}

#[utoipa::path(
    get,
    path = "/api/boards/{board_id}/drafts",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "내 임시저장 게시글 목록", body = Vec<BoardPostDto>))
)]
pub async fn list_board_drafts(
    user: AuthUser,
    Path(board_id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<BoardPostDto>>, AppError> {
    let perm = require_board_permission(&state, &board_id, &user, "write").await?;
    let can_manage = perm == "manage";

    let rows = sqlx::query(
        "SELECT p.*, b.`name` AS `board_name`, u.`name` AS `author_name`, d.`name` AS `author_department`,
                (SELECT COUNT(*) FROM `board_attachments` a WHERE a.`post_id` = p.`id` AND a.`is_inline` = FALSE) AS `attachment_count`,
                0 AS `is_read_by_me`, 0 AS `is_acknowledged_by_me`, 0 AS `is_bookmarked_by_me`
         FROM `board_posts` p
         INNER JOIN `boards` b ON b.`id` = p.`board_id`
         LEFT JOIN `user` u ON u.`id` = p.`author_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         WHERE p.`tenant_id` = ? AND p.`board_id` = ? AND p.`author_id` = ?
           AND p.`is_draft` = TRUE AND p.`deleted_at` IS NULL
         ORDER BY p.`updated_at` DESC",
    )
    .bind(&user.tenant_id)
    .bind(&board_id)
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;

    Ok(Json(
        rows.iter()
            .map(|r| map_post_row(r, &user.id, can_manage))
            .collect(),
    ))
}

#[utoipa::path(
    get,
    path = "/api/boards/{board_id}/posts/{post_id}",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "게시글 상세 조회 (1인 1회 읽음·조회수 기록)", body = BoardPostDetailDto))
)]
pub async fn get_board_post(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<Json<BoardPostDetailDto>, AppError> {
    let perm = require_board_permission(&state, &board_id, &user, "read").await?;
    let can_manage = perm == "manage";

    let row = sqlx::query(
        "SELECT p.*, b.`name` AS `board_name`, u.`name` AS `author_name`, d.`name` AS `author_department`,
                (SELECT COUNT(*) FROM `board_attachments` a WHERE a.`post_id` = p.`id` AND a.`is_inline` = FALSE) AS `attachment_count`,
                CASE WHEN r.`id` IS NOT NULL THEN 1 ELSE 0 END AS `is_read_by_me`,
                CASE WHEN r.`acknowledged_at` IS NOT NULL THEN 1 ELSE 0 END AS `is_acknowledged_by_me`,
                CASE WHEN bm.`id` IS NOT NULL THEN 1 ELSE 0 END AS `is_bookmarked_by_me`
         FROM `board_posts` p
         INNER JOIN `boards` b ON b.`id` = p.`board_id`
         LEFT JOIN `user` u ON u.`id` = p.`author_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         LEFT JOIN `board_post_reads` r ON r.`post_id` = p.`id` AND r.`user_id` = ?
         LEFT JOIN `board_bookmarks` bm ON bm.`post_id` = p.`id` AND bm.`user_id` = ?
         WHERE p.`id` = ? AND p.`board_id` = ? AND p.`tenant_id` = ? AND p.`deleted_at` IS NULL
         LIMIT 1",
    )
    .bind(&user.id)
    .bind(&user.id)
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시글을 찾을 수 없습니다.".to_string()))?;

    let is_draft: bool = row.try_get("is_draft").unwrap_or(false);
    let author_id: String = row.get("author_id");
    if is_draft && author_id != user.id {
        return Err(AppError::Forbidden(
            "임시저장 게시글은 작성자 본인만 조회할 수 있습니다.".to_string(),
        ));
    }

    let mut post_dto = map_post_row(&row, &user.id, can_manage);

    // 1인 1회 읽음 처리 및 조회수 증가 (임시저장 제외)
    if !is_draft {
        let read_id = uuid::Uuid::new_v4().to_string();
        let res = sqlx::query(
            "INSERT IGNORE INTO `board_post_reads` (`id`, `tenant_id`, `post_id`, `user_id`)
             VALUES (?, ?, ?, ?)",
        )
        .bind(&read_id)
        .bind(&user.tenant_id)
        .bind(&post_id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;

        if res.rows_affected() == 1 {
            let _ = sqlx::query(
                "UPDATE `board_posts` SET `view_count` = `view_count` + 1 WHERE `id` = ?",
            )
            .bind(&post_id)
            .execute(&state.db)
            .await;
            post_dto.view_count = post_dto.view_count.saturating_add(1);
            post_dto.is_read_by_me = true;
        } else {
            let _ = sqlx::query(
                "UPDATE `board_post_reads` SET `last_read_at` = CURRENT_TIMESTAMP WHERE `post_id` = ? AND `user_id` = ?",
            )
            .bind(&post_id)
            .bind(&user.id)
            .execute(&state.db)
            .await;
        }
    }

    let raw_html: String = row.get("content_html");
    let blind_reason: Option<String> = row.try_get("blind_reason").ok().flatten();
    let content_html = if post_dto.is_blinded && !can_manage {
        "<p>관리자에 의해 숨김 처리된 게시물입니다.</p>".to_string()
    } else {
        raw_html
    };

    let attachments = if post_dto.is_blinded && !can_manage {
        vec![]
    } else {
        fetch_post_attachments(&state, &user.tenant_id, &post_id).await?
    };
    let reactions = fetch_post_reactions(&state, &user.tenant_id, &post_id, &user.id).await?;

    Ok(Json(BoardPostDetailDto {
        post: post_dto,
        content_html,
        blind_reason: if can_manage { blind_reason } else { None },
        attachments,
        reactions,
    }))
}

#[utoipa::path(
    post,
    path = "/api/boards/{board_id}/posts",
    tag = "Board",
    security(("bearerAuth" = [])),
    request_body = CreateBoardPostDto,
    responses((status = 201, description = "게시글 작성 완료", body = BoardPostDetailDto))
)]
pub async fn create_board_post(
    user: AuthUser,
    Path(board_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<CreateBoardPostDto>,
) -> Result<(StatusCode, Json<BoardPostDetailDto>), AppError> {
    let perm = require_board_permission(&state, &board_id, &user, "write").await?;
    let can_manage = perm == "manage";

    let board_row = sqlx::query(
        "SELECT CAST(`board_type` AS CHAR) AS `board_type`, `allow_anonymous`, `require_read_receipt`, `allow_pin`
         FROM `boards` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시판을 찾을 수 없습니다.".to_string()))?;

    let board_type: String = board_row.get("board_type");
    let allow_anonymous: bool = board_row.try_get("allow_anonymous").unwrap_or(false);
    let allow_pin: bool = board_row.try_get("allow_pin").unwrap_or(false);

    let title = body.title.trim().to_string();
    if title.is_empty() || title.chars().count() > 255 {
        return Err(AppError::BadRequest(
            "게시글 제목은 1~255자 이내여야 합니다.".to_string(),
        ));
    }

    let is_anonymous = body.is_anonymous.unwrap_or(false);
    if is_anonymous && !allow_anonymous {
        return Err(AppError::BadRequest(
            "이 게시판에서는 익명 작성이 허용되지 않습니다.".to_string(),
        ));
    }

    let is_pinned = body.is_pinned.unwrap_or(false);
    let is_must_read = body.is_must_read.unwrap_or(false);
    if is_pinned && !allow_pin {
        return Err(AppError::BadRequest(
            "이 게시판에서는 상단 고정이 허용되지 않습니다.".to_string(),
        ));
    }
    if (is_pinned || is_must_read) && !can_manage && board_type != "notice" {
        return Err(AppError::Forbidden(
            "상단 고정 및 필독 설정은 게시판 관리자만 사용할 수 있습니다.".to_string(),
        ));
    }

    let is_draft = body.is_draft.unwrap_or(false);
    let content_html = sanitize_board_html(&body.content_html);
    let content_text = strip_html_to_text(&content_html);
    let prefix = body
        .prefix
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let post_id = uuid::Uuid::new_v4().to_string();
    let published_at: Option<DateTime<Utc>> = if is_draft { None } else { Some(Utc::now()) };

    sqlx::query(
        "INSERT INTO `board_posts` (
            `id`, `tenant_id`, `board_id`, `author_id`, `is_anonymous`, `prefix`,
            `title`, `content_html`, `content_text`, `is_pinned`, `is_must_read`, `is_draft`, `published_at`
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&post_id)
    .bind(&user.tenant_id)
    .bind(&board_id)
    .bind(&user.id)
    .bind(is_anonymous)
    .bind(&prefix)
    .bind(&title)
    .bind(&content_html)
    .bind(&content_text)
    .bind(if is_draft { false } else { is_pinned })
    .bind(if is_draft { false } else { is_must_read })
    .bind(is_draft)
    .bind(published_at)
    .execute(&state.db)
    .await?;

    if let Some(att_ids) = &body.attachment_ids {
        for att_id in att_ids {
            let _ = sqlx::query(
                "UPDATE `board_attachments` SET `post_id` = ?
                 WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ? AND `post_id` IS NULL",
            )
            .bind(&post_id)
            .bind(att_id)
            .bind(&board_id)
            .bind(&user.tenant_id)
            .execute(&state.db)
            .await;
        }
    }

    // 비동기 웹 푸시 알림 (필독 공지 및 @멘션) — 실패해도 저장에 영향 없음
    if !is_draft {
        let state_bg = state.clone();
        let tenant_bg = user.tenant_id.clone();
        let actor_id_bg = user.id.clone();
        let board_id_bg = board_id.clone();
        let post_id_bg = post_id.clone();
        let title_bg = title.clone();
        let text_bg = content_text.clone();
        tokio::spawn(async move {
            notify_on_post_published(
                &state_bg,
                &tenant_bg,
                &actor_id_bg,
                &board_id_bg,
                &post_id_bg,
                &title_bg,
                &text_bg,
                is_must_read,
            )
            .await;
        });
    }

    let Json(detail) = get_board_post(user, Path((board_id, post_id)), State(state)).await?;
    Ok((StatusCode::CREATED, Json(detail)))
}

#[utoipa::path(
    put,
    path = "/api/boards/{board_id}/posts/{post_id}",
    tag = "Board",
    security(("bearerAuth" = [])),
    request_body = UpdateBoardPostDto,
    responses((status = 200, description = "게시글 수정 완료", body = BoardPostDetailDto))
)]
pub async fn update_board_post(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
    Json(body): Json<UpdateBoardPostDto>,
) -> Result<Json<BoardPostDetailDto>, AppError> {
    let perm = require_board_permission(&state, &board_id, &user, "read").await?;
    let can_manage = perm == "manage";

    let existing = sqlx::query(
        "SELECT `author_id`, `title`, `content_html`, `prefix`, `is_anonymous`,
                `is_pinned`, `is_must_read`, `is_draft`, `published_at`
         FROM `board_posts`
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ? AND `deleted_at` IS NULL
         LIMIT 1",
    )
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시글을 찾을 수 없습니다.".to_string()))?;

    let author_id: String = existing.get("author_id");
    if author_id != user.id {
        return Err(AppError::Forbidden(
            "본인이 작성한 게시글만 수정할 수 있습니다.".to_string(),
        ));
    }

    let title = match body.title {
        Some(t) => {
            let trimmed = t.trim().to_string();
            if trimmed.is_empty() || trimmed.chars().count() > 255 {
                return Err(AppError::BadRequest(
                    "게시글 제목은 1~255자 이내여야 합니다.".to_string(),
                ));
            }
            trimmed
        }
        None => existing.get("title"),
    };

    let content_html = match body.content_html {
        Some(html) => sanitize_board_html(&html),
        None => existing.get("content_html"),
    };
    let content_text = strip_html_to_text(&content_html);

    let prefix = match body.prefix {
        Some(p) => {
            let t = p.trim().to_string();
            if t.is_empty() { None } else { Some(t) }
        }
        None => existing.try_get("prefix").ok().flatten(),
    };

    let is_anonymous = body
        .is_anonymous
        .unwrap_or_else(|| existing.try_get("is_anonymous").unwrap_or(false));
    let was_draft: bool = existing.try_get("is_draft").unwrap_or(false);
    let is_draft = body.is_draft.unwrap_or(was_draft);

    let prev_pinned: bool = existing.try_get("is_pinned").unwrap_or(false);
    let prev_must_read: bool = existing.try_get("is_must_read").unwrap_or(false);
    let allow_pin: bool = sqlx::query_scalar(
        "SELECT `allow_pin` FROM `boards` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .unwrap_or(false);

    let is_pinned = if can_manage {
        let next = body.is_pinned.unwrap_or(prev_pinned);
        if next && !prev_pinned && !allow_pin {
            return Err(AppError::BadRequest(
                "이 게시판에서는 상단 고정이 허용되지 않습니다.".to_string(),
            ));
        }
        next
    } else {
        prev_pinned
    };
    let is_must_read = if can_manage {
        body.is_must_read.unwrap_or(prev_must_read)
    } else {
        prev_must_read
    };

    let prev_published: Option<DateTime<Utc>> = existing.try_get("published_at").ok().flatten();
    let published_at = if !is_draft && prev_published.is_none() {
        Some(Utc::now())
    } else {
        prev_published
    };

    sqlx::query(
        "UPDATE `board_posts`
         SET `title` = ?, `content_html` = ?, `content_text` = ?, `prefix` = ?,
             `is_anonymous` = ?, `is_pinned` = ?, `is_must_read` = ?, `is_draft` = ?, `published_at` = ?
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ?",
    )
    .bind(&title)
    .bind(&content_html)
    .bind(&content_text)
    .bind(&prefix)
    .bind(is_anonymous)
    .bind(if is_draft { false } else { is_pinned })
    .bind(if is_draft { false } else { is_must_read })
    .bind(is_draft)
    .bind(published_at)
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await?;

    if let Some(att_ids) = &body.attachment_ids {
        for att_id in att_ids {
            let _ = sqlx::query(
                "UPDATE `board_attachments` SET `post_id` = ?
                 WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ? AND `post_id` IS NULL",
            )
            .bind(&post_id)
            .bind(att_id)
            .bind(&board_id)
            .bind(&user.tenant_id)
            .execute(&state.db)
            .await;
        }
    }

    get_board_post(user, Path((board_id, post_id)), State(state)).await
}

#[utoipa::path(
    delete,
    path = "/api/boards/{board_id}/posts/{post_id}",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "게시글 소프트 삭제 완료"))
)]
pub async fn delete_board_post(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let perm = require_board_permission(&state, &board_id, &user, "read").await?;
    let can_manage = perm == "manage";

    let author_id: String = sqlx::query_scalar(
        "SELECT `author_id` FROM `board_posts`
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ? AND `deleted_at` IS NULL LIMIT 1",
    )
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시글을 찾을 수 없습니다.".to_string()))?;

    if author_id != user.id && !can_manage {
        return Err(AppError::Forbidden(
            "본인이 작성한 게시글만 삭제할 수 있습니다.".to_string(),
        ));
    }

    sqlx::query(
        "UPDATE `board_posts` SET `deleted_at` = CURRENT_TIMESTAMP, `is_pinned` = FALSE
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ?",
    )
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await?;

    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    post,
    path = "/api/boards/{board_id}/posts/{post_id}/pin",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "게시글 상단 고정 토글", body = TogglePinResponse))
)]
pub async fn toggle_pin_post(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<Json<TogglePinResponse>, AppError> {
    let _ = require_board_permission(&state, &board_id, &user, "manage").await?;

    let allow_pin: bool = sqlx::query_scalar(
        "SELECT `allow_pin` FROM `boards` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .unwrap_or(false);

    let is_pinned: bool = sqlx::query_scalar(
        "SELECT `is_pinned` FROM `board_posts`
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ? AND `is_draft` = FALSE AND `deleted_at` IS NULL
         LIMIT 1",
    )
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시글을 찾을 수 없습니다.".to_string()))?;

    let next = !is_pinned;
    if next && !allow_pin {
        return Err(AppError::BadRequest(
            "이 게시판에서는 상단 고정이 허용되지 않습니다.".to_string(),
        ));
    }
    sqlx::query(
        "UPDATE `board_posts` SET `is_pinned` = ? WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ?",
    )
    .bind(next)
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await?;

    Ok(Json(TogglePinResponse {
        id: post_id,
        is_pinned: next,
    }))
}

// ==========================================
// Attachment APIs & Storage Quota (BRD-7)
// ==========================================

const BOARD_MAX_ATTACHMENT_BYTES: usize = 25 * 1024 * 1024; // 25MB
const BLOCKED_ATTACHMENT_EXTENSIONS: &[&str] = &[
    ".exe", ".bat", ".cmd", ".sh", ".ps1", ".msi", ".dll", ".scr", ".vbs", ".js",
];

pub fn sanitize_and_validate_filename(raw: &str) -> Result<String, AppError> {
    let base = raw
        .trim()
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .replace(['/', '\\', ':', '*', '?', '"', '<', '>', '|', '\0'], "_");
    let cleaned = base.trim_matches('.').trim().to_string();
    if cleaned.is_empty() {
        return Err(AppError::BadRequest(
            "유효한 파일명이 필요합니다.".to_string(),
        ));
    }
    let lower = cleaned.to_ascii_lowercase();
    for ext in BLOCKED_ATTACHMENT_EXTENSIONS {
        if lower.ends_with(ext) {
            return Err(AppError::BadRequest(format!(
                "보안 정책상 업로드가 제한된 파일 형식입니다: {ext}"
            )));
        }
    }
    Ok(cleaned)
}

async fn save_board_attachment_bytes(
    state: &AppState,
    tenant_id: &str,
    user_id: &str,
    board_id: &str,
    post_id: Option<String>,
    safe_name: String,
    content_type: String,
    bytes: &[u8],
    is_inline: bool,
) -> Result<BoardAttachmentDto, AppError> {
    let add_bytes = i64::try_from(bytes.len()).unwrap_or(i64::MAX);
    let id = uuid::Uuid::new_v4().to_string();
    let obj_key = crate::services::storage::StorageService::tenant_board_attachment_key(
        tenant_id,
        board_id,
        &id,
        &safe_name,
    );
    let storage = state.storage_service().await;
    let storage_path = storage
        .put_object(&obj_key, bytes, &content_type)
        .await?;

    sqlx::query(
        "INSERT INTO `board_attachments` (
            `id`, `tenant_id`, `board_id`, `post_id`, `uploader_id`,
            `filename`, `content_type`, `size_bytes`, `storage_path`, `is_inline`
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(tenant_id)
    .bind(board_id)
    .bind(&post_id)
    .bind(user_id)
    .bind(&safe_name)
    .bind(&content_type)
    .bind(add_bytes)
    .bind(&storage_path)
    .bind(is_inline)
    .execute(&state.db)
    .await?;

    // 저장 확정 시 테넌트 통합 스토리지(service_code = "board") 사용량 증가
    crate::services::entitlement::adjust_service_storage_usage(
        state,
        tenant_id,
        "board",
        add_bytes,
        1,
    )
    .await;

    Ok(BoardAttachmentDto {
        id,
        tenant_id: tenant_id.to_string(),
        board_id: board_id.to_string(),
        post_id,
        uploader_id: Some(user_id.to_string()),
        filename: safe_name,
        content_type,
        size_bytes: add_bytes,
        is_inline,
        created_at: Utc::now().to_rfc3339(),
    })
}

#[utoipa::path(
    post,
    path = "/api/boards/{board_id}/attachments",
    tag = "Board",
    security(("bearerAuth" = [])),
    request_body = UploadBoardAttachmentDto,
    responses((status = 201, description = "게시판 첨부파일/인라인 이미지 업로드 완료", body = BoardAttachmentDto))
)]
pub async fn upload_board_attachment(
    user: AuthUser,
    Path(board_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<UploadBoardAttachmentDto>,
) -> Result<(StatusCode, Json<BoardAttachmentDto>), AppError> {
    let _ = require_board_permission(&state, &board_id, &user, "write").await?;

    let board_att_row = sqlx::query(
        "SELECT `allow_attachments`, `max_attachment_size_mb` FROM `boards` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시판을 찾을 수 없습니다.".to_string()))?;

    let allow_attachments: bool = board_att_row.try_get("allow_attachments").unwrap_or(true);
    let max_mb: i32 = board_att_row
        .try_get("max_attachment_size_mb")
        .unwrap_or(25)
        .clamp(1, 100);
    let max_bytes: usize = (max_mb as usize) * 1024 * 1024;

    let is_inline = body.is_inline.unwrap_or(false);
    if !allow_attachments && !is_inline {
        return Err(AppError::BadRequest(
            "이 게시판에서는 첨부파일 업로드가 허용되지 않습니다.".to_string(),
        ));
    }

    let safe_name = sanitize_and_validate_filename(&body.filename)?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(body.content_base64.trim())
        .map_err(|_| AppError::BadRequest("잘못된 Base64 파일 데이터입니다.".to_string()))?;

    if bytes.is_empty() {
        return Err(AppError::BadRequest("빈 파일은 업로드할 수 없습니다.".to_string()));
    }
    if bytes.len() > max_bytes.min(BOARD_MAX_ATTACHMENT_BYTES * 4) {
        return Err(AppError::BadRequest(format!(
            "첨부파일 최대 허용 용량({max_mb}MB)을 초과했습니다."
        )));
    }

    let add_bytes = i64::try_from(bytes.len()).unwrap_or(i64::MAX);
    // 업로드 전 테넌트 통합 스토리지 한도 차단 (초과 시 403 Forbidden)
    crate::services::entitlement::check_storage_quota(&state, &user.tenant_id, add_bytes).await?;

    let content_type = body
        .content_type
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("application/octet-stream")
        .to_string();

    let post_id = body
        .post_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let dto = save_board_attachment_bytes(
        &state,
        &user.tenant_id,
        &user.id,
        &board_id,
        post_id,
        safe_name,
        content_type,
        &bytes,
        is_inline,
    )
    .await?;

    Ok((StatusCode::CREATED, Json(dto)))
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct AttachFromDriveBoardDto {
    pub drive_item_ids: Vec<String>,
    pub post_id: Option<String>,
}

#[utoipa::path(
    post,
    path = "/api/boards/{board_id}/attachments/from-drive",
    tag = "Board",
    security(("bearerAuth" = [])),
    request_body = AttachFromDriveBoardDto,
    responses((status = 201, description = "드라이브 파일 게시판 첨부 완료", body = Vec<BoardAttachmentDto>))
)]
pub async fn upload_board_attachments_from_drive(
    user: AuthUser,
    Path(board_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<AttachFromDriveBoardDto>,
) -> Result<(StatusCode, Json<Vec<BoardAttachmentDto>>), AppError> {
    if body.drive_item_ids.is_empty() {
        return Err(AppError::BadRequest("첨부할 드라이브 파일을 선택하세요.".to_string()));
    }
    if body.drive_item_ids.len() > 20 {
        return Err(AppError::BadRequest("한 번에 최대 20개의 드라이브 파일만 첨부할 수 있습니다.".to_string()));
    }

    let _ = require_board_permission(&state, &board_id, &user, "write").await?;

    let board_att_row = sqlx::query(
        "SELECT `allow_attachments`, `max_attachment_size_mb` FROM `boards` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시판을 찾을 수 없습니다.".to_string()))?;

    let allow_attachments: bool = board_att_row.try_get("allow_attachments").unwrap_or(true);
    if !allow_attachments {
        return Err(AppError::BadRequest(
            "이 게시판에서는 첨부파일 업로드가 허용되지 않습니다.".to_string(),
        ));
    }

    let max_mb: i32 = board_att_row
        .try_get("max_attachment_size_mb")
        .unwrap_or(25)
        .clamp(1, 100);
    let max_bytes: usize = (max_mb as usize) * 1024 * 1024;
    let limit_bytes = max_bytes.min(BOARD_MAX_ATTACHMENT_BYTES * 4);

    let mut prepared = Vec::with_capacity(body.drive_item_ids.len());
    let mut total_bytes: i64 = 0;
    for item_id in &body.drive_item_ids {
        let trimmed = item_id.trim();
        if trimmed.is_empty() {
            continue;
        }
        let file = crate::routes::drive::load_drive_file_for_user(&state, &user, trimmed).await?;
        let safe_name = sanitize_and_validate_filename(&file.name)?;
        if file.bytes.is_empty() {
            return Err(AppError::BadRequest(format!("{safe_name}: 빈 파일은 첨부할 수 없습니다.")));
        }
        if file.bytes.len() > limit_bytes {
            return Err(AppError::BadRequest(format!(
                "{safe_name}: 첨부파일 최대 허용 용량({max_mb}MB)을 초과했습니다."
            )));
        }
        total_bytes = total_bytes.saturating_add(i64::try_from(file.bytes.len()).unwrap_or(i64::MAX));
        prepared.push((safe_name, file.mime_type, file.bytes));
    }

    if prepared.is_empty() {
        return Err(AppError::BadRequest("유효한 드라이브 파일이 없습니다.".to_string()));
    }

    crate::services::entitlement::check_storage_quota(&state, &user.tenant_id, total_bytes).await?;

    let post_id = body
        .post_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let mut created = Vec::with_capacity(prepared.len());
    for (safe_name, mime_type, bytes) in prepared {
        let dto = save_board_attachment_bytes(
            &state,
            &user.tenant_id,
            &user.id,
            &board_id,
            post_id.clone(),
            safe_name,
            mime_type,
            &bytes,
            false,
        )
        .await?;
        created.push(dto);
    }

    Ok((StatusCode::CREATED, Json(created)))
}

#[utoipa::path(
    get,
    path = "/api/boards/{board_id}/attachments/{attachment_id}",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "게시판 첨부파일/인라인 이미지 다운로드"))
)]
pub async fn download_board_attachment(
    user: AuthUser,
    Path((board_id, attachment_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<axum::response::Response, AppError> {
    let _ = require_board_permission(&state, &board_id, &user, "read").await?;

    let row = sqlx::query(
        "SELECT `filename`, `content_type`, `storage_path`
         FROM `board_attachments`
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ?
         LIMIT 1",
    )
    .bind(&attachment_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("첨부파일을 찾을 수 없습니다.".to_string()))?;

    let filename: String = row.get("filename");
    let content_type: String = row.get("content_type");
    let storage_path: String = row.get("storage_path");

    let storage = state.storage_service().await;
    let bytes = storage
        .get_object(&storage_path)
        .await
        .map_err(|_| AppError::NotFound("스토리지에서 파일을 찾을 수 없습니다.".to_string()))?;

    let mut resp = axum::response::Response::new(axum::body::Body::from(bytes));
    if let Ok(val) = axum::http::HeaderValue::from_str(&content_type) {
        resp.headers_mut().insert(axum::http::header::CONTENT_TYPE, val);
    }
    let disposition_type = if content_type.starts_with("image/") {
        "inline"
    } else {
        "attachment"
    };
    if let Ok(disp) = axum::http::HeaderValue::from_str(&format!(
        "{disposition_type}; filename=\"{}\"",
        filename.replace('"', "_")
    )) {
        resp.headers_mut()
            .insert(axum::http::header::CONTENT_DISPOSITION, disp);
    }
    Ok(resp)
}

#[utoipa::path(
    delete,
    path = "/api/boards/{board_id}/attachments/{attachment_id}",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "게시판 첨부파일 삭제 및 스토리지 용량 회수"))
)]
pub async fn delete_board_attachment(
    user: AuthUser,
    Path((board_id, attachment_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let _perm = require_board_permission(&state, &board_id, &user, "write").await?;

    let row = sqlx::query(
        "SELECT a.`uploader_id`, a.`storage_path`, a.`size_bytes`, p.`author_id`
         FROM `board_attachments` a
         LEFT JOIN `board_posts` p ON p.`id` = a.`post_id`
         WHERE a.`id` = ? AND a.`board_id` = ? AND a.`tenant_id` = ?
         LIMIT 1",
    )
    .bind(&attachment_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("첨부파일을 찾을 수 없습니다.".to_string()))?;

    let uploader_id: Option<String> = row.try_get("uploader_id").ok().flatten();
    let post_author_id: Option<String> = row.try_get("author_id").ok().flatten();
    let is_owner = uploader_id.as_deref() == Some(user.id.as_str())
        || post_author_id.as_deref() == Some(user.id.as_str());

    if !is_owner {
        return Err(AppError::Forbidden(
            "본인이 업로드한 첨부파일만 삭제할 수 있습니다.".to_string(),
        ));
    }

    let storage_path: String = row.get("storage_path");
    let size_bytes: i64 = row.try_get("size_bytes").unwrap_or(0);

    sqlx::query(
        "DELETE FROM `board_attachments` WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ?",
    )
    .bind(&attachment_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await?;

    let storage = state.storage_service().await;
    let _ = storage.delete_object(&storage_path).await;

    crate::services::entitlement::adjust_service_storage_usage(
        &state,
        &user.tenant_id,
        "board",
        -size_bytes,
        -1,
    )
    .await;

    Ok(StatusCode::NO_CONTENT)
}

// ==========================================
// Comments, Reactions, Bookmarks & Read Receipts (BRD-8)
// ==========================================

fn map_comment_row(
    row: &sqlx::mysql::MySqlRow,
    current_user_id: &str,
    can_manage: bool,
) -> BoardCommentDto {
    let raw_author_id: String = row.get("author_id");
    let is_mine = raw_author_id == current_user_id;
    let is_anonymous: bool = row.try_get("is_anonymous").unwrap_or(false);
    let is_blinded: bool = row.try_get("is_blinded").unwrap_or(false);
    let is_deleted = opt_ts_to_iso(row, "deleted_at").is_some();

    let (author_id, author_name, author_department) = if is_anonymous || is_deleted {
        (None, if is_deleted { "알 수 없음".to_string() } else { "익명".to_string() }, None)
    } else {
        (
            Some(raw_author_id),
            row.try_get::<Option<String>, _>("author_name")
                .ok()
                .flatten()
                .unwrap_or_else(|| "사용자".to_string()),
            row.try_get::<Option<String>, _>("author_department")
                .ok()
                .flatten(),
        )
    };

    let raw_content: String = row.get("content");
    let content = if is_deleted {
        "삭제된 댓글입니다.".to_string()
    } else if is_blinded && !can_manage {
        "관리자에 의해 숨김 처리된 댓글입니다.".to_string()
    } else {
        raw_content
    };

    BoardCommentDto {
        id: row.get("id"),
        tenant_id: row.get("tenant_id"),
        post_id: row.get("post_id"),
        parent_id: row.try_get("parent_id").ok().flatten(),
        author_id,
        author_name,
        author_department,
        is_mine,
        is_anonymous,
        content,
        is_blinded,
        is_deleted,
        created_at: ts_to_iso(row, "created_at"),
        updated_at: ts_to_iso(row, "updated_at"),
    }
}

async fn sync_post_comment_count(state: &AppState, post_id: &str) {
    let _ = sqlx::query(
        "UPDATE `board_posts`
         SET `comment_count` = (
             SELECT COUNT(*) FROM `board_comments`
             WHERE `post_id` = ? AND `deleted_at` IS NULL
         )
         WHERE `id` = ?",
    )
    .bind(post_id)
    .bind(post_id)
    .execute(&state.db)
    .await;
}

#[utoipa::path(
    get,
    path = "/api/boards/{board_id}/posts/{post_id}/comments",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "게시글 댓글/대댓글 목록 조회", body = Vec<BoardCommentDto>))
)]
pub async fn list_board_comments(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<Json<Vec<BoardCommentDto>>, AppError> {
    let perm = require_board_permission(&state, &board_id, &user, "read").await?;
    let can_manage = perm == "manage";

    let post_exists: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `board_posts`
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ? AND `deleted_at` IS NULL LIMIT 1",
    )
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    if post_exists.is_none() {
        return Err(AppError::NotFound("게시글을 찾을 수 없습니다.".to_string()));
    }

    let rows = sqlx::query(
        "SELECT c.*, u.`name` AS `author_name`, d.`name` AS `author_department`
         FROM `board_comments` c
         LEFT JOIN `user` u ON u.`id` = c.`author_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         WHERE c.`post_id` = ? AND c.`tenant_id` = ?
         ORDER BY c.`created_at` ASC",
    )
    .bind(&post_id)
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    Ok(Json(
        rows.iter()
            .map(|r| map_comment_row(r, &user.id, can_manage))
            .collect(),
    ))
}

#[utoipa::path(
    post,
    path = "/api/boards/{board_id}/posts/{post_id}/comments",
    tag = "Board",
    security(("bearerAuth" = [])),
    request_body = CreateBoardCommentDto,
    responses((status = 201, description = "댓글/대댓글 등록 완료", body = BoardCommentDto))
)]
pub async fn create_board_comment(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
    Json(body): Json<CreateBoardCommentDto>,
) -> Result<(StatusCode, Json<BoardCommentDto>), AppError> {
    let perm = require_board_permission(&state, &board_id, &user, "read").await?;
    let can_manage = perm == "manage";

    let board_row = sqlx::query(
        "SELECT `allow_comments`, `allow_anonymous` FROM `boards` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시판을 찾을 수 없습니다.".to_string()))?;

    if !board_row.try_get::<bool, _>("allow_comments").unwrap_or(true) {
        return Err(AppError::BadRequest(
            "이 게시판에서는 댓글 작성이 허용되지 않습니다.".to_string(),
        ));
    }

    let is_anonymous = body.is_anonymous.unwrap_or(false);
    if is_anonymous && !board_row.try_get::<bool, _>("allow_anonymous").unwrap_or(false) {
        return Err(AppError::BadRequest(
            "이 게시판에서는 익명 댓글이 허용되지 않습니다.".to_string(),
        ));
    }

    let content = body.content.trim().to_string();
    if content.is_empty() {
        return Err(AppError::BadRequest("댓글 내용을 입력해 주세요.".to_string()));
    }

    let post_exists: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `board_posts`
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ? AND `is_draft` = FALSE AND `deleted_at` IS NULL
         LIMIT 1",
    )
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    if post_exists.is_none() {
        return Err(AppError::NotFound("게시글을 찾을 수 없습니다.".to_string()));
    }

    let parent_id = body
        .parent_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    if let Some(ref pid) = parent_id {
        let parent_row = sqlx::query(
            "SELECT `parent_id` FROM `board_comments`
             WHERE `id` = ? AND `post_id` = ? AND `tenant_id` = ? LIMIT 1",
        )
        .bind(pid)
        .bind(&post_id)
        .bind(&user.tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("상위 댓글을 찾을 수 없습니다.".to_string()))?;

        let grand_parent: Option<String> = parent_row.try_get("parent_id").ok().flatten();
        if grand_parent.is_some() {
            return Err(AppError::BadRequest(
                "대댓글은 최대 2단계까지만 작성할 수 있습니다.".to_string(),
            ));
        }
    }

    let comment_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `board_comments` (`id`, `tenant_id`, `post_id`, `parent_id`, `author_id`, `is_anonymous`, `content`)
         VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&comment_id)
    .bind(&user.tenant_id)
    .bind(&post_id)
    .bind(&parent_id)
    .bind(&user.id)
    .bind(is_anonymous)
    .bind(&content)
    .execute(&state.db)
    .await?;

    sync_post_comment_count(&state, &post_id).await;

    // 비동기 웹 푸시 알림 (게시글 작성자, 대댓글 시 부모 댓글 작성자, @멘션 대상자)
    {
        let state_bg = state.clone();
        let tenant_bg = user.tenant_id.clone();
        let actor_id_bg = user.id.clone();
        let actor_name_bg = if is_anonymous {
            "익명".to_string()
        } else {
            user.name.clone()
        };
        let board_id_bg = board_id.clone();
        let post_id_bg = post_id.clone();
        let parent_id_bg = parent_id.clone();
        let content_bg = content.clone();
        tokio::spawn(async move {
            notify_on_comment_created(
                &state_bg,
                &tenant_bg,
                &actor_id_bg,
                &actor_name_bg,
                &board_id_bg,
                &post_id_bg,
                parent_id_bg.as_deref(),
                &content_bg,
            )
            .await;
        });
    }

    let created_row = sqlx::query(
        "SELECT c.*, u.`name` AS `author_name`, d.`name` AS `author_department`
         FROM `board_comments` c
         LEFT JOIN `user` u ON u.`id` = c.`author_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         WHERE c.`id` = ? LIMIT 1",
    )
    .bind(&comment_id)
    .fetch_one(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(map_comment_row(&created_row, &user.id, can_manage)),
    ))
}

#[utoipa::path(
    put,
    path = "/api/boards/{board_id}/comments/{comment_id}",
    tag = "Board",
    security(("bearerAuth" = [])),
    request_body = UpdateBoardCommentDto,
    responses((status = 200, description = "댓글 수정 완료", body = BoardCommentDto))
)]
pub async fn update_board_comment(
    user: AuthUser,
    Path((board_id, comment_id)): Path<(String, String)>,
    State(state): State<AppState>,
    Json(body): Json<UpdateBoardCommentDto>,
) -> Result<Json<BoardCommentDto>, AppError> {
    let perm = require_board_permission(&state, &board_id, &user, "read").await?;
    let can_manage = perm == "manage";

    let content = body.content.trim().to_string();
    if content.is_empty() {
        return Err(AppError::BadRequest("댓글 내용을 입력해 주세요.".to_string()));
    }

    let existing = sqlx::query(
        "SELECT c.`author_id`, c.`deleted_at`
         FROM `board_comments` c
         INNER JOIN `board_posts` p ON p.`id` = c.`post_id`
         WHERE c.`id` = ? AND p.`board_id` = ? AND c.`tenant_id` = ? LIMIT 1",
    )
    .bind(&comment_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("댓글을 찾을 수 없습니다.".to_string()))?;

    if opt_ts_to_iso(&existing, "deleted_at").is_some() {
        return Err(AppError::BadRequest("삭제된 댓글은 수정할 수 없습니다.".to_string()));
    }

    let author_id: String = existing.get("author_id");
    if author_id != user.id {
        return Err(AppError::Forbidden(
            "본인이 작성한 댓글만 수정할 수 있습니다.".to_string(),
        ));
    }

    sqlx::query(
        "UPDATE `board_comments` SET `content` = ?, `updated_at` = CURRENT_TIMESTAMP
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&content)
    .bind(&comment_id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await?;

    let updated_row = sqlx::query(
        "SELECT c.*, u.`name` AS `author_name`, d.`name` AS `author_department`
         FROM `board_comments` c
         LEFT JOIN `user` u ON u.`id` = c.`author_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         WHERE c.`id` = ? LIMIT 1",
    )
    .bind(&comment_id)
    .fetch_one(&state.db)
    .await?;

    Ok(Json(map_comment_row(&updated_row, &user.id, can_manage)))
}

#[utoipa::path(
    delete,
    path = "/api/boards/{board_id}/comments/{comment_id}",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 204, description = "댓글 삭제 완료 (대댓글 존재 시 소프트 표시)"))
)]
pub async fn delete_board_comment(
    user: AuthUser,
    Path((board_id, comment_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let _perm = require_board_permission(&state, &board_id, &user, "read").await?;

    let existing = sqlx::query(
        "SELECT c.`author_id`, c.`post_id`
         FROM `board_comments` c
         INNER JOIN `board_posts` p ON p.`id` = c.`post_id`
         WHERE c.`id` = ? AND p.`board_id` = ? AND c.`tenant_id` = ? LIMIT 1",
    )
    .bind(&comment_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("댓글을 찾을 수 없습니다.".to_string()))?;

    let author_id: String = existing.get("author_id");
    let post_id: String = existing.get("post_id");
    if author_id != user.id {
        return Err(AppError::Forbidden(
            "본인이 작성한 댓글만 삭제할 수 있습니다.".to_string(),
        ));
    }

    let child_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `board_comments` WHERE `parent_id` = ? AND `deleted_at` IS NULL",
    )
    .bind(&comment_id)
    .fetch_one(&state.db)
    .await?;

    if child_count > 0 {
        sqlx::query(
            "UPDATE `board_comments` SET `deleted_at` = CURRENT_TIMESTAMP WHERE `id` = ? AND `tenant_id` = ?",
        )
        .bind(&comment_id)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await?;
    } else {
        sqlx::query("DELETE FROM `board_comments` WHERE `id` = ? AND `tenant_id` = ?")
            .bind(&comment_id)
            .bind(&user.tenant_id)
            .execute(&state.db)
            .await?;
    }

    sync_post_comment_count(&state, &post_id).await;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    post,
    path = "/api/boards/{board_id}/posts/{post_id}/reactions",
    tag = "Board",
    security(("bearerAuth" = [])),
    request_body = ToggleReactionDto,
    responses((status = 200, description = "게시글 반응(좋아요/이모지) 토글", body = Vec<BoardReactionSummaryDto>))
)]
pub async fn toggle_board_reaction(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
    Json(body): Json<ToggleReactionDto>,
) -> Result<Json<Vec<BoardReactionSummaryDto>>, AppError> {
    let _ = require_board_permission(&state, &board_id, &user, "read").await?;

    let allow_reactions: bool = sqlx::query_scalar(
        "SELECT `allow_reactions` FROM `boards` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .unwrap_or(true);
    if !allow_reactions {
        return Err(AppError::BadRequest(
            "이 게시판에서는 반응 기능이 비활성화되어 있습니다.".to_string(),
        ));
    }

    let emoji = body
        .emoji
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("like")
        .chars()
        .take(32)
        .collect::<String>();

    let existing_id: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `board_reactions`
         WHERE `post_id` = ? AND `user_id` = ? AND `emoji` = ? LIMIT 1",
    )
    .bind(&post_id)
    .bind(&user.id)
    .bind(&emoji)
    .fetch_optional(&state.db)
    .await?;

    if let Some(rid) = existing_id {
        sqlx::query("DELETE FROM `board_reactions` WHERE `id` = ?")
            .bind(&rid)
            .execute(&state.db)
            .await?;
    } else {
        let rid = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT IGNORE INTO `board_reactions` (`id`, `tenant_id`, `post_id`, `user_id`, `emoji`)
             VALUES (?, ?, ?, ?, ?)",
        )
        .bind(&rid)
        .bind(&user.tenant_id)
        .bind(&post_id)
        .bind(&user.id)
        .bind(&emoji)
        .execute(&state.db)
        .await?;
    }

    let _ = sqlx::query(
        "UPDATE `board_posts`
         SET `reaction_count` = (SELECT COUNT(*) FROM `board_reactions` WHERE `post_id` = ?)
         WHERE `id` = ?",
    )
    .bind(&post_id)
    .bind(&post_id)
    .execute(&state.db)
    .await;

    let reactions = fetch_post_reactions(&state, &user.tenant_id, &post_id, &user.id).await?;
    Ok(Json(reactions))
}

#[utoipa::path(
    post,
    path = "/api/boards/{board_id}/posts/{post_id}/bookmark",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "게시글 북마크 토글", body = ToggleBookmarkResponse))
)]
pub async fn toggle_board_bookmark(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<Json<ToggleBookmarkResponse>, AppError> {
    let _ = require_board_permission(&state, &board_id, &user, "read").await?;

    let existing_id: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `board_bookmarks` WHERE `post_id` = ? AND `user_id` = ? LIMIT 1",
    )
    .bind(&post_id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?;

    let bookmarked = if let Some(bid) = existing_id {
        sqlx::query("DELETE FROM `board_bookmarks` WHERE `id` = ?")
            .bind(&bid)
            .execute(&state.db)
            .await?;
        false
    } else {
        let bid = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT IGNORE INTO `board_bookmarks` (`id`, `tenant_id`, `post_id`, `user_id`)
             VALUES (?, ?, ?, ?)",
        )
        .bind(&bid)
        .bind(&user.tenant_id)
        .bind(&post_id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
        true
    };

    Ok(Json(ToggleBookmarkResponse {
        post_id,
        bookmarked,
    }))
}

#[utoipa::path(
    get,
    path = "/api/boards/bookmarks",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "내가 북마크한 게시글 목록", body = Vec<BoardPostDto>))
)]
pub async fn list_board_bookmarks(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<BoardPostDto>>, AppError> {
    let accessible = get_accessible_board_ids(&state, &user).await?;
    if accessible.is_empty() {
        return Ok(Json(vec![]));
    }
    let placeholders = vec!["?"; accessible.len()].join(", ");
    let is_admin = is_tenant_admin_role(&user.role);

    let sql = format!(
        "SELECT p.*, b.`name` AS `board_name`, u.`name` AS `author_name`, d.`name` AS `author_department`,
                (SELECT COUNT(*) FROM `board_attachments` a WHERE a.`post_id` = p.`id` AND a.`is_inline` = FALSE) AS `attachment_count`,
                CASE WHEN r.`id` IS NOT NULL THEN 1 ELSE 0 END AS `is_read_by_me`,
                CASE WHEN r.`acknowledged_at` IS NOT NULL THEN 1 ELSE 0 END AS `is_acknowledged_by_me`,
                1 AS `is_bookmarked_by_me`
         FROM `board_bookmarks` bm
         INNER JOIN `board_posts` p ON p.`id` = bm.`post_id`
         INNER JOIN `boards` b ON b.`id` = p.`board_id`
         LEFT JOIN `user` u ON u.`id` = p.`author_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         LEFT JOIN `board_post_reads` r ON r.`post_id` = p.`id` AND r.`user_id` = ?
         WHERE bm.`tenant_id` = ? AND bm.`user_id` = ?
           AND p.`board_id` IN ({placeholders})
           AND p.`is_draft` = FALSE AND p.`deleted_at` IS NULL
         ORDER BY bm.`created_at` DESC
         LIMIT 100"
    );
    let mut query = sqlx::query(&sql)
        .bind(&user.id)
        .bind(&user.tenant_id)
        .bind(&user.id);
    for bid in &accessible {
        query = query.bind(bid);
    }
    let rows = query.fetch_all(&state.db).await?;
    Ok(Json(
        rows.iter()
            .map(|r| map_post_row(r, &user.id, is_admin))
            .collect(),
    ))
}

#[utoipa::path(
    post,
    path = "/api/boards/{board_id}/posts/{post_id}/acknowledge",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "필독 공지 읽음 확인 완료 (1인 1회 멱등)", body = AcknowledgePostResponse))
)]
pub async fn acknowledge_board_post(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<Json<AcknowledgePostResponse>, AppError> {
    let _ = require_board_permission(&state, &board_id, &user, "read").await?;

    let post_exists: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `board_posts`
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ? AND `is_draft` = FALSE AND `deleted_at` IS NULL
         LIMIT 1",
    )
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    if post_exists.is_none() {
        return Err(AppError::NotFound("게시글을 찾을 수 없습니다.".to_string()));
    }

    let read_id = uuid::Uuid::new_v4().to_string();
    let insert_res = sqlx::query(
        "INSERT IGNORE INTO `board_post_reads` (`id`, `tenant_id`, `post_id`, `user_id`, `acknowledged_at`)
         VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)",
    )
    .bind(&read_id)
    .bind(&user.tenant_id)
    .bind(&post_id)
    .bind(&user.id)
    .execute(&state.db)
    .await?;

    if insert_res.rows_affected() == 1 {
        let _ = sqlx::query(
            "UPDATE `board_posts` SET `view_count` = `view_count` + 1 WHERE `id` = ?",
        )
        .bind(&post_id)
        .execute(&state.db)
        .await;
    } else {
        sqlx::query(
            "UPDATE `board_post_reads`
             SET `acknowledged_at` = COALESCE(`acknowledged_at`, CURRENT_TIMESTAMP),
                 `last_read_at` = CURRENT_TIMESTAMP
             WHERE `post_id` = ? AND `user_id` = ?",
        )
        .bind(&post_id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
    }

    let ack_ts: Option<DateTime<Utc>> = sqlx::query_scalar(
        "SELECT `acknowledged_at` FROM `board_post_reads` WHERE `post_id` = ? AND `user_id` = ? LIMIT 1",
    )
    .bind(&post_id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?
    .flatten();

    Ok(Json(AcknowledgePostResponse {
        post_id,
        acknowledged_at: ack_ts
            .map(|d| d.to_rfc3339())
            .unwrap_or_else(|| Utc::now().to_rfc3339()),
    }))
}

#[utoipa::path(
    get,
    path = "/api/boards/{board_id}/posts/{post_id}/reads",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "게시글 열람·필독 확인자 현황 조회", body = BoardReadStatusResponse))
)]
pub async fn get_board_post_reads(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<Json<BoardReadStatusResponse>, AppError> {
    let perm = require_board_permission(&state, &board_id, &user, "read").await?;
    let can_manage = perm == "manage";

    let author_id: String = sqlx::query_scalar(
        "SELECT `author_id` FROM `board_posts`
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ? AND `deleted_at` IS NULL LIMIT 1",
    )
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시글을 찾을 수 없습니다.".to_string()))?;

    if author_id != user.id && !can_manage {
        return Err(AppError::Forbidden(
            "열람·필독 확인 현황은 작성자 또는 게시판 관리자만 조회할 수 있습니다.".to_string(),
        ));
    }

    let rows = sqlx::query(
        "SELECT r.`user_id`, u.`name` AS `user_name`, d.`name` AS `department_name`,
                r.`read_at`, r.`acknowledged_at`
         FROM `board_post_reads` r
         INNER JOIN `user` u ON u.`id` = r.`user_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         WHERE r.`post_id` = ? AND r.`tenant_id` = ?
         ORDER BY COALESCE(r.`acknowledged_at`, r.`read_at`) DESC",
    )
    .bind(&post_id)
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let mut acknowledged_count = 0i64;
    let readers: Vec<BoardReadReceiptUserDto> = rows
        .into_iter()
        .map(|r| {
            let ack = opt_ts_to_iso(&r, "acknowledged_at");
            if ack.is_some() {
                acknowledged_count += 1;
            }
            BoardReadReceiptUserDto {
                user_id: r.get("user_id"),
                user_name: r.get("user_name"),
                department_name: r.try_get("department_name").ok().flatten(),
                read_at: ts_to_iso(&r, "read_at"),
                acknowledged_at: ack,
            }
        })
        .collect();

    Ok(Json(BoardReadStatusResponse {
        post_id,
        total_read_count: readers.len() as i64,
        acknowledged_count,
        readers,
    }))
}

// ==========================================
// Reports & Moderation APIs (BRD-12)
// ==========================================

#[utoipa::path(
    post,
    path = "/api/boards/{board_id}/posts/{post_id}/report",
    tag = "Board",
    security(("bearerAuth" = [])),
    request_body = CreateBoardReportDto,
    responses((status = 201, description = "게시글/댓글 신고 접수 완료", body = BoardReportDto))
)]
pub async fn create_board_report(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
    Json(body): Json<CreateBoardReportDto>,
) -> Result<(StatusCode, Json<BoardReportDto>), AppError> {
    let _ = require_board_permission(&state, &board_id, &user, "read").await?;

    let reason = body.reason.trim().to_string();
    if reason.is_empty() || reason.chars().count() > 100 {
        return Err(AppError::BadRequest(
            "신고 사유는 1~100자 이내여야 합니다.".to_string(),
        ));
    }

    let post_exists: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `board_posts`
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ? AND `deleted_at` IS NULL LIMIT 1",
    )
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;
    if post_exists.is_none() {
        return Err(AppError::NotFound("게시글을 찾을 수 없습니다.".to_string()));
    }

    let comment_id = body
        .comment_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    // 동일 대상 중복 대기 신고 방지
    let dup: Option<String> = if let Some(ref cid) = comment_id {
        sqlx::query_scalar(
            "SELECT `id` FROM `board_reports`
             WHERE `reporter_id` = ? AND `post_id` = ? AND `comment_id` = ? AND `status` = 'pending' LIMIT 1",
        )
        .bind(&user.id)
        .bind(&post_id)
        .bind(cid)
        .fetch_optional(&state.db)
        .await?
    } else {
        sqlx::query_scalar(
            "SELECT `id` FROM `board_reports`
             WHERE `reporter_id` = ? AND `post_id` = ? AND `comment_id` IS NULL AND `status` = 'pending' LIMIT 1",
        )
        .bind(&user.id)
        .bind(&post_id)
        .fetch_optional(&state.db)
        .await?
    };

    if dup.is_some() {
        return Err(AppError::Conflict("이미 신고 접수되어 검토 중인 항목입니다.".to_string()));
    }

    let id = uuid::Uuid::new_v4().to_string();
    let detail = body
        .detail
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    sqlx::query(
        "INSERT INTO `board_reports` (`id`, `tenant_id`, `board_id`, `post_id`, `comment_id`, `reporter_id`, `reason`, `detail`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&board_id)
    .bind(&post_id)
    .bind(&comment_id)
    .bind(&user.id)
    .bind(&reason)
    .bind(&detail)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(BoardReportDto {
            id,
            tenant_id: user.tenant_id,
            board_id,
            board_name: None,
            post_id,
            post_title: None,
            comment_id,
            reporter_id: user.id,
            reporter_name: Some(user.name),
            reason,
            detail,
            status: "pending".to_string(),
            resolved_by: None,
            resolved_note: None,
            resolved_at: None,
            created_at: Utc::now().to_rfc3339(),
        }),
    ))
}

#[utoipa::path(
    get,
    path = "/api/admin/boards/reports",
    tag = "AdminBoard",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "관리자 게시판 신고 목록 조회", body = Vec<BoardReportDto>))
)]
pub async fn admin_list_board_reports(
    AdminUser(user): AdminUser,
    Query(q): Query<AdminReportQuery>,
    State(state): State<AppState>,
) -> Result<Json<Vec<BoardReportDto>>, AppError> {
    let status_filter = q.status.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let board_filter = q.board_id.as_deref().map(str::trim).filter(|s| !s.is_empty());

    let mut sql = String::from(
        "SELECT r.`id`, r.`tenant_id`, r.`board_id`, b.`name` AS `board_name`,
                r.`post_id`, p.`title` AS `post_title`, r.`comment_id`,
                r.`reporter_id`, u.`name` AS `reporter_name`,
                r.`reason`, r.`detail`, CAST(r.`status` AS CHAR) AS `status`,
                r.`resolved_by`, r.`resolved_note`, r.`resolved_at`, r.`created_at`
         FROM `board_reports` r
         LEFT JOIN `boards` b ON b.`id` = r.`board_id`
         LEFT JOIN `board_posts` p ON p.`id` = r.`post_id`
         LEFT JOIN `user` u ON u.`id` = r.`reporter_id`
         WHERE r.`tenant_id` = ?",
    );
    if status_filter.is_some() {
        sql.push_str(" AND r.`status` = ?");
    }
    if board_filter.is_some() {
        sql.push_str(" AND r.`board_id` = ?");
    }
    sql.push_str(" ORDER BY r.`created_at` DESC LIMIT 200");

    let mut query = sqlx::query(&sql).bind(&user.tenant_id);
    if let Some(st) = status_filter {
        query = query.bind(st);
    }
    if let Some(bid) = board_filter {
        query = query.bind(bid);
    }
    let rows = query.fetch_all(&state.db).await?;

    Ok(Json(
        rows.into_iter()
            .map(|r| BoardReportDto {
                id: r.get("id"),
                tenant_id: r.get("tenant_id"),
                board_id: r.get("board_id"),
                board_name: r.try_get("board_name").ok().flatten(),
                post_id: r.get("post_id"),
                post_title: r.try_get("post_title").ok().flatten(),
                comment_id: r.try_get("comment_id").ok().flatten(),
                reporter_id: r.get("reporter_id"),
                reporter_name: r.try_get("reporter_name").ok().flatten(),
                reason: r.get("reason"),
                detail: r.try_get("detail").ok().flatten(),
                status: r.get("status"),
                resolved_by: r.try_get("resolved_by").ok().flatten(),
                resolved_note: r.try_get("resolved_note").ok().flatten(),
                resolved_at: opt_ts_to_iso(&r, "resolved_at"),
                created_at: ts_to_iso(&r, "created_at"),
            })
            .collect(),
    ))
}

#[utoipa::path(
    post,
    path = "/api/admin/boards/reports/{report_id}/resolve",
    tag = "AdminBoard",
    security(("bearerAuth" = [])),
    request_body = ResolveBoardReportDto,
    responses((status = 200, description = "신고 처리(블라인드/복구/기각) 완료", body = BoardReportDto))
)]
pub async fn admin_resolve_board_report(
    AdminUser(user): AdminUser,
    Path(report_id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<ResolveBoardReportDto>,
) -> Result<Json<BoardReportDto>, AppError> {
    let next_status = match body.action.as_str() {
        "blind" => "blinded",
        "restore" => "restored",
        "dismiss" => "dismissed",
        other => {
            return Err(AppError::BadRequest(format!(
                "지원하지 않는 처리 액션입니다: {other}"
            )))
        }
    };

    let existing = sqlx::query(
        "SELECT `board_id`, `post_id`, `comment_id`, `reason`
         FROM `board_reports` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&report_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("신고 내역을 찾을 수 없습니다.".to_string()))?;

    let post_id: String = existing.get("post_id");
    let comment_id: Option<String> = existing.try_get("comment_id").ok().flatten();
    let reason: String = existing.get("reason");
    let note = body
        .note
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    if next_status == "blinded" || next_status == "restored" {
        let blinded = next_status == "blinded";
        let blind_reason = if blinded {
            Some(note.clone().unwrap_or(reason))
        } else {
            None
        };
        if let Some(ref cid) = comment_id {
            sqlx::query(
                "UPDATE `board_comments` SET `is_blinded` = ?, `blind_reason` = ? WHERE `id` = ? AND `tenant_id` = ?",
            )
            .bind(blinded)
            .bind(&blind_reason)
            .bind(cid)
            .bind(&user.tenant_id)
            .execute(&state.db)
            .await?;
        } else {
            sqlx::query(
                "UPDATE `board_posts` SET `is_blinded` = ?, `blind_reason` = ? WHERE `id` = ? AND `tenant_id` = ?",
            )
            .bind(blinded)
            .bind(&blind_reason)
            .bind(&post_id)
            .bind(&user.tenant_id)
            .execute(&state.db)
            .await?;
        }
    }

    sqlx::query(
        "UPDATE `board_reports`
         SET `status` = ?, `resolved_by` = ?, `resolved_note` = ?, `resolved_at` = CURRENT_TIMESTAMP
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(next_status)
    .bind(&user.id)
    .bind(&note)
    .bind(&report_id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await?;

    let row = sqlx::query(
        "SELECT r.`id`, r.`tenant_id`, r.`board_id`, b.`name` AS `board_name`,
                r.`post_id`, p.`title` AS `post_title`, r.`comment_id`,
                r.`reporter_id`, u.`name` AS `reporter_name`,
                r.`reason`, r.`detail`, CAST(r.`status` AS CHAR) AS `status`,
                r.`resolved_by`, r.`resolved_note`, r.`resolved_at`, r.`created_at`
         FROM `board_reports` r
         LEFT JOIN `boards` b ON b.`id` = r.`board_id`
         LEFT JOIN `board_posts` p ON p.`id` = r.`post_id`
         LEFT JOIN `user` u ON u.`id` = r.`reporter_id`
         WHERE r.`id` = ? LIMIT 1",
    )
    .bind(&report_id)
    .fetch_one(&state.db)
    .await?;

    Ok(Json(BoardReportDto {
        id: row.get("id"),
        tenant_id: row.get("tenant_id"),
        board_id: row.get("board_id"),
        board_name: row.try_get("board_name").ok().flatten(),
        post_id: row.get("post_id"),
        post_title: row.try_get("post_title").ok().flatten(),
        comment_id: row.try_get("comment_id").ok().flatten(),
        reporter_id: row.get("reporter_id"),
        reporter_name: row.try_get("reporter_name").ok().flatten(),
        reason: row.get("reason"),
        detail: row.try_get("detail").ok().flatten(),
        status: row.get("status"),
        resolved_by: row.try_get("resolved_by").ok().flatten(),
        resolved_note: row.try_get("resolved_note").ok().flatten(),
        resolved_at: opt_ts_to_iso(&row, "resolved_at"),
        created_at: ts_to_iso(&row, "created_at"),
    }))
}

// ==========================================
// Notifications (WebPush) & AI Summary (BRD-13)
// ==========================================

pub fn extract_mention_tokens(text: &str) -> Vec<String> {
    let mut tokens = Vec::new();
    let mut seen = HashSet::new();
    for word in text.split_whitespace() {
        if let Some(rest) = word.strip_prefix('@') {
            let cleaned = rest
                .trim_matches(|c: char| matches!(c, ',' | '.' | '!' | '?' | ':' | ';' | ')' | ']' | '"'))
                .to_string();
            if !cleaned.is_empty() && seen.insert(cleaned.clone()) {
                tokens.push(cleaned);
            }
        }
    }
    tokens
}

async fn resolve_mentioned_user_ids(
    state: &AppState,
    tenant_id: &str,
    board_id: &str,
    actor_id: &str,
    text: &str,
) -> Vec<String> {
    let tokens = extract_mention_tokens(text);
    if tokens.is_empty() {
        return vec![];
    }

    let mut target_ids = Vec::new();
    let mut seen = HashSet::new();
    for token in tokens.into_iter().take(20) {
        let row = sqlx::query(
            "SELECT `id`, `tenant_id`, `email`, `name`, CAST(`role` AS CHAR) AS `role`, `is_active`
             FROM `user`
             WHERE `tenant_id` = ? AND `is_active` = TRUE AND (`name` = ? OR `email` = ?)
             LIMIT 1",
        )
        .bind(tenant_id)
        .bind(&token)
        .bind(&token)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten();

        if let Some(r) = row {
            let uid: String = r.get("id");
            if uid == actor_id || !seen.insert(uid.clone()) {
                continue;
            }
            let candidate = AuthUser {
                id: uid.clone(),
                tenant_id: r.get("tenant_id"),
                email: r.get("email"),
                name: r.get("name"),
                role: r.get("role"),
                is_active: r.try_get("is_active").unwrap_or(true),
                is_mcp: false,
                scopes: Vec::new(),
                client_id: None,
            };
            if matches!(resolve_board_permission(state, board_id, &candidate).await, Ok(Some(_))) {
                target_ids.push(uid);
            }
        }
    }
    target_ids
}

async fn dispatch_board_notification(
    state: &AppState,
    user_id: &str,
    title: &str,
    body: &str,
    url: &str,
    tag: &str,
) {
    let row = sqlx::query(
        "SELECT `email`, `name`, `calendar_notify_channel`, `push_enabled`
         FROM `user`
         WHERE `id` = ? AND `is_active` = TRUE
         LIMIT 1",
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some(row) = row else {
        return;
    };

    let email: String = row.try_get("email").unwrap_or_default();
    let name: String = row.try_get("name").unwrap_or_default();
    let channel: String = row
        .try_get::<Option<String>, _>("calendar_notify_channel")
        .ok()
        .flatten()
        .unwrap_or_else(|| "BOTH".to_string());
    let push_enabled: bool = row.try_get("push_enabled").unwrap_or(true);

    if matches!(channel.as_str(), "PUSH" | "BOTH") && push_enabled {
        let payload = serde_json::json!({
            "title": title,
            "body": body,
            "url": url,
            "tag": tag,
        });
        let _ = crate::services::webpush::send_web_push_to_user(
            &state.db,
            &state.crypto,
            user_id,
            &payload,
        )
        .await;
    }

    if matches!(channel.as_str(), "EMAIL" | "BOTH") && !email.trim().is_empty() {
        let esc_title = crate::services::facility_notifier::escape_html(title);
        let esc_body = crate::services::facility_notifier::escape_html(body);
        let text_body = format!("{title}\n\n{body}\n\n사내 게시판에서 내용을 확인해 주세요.");
        let html_body = format!(
            r#"<div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
  <h2 style="color: #0284c7; margin-top: 0;">{esc_title}</h2>
  <div style="background: #f8fafc; padding: 16px; border-radius: 8px; margin: 16px 0;">
    <p style="margin: 0;">{esc_body}</p>
  </div>
  <p style="color: #64748b; font-size: 13px;">사내 게시판 화면에서 상세 내용을 확인해 주세요.</p>
</div>"#
        );
        if let Err(e) = crate::services::facility_notifier::send_internal_notification_mail(
            state,
            user_id,
            &email,
            &name,
            "LEMail 사내게시판",
            "board",
            title,
            &text_body,
            &html_body,
        )
        .await
        {
            tracing::warn!("게시판 알림 메일 발송 실패 (user_id={user_id}): {e}");
        }
    }
}

async fn notify_on_post_published(
    state: &AppState,
    tenant_id: &str,
    actor_id: &str,
    board_id: &str,
    post_id: &str,
    title: &str,
    content_text: &str,
    is_must_read: bool,
) {
    let url = format!("/board/{board_id}/{post_id}");
    let mut notified = HashSet::new();

    if is_must_read {
        let user_rows = sqlx::query(
            "SELECT `id`, `tenant_id`, `email`, `name`, CAST(`role` AS CHAR) AS `role`, `is_active`
             FROM `user`
             WHERE `tenant_id` = ? AND `is_active` = TRUE AND `id` != ?
             LIMIT 200",
        )
        .bind(tenant_id)
        .bind(actor_id)
        .fetch_all(&state.db)
        .await
        .unwrap_or_default();

        let tag = format!("board-must-read-{post_id}");
        for r in user_rows {
            let uid: String = r.get("id");
            let candidate = AuthUser {
                id: uid.clone(),
                tenant_id: r.get("tenant_id"),
                email: r.get("email"),
                name: r.get("name"),
                role: r.get("role"),
                is_active: r.try_get("is_active").unwrap_or(true),
                is_mcp: false,
                scopes: Vec::new(),
                client_id: None,
            };
            if matches!(resolve_board_permission(state, board_id, &candidate).await, Ok(Some(_))) {
                notified.insert(uid.clone());
                dispatch_board_notification(
                    state,
                    &uid,
                    "[필독 공지] 새 필독 게시글이 등록되었습니다",
                    title,
                    &url,
                    &tag,
                )
                .await;
            }
        }
    }

    let mentioned = resolve_mentioned_user_ids(state, tenant_id, board_id, actor_id, content_text).await;
    if !mentioned.is_empty() {
        let tag = format!("board-mention-{post_id}");
        for uid in mentioned {
            if notified.insert(uid.clone()) {
                dispatch_board_notification(
                    state,
                    &uid,
                    "사내 게시판에서 회원님을 멘션했습니다",
                    title,
                    &url,
                    &tag,
                )
                .await;
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
async fn notify_on_comment_created(
    state: &AppState,
    tenant_id: &str,
    actor_id: &str,
    actor_name: &str,
    board_id: &str,
    post_id: &str,
    parent_id: Option<&str>,
    content: &str,
) {
    let url = format!("/board/{board_id}/{post_id}");
    let preview: String = content.chars().take(80).collect();
    let mut notified = HashSet::new();

    // 1. 대댓글이면 부모 댓글 작성자에게 알림
    if let Some(pid) = parent_id {
        if let Ok(Some(parent_author)) = sqlx::query_scalar::<_, String>(
            "SELECT `author_id` FROM `board_comments` WHERE `id` = ? LIMIT 1",
        )
        .bind(pid)
        .fetch_optional(&state.db)
        .await
        {
            if parent_author != actor_id && notified.insert(parent_author.clone()) {
                dispatch_board_notification(
                    state,
                    &parent_author,
                    &format!("{actor_name}님이 답글을 남겼습니다"),
                    &preview,
                    &url,
                    &format!("board-reply-{post_id}"),
                )
                .await;
            }
        }
    }

    // 2. 게시글 작성자에게 새 댓글 알림
    if let Ok(Some(post_author)) = sqlx::query_scalar::<_, String>(
        "SELECT `author_id` FROM `board_posts` WHERE `id` = ? LIMIT 1",
    )
    .bind(post_id)
    .fetch_optional(&state.db)
    .await
    {
        if post_author != actor_id && notified.insert(post_author.clone()) {
            dispatch_board_notification(
                state,
                &post_author,
                &format!("{actor_name}님이 새 댓글을 남겼습니다"),
                &preview,
                &url,
                &format!("board-comment-{post_id}"),
            )
            .await;
        }
    }

    // 3. 댓글 내 @멘션 대상자에게 알림
    let mentioned = resolve_mentioned_user_ids(state, tenant_id, board_id, actor_id, content).await;
    for uid in mentioned {
        if notified.insert(uid.clone()) {
            dispatch_board_notification(
                state,
                &uid,
                &format!("{actor_name}님이 댓글에서 회원님을 멘션했습니다"),
                &preview,
                &url,
                &format!("board-comment-mention-{post_id}"),
            )
            .await;
        }
    }
}

#[utoipa::path(
    post,
    path = "/api/boards/{board_id}/posts/{post_id}/ai-summary",
    tag = "Board",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "AI 게시글 3줄 요약", body = BoardPostAiSummaryResponse))
)]
pub async fn summarize_board_post_ai(
    user: AuthUser,
    Path((board_id, post_id)): Path<(String, String)>,
    State(state): State<AppState>,
) -> Result<Json<BoardPostAiSummaryResponse>, AppError> {
    let _ = require_board_permission(&state, &board_id, &user, "read").await?;

    let (personal_external, _img, allowed_providers, max_context_chars) =
        crate::routes::ai::fetch_ai_policy_for_tenant(&state.db, &user.tenant_id).await;
    if !personal_external {
        return Err(AppError::Forbidden(
            "관리자 정책에 의해 AI 요약 기능이 비활성화되어 있습니다.".to_string(),
        ));
    }

    let settings_row = sqlx::query(
        "SELECT `provider`, `model`, `api_key_encrypted`, `custom_base_url`
         FROM `user_ai_settings`
         WHERE `user_id` = ? AND `is_enabled` = TRUE LIMIT 1",
    )
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| {
        AppError::BadRequest(
            "개인 AI 설정이 활성화되어 있지 않습니다. 웹메일 설정 > AI 지원에서 먼저 설정해 주세요."
                .to_string(),
        )
    })?;

    let provider: String = settings_row
        .try_get("provider")
        .unwrap_or_else(|_| "OPENAI".to_string());
    if !allowed_providers
        .iter()
        .any(|p| p.eq_ignore_ascii_case(&provider))
    {
        return Err(AppError::Forbidden(format!(
            "관리자 정책에 의해 허용되지 않는 AI 제공자({provider})입니다."
        )));
    }

    let api_key_enc: String = settings_row
        .try_get::<Option<String>, _>("api_key_encrypted")
        .ok()
        .flatten()
        .unwrap_or_default();
    let api_key = state
        .crypto
        .decrypt(&api_key_enc)
        .map_err(AppError::Internal)?;
    let model: String = settings_row
        .try_get("model")
        .unwrap_or_else(|_| "gpt-4o-mini".to_string());
    let base_url: Option<String> = settings_row.try_get("custom_base_url").ok().flatten();

    let post_row = sqlx::query(
        "SELECT `title`, `content_text`, `is_blinded`
         FROM `board_posts`
         WHERE `id` = ? AND `board_id` = ? AND `tenant_id` = ? AND `deleted_at` IS NULL LIMIT 1",
    )
    .bind(&post_id)
    .bind(&board_id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("게시글을 찾을 수 없습니다.".to_string()))?;

    if post_row.try_get::<bool, _>("is_blinded").unwrap_or(false) {
        return Err(AppError::BadRequest(
            "숨김 처리된 게시글은 요약할 수 없습니다.".to_string(),
        ));
    }

    let title: String = post_row.get("title");
    let body_text: String = post_row
        .try_get::<Option<String>, _>("content_text")
        .ok()
        .flatten()
        .unwrap_or_default();
    let truncated: String = body_text
        .chars()
        .take(max_context_chars.max(500) as usize)
        .collect();

    let prompt = format!(
        "다음 사내 게시판 공지/게시글의 핵심 내용을 한국어 3줄 이내 불릿(•)으로 간결하게 요약해 주세요.\n\n제목: {title}\n\n본문:\n{truncated}"
    );

    let summary = crate::routes::ai::call_ai_provider(
        &provider,
        &model,
        &api_key,
        base_url.as_deref(),
        &prompt,
    )
    .await?;

    Ok(Json(BoardPostAiSummaryResponse {
        post_id,
        summary: summary.trim().to_string(),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_evaluate_effective_permission_additive_max_and_sub_dept() {
        let mut ancestors = HashSet::new();
        ancestors.insert("dept-team".to_string());
        ancestors.insert("dept-div".to_string());
        ancestors.insert("dept-hq".to_string());

        let rules = vec![
            ("tenant".to_string(), None, false, "read".to_string()),
            (
                "department".to_string(),
                Some("dept-div".to_string()),
                true,
                "write".to_string(),
            ),
            (
                "department".to_string(),
                Some("dept-hq".to_string()),
                false,
                "manage".to_string(),
            ),
        ];

        // dept-hq has include_sub=false so it must NOT grant manage to dept-team;
        // dept-div has include_sub=true so it grants write (> tenant read).
        assert_eq!(
            evaluate_effective_permission("u-1", Some("dept-team"), &ancestors, &rules),
            Some("write")
        );

        // Individual user rule with manage overrides write.
        let mut rules_with_user = rules.clone();
        rules_with_user.push((
            "user".to_string(),
            Some("u-1".to_string()),
            false,
            "manage".to_string(),
        ));
        assert_eq!(
            evaluate_effective_permission("u-1", Some("dept-team"), &ancestors, &rules_with_user),
            Some("manage")
        );

        // User with no matching rules gets None.
        let dept_only = vec![(
            "department".to_string(),
            Some("dept-other".to_string()),
            true,
            "read".to_string(),
        )];
        assert_eq!(
            evaluate_effective_permission("u-2", Some("dept-team"), &ancestors, &dept_only),
            None
        );
    }

    #[test]
    fn test_sanitize_board_html_and_strip_text() {
        let dirty = r#"<p>Hello</p><script>alert(1)</script><img src="x" onerror="alert(2)"><a href="javascript:evil()">Link</a>"#;
        let clean = sanitize_board_html(dirty);
        assert!(!clean.to_ascii_lowercase().contains("<script"));
        assert!(!clean.to_ascii_lowercase().contains("onerror"));
        assert!(!clean.to_ascii_lowercase().contains("javascript:"));
        assert!(clean.contains("<p>Hello</p>"));

        let text = strip_html_to_text("<h3>제목</h3><p>본문   내용</p>");
        assert_eq!(text, "제목 본문 내용");
    }

    #[test]
    fn test_sanitize_and_validate_filename() {
        assert_eq!(
            sanitize_and_validate_filename("../../secret/report.pdf").unwrap(),
            "report.pdf"
        );
        assert!(sanitize_and_validate_filename("malware.exe").is_err());
        assert!(sanitize_and_validate_filename("script.PS1").is_err());
        assert!(sanitize_and_validate_filename("   ").is_err());
    }

    #[test]
    fn test_extract_mention_tokens() {
        let tokens = extract_mention_tokens("안녕하세요 @김윤호, @hong@example.com 확인 부탁드립니다! @김윤호");
        assert_eq!(tokens, vec!["김윤호", "hong@example.com"]);
    }

    #[test]
    fn test_permission_rule_validation_and_role_ranks() {
        assert!(is_tenant_admin_role("SYSTEM_ADMIN"));
        assert!(is_tenant_admin_role("TENANT_ADMIN"));
        assert!(is_tenant_admin_role("PLATFORM_ADMIN"));
        assert!(!is_tenant_admin_role("USER"));

        assert!(permission_rank("manage") > permission_rank("write"));
        assert!(permission_rank("write") > permission_rank("read"));
        assert_eq!(permission_rank("unknown"), 0);

        let tenant_ok = validate_permission_rule(&BoardPermissionRuleInput {
            subject_type: "tenant".to_string(),
            subject_id: Some("ignored".to_string()),
            include_sub_departments: Some(true),
            permission_level: "read".to_string(),
        })
        .unwrap();
        assert_eq!(tenant_ok, ("tenant", None, false, "read"));

        let dept_missing_id = validate_permission_rule(&BoardPermissionRuleInput {
            subject_type: "department".to_string(),
            subject_id: None,
            include_sub_departments: Some(true),
            permission_level: "write".to_string(),
        });
        assert!(dept_missing_id.is_err());

        let invalid_level = validate_permission_rule(&BoardPermissionRuleInput {
            subject_type: "user".to_string(),
            subject_id: Some("u-1".to_string()),
            include_sub_departments: None,
            permission_level: "superadmin".to_string(),
        });
        assert!(invalid_level.is_err());
    }

    #[test]
    fn test_board_openapi_paths_registered() {
        use utoipa::OpenApi;
        let doc = crate::routes::ApiDoc::openapi();
        let json = serde_json::to_string(&doc).unwrap();
        for expected in [
            "/api/admin/boards",
            "/api/admin/boards/{id}/permissions",
            "/api/admin/boards/reports",
            "/api/boards",
            "/api/boards/feed",
            "/api/boards/{board_id}/posts",
            "/api/boards/{board_id}/attachments",
            "/api/boards/{board_id}/posts/{post_id}/acknowledge",
            "/api/boards/{board_id}/posts/{post_id}/report",
            "/api/boards/{board_id}/posts/{post_id}/ai-summary",
        ] {
            assert!(
                json.contains(expected),
                "OpenAPI 문서에 {expected} 경로가 누락되었습니다."
            );
        }
    }
}
