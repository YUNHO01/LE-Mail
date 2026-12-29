use crate::error::AppError;
use crate::middleware::auth::{is_tenant_admin_role, AdminUser, AuthUser};
use crate::state::AppState;
use axum::{
    extract::{Path, Query, State},
    http::StatusCode,
    Json,
};
use chrono::{DateTime, Duration, FixedOffset, NaiveTime, Utc};
use serde::{Deserialize, Serialize};
use sqlx::{MySql, QueryBuilder, Row};
use std::collections::{HashMap, HashSet};
use utoipa::{IntoParams, ToSchema};

// ==========================================
// Enums
// ==========================================

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FacilityStatus {
    Active,
    Maintenance,
    Inactive,
}

impl FacilityStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Active => "ACTIVE",
            Self::Maintenance => "MAINTENANCE",
            Self::Inactive => "INACTIVE",
        }
    }

    pub fn from_db(raw: &str) -> Result<Self, AppError> {
        match raw {
            "ACTIVE" => Ok(Self::Active),
            "MAINTENANCE" => Ok(Self::Maintenance),
            "INACTIVE" => Ok(Self::Inactive),
            other => Err(AppError::Internal(format!(
                "알 수 없는 시설 상태입니다: {other}"
            ))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FacilityApprovalPolicy {
    Instant,
    Approval,
}

impl FacilityApprovalPolicy {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Instant => "INSTANT",
            Self::Approval => "APPROVAL",
        }
    }

    pub fn from_db(raw: &str) -> Result<Self, AppError> {
        match raw {
            "INSTANT" => Ok(Self::Instant),
            "APPROVAL" => Ok(Self::Approval),
            other => Err(AppError::Internal(format!(
                "알 수 없는 예약 승인 정책입니다: {other}"
            ))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FacilityBookingStatus {
    Pending,
    Approved,
    Rejected,
    Cancelled,
}

impl FacilityBookingStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Pending => "PENDING",
            Self::Approved => "APPROVED",
            Self::Rejected => "REJECTED",
            Self::Cancelled => "CANCELLED",
        }
    }

    pub fn from_db(raw: &str) -> Result<Self, AppError> {
        match raw {
            "PENDING" => Ok(Self::Pending),
            "APPROVED" => Ok(Self::Approved),
            "REJECTED" => Ok(Self::Rejected),
            "CANCELLED" => Ok(Self::Cancelled),
            other => Err(AppError::Internal(format!(
                "알 수 없는 예약 상태입니다: {other}"
            ))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FacilityBookingAction {
    Created,
    Approved,
    Rejected,
    Cancelled,
    Updated,
}

impl FacilityBookingAction {
    #[allow(dead_code)]
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Created => "CREATED",
            Self::Approved => "APPROVED",
            Self::Rejected => "REJECTED",
            Self::Cancelled => "CANCELLED",
            Self::Updated => "UPDATED",
        }
    }

    pub fn from_db(raw: &str) -> Result<Self, AppError> {
        match raw {
            "CREATED" => Ok(Self::Created),
            "APPROVED" => Ok(Self::Approved),
            "REJECTED" => Ok(Self::Rejected),
            "CANCELLED" => Ok(Self::Cancelled),
            "UPDATED" => Ok(Self::Updated),
            other => Err(AppError::Internal(format!(
                "알 수 없는 예약 이력 액션입니다: {other}"
            ))),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum FacilityBookingActorRole {
    Requester,
    FacilityManager,
    Admin,
    System,
}

impl FacilityBookingActorRole {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Requester => "REQUESTER",
            Self::FacilityManager => "FACILITY_MANAGER",
            Self::Admin => "ADMIN",
            Self::System => "SYSTEM",
        }
    }

    pub fn from_db(raw: &str) -> Result<Self, AppError> {
        match raw {
            "REQUESTER" => Ok(Self::Requester),
            "FACILITY_MANAGER" => Ok(Self::FacilityManager),
            "ADMIN" => Ok(Self::Admin),
            "SYSTEM" => Ok(Self::System),
            other => Err(AppError::Internal(format!(
                "알 수 없는 예약 행위자 역할입니다: {other}"
            ))),
        }
    }
}

// ==========================================
// DTOs — Facility Groups
// ==========================================

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityGroupDto {
    pub id: String,
    pub tenant_id: String,
    pub name: String,
    pub description: Option<String>,
    pub icon: String,
    pub color: String,
    pub sort_order: i32,
    pub is_active: bool,
    pub allow_visitor_management: bool,
    pub facility_count: Option<i64>,
    pub created_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateFacilityGroupRequest {
    pub name: String,
    pub description: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub sort_order: Option<i32>,
    pub is_active: Option<bool>,
    pub allow_visitor_management: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFacilityGroupRequest {
    pub name: Option<String>,
    pub description: Option<String>,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub sort_order: Option<i32>,
    pub is_active: Option<bool>,
    pub allow_visitor_management: Option<bool>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ReorderFacilityGroupsRequest {
    pub group_ids: Vec<String>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct AdminFacilityGroupListQuery {
    pub include_inactive: Option<bool>,
}

// ==========================================
// DTOs — Facilities & Managers
// ==========================================

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityManagerDto {
    pub id: String,
    pub facility_id: String,
    pub user_id: String,
    pub user_name: String,
    pub user_email: String,
    pub department_name: Option<String>,
    pub receive_notifications: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityManagerInput {
    pub user_id: String,
    pub receive_notifications: Option<bool>,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityDto {
    pub id: String,
    pub tenant_id: String,
    pub group_id: Option<String>,
    pub group_name: Option<String>,
    pub name: String,
    pub code: Option<String>,
    pub location: Option<String>,
    pub capacity: Option<u32>,
    pub description: Option<String>,
    pub amenities: Vec<String>,
    pub image_url: Option<String>,
    pub status: FacilityStatus,
    pub approval_policy: FacilityApprovalPolicy,
    pub max_advance_days: u32,
    pub max_duration_minutes: u32,
    pub allow_recurring: bool,
    pub operating_start_time: Option<String>,
    pub operating_end_time: Option<String>,
    pub sort_order: i32,
    pub manager_count: Option<i64>,
    pub is_manager: Option<bool>,
    pub created_by: Option<String>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityDetailDto {
    #[serde(flatten)]
    pub facility: FacilityDto,
    pub managers: Vec<FacilityManagerDto>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityListResponse {
    pub items: Vec<FacilityDto>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateFacilityRequest {
    pub group_id: Option<String>,
    pub name: String,
    pub code: Option<String>,
    pub location: Option<String>,
    pub capacity: Option<u32>,
    pub description: Option<String>,
    pub amenities: Option<Vec<String>>,
    pub image_url: Option<String>,
    pub status: Option<FacilityStatus>,
    pub approval_policy: Option<FacilityApprovalPolicy>,
    pub max_advance_days: Option<u32>,
    pub max_duration_minutes: Option<u32>,
    pub allow_recurring: Option<bool>,
    pub operating_start_time: Option<String>,
    pub operating_end_time: Option<String>,
    pub sort_order: Option<i32>,
    pub managers: Option<Vec<FacilityManagerInput>>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct UpdateFacilityRequest {
    pub group_id: Option<String>,
    pub name: Option<String>,
    pub code: Option<String>,
    pub location: Option<String>,
    pub capacity: Option<u32>,
    pub description: Option<String>,
    pub amenities: Option<Vec<String>>,
    pub image_url: Option<String>,
    pub status: Option<FacilityStatus>,
    pub approval_policy: Option<FacilityApprovalPolicy>,
    pub max_advance_days: Option<u32>,
    pub max_duration_minutes: Option<u32>,
    pub allow_recurring: Option<bool>,
    pub operating_start_time: Option<String>,
    pub operating_end_time: Option<String>,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct SetFacilityManagersRequest {
    pub managers: Vec<FacilityManagerInput>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct AdminFacilityListQuery {
    pub group_id: Option<String>,
    pub status: Option<FacilityStatus>,
    pub approval_policy: Option<FacilityApprovalPolicy>,
    pub search: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

// ==========================================
// DTOs — Desk Timeline & Queries
// ==========================================

#[derive(Debug, Clone, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityTimelineSlotDto {
    pub booking_id: String,
    pub facility_id: String,
    pub title: String,
    pub requester_id: String,
    pub requester_name: String,
    pub start_at: String,
    pub end_at: String,
    pub status: FacilityBookingStatus,
    pub is_mine: bool,
}

#[derive(Debug, Clone, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityTimelineItemDto {
    pub facility: FacilityDto,
    pub slots: Vec<FacilityTimelineSlotDto>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityTimelineResponse {
    pub start_at: String,
    pub end_at: String,
    pub facilities: Vec<FacilityTimelineItemDto>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct DeskFacilityListQuery {
    pub group_id: Option<String>,
    pub status: Option<FacilityStatus>,
    pub search: Option<String>,
    pub only_manageable: Option<bool>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct FacilityTimelineQuery {
    pub start_at: String,
    pub end_at: String,
    pub facility_id: Option<String>,
    pub group_id: Option<String>,
}

// ==========================================
// DTOs — Bookings & Histories
// ==========================================

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityBookingDto {
    pub id: String,
    pub tenant_id: String,
    pub facility_id: String,
    pub facility_name: String,
    pub facility_location: Option<String>,
    pub group_id: Option<String>,
    pub group_name: Option<String>,
    pub requester_id: String,
    pub requester_name: String,
    pub requester_department: Option<String>,
    pub title: String,
    pub purpose: Option<String>,
    pub attendee_count: Option<u32>,
    pub start_at: String,
    pub end_at: String,
    pub timezone: String,
    pub status: FacilityBookingStatus,
    pub recurrence_group_id: Option<String>,
    pub recurrence_rule: Option<String>,
    pub approved_by: Option<String>,
    pub approved_by_name: Option<String>,
    pub approved_at: Option<String>,
    pub rejected_by: Option<String>,
    pub rejected_by_name: Option<String>,
    pub rejected_at: Option<String>,
    pub reject_reason: Option<String>,
    pub cancelled_by: Option<String>,
    pub cancelled_by_name: Option<String>,
    pub cancelled_at: Option<String>,
    pub cancel_reason: Option<String>,
    pub is_mine: Option<bool>,
    pub can_manage: Option<bool>,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityBookingHistoryDto {
    pub id: String,
    pub tenant_id: String,
    pub booking_id: String,
    pub actor_id: Option<String>,
    pub actor_name: Option<String>,
    pub actor_role: FacilityBookingActorRole,
    pub action: FacilityBookingAction,
    pub from_status: Option<FacilityBookingStatus>,
    pub to_status: FacilityBookingStatus,
    pub reason: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityBookingDetailDto {
    #[serde(flatten)]
    pub booking: FacilityBookingDto,
    pub histories: Vec<FacilityBookingHistoryDto>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct FacilityBookingListResponse {
    pub items: Vec<FacilityBookingDto>,
    pub total: i64,
    pub page: i64,
    pub page_size: i64,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ExternalAttendeeInput {
    pub name: String,
    pub email: String,
    pub phone: Option<String>,
    pub company: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateFacilityBookingRequest {
    pub facility_id: String,
    pub title: String,
    pub purpose: Option<String>,
    pub attendee_count: Option<u32>,
    pub start_at: String,
    pub end_at: String,
    pub timezone: Option<String>,
    pub recurrence_rule: Option<String>,
    pub external_attendees: Option<Vec<ExternalAttendeeInput>>,
}

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateFacilityBookingResponse {
    pub booking: FacilityBookingDto,
    pub created_count: i64,
    pub recurrence_group_id: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CancelFacilityBookingRequest {
    pub cancel_reason: String,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct MyFacilityBookingListQuery {
    pub status: Option<FacilityBookingStatus>,
    pub upcoming_only: Option<bool>,
    pub start_from: Option<String>,
    pub end_to: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Default, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct ApproveFacilityBookingRequest {
    pub note: Option<String>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct RejectFacilityBookingRequest {
    #[serde(alias = "cancelReason")]
    pub reject_reason: String,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct AdminFacilityBookingListQuery {
    pub facility_id: Option<String>,
    pub group_id: Option<String>,
    pub status: Option<FacilityBookingStatus>,
    pub requester_id: Option<String>,
    pub start_from: Option<String>,
    pub end_to: Option<String>,
    pub search: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

#[derive(Debug, Deserialize, IntoParams)]
#[serde(rename_all = "camelCase")]
pub struct PendingApprovalListQuery {
    pub facility_id: Option<String>,
    pub page: Option<i64>,
    pub page_size: Option<i64>,
}

// ==========================================
// Validation & Mapping Helpers
// ==========================================

pub fn validate_group_name(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > 100 {
        return Err(AppError::BadRequest(
            "시설 그룹 이름은 1~100자 이내여야 합니다.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_facility_name(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > 120 {
        return Err(AppError::BadRequest(
            "시설 이름은 1~120자 이내여야 합니다.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_optional_code(raw: Option<&str>) -> Result<Option<String>, AppError> {
    let Some(val) = raw else {
        return Ok(None);
    };
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > 60 {
        return Err(AppError::BadRequest(
            "시설 코드는 60자 이내여야 합니다.".to_string(),
        ));
    }
    Ok(Some(trimmed.to_string()))
}

pub fn is_valid_hhmm(raw: &str) -> bool {
    let bytes = raw.as_bytes();
    if bytes.len() != 5 || bytes[2] != b':' {
        return false;
    }
    let Ok(hour) = raw[0..2].parse::<u8>() else {
        return false;
    };
    let Ok(minute) = raw[3..5].parse::<u8>() else {
        return false;
    };
    hour < 24 && minute < 60
}

pub fn validate_operating_hours(
    start: Option<&str>,
    end: Option<&str>,
) -> Result<(Option<String>, Option<String>), AppError> {
    let s = start.map(str::trim).filter(|v| !v.is_empty());
    let e = end.map(str::trim).filter(|v| !v.is_empty());
    match (s, e) {
        (None, None) => Ok((None, None)),
        (Some(_), None) | (None, Some(_)) => Err(AppError::BadRequest(
            "운영 시작 시간(operatingStartTime)과 종료 시간(operatingEndTime)은 모두 지정해야 합니다."
                .to_string(),
        )),
        (Some(sv), Some(ev)) => {
            if !is_valid_hhmm(sv) || !is_valid_hhmm(ev) {
                return Err(AppError::BadRequest(
                    "운영 시간은 HH:mm 형식(00:00~23:59)이어야 합니다.".to_string(),
                ));
            }
            if sv >= ev {
                return Err(AppError::BadRequest(
                    "운영 시작 시간(operatingStartTime)은 종료 시간(operatingEndTime)보다 빨라야 합니다."
                        .to_string(),
                ));
            }
            Ok((Some(sv.to_string()), Some(ev.to_string())))
        }
    }
}

pub fn validate_approval_managers_count(
    policy: FacilityApprovalPolicy,
    manager_count: usize,
) -> Result<(), AppError> {
    if policy == FacilityApprovalPolicy::Approval && manager_count == 0 {
        return Err(AppError::BadRequest(
            "승인제(APPROVAL) 시설은 최소 1명 이상의 담당자(managers)를 지정해야 합니다."
                .to_string(),
        ));
    }
    Ok(())
}

pub fn dedup_manager_inputs(
    inputs: Vec<FacilityManagerInput>,
) -> Result<Vec<(String, bool)>, AppError> {
    let mut seen = HashSet::new();
    let mut out = Vec::with_capacity(inputs.len());
    for item in inputs {
        let uid = item.user_id.trim().to_string();
        if uid.is_empty() {
            return Err(AppError::BadRequest(
                "담당자 사용자 ID(userId)는 비어 있을 수 없습니다.".to_string(),
            ));
        }
        if seen.insert(uid.clone()) {
            out.push((uid, item.receive_notifications.unwrap_or(true)));
        }
    }
    Ok(out)
}

fn normalize_opt_str(raw: Option<String>) -> Option<String> {
    raw.map(|s| s.trim().to_string()).filter(|s| !s.is_empty())
}

fn normalize_amenities(raw: Option<Vec<String>>) -> Vec<String> {
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    if let Some(items) = raw {
        for item in items {
            let trimmed = item.trim().to_string();
            if !trimmed.is_empty() && seen.insert(trimmed.clone()) {
                out.push(trimmed);
            }
        }
    }
    out
}

fn parse_amenities(raw: Option<String>) -> Vec<String> {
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

fn is_duplicate_db_error(err: &sqlx::Error) -> bool {
    if let sqlx::Error::Database(db_err) = err {
        return db_err.code().as_deref() == Some("1062")
            || db_err.message().contains("Duplicate entry");
    }
    false
}

pub const MAX_TIMELINE_RANGE_DAYS: i64 = 31;

pub fn validate_timeline_range(
    start_raw: &str,
    end_raw: &str,
) -> Result<(DateTime<Utc>, DateTime<Utc>), AppError> {
    let start_at = DateTime::parse_from_rfc3339(start_raw.trim())
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|_| {
            AppError::BadRequest(
                "조회 시작 시각(startAt)은 유효한 ISO 8601(RFC3339) 형식이어야 합니다."
                    .to_string(),
            )
        })?;
    let end_at = DateTime::parse_from_rfc3339(end_raw.trim())
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|_| {
            AppError::BadRequest(
                "조회 종료 시각(endAt)은 유효한 ISO 8601(RFC3339) 형식이어야 합니다."
                    .to_string(),
            )
        })?;

    if start_at >= end_at {
        return Err(AppError::BadRequest(
            "조회 시작 시각(startAt)은 종료 시각(endAt)보다 빨라야 합니다.".to_string(),
        ));
    }

    if end_at - start_at > Duration::days(MAX_TIMELINE_RANGE_DAYS) {
        return Err(AppError::BadRequest(format!(
            "타임라인 조회 최대 범위는 {MAX_TIMELINE_RANGE_DAYS}일입니다."
        )));
    }

    Ok((start_at, end_at))
}

pub fn is_timeline_occupying_status(status: FacilityBookingStatus) -> bool {
    matches!(
        status,
        FacilityBookingStatus::Pending | FacilityBookingStatus::Approved
    )
}

#[cfg(test)]
pub fn intervals_overlap(
    a_start: DateTime<Utc>,
    a_end: DateTime<Utc>,
    b_start: DateTime<Utc>,
    b_end: DateTime<Utc>,
) -> bool {
    a_start < b_end && a_end > b_start
}

pub fn build_timeline_items(
    facilities: Vec<FacilityDto>,
    slots: Vec<FacilityTimelineSlotDto>,
) -> Vec<FacilityTimelineItemDto> {
    let mut grouped: HashMap<String, Vec<FacilityTimelineSlotDto>> = HashMap::new();
    for slot in slots {
        if is_timeline_occupying_status(slot.status) {
            grouped
                .entry(slot.facility_id.clone())
                .or_default()
                .push(slot);
        }
    }

    facilities
        .into_iter()
        .map(|facility| {
            let facility_slots = grouped.remove(&facility.id).unwrap_or_default();
            FacilityTimelineItemDto {
                facility,
                slots: facility_slots,
            }
        })
        .collect()
}

pub fn validate_booking_title(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > 200 {
        return Err(AppError::BadRequest(
            "예약 제목(title)은 1~200자 이내여야 합니다.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_cancel_reason(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > 500 {
        return Err(AppError::BadRequest(
            "취소 사유(cancelReason)는 필수이며 1~500자 이내여야 합니다.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_booking_timezone(raw: Option<&str>) -> Result<String, AppError> {
    let tz = raw
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("Asia/Seoul");
    if tz.chars().count() > 50 {
        return Err(AppError::BadRequest(
            "타임존(timezone)은 50자 이내여야 합니다.".to_string(),
        ));
    }
    Ok(tz.to_string())
}

pub fn resolve_timezone_offset(tz_name: &str) -> FixedOffset {
    let secs = match tz_name.trim() {
        "UTC" | "Etc/UTC" | "GMT" | "Europe/London" => 0,
        "Asia/Seoul" | "Asia/Tokyo" => 9 * 3600,
        "Asia/Shanghai" | "Asia/Singapore" | "Asia/Taipei" | "Asia/Hong_Kong" => 8 * 3600,
        "America/New_York" => -5 * 3600,
        "America/Los_Angeles" => -8 * 3600,
        _ => 9 * 3600,
    };
    FixedOffset::east_opt(secs).unwrap_or_else(|| FixedOffset::east_opt(0).unwrap())
}

pub fn parse_booking_time_range(
    start_raw: &str,
    end_raw: &str,
    now: DateTime<Utc>,
) -> Result<(DateTime<Utc>, DateTime<Utc>), AppError> {
    let start_at = DateTime::parse_from_rfc3339(start_raw.trim())
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|_| {
            AppError::BadRequest(
                "예약 시작 시각(startAt)은 유효한 ISO 8601(RFC3339) 형식이어야 합니다."
                    .to_string(),
            )
        })?;
    let end_at = DateTime::parse_from_rfc3339(end_raw.trim())
        .map(|dt| dt.with_timezone(&Utc))
        .map_err(|_| {
            AppError::BadRequest(
                "예약 종료 시각(endAt)은 유효한 ISO 8601(RFC3339) 형식이어야 합니다."
                    .to_string(),
            )
        })?;

    if start_at >= end_at {
        return Err(AppError::BadRequest(
            "예약 시작 시각(startAt)은 종료 시각(endAt)보다 빨라야 합니다.".to_string(),
        ));
    }

    if start_at <= now {
        return Err(AppError::BadRequest(
            "과거 시간이나 현재 이전 시각으로는 예약할 수 없습니다.".to_string(),
        ));
    }

    Ok((start_at, end_at))
}

#[allow(clippy::too_many_arguments)]
pub fn validate_facility_booking_policy(
    status: FacilityStatus,
    group_is_active: Option<bool>,
    max_advance_days: u32,
    max_duration_minutes: u32,
    allow_recurring: bool,
    operating_start_time: Option<&str>,
    operating_end_time: Option<&str>,
    start_at: DateTime<Utc>,
    end_at: DateTime<Utc>,
    now: DateTime<Utc>,
    tz_name: &str,
    has_recurrence_rule: bool,
) -> Result<(), AppError> {
    if status != FacilityStatus::Active || group_is_active == Some(false) {
        return Err(AppError::BadRequest(
            "현재 예약 가능한 상태의 시설이 아닙니다.".to_string(),
        ));
    }

    let offset = resolve_timezone_offset(tz_name);
    if max_advance_days == 0 {
        let start_date = start_at.with_timezone(&offset).date_naive();
        let now_date = now.with_timezone(&offset).date_naive();
        if start_date != now_date {
            return Err(AppError::BadRequest(
                "이 시설은 당일 예약만 허용됩니다.".to_string(),
            ));
        }
    } else if start_at > now + Duration::days(max_advance_days as i64) {
        return Err(AppError::BadRequest(format!(
            "최대 사전 예약 가능 기간({max_advance_days}일)을 초과했습니다."
        )));
    }

    if max_duration_minutes > 0 && (end_at - start_at) > Duration::minutes(max_duration_minutes as i64)
    {
        return Err(AppError::BadRequest(format!(
            "1회 최대 예약 가능 시간({max_duration_minutes}분)을 초과했습니다."
        )));
    }

    if let (Some(op_start_str), Some(op_end_str)) = (operating_start_time, operating_end_time) {
        if let (Ok(op_start), Ok(op_end)) = (
            NaiveTime::parse_from_str(op_start_str.trim(), "%H:%M"),
            NaiveTime::parse_from_str(op_end_str.trim(), "%H:%M"),
        ) {
            let local_start = start_at.with_timezone(&offset);
            let local_end = end_at.with_timezone(&offset);
            if local_start.date_naive() != local_end.date_naive()
                || local_start.time() < op_start
                || local_end.time() > op_end
            {
                return Err(AppError::BadRequest(format!(
                    "시설 운영 시간({op_start_str}~{op_end_str}) 외에는 예약할 수 없습니다."
                )));
            }
        }
    }

    if !allow_recurring && has_recurrence_rule {
        return Err(AppError::BadRequest(
            "이 시설은 반복 예약을 허용하지 않습니다.".to_string(),
        ));
    }

    Ok(())
}

pub fn determine_initial_booking_status(policy: FacilityApprovalPolicy) -> FacilityBookingStatus {
    match policy {
        FacilityApprovalPolicy::Instant => FacilityBookingStatus::Approved,
        FacilityApprovalPolicy::Approval => FacilityBookingStatus::Pending,
    }
}

pub fn validate_cancel_transition(
    current_status: FacilityBookingStatus,
    is_requester: bool,
    is_manager: bool,
    start_at: DateTime<Utc>,
    now: DateTime<Utc>,
) -> Result<FacilityBookingActorRole, AppError> {
    if !is_requester && !is_manager {
        return Err(AppError::Forbidden(
            "본인의 예약 또는 담당 시설의 예약만 취소할 수 있습니다.".to_string(),
        ));
    }

    if matches!(
        current_status,
        FacilityBookingStatus::Rejected | FacilityBookingStatus::Cancelled
    ) {
        return Err(AppError::Conflict(
            "이미 반려되었거나 취소된 예약입니다.".to_string(),
        ));
    }

    if is_manager {
        if is_requester && (current_status == FacilityBookingStatus::Pending || start_at > now) {
            return Ok(FacilityBookingActorRole::Requester);
        }
        return Ok(FacilityBookingActorRole::FacilityManager);
    }

    if current_status == FacilityBookingStatus::Approved && start_at <= now {
        return Err(AppError::Forbidden(
            "이미 시작된 확정 예약은 신청자 본인이 취소할 수 없습니다.".to_string(),
        ));
    }

    Ok(FacilityBookingActorRole::Requester)
}

pub fn validate_reject_reason(raw: &str) -> Result<String, AppError> {
    let trimmed = raw.trim();
    let len = trimmed.chars().count();
    if len == 0 || len > 500 {
        return Err(AppError::BadRequest(
            "반려 사유(rejectReason)는 필수이며 1~500자 이내여야 합니다.".to_string(),
        ));
    }
    Ok(trimmed.to_string())
}

pub fn validate_approve_note(raw: Option<&str>) -> Result<Option<String>, AppError> {
    let Some(val) = raw else {
        return Ok(None);
    };
    let trimmed = val.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.chars().count() > 500 {
        return Err(AppError::BadRequest(
            "승인 메모(note)는 500자 이내여야 합니다.".to_string(),
        ));
    }
    Ok(Some(trimmed.to_string()))
}

pub fn resolve_manager_or_admin_actor_role(
    is_manager: bool,
    is_admin: bool,
    action_label: &str,
) -> Result<FacilityBookingActorRole, AppError> {
    if is_manager {
        Ok(FacilityBookingActorRole::FacilityManager)
    } else if is_admin {
        Ok(FacilityBookingActorRole::Admin)
    } else {
        Err(AppError::Forbidden(format!(
            "이 예약을 {action_label}할 권한이 없습니다."
        )))
    }
}

pub fn validate_approve_transition(
    current_status: FacilityBookingStatus,
    facility_status: FacilityStatus,
) -> Result<(), AppError> {
    if facility_status != FacilityStatus::Active {
        return Err(AppError::BadRequest(
            "현재 예약 가능한 상태의 시설이 아닙니다.".to_string(),
        ));
    }
    if current_status != FacilityBookingStatus::Pending {
        return Err(AppError::Conflict(
            "승인 대기(PENDING) 상태의 예약만 승인할 수 있습니다.".to_string(),
        ));
    }
    Ok(())
}

pub fn validate_reject_transition(current_status: FacilityBookingStatus) -> Result<(), AppError> {
    if current_status != FacilityBookingStatus::Pending {
        return Err(AppError::Conflict(
            "승인 대기(PENDING) 상태의 예약만 반려할 수 있습니다.".to_string(),
        ));
    }
    Ok(())
}

pub fn validate_force_cancel_transition(
    current_status: FacilityBookingStatus,
) -> Result<(), AppError> {
    if matches!(
        current_status,
        FacilityBookingStatus::Rejected | FacilityBookingStatus::Cancelled
    ) {
        return Err(AppError::Conflict(
            "이미 반려되었거나 취소된 예약입니다.".to_string(),
        ));
    }
    Ok(())
}

fn parse_optional_rfc3339(
    raw: Option<&str>,
    field_name: &str,
) -> Result<Option<DateTime<Utc>>, AppError> {
    raw.map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| {
            DateTime::parse_from_rfc3339(s)
                .map(|dt| dt.with_timezone(&Utc))
                .map_err(|_| {
                    AppError::BadRequest(format!(
                        "{field_name}은(는) 유효한 ISO 8601(RFC3339) 형식이어야 합니다."
                    ))
                })
        })
        .transpose()
}

// ==========================================
// DB Fetch Helpers
// ==========================================

async fn fetch_facility_group_dto(
    state: &AppState,
    tenant_id: &str,
    group_id: &str,
) -> Result<FacilityGroupDto, AppError> {
    let row = sqlx::query(
        "SELECT fg.`id`, fg.`tenant_id`, fg.`name`, fg.`description`, fg.`icon`, fg.`color`,
                fg.`sort_order`, fg.`is_active`, fg.`allow_visitor_management`, fg.`created_by`, fg.`created_at`, fg.`updated_at`,
                (SELECT COUNT(*) FROM `facilities` f WHERE f.`group_id` = fg.`id` AND f.`tenant_id` = fg.`tenant_id`) AS `facility_count`
         FROM `facility_groups` fg
         WHERE fg.`id` = ? AND fg.`tenant_id` = ?
         LIMIT 1",
    )
    .bind(group_id)
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("시설 그룹을 찾을 수 없습니다.".to_string()))?;

    Ok(FacilityGroupDto {
        id: row.get("id"),
        tenant_id: row.get("tenant_id"),
        name: row.get("name"),
        description: row.try_get("description").ok().flatten(),
        icon: row.get("icon"),
        color: row.get("color"),
        sort_order: row.try_get("sort_order").unwrap_or(0),
        is_active: row.try_get("is_active").unwrap_or(true),
        allow_visitor_management: row.try_get("allow_visitor_management").unwrap_or(false),
        facility_count: row.try_get::<i64, _>("facility_count").ok(),
        created_by: row.try_get("created_by").ok().flatten(),
        created_at: ts_to_iso(&row, "created_at"),
        updated_at: ts_to_iso(&row, "updated_at"),
    })
}

async fn fetch_facility_managers_dto(
    state: &AppState,
    tenant_id: &str,
    facility_id: &str,
) -> Result<Vec<FacilityManagerDto>, AppError> {
    let rows = sqlx::query(
        "SELECT fm.`id`, fm.`facility_id`, fm.`user_id`, fm.`receive_notifications`, fm.`created_at`,
                u.`name` AS `user_name`, u.`email` AS `user_email`,
                d.`name` AS `department_name`
         FROM `facility_managers` fm
         INNER JOIN `user` u ON u.`id` = fm.`user_id` AND u.`tenant_id` = fm.`tenant_id`
         LEFT JOIN `department` d ON d.`id` = u.`department_id`
         WHERE fm.`tenant_id` = ? AND fm.`facility_id` = ?
         ORDER BY fm.`created_at` ASC",
    )
    .bind(tenant_id)
    .bind(facility_id)
    .fetch_all(&state.db)
    .await?;

    Ok(rows
        .into_iter()
        .map(|r| FacilityManagerDto {
            id: r.get("id"),
            facility_id: r.get("facility_id"),
            user_id: r.get("user_id"),
            user_name: r.get("user_name"),
            user_email: r.get("user_email"),
            department_name: r.try_get("department_name").ok().flatten(),
            receive_notifications: r.try_get("receive_notifications").unwrap_or(true),
            created_at: ts_to_iso(&r, "created_at"),
        })
        .collect())
}

fn row_to_facility_dto(row: &sqlx::mysql::MySqlRow) -> Result<FacilityDto, AppError> {
    let status_raw: String = row.get("status");
    let policy_raw: String = row.get("approval_policy");
    let capacity: Option<u32> = row
        .try_get::<Option<u32>, _>("capacity")
        .ok()
        .flatten()
        .or_else(|| {
            row.try_get::<Option<i64>, _>("capacity")
                .ok()
                .flatten()
                .and_then(|v| u32::try_from(v).ok())
        });

    Ok(FacilityDto {
        id: row.get("id"),
        tenant_id: row.get("tenant_id"),
        group_id: row.try_get("group_id").ok().flatten(),
        group_name: row.try_get("group_name").ok().flatten(),
        name: row.get("name"),
        code: row.try_get("code").ok().flatten(),
        location: row.try_get("location").ok().flatten(),
        capacity,
        description: row.try_get("description").ok().flatten(),
        amenities: parse_amenities(row.try_get("amenities_json").ok().flatten()),
        image_url: row.try_get("image_url").ok().flatten(),
        status: FacilityStatus::from_db(&status_raw)?,
        approval_policy: FacilityApprovalPolicy::from_db(&policy_raw)?,
        max_advance_days: row.try_get::<u32, _>("max_advance_days").unwrap_or(30),
        max_duration_minutes: row.try_get::<u32, _>("max_duration_minutes").unwrap_or(240),
        allow_recurring: row.try_get("allow_recurring").unwrap_or(false),
        operating_start_time: row.try_get("operating_start_time").ok().flatten(),
        operating_end_time: row.try_get("operating_end_time").ok().flatten(),
        sort_order: row.try_get("sort_order").unwrap_or(0),
        manager_count: row.try_get::<i64, _>("manager_count").ok(),
        is_manager: row
            .try_get::<bool, _>("is_manager")
            .ok()
            .or_else(|| row.try_get::<i64, _>("is_manager").ok().map(|v| v != 0)),
        created_by: row.try_get("created_by").ok().flatten(),
        created_at: ts_to_iso(row, "created_at"),
        updated_at: ts_to_iso(row, "updated_at"),
    })
}

async fn fetch_facility_dto(
    state: &AppState,
    tenant_id: &str,
    facility_id: &str,
) -> Result<FacilityDto, AppError> {
    let row = sqlx::query(
        "SELECT f.`id`, f.`tenant_id`, f.`group_id`, fg.`name` AS `group_name`,
                f.`name`, f.`code`, f.`location`, f.`capacity`, f.`description`,
                f.`amenities_json`, f.`image_url`,
                CAST(f.`status` AS CHAR) AS `status`,
                CAST(f.`approval_policy` AS CHAR) AS `approval_policy`,
                f.`max_advance_days`, f.`max_duration_minutes`, f.`allow_recurring`,
                f.`operating_start_time`, f.`operating_end_time`, f.`sort_order`,
                f.`created_by`, f.`created_at`, f.`updated_at`,
                (SELECT COUNT(*) FROM `facility_managers` fm WHERE fm.`facility_id` = f.`id` AND fm.`tenant_id` = f.`tenant_id`) AS `manager_count`
         FROM `facilities` f
         LEFT JOIN `facility_groups` fg ON fg.`id` = f.`group_id` AND fg.`tenant_id` = f.`tenant_id`
         WHERE f.`id` = ? AND f.`tenant_id` = ?
         LIMIT 1",
    )
    .bind(facility_id)
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("시설을 찾을 수 없습니다.".to_string()))?;

    row_to_facility_dto(&row)
}

async fn fetch_facility_detail_dto(
    state: &AppState,
    tenant_id: &str,
    facility_id: &str,
) -> Result<FacilityDetailDto, AppError> {
    let facility = fetch_facility_dto(state, tenant_id, facility_id).await?;
    let managers = fetch_facility_managers_dto(state, tenant_id, facility_id).await?;
    Ok(FacilityDetailDto { facility, managers })
}

async fn verify_active_tenant_users(
    tx: &mut sqlx::Transaction<'_, MySql>,
    tenant_id: &str,
    managers: &[(String, bool)],
) -> Result<(), AppError> {
    for (uid, _) in managers {
        let active: Option<bool> = sqlx::query_scalar(
            "SELECT `is_active` FROM `user` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
        )
        .bind(uid)
        .bind(tenant_id)
        .fetch_optional(&mut **tx)
        .await?;

        match active {
            None => {
                return Err(AppError::BadRequest(format!(
                    "동일 테넌트에서 담당자 사용자({uid})를 찾을 수 없습니다."
                )));
            }
            Some(false) => {
                return Err(AppError::BadRequest(format!(
                    "비활성 사용자({uid})는 시설 담당자로 지정할 수 없습니다."
                )));
            }
            Some(true) => {}
        }
    }
    Ok(())
}

async fn verify_group_exists(
    state: &AppState,
    tenant_id: &str,
    group_id: &str,
) -> Result<(), AppError> {
    let exists: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `facility_groups` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(group_id)
    .bind(tenant_id)
    .fetch_optional(&state.db)
    .await?;

    if exists.is_none() {
        return Err(AppError::NotFound(
            "지정한 시설 그룹을 찾을 수 없습니다.".to_string(),
        ));
    }
    Ok(())
}

const BOOKING_SELECT_COLUMNS: &str = "
    fb.`id`, fb.`tenant_id`, fb.`facility_id`,
    f.`name` AS `facility_name`, f.`location` AS `facility_location`,
    f.`group_id`, fg.`name` AS `group_name`,
    fb.`requester_id`, req.`name` AS `requester_name`, req_d.`name` AS `requester_department`,
    fb.`title`, fb.`purpose`, fb.`attendee_count`,
    fb.`start_at`, fb.`end_at`, fb.`timezone`,
    CAST(fb.`status` AS CHAR) AS `status`,
    fb.`recurrence_group_id`, fb.`recurrence_rule`,
    fb.`approved_by`, app_u.`name` AS `approved_by_name`, fb.`approved_at`,
    fb.`rejected_by`, rej_u.`name` AS `rejected_by_name`, fb.`rejected_at`, fb.`reject_reason`,
    fb.`cancelled_by`, can_u.`name` AS `cancelled_by_name`, fb.`cancelled_at`, fb.`cancel_reason`,
    fb.`created_at`, fb.`updated_at`";

const BOOKING_FROM_JOINS: &str = "
    FROM `facility_bookings` fb
    INNER JOIN `facilities` f ON f.`id` = fb.`facility_id` AND f.`tenant_id` = fb.`tenant_id`
    LEFT JOIN `facility_groups` fg ON fg.`id` = f.`group_id` AND fg.`tenant_id` = f.`tenant_id`
    INNER JOIN `user` req ON req.`id` = fb.`requester_id` AND req.`tenant_id` = fb.`tenant_id`
    LEFT JOIN `department` req_d ON req_d.`id` = req.`department_id`
    LEFT JOIN `user` app_u ON app_u.`id` = fb.`approved_by`
    LEFT JOIN `user` rej_u ON rej_u.`id` = fb.`rejected_by`
    LEFT JOIN `user` can_u ON can_u.`id` = fb.`cancelled_by`";

fn row_to_facility_booking_dto(
    row: &sqlx::mysql::MySqlRow,
    current_user_id: &str,
    is_admin: bool,
) -> Result<FacilityBookingDto, AppError> {
    let status_raw: String = row.get("status");
    let requester_id: String = row.get("requester_id");
    let attendee_count: Option<u32> = row
        .try_get::<Option<u32>, _>("attendee_count")
        .ok()
        .flatten()
        .or_else(|| {
            row.try_get::<Option<i64>, _>("attendee_count")
                .ok()
                .flatten()
                .and_then(|v| u32::try_from(v).ok())
        });
    let is_facility_manager = row
        .try_get::<bool, _>("is_facility_manager")
        .ok()
        .or_else(|| {
            row.try_get::<i64, _>("is_facility_manager")
                .ok()
                .map(|v| v != 0)
        })
        .unwrap_or(false);

    Ok(FacilityBookingDto {
        id: row.get("id"),
        tenant_id: row.get("tenant_id"),
        facility_id: row.get("facility_id"),
        facility_name: row.get("facility_name"),
        facility_location: row.try_get("facility_location").ok().flatten(),
        group_id: row.try_get("group_id").ok().flatten(),
        group_name: row.try_get("group_name").ok().flatten(),
        is_mine: Some(requester_id == current_user_id),
        can_manage: Some(is_admin || is_facility_manager),
        requester_id,
        requester_name: row.get("requester_name"),
        requester_department: row.try_get("requester_department").ok().flatten(),
        title: row.get("title"),
        purpose: row.try_get("purpose").ok().flatten(),
        attendee_count,
        start_at: ts_to_iso(row, "start_at"),
        end_at: ts_to_iso(row, "end_at"),
        timezone: row.get("timezone"),
        status: FacilityBookingStatus::from_db(&status_raw)?,
        recurrence_group_id: row.try_get("recurrence_group_id").ok().flatten(),
        recurrence_rule: row.try_get("recurrence_rule").ok().flatten(),
        approved_by: row.try_get("approved_by").ok().flatten(),
        approved_by_name: row.try_get("approved_by_name").ok().flatten(),
        approved_at: opt_ts_to_iso(row, "approved_at"),
        rejected_by: row.try_get("rejected_by").ok().flatten(),
        rejected_by_name: row.try_get("rejected_by_name").ok().flatten(),
        rejected_at: opt_ts_to_iso(row, "rejected_at"),
        reject_reason: row.try_get("reject_reason").ok().flatten(),
        cancelled_by: row.try_get("cancelled_by").ok().flatten(),
        cancelled_by_name: row.try_get("cancelled_by_name").ok().flatten(),
        cancelled_at: opt_ts_to_iso(row, "cancelled_at"),
        cancel_reason: row.try_get("cancel_reason").ok().flatten(),
        created_at: ts_to_iso(row, "created_at"),
        updated_at: ts_to_iso(row, "updated_at"),
    })
}

async fn fetch_facility_booking_dto(
    state: &AppState,
    tenant_id: &str,
    booking_id: &str,
    current_user_id: &str,
    is_admin: bool,
) -> Result<FacilityBookingDto, AppError> {
    let sql = format!(
        "SELECT {BOOKING_SELECT_COLUMNS},
                EXISTS(SELECT 1 FROM `facility_managers` fm
                       WHERE fm.`tenant_id` = fb.`tenant_id`
                         AND fm.`facility_id` = fb.`facility_id`
                         AND fm.`user_id` = ?) AS `is_facility_manager`
         {BOOKING_FROM_JOINS}
         WHERE fb.`id` = ? AND fb.`tenant_id` = ?
         LIMIT 1"
    );

    let row = sqlx::query(&sql)
        .bind(current_user_id)
        .bind(booking_id)
        .bind(tenant_id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("예약을 찾을 수 없습니다.".to_string()))?;

    row_to_facility_booking_dto(&row, current_user_id, is_admin)
}

async fn fetch_facility_booking_histories_dto(
    state: &AppState,
    tenant_id: &str,
    booking_id: &str,
) -> Result<Vec<FacilityBookingHistoryDto>, AppError> {
    let rows = sqlx::query(
        "SELECT fbh.`id`, fbh.`tenant_id`, fbh.`booking_id`,
                fbh.`actor_id`, u.`name` AS `actor_name`,
                CAST(fbh.`actor_role` AS CHAR) AS `actor_role`,
                CAST(fbh.`action` AS CHAR) AS `action`,
                CAST(fbh.`from_status` AS CHAR) AS `from_status`,
                CAST(fbh.`to_status` AS CHAR) AS `to_status`,
                fbh.`reason`, fbh.`created_at`
         FROM `facility_booking_histories` fbh
         LEFT JOIN `user` u ON u.`id` = fbh.`actor_id`
         WHERE fbh.`tenant_id` = ? AND fbh.`booking_id` = ?
         ORDER BY fbh.`created_at` ASC",
    )
    .bind(tenant_id)
    .bind(booking_id)
    .fetch_all(&state.db)
    .await?;

    let mut histories = Vec::with_capacity(rows.len());
    for row in &rows {
        let actor_role_raw: String = row.get("actor_role");
        let action_raw: String = row.get("action");
        let from_status_raw: Option<String> = row.try_get("from_status").ok().flatten();
        let to_status_raw: String = row.get("to_status");

        histories.push(FacilityBookingHistoryDto {
            id: row.get("id"),
            tenant_id: row.get("tenant_id"),
            booking_id: row.get("booking_id"),
            actor_id: row.try_get("actor_id").ok().flatten(),
            actor_name: row.try_get("actor_name").ok().flatten(),
            actor_role: FacilityBookingActorRole::from_db(&actor_role_raw)?,
            action: FacilityBookingAction::from_db(&action_raw)?,
            from_status: from_status_raw
                .as_deref()
                .map(FacilityBookingStatus::from_db)
                .transpose()?,
            to_status: FacilityBookingStatus::from_db(&to_status_raw)?,
            reason: row.try_get("reason").ok().flatten(),
            created_at: ts_to_iso(row, "created_at"),
        });
    }

    Ok(histories)
}

async fn is_user_facility_manager(
    state: &AppState,
    tenant_id: &str,
    facility_id: &str,
    user_id: &str,
) -> Result<bool, AppError> {
    let exists: Option<i64> = sqlx::query_scalar(
        "SELECT 1 FROM `facility_managers`
         WHERE `tenant_id` = ? AND `facility_id` = ? AND `user_id` = ?
         LIMIT 1",
    )
    .bind(tenant_id)
    .bind(facility_id)
    .bind(user_id)
    .fetch_optional(&state.db)
    .await?;

    Ok(exists.is_some())
}

#[allow(clippy::too_many_arguments)]
async fn insert_booking_history_tx(
    tx: &mut sqlx::Transaction<'_, MySql>,
    tenant_id: &str,
    booking_id: &str,
    actor_id: &str,
    actor_role: FacilityBookingActorRole,
    action: FacilityBookingAction,
    from_status: Option<FacilityBookingStatus>,
    to_status: FacilityBookingStatus,
    reason: Option<&str>,
) -> Result<(), AppError> {
    let history_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `facility_booking_histories`
         (`id`, `tenant_id`, `booking_id`, `actor_id`, `actor_role`, `action`,
          `from_status`, `to_status`, `reason`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&history_id)
    .bind(tenant_id)
    .bind(booking_id)
    .bind(actor_id)
    .bind(actor_role.as_str())
    .bind(action.as_str())
    .bind(from_status.map(|s| s.as_str()))
    .bind(to_status.as_str())
    .bind(reason)
    .execute(&mut **tx)
    .await?;

    Ok(())
}

async fn resolve_actor_role_for_booking(
    tx: &mut sqlx::Transaction<'_, MySql>,
    tenant_id: &str,
    facility_id: &str,
    user_id: &str,
    is_admin: bool,
    force_admin_role: bool,
    action_label: &str,
) -> Result<FacilityBookingActorRole, AppError> {
    if force_admin_role {
        return Ok(FacilityBookingActorRole::Admin);
    }

    let is_manager = sqlx::query_scalar::<_, i64>(
        "SELECT 1 FROM `facility_managers`
         WHERE `tenant_id` = ? AND `facility_id` = ? AND `user_id` = ?
         LIMIT 1",
    )
    .bind(tenant_id)
    .bind(facility_id)
    .bind(user_id)
    .fetch_optional(&mut **tx)
    .await?
    .is_some();

    resolve_manager_or_admin_actor_role(is_manager, is_admin, action_label)
}

async fn approve_facility_booking_core(
    state: &AppState,
    tenant_id: &str,
    booking_id: &str,
    actor_id: &str,
    is_admin: bool,
    force_admin_role: bool,
    raw_note: Option<&str>,
) -> Result<FacilityBookingDto, AppError> {
    let note = validate_approve_note(raw_note)?;

    let mut tx = state.db.begin().await?;

    let facility_id: String = sqlx::query_scalar(
        "SELECT `facility_id` FROM `facility_bookings`
         WHERE `id` = ? AND `tenant_id` = ?
         LIMIT 1",
    )
    .bind(booking_id)
    .bind(tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("예약을 찾을 수 없습니다.".to_string()))?;

    let actor_role = resolve_actor_role_for_booking(
        &mut tx,
        tenant_id,
        &facility_id,
        actor_id,
        is_admin,
        force_admin_role,
        "승인",
    )
    .await?;

    // 부모 시설 행 FOR UPDATE 락 획득 후 예약 행 락 (생성 경로와 동일 락 순서 유지)
    let fac_status_raw: String = sqlx::query_scalar(
        "SELECT CAST(`status` AS CHAR) AS `status`
         FROM `facilities`
         WHERE `id` = ? AND `tenant_id` = ?
         FOR UPDATE",
    )
    .bind(&facility_id)
    .bind(tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("시설을 찾을 수 없습니다.".to_string()))?;
    let facility_status = FacilityStatus::from_db(&fac_status_raw)?;

    let booking_row = sqlx::query(
        "SELECT `start_at`, `end_at`, CAST(`status` AS CHAR) AS `status`
         FROM `facility_bookings`
         WHERE `id` = ? AND `tenant_id` = ?
         FOR UPDATE",
    )
    .bind(booking_id)
    .bind(tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("예약을 찾을 수 없습니다.".to_string()))?;

    let start_at: DateTime<Utc> = booking_row.get("start_at");
    let end_at: DateTime<Utc> = booking_row.get("end_at");
    let status_raw: String = booking_row.get("status");
    let current_status = FacilityBookingStatus::from_db(&status_raw)?;

    validate_approve_transition(current_status, facility_status)?;

    let conflict_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(1)
         FROM `facility_bookings`
         WHERE `tenant_id` = ?
           AND `facility_id` = ?
           AND `id` != ?
           AND `status` = 'APPROVED'
           AND `start_at` < ?
           AND `end_at` > ?",
    )
    .bind(tenant_id)
    .bind(&facility_id)
    .bind(booking_id)
    .bind(end_at)
    .bind(start_at)
    .fetch_one(&mut *tx)
    .await?;

    if conflict_count > 0 {
        return Err(AppError::Conflict(
            "동일 시간대에 이미 승인된 예약이 존재합니다.".to_string(),
        ));
    }

    let now = Utc::now();
    sqlx::query(
        "UPDATE `facility_bookings`
         SET `status` = 'APPROVED',
             `approved_by` = ?,
             `approved_at` = ?
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(actor_id)
    .bind(now)
    .bind(booking_id)
    .bind(tenant_id)
    .execute(&mut *tx)
    .await?;

    insert_booking_history_tx(
        &mut tx,
        tenant_id,
        booking_id,
        actor_id,
        actor_role,
        FacilityBookingAction::Approved,
        Some(current_status),
        FacilityBookingStatus::Approved,
        note.as_deref(),
    )
    .await?;

    tx.commit().await?;

    let updated =
        fetch_facility_booking_dto(state, tenant_id, booking_id, actor_id, is_admin).await?;

    let st_notify = state.clone();
    let tid_notify = tenant_id.to_string();
    let info = crate::services::facility_notifier::BookingApprovedNotification {
        booking_id: updated.id.clone(),
        facility_name: updated.facility_name.clone(),
        facility_location: updated.facility_location.clone(),
        title: updated.title.clone(),
        requester_id: updated.requester_id.clone(),
        approver_name: updated
            .approved_by_name
            .clone()
            .unwrap_or_else(|| "담당자".to_string()),
        start_at: updated.start_at.clone(),
        end_at: updated.end_at.clone(),
        timezone: updated.timezone.clone(),
    };
    tokio::spawn(async move {
        crate::services::facility_notifier::notify_booking_approved(st_notify, tid_notify, info)
            .await;
    });

    Ok(updated)
}

async fn reject_facility_booking_core(
    state: &AppState,
    tenant_id: &str,
    booking_id: &str,
    actor_id: &str,
    is_admin: bool,
    force_admin_role: bool,
    raw_reason: &str,
) -> Result<FacilityBookingDto, AppError> {
    let reject_reason = validate_reject_reason(raw_reason)?;

    let mut tx = state.db.begin().await?;

    let row = sqlx::query(
        "SELECT `facility_id`, CAST(`status` AS CHAR) AS `status`
         FROM `facility_bookings`
         WHERE `id` = ? AND `tenant_id` = ?
         FOR UPDATE",
    )
    .bind(booking_id)
    .bind(tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("예약을 찾을 수 없습니다.".to_string()))?;

    let facility_id: String = row.get("facility_id");
    let status_raw: String = row.get("status");
    let current_status = FacilityBookingStatus::from_db(&status_raw)?;

    let actor_role = resolve_actor_role_for_booking(
        &mut tx,
        tenant_id,
        &facility_id,
        actor_id,
        is_admin,
        force_admin_role,
        "반려",
    )
    .await?;

    validate_reject_transition(current_status)?;

    let now = Utc::now();
    sqlx::query(
        "UPDATE `facility_bookings`
         SET `status` = 'REJECTED',
             `rejected_by` = ?,
             `rejected_at` = ?,
             `reject_reason` = ?
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(actor_id)
    .bind(now)
    .bind(&reject_reason)
    .bind(booking_id)
    .bind(tenant_id)
    .execute(&mut *tx)
    .await?;

    insert_booking_history_tx(
        &mut tx,
        tenant_id,
        booking_id,
        actor_id,
        actor_role,
        FacilityBookingAction::Rejected,
        Some(current_status),
        FacilityBookingStatus::Rejected,
        Some(&reject_reason),
    )
    .await?;

    tx.commit().await?;

    let updated =
        fetch_facility_booking_dto(state, tenant_id, booking_id, actor_id, is_admin).await?;

    let st_notify = state.clone();
    let tid_notify = tenant_id.to_string();
    let info = crate::services::facility_notifier::BookingTerminatedNotification {
        kind: crate::services::facility_notifier::BookingTerminationKind::Rejected,
        booking_id: updated.id.clone(),
        facility_name: updated.facility_name.clone(),
        facility_location: updated.facility_location.clone(),
        title: updated.title.clone(),
        requester_id: updated.requester_id.clone(),
        actor_name: updated
            .rejected_by_name
            .clone()
            .unwrap_or_else(|| "담당자".to_string()),
        reason: updated.reject_reason.clone().unwrap_or(reject_reason),
        start_at: updated.start_at.clone(),
        end_at: updated.end_at.clone(),
        timezone: updated.timezone.clone(),
    };
    tokio::spawn(async move {
        crate::services::facility_notifier::notify_booking_terminated(st_notify, tid_notify, info)
            .await;
    });

    Ok(updated)
}

async fn force_cancel_facility_booking_core(
    state: &AppState,
    tenant_id: &str,
    booking_id: &str,
    actor_id: &str,
    is_admin: bool,
    force_admin_role: bool,
    raw_reason: &str,
) -> Result<FacilityBookingDto, AppError> {
    let cancel_reason = validate_cancel_reason(raw_reason)?;

    let mut tx = state.db.begin().await?;

    let row = sqlx::query(
        "SELECT `facility_id`, CAST(`status` AS CHAR) AS `status`
         FROM `facility_bookings`
         WHERE `id` = ? AND `tenant_id` = ?
         FOR UPDATE",
    )
    .bind(booking_id)
    .bind(tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("예약을 찾을 수 없습니다.".to_string()))?;

    let facility_id: String = row.get("facility_id");
    let status_raw: String = row.get("status");
    let current_status = FacilityBookingStatus::from_db(&status_raw)?;

    let actor_role = resolve_actor_role_for_booking(
        &mut tx,
        tenant_id,
        &facility_id,
        actor_id,
        is_admin,
        force_admin_role,
        "취소",
    )
    .await?;

    validate_force_cancel_transition(current_status)?;

    let now = Utc::now();
    sqlx::query(
        "UPDATE `facility_bookings`
         SET `status` = 'CANCELLED',
             `cancel_reason` = ?,
             `cancelled_by` = ?,
             `cancelled_at` = ?
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&cancel_reason)
    .bind(actor_id)
    .bind(now)
    .bind(booking_id)
    .bind(tenant_id)
    .execute(&mut *tx)
    .await?;

    insert_booking_history_tx(
        &mut tx,
        tenant_id,
        booking_id,
        actor_id,
        actor_role,
        FacilityBookingAction::Cancelled,
        Some(current_status),
        FacilityBookingStatus::Cancelled,
        Some(&cancel_reason),
    )
    .await?;

    tx.commit().await?;

    let updated =
        fetch_facility_booking_dto(state, tenant_id, booking_id, actor_id, is_admin).await?;

    if updated.requester_id != actor_id {
        let st_notify = state.clone();
        let tid_notify = tenant_id.to_string();
        let info = crate::services::facility_notifier::BookingTerminatedNotification {
            kind: crate::services::facility_notifier::BookingTerminationKind::Cancelled,
            booking_id: updated.id.clone(),
            facility_name: updated.facility_name.clone(),
            facility_location: updated.facility_location.clone(),
            title: updated.title.clone(),
            requester_id: updated.requester_id.clone(),
            actor_name: updated
                .cancelled_by_name
                .clone()
                .unwrap_or_else(|| "관리자".to_string()),
            reason: updated.cancel_reason.clone().unwrap_or(cancel_reason),
            start_at: updated.start_at.clone(),
            end_at: updated.end_at.clone(),
            timezone: updated.timezone.clone(),
        };
        tokio::spawn(async move {
            crate::services::facility_notifier::notify_booking_terminated(
                st_notify, tid_notify, info,
            )
            .await;
        });
    }

    Ok(updated)
}

// ==========================================
// Admin APIs — Facility Groups (/api/admin/facility-groups)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/admin/facility-groups",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(AdminFacilityGroupListQuery),
    responses((status = 200, description = "관리자 시설 그룹 목록 조회", body = Vec<FacilityGroupDto>))
)]
pub async fn admin_list_facility_groups(
    AdminUser(user): AdminUser,
    Query(query): Query<AdminFacilityGroupListQuery>,
    State(state): State<AppState>,
) -> Result<Json<Vec<FacilityGroupDto>>, AppError> {
    let include_inactive = query.include_inactive.unwrap_or(true);

    let mut qb = QueryBuilder::<MySql>::new(
        "SELECT fg.`id`, fg.`tenant_id`, fg.`name`, fg.`description`, fg.`icon`, fg.`color`,
                fg.`sort_order`, fg.`is_active`, fg.`allow_visitor_management`, fg.`created_by`, fg.`created_at`, fg.`updated_at`,
                (SELECT COUNT(*) FROM `facilities` f WHERE f.`group_id` = fg.`id` AND f.`tenant_id` = fg.`tenant_id`) AS `facility_count`
         FROM `facility_groups` fg
         WHERE fg.`tenant_id` = ",
    );
    qb.push_bind(&user.tenant_id);
    if !include_inactive {
        qb.push(" AND fg.`is_active` = TRUE");
    }
    qb.push(" ORDER BY fg.`sort_order` ASC, fg.`created_at` ASC");

    let rows = qb.build().fetch_all(&state.db).await?;
    let items = rows
        .into_iter()
        .map(|row| FacilityGroupDto {
            id: row.get("id"),
            tenant_id: row.get("tenant_id"),
            name: row.get("name"),
            description: row.try_get("description").ok().flatten(),
            icon: row.get("icon"),
            color: row.get("color"),
            sort_order: row.try_get("sort_order").unwrap_or(0),
            is_active: row.try_get("is_active").unwrap_or(true),
            allow_visitor_management: row.try_get("allow_visitor_management").unwrap_or(false),
            facility_count: row.try_get::<i64, _>("facility_count").ok(),
            created_by: row.try_get("created_by").ok().flatten(),
            created_at: ts_to_iso(&row, "created_at"),
            updated_at: ts_to_iso(&row, "updated_at"),
        })
        .collect();

    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/admin/facility-groups",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    request_body = CreateFacilityGroupRequest,
    responses((status = 201, description = "시설 그룹 생성 완료", body = FacilityGroupDto))
)]
pub async fn admin_create_facility_group(
    AdminUser(user): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<CreateFacilityGroupRequest>,
) -> Result<(StatusCode, Json<FacilityGroupDto>), AppError> {
    let name = validate_group_name(&body.name)?;

    let dup: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `facility_groups` WHERE `tenant_id` = ? AND `name` = ? LIMIT 1",
    )
    .bind(&user.tenant_id)
    .bind(&name)
    .fetch_optional(&state.db)
    .await?;
    if dup.is_some() {
        return Err(AppError::Conflict(
            "동일한 이름의 시설 그룹이 이미 존재합니다.".to_string(),
        ));
    }

    let description = normalize_opt_str(body.description);
    let icon = normalize_opt_str(body.icon).unwrap_or_else(|| "building-2".to_string());
    let color = normalize_opt_str(body.color).unwrap_or_else(|| "#0071e3".to_string());
    let is_active = body.is_active.unwrap_or(true);
    let allow_visitor_management = body.allow_visitor_management.unwrap_or(false);
    let sort_order = match body.sort_order {
        Some(v) => v,
        None => {
            let max_order: Option<i32> = sqlx::query_scalar(
                "SELECT MAX(`sort_order`) FROM `facility_groups` WHERE `tenant_id` = ?",
            )
            .bind(&user.tenant_id)
            .fetch_one(&state.db)
            .await?;
            max_order.map(|v| v + 1).unwrap_or(0)
        }
    };

    let group_id = uuid::Uuid::new_v4().to_string();
    let res = sqlx::query(
        "INSERT INTO `facility_groups` (`id`, `tenant_id`, `name`, `description`, `icon`, `color`, `sort_order`, `is_active`, `allow_visitor_management`, `created_by`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&group_id)
    .bind(&user.tenant_id)
    .bind(&name)
    .bind(&description)
    .bind(&icon)
    .bind(&color)
    .bind(sort_order)
    .bind(is_active)
    .bind(allow_visitor_management)
    .bind(&user.id)
    .execute(&state.db)
    .await;

    if let Err(err) = res {
        if is_duplicate_db_error(&err) {
            return Err(AppError::Conflict(
                "동일한 이름의 시설 그룹이 이미 존재합니다.".to_string(),
            ));
        }
        return Err(err.into());
    }

    let dto = fetch_facility_group_dto(&state, &user.tenant_id, &group_id).await?;
    Ok((StatusCode::CREATED, Json(dto)))
}

#[utoipa::path(
    patch,
    path = "/api/admin/facility-groups/{id}",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "시설 그룹 ID")),
    request_body = UpdateFacilityGroupRequest,
    responses((status = 200, description = "시설 그룹 수정 완료", body = FacilityGroupDto))
)]
pub async fn admin_update_facility_group(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<UpdateFacilityGroupRequest>,
) -> Result<Json<FacilityGroupDto>, AppError> {
    let existing = fetch_facility_group_dto(&state, &user.tenant_id, &id).await?;

    let name = match body.name {
        Some(raw) => {
            let n = validate_group_name(&raw)?;
            if n != existing.name {
                let dup: Option<String> = sqlx::query_scalar(
                    "SELECT `id` FROM `facility_groups` WHERE `tenant_id` = ? AND `name` = ? AND `id` != ? LIMIT 1",
                )
                .bind(&user.tenant_id)
                .bind(&n)
                .bind(&id)
                .fetch_optional(&state.db)
                .await?;
                if dup.is_some() {
                    return Err(AppError::Conflict(
                        "동일한 이름의 시설 그룹이 이미 존재합니다.".to_string(),
                    ));
                }
            }
            n
        }
        None => existing.name,
    };

    let description = match body.description {
        Some(d) => {
            let t = d.trim().to_string();
            if t.is_empty() { None } else { Some(t) }
        }
        None => existing.description,
    };
    let icon = normalize_opt_str(body.icon).unwrap_or(existing.icon);
    let color = normalize_opt_str(body.color).unwrap_or(existing.color);
    let sort_order = body.sort_order.unwrap_or(existing.sort_order);
    let is_active = body.is_active.unwrap_or(existing.is_active);
    let allow_visitor_management = body
        .allow_visitor_management
        .unwrap_or(existing.allow_visitor_management);

    let res = sqlx::query(
        "UPDATE `facility_groups`
         SET `name` = ?, `description` = ?, `icon` = ?, `color` = ?, `sort_order` = ?, `is_active` = ?, `allow_visitor_management` = ?
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&name)
    .bind(&description)
    .bind(&icon)
    .bind(&color)
    .bind(sort_order)
    .bind(is_active)
    .bind(allow_visitor_management)
    .bind(&id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await;

    if let Err(err) = res {
        if is_duplicate_db_error(&err) {
            return Err(AppError::Conflict(
                "동일한 이름의 시설 그룹이 이미 존재합니다.".to_string(),
            ));
        }
        return Err(err.into());
    }

    let dto = fetch_facility_group_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(dto))
}

#[utoipa::path(
    put,
    path = "/api/admin/facility-groups/reorder",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    request_body = ReorderFacilityGroupsRequest,
    responses((status = 204, description = "시설 그룹 정렬 순서 일괄 변경 완료"))
)]
pub async fn admin_reorder_facility_groups(
    AdminUser(user): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<ReorderFacilityGroupsRequest>,
) -> Result<StatusCode, AppError> {
    let mut tx = state.db.begin().await?;
    for (idx, group_id) in body.group_ids.iter().enumerate() {
        sqlx::query(
            "UPDATE `facility_groups` SET `sort_order` = ? WHERE `id` = ? AND `tenant_id` = ?",
        )
        .bind(idx as i32)
        .bind(group_id)
        .bind(&user.tenant_id)
        .execute(&mut *tx)
        .await?;
    }
    tx.commit().await?;
    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    delete,
    path = "/api/admin/facility-groups/{id}",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "시설 그룹 ID")),
    responses((status = 204, description = "시설 그룹 삭제 완료"))
)]
pub async fn admin_delete_facility_group(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let exists: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `facility_groups` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;

    if exists.is_none() {
        return Err(AppError::NotFound(
            "시설 그룹을 찾을 수 없습니다.".to_string(),
        ));
    }

    sqlx::query("DELETE FROM `facility_groups` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

// ==========================================
// Admin APIs — Facilities & Managers (/api/admin/facilities)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/admin/facilities",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(AdminFacilityListQuery),
    responses((status = 200, description = "관리자 시설 목록 조회 (페이징 및 필터)", body = FacilityListResponse))
)]
pub async fn admin_list_facilities(
    AdminUser(user): AdminUser,
    Query(query): Query<AdminFacilityListQuery>,
    State(state): State<AppState>,
) -> Result<Json<FacilityListResponse>, AppError> {
    let page = query.page.unwrap_or(1).max(1);
    let page_size = query.page_size.unwrap_or(20).clamp(1, 100);
    let offset = (page - 1) * page_size;

    let group_id = query
        .group_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let search = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let mut count_qb = QueryBuilder::<MySql>::new(
        "SELECT COUNT(*) FROM `facilities` f WHERE f.`tenant_id` = ",
    );
    count_qb.push_bind(&user.tenant_id);

    let mut list_qb = QueryBuilder::<MySql>::new(
        "SELECT f.`id`, f.`tenant_id`, f.`group_id`, fg.`name` AS `group_name`,
                f.`name`, f.`code`, f.`location`, f.`capacity`, f.`description`,
                f.`amenities_json`, f.`image_url`,
                CAST(f.`status` AS CHAR) AS `status`,
                CAST(f.`approval_policy` AS CHAR) AS `approval_policy`,
                f.`max_advance_days`, f.`max_duration_minutes`, f.`allow_recurring`,
                f.`operating_start_time`, f.`operating_end_time`, f.`sort_order`,
                f.`created_by`, f.`created_at`, f.`updated_at`,
                (SELECT COUNT(*) FROM `facility_managers` fm WHERE fm.`facility_id` = f.`id` AND fm.`tenant_id` = f.`tenant_id`) AS `manager_count`
         FROM `facilities` f
         LEFT JOIN `facility_groups` fg ON fg.`id` = f.`group_id` AND fg.`tenant_id` = f.`tenant_id`
         WHERE f.`tenant_id` = ",
    );
    list_qb.push_bind(&user.tenant_id);

    if let Some(ref gid) = group_id {
        count_qb.push(" AND f.`group_id` = ");
        count_qb.push_bind(gid);
        list_qb.push(" AND f.`group_id` = ");
        list_qb.push_bind(gid);
    }
    if let Some(status) = query.status {
        let s = status.as_str();
        count_qb.push(" AND f.`status` = ");
        count_qb.push_bind(s);
        list_qb.push(" AND f.`status` = ");
        list_qb.push_bind(s);
    }
    if let Some(policy) = query.approval_policy {
        let p = policy.as_str();
        count_qb.push(" AND f.`approval_policy` = ");
        count_qb.push_bind(p);
        list_qb.push(" AND f.`approval_policy` = ");
        list_qb.push_bind(p);
    }
    if let Some(ref pat) = search {
        count_qb.push(" AND (f.`name` LIKE ");
        count_qb.push_bind(pat);
        count_qb.push(" OR f.`code` LIKE ");
        count_qb.push_bind(pat);
        count_qb.push(" OR f.`location` LIKE ");
        count_qb.push_bind(pat);
        count_qb.push(")");

        list_qb.push(" AND (f.`name` LIKE ");
        list_qb.push_bind(pat);
        list_qb.push(" OR f.`code` LIKE ");
        list_qb.push_bind(pat);
        list_qb.push(" OR f.`location` LIKE ");
        list_qb.push_bind(pat);
        list_qb.push(")");
    }

    list_qb.push(" ORDER BY f.`sort_order` ASC, f.`created_at` ASC LIMIT ");
    list_qb.push_bind(page_size);
    list_qb.push(" OFFSET ");
    list_qb.push_bind(offset);

    let total: i64 = count_qb.build_query_scalar().fetch_one(&state.db).await?;
    let rows = list_qb.build().fetch_all(&state.db).await?;
    let mut items = Vec::with_capacity(rows.len());
    for row in &rows {
        items.push(row_to_facility_dto(row)?);
    }

    Ok(Json(FacilityListResponse {
        items,
        total,
        page,
        page_size,
    }))
}

#[utoipa::path(
    post,
    path = "/api/admin/facilities",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    request_body = CreateFacilityRequest,
    responses((status = 201, description = "시설 등록 완료", body = FacilityDetailDto))
)]
pub async fn admin_create_facility(
    AdminUser(user): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<CreateFacilityRequest>,
) -> Result<(StatusCode, Json<FacilityDetailDto>), AppError> {
    let name = validate_facility_name(&body.name)?;
    let code = validate_optional_code(body.code.as_deref())?;
    let group_id = normalize_opt_str(body.group_id);
    if let Some(ref gid) = group_id {
        verify_group_exists(&state, &user.tenant_id, gid).await?;
    }

    if let Some(ref c) = code {
        let dup: Option<String> = sqlx::query_scalar(
            "SELECT `id` FROM `facilities` WHERE `tenant_id` = ? AND `code` = ? LIMIT 1",
        )
        .bind(&user.tenant_id)
        .bind(c)
        .fetch_optional(&state.db)
        .await?;
        if dup.is_some() {
            return Err(AppError::Conflict(
                "동일한 시설 코드가 이미 존재합니다.".to_string(),
            ));
        }
    }

    let (operating_start_time, operating_end_time) = validate_operating_hours(
        body.operating_start_time.as_deref(),
        body.operating_end_time.as_deref(),
    )?;

    let status = body.status.unwrap_or(FacilityStatus::Active);
    let approval_policy = body.approval_policy.unwrap_or(FacilityApprovalPolicy::Instant);
    let managers = dedup_manager_inputs(body.managers.unwrap_or_default())?;
    validate_approval_managers_count(approval_policy, managers.len())?;

    let location = normalize_opt_str(body.location);
    let description = normalize_opt_str(body.description);
    let image_url = normalize_opt_str(body.image_url);
    let amenities = normalize_amenities(body.amenities);
    let amenities_json = serde_json::to_string(&amenities).unwrap_or_else(|_| "[]".to_string());
    let max_advance_days = body.max_advance_days.unwrap_or(30);
    let max_duration_minutes = body.max_duration_minutes.unwrap_or(240);
    let allow_recurring = body.allow_recurring.unwrap_or(false);
    let sort_order = match body.sort_order {
        Some(v) => v,
        None => {
            let max_order: Option<i32> = sqlx::query_scalar(
                "SELECT MAX(`sort_order`) FROM `facilities` WHERE `tenant_id` = ?",
            )
            .bind(&user.tenant_id)
            .fetch_one(&state.db)
            .await?;
            max_order.map(|v| v + 1).unwrap_or(0)
        }
    };

    let facility_id = uuid::Uuid::new_v4().to_string();
    let mut tx = state.db.begin().await?;

    verify_active_tenant_users(&mut tx, &user.tenant_id, &managers).await?;

    let res = sqlx::query(
        "INSERT INTO `facilities` (
            `id`, `tenant_id`, `group_id`, `name`, `code`, `location`, `capacity`,
            `description`, `amenities_json`, `image_url`, `status`, `approval_policy`,
            `max_advance_days`, `max_duration_minutes`, `allow_recurring`,
            `operating_start_time`, `operating_end_time`, `sort_order`, `created_by`
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&facility_id)
    .bind(&user.tenant_id)
    .bind(&group_id)
    .bind(&name)
    .bind(&code)
    .bind(&location)
    .bind(body.capacity)
    .bind(&description)
    .bind(&amenities_json)
    .bind(&image_url)
    .bind(status.as_str())
    .bind(approval_policy.as_str())
    .bind(max_advance_days)
    .bind(max_duration_minutes)
    .bind(allow_recurring)
    .bind(&operating_start_time)
    .bind(&operating_end_time)
    .bind(sort_order)
    .bind(&user.id)
    .execute(&mut *tx)
    .await;

    if let Err(err) = res {
        if is_duplicate_db_error(&err) {
            return Err(AppError::Conflict(
                "동일한 시설 코드가 이미 존재합니다.".to_string(),
            ));
        }
        return Err(err.into());
    }

    for (uid, receive_notifications) in managers {
        let fm_id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO `facility_managers` (`id`, `tenant_id`, `facility_id`, `user_id`, `receive_notifications`, `created_by`)
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&fm_id)
        .bind(&user.tenant_id)
        .bind(&facility_id)
        .bind(&uid)
        .bind(receive_notifications)
        .bind(&user.id)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    let detail = fetch_facility_detail_dto(&state, &user.tenant_id, &facility_id).await?;
    Ok((StatusCode::CREATED, Json(detail)))
}

#[utoipa::path(
    get,
    path = "/api/admin/facilities/{id}",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "시설 ID")),
    responses((status = 200, description = "시설 상세 및 담당자 목록 조회", body = FacilityDetailDto))
)]
pub async fn admin_get_facility(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<FacilityDetailDto>, AppError> {
    let detail = fetch_facility_detail_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(detail))
}

#[utoipa::path(
    patch,
    path = "/api/admin/facilities/{id}",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "시설 ID")),
    request_body = UpdateFacilityRequest,
    responses((status = 200, description = "시설 정보 수정 완료", body = FacilityDetailDto))
)]
pub async fn admin_update_facility(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<UpdateFacilityRequest>,
) -> Result<Json<FacilityDetailDto>, AppError> {
    let existing = fetch_facility_dto(&state, &user.tenant_id, &id).await?;

    let name = match body.name {
        Some(raw) => validate_facility_name(&raw)?,
        None => existing.name,
    };

    let code = match body.code {
        Some(raw) => {
            let c = validate_optional_code(Some(&raw))?;
            if let Some(ref code_val) = c {
                if existing.code.as_deref() != Some(code_val.as_str()) {
                    let dup: Option<String> = sqlx::query_scalar(
                        "SELECT `id` FROM `facilities` WHERE `tenant_id` = ? AND `code` = ? AND `id` != ? LIMIT 1",
                    )
                    .bind(&user.tenant_id)
                    .bind(code_val)
                    .bind(&id)
                    .fetch_optional(&state.db)
                    .await?;
                    if dup.is_some() {
                        return Err(AppError::Conflict(
                            "동일한 시설 코드가 이미 존재합니다.".to_string(),
                        ));
                    }
                }
            }
            c
        }
        None => existing.code,
    };

    let group_id = match body.group_id {
        Some(raw) => {
            let trimmed = raw.trim().to_string();
            if trimmed.is_empty() {
                None
            } else {
                verify_group_exists(&state, &user.tenant_id, &trimmed).await?;
                Some(trimmed)
            }
        }
        None => existing.group_id,
    };

    let next_start = match body.operating_start_time {
        Some(s) => {
            let t = s.trim().to_string();
            if t.is_empty() { None } else { Some(t) }
        }
        None => existing.operating_start_time,
    };
    let next_end = match body.operating_end_time {
        Some(e) => {
            let t = e.trim().to_string();
            if t.is_empty() { None } else { Some(t) }
        }
        None => existing.operating_end_time,
    };
    let (operating_start_time, operating_end_time) =
        validate_operating_hours(next_start.as_deref(), next_end.as_deref())?;

    let approval_policy = body.approval_policy.unwrap_or(existing.approval_policy);
    if approval_policy == FacilityApprovalPolicy::Approval {
        let manager_count: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM `facility_managers` WHERE `tenant_id` = ? AND `facility_id` = ?",
        )
        .bind(&user.tenant_id)
        .bind(&id)
        .fetch_one(&state.db)
        .await?;
        validate_approval_managers_count(approval_policy, manager_count as usize)?;
    }

    let location = match body.location {
        Some(l) => normalize_opt_str(Some(l)),
        None => existing.location,
    };
    let capacity = body.capacity.or(existing.capacity);
    let description = match body.description {
        Some(d) => normalize_opt_str(Some(d)),
        None => existing.description,
    };
    let amenities = match body.amenities {
        Some(list) => normalize_amenities(Some(list)),
        None => existing.amenities,
    };
    let amenities_json = serde_json::to_string(&amenities).unwrap_or_else(|_| "[]".to_string());
    let image_url = match body.image_url {
        Some(u) => normalize_opt_str(Some(u)),
        None => existing.image_url,
    };
    let status = body.status.unwrap_or(existing.status);
    let max_advance_days = body.max_advance_days.unwrap_or(existing.max_advance_days);
    let max_duration_minutes = body
        .max_duration_minutes
        .unwrap_or(existing.max_duration_minutes);
    let allow_recurring = body.allow_recurring.unwrap_or(existing.allow_recurring);
    let sort_order = body.sort_order.unwrap_or(existing.sort_order);

    let res = sqlx::query(
        "UPDATE `facilities`
         SET `group_id` = ?, `name` = ?, `code` = ?, `location` = ?, `capacity` = ?,
             `description` = ?, `amenities_json` = ?, `image_url` = ?, `status` = ?,
             `approval_policy` = ?, `max_advance_days` = ?, `max_duration_minutes` = ?,
             `allow_recurring` = ?, `operating_start_time` = ?, `operating_end_time` = ?,
             `sort_order` = ?
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&group_id)
    .bind(&name)
    .bind(&code)
    .bind(&location)
    .bind(capacity)
    .bind(&description)
    .bind(&amenities_json)
    .bind(&image_url)
    .bind(status.as_str())
    .bind(approval_policy.as_str())
    .bind(max_advance_days)
    .bind(max_duration_minutes)
    .bind(allow_recurring)
    .bind(&operating_start_time)
    .bind(&operating_end_time)
    .bind(sort_order)
    .bind(&id)
    .bind(&user.tenant_id)
    .execute(&state.db)
    .await;

    if let Err(err) = res {
        if is_duplicate_db_error(&err) {
            return Err(AppError::Conflict(
                "동일한 시설 코드가 이미 존재합니다.".to_string(),
            ));
        }
        return Err(err.into());
    }

    let detail = fetch_facility_detail_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(detail))
}

#[utoipa::path(
    delete,
    path = "/api/admin/facilities/{id}",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "시설 ID")),
    responses((status = 204, description = "시설 삭제 완료"))
)]
pub async fn admin_delete_facility(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<StatusCode, AppError> {
    let exists: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `facilities` WHERE `id` = ? AND `tenant_id` = ? LIMIT 1",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;

    if exists.is_none() {
        return Err(AppError::NotFound("시설을 찾을 수 없습니다.".to_string()));
    }

    let active_bookings: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM `facility_bookings`
         WHERE `tenant_id` = ? AND `facility_id` = ? AND `status` IN ('PENDING', 'APPROVED')",
    )
    .bind(&user.tenant_id)
    .bind(&id)
    .fetch_one(&state.db)
    .await?;

    if active_bookings > 0 {
        return Err(AppError::Conflict(
            "승인 대기(PENDING) 또는 확정(APPROVED) 상태의 예약이 남아 있어 시설을 삭제할 수 없습니다. 상태를 INACTIVE로 전환하세요."
                .to_string(),
        ));
    }

    sqlx::query("DELETE FROM `facilities` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&user.tenant_id)
        .execute(&state.db)
        .await?;

    Ok(StatusCode::NO_CONTENT)
}

#[utoipa::path(
    get,
    path = "/api/admin/facilities/{id}/managers",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "시설 ID")),
    responses((status = 200, description = "시설 담당자 목록 조회", body = Vec<FacilityManagerDto>))
)]
pub async fn admin_list_facility_managers(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<FacilityManagerDto>>, AppError> {
    let _ = fetch_facility_dto(&state, &user.tenant_id, &id).await?;
    let managers = fetch_facility_managers_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(managers))
}

#[utoipa::path(
    put,
    path = "/api/admin/facilities/{id}/managers",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "시설 ID")),
    request_body = SetFacilityManagersRequest,
    responses((status = 200, description = "시설 담당자 일괄 교체 완료", body = Vec<FacilityManagerDto>))
)]
pub async fn admin_set_facility_managers(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(body): Json<SetFacilityManagersRequest>,
) -> Result<Json<Vec<FacilityManagerDto>>, AppError> {
    let facility = fetch_facility_dto(&state, &user.tenant_id, &id).await?;
    let managers = dedup_manager_inputs(body.managers)?;
    validate_approval_managers_count(facility.approval_policy, managers.len())?;

    let mut tx = state.db.begin().await?;
    verify_active_tenant_users(&mut tx, &user.tenant_id, &managers).await?;

    sqlx::query("DELETE FROM `facility_managers` WHERE `tenant_id` = ? AND `facility_id` = ?")
        .bind(&user.tenant_id)
        .bind(&id)
        .execute(&mut *tx)
        .await?;

    for (uid, receive_notifications) in managers {
        let fm_id = uuid::Uuid::new_v4().to_string();
        sqlx::query(
            "INSERT INTO `facility_managers` (`id`, `tenant_id`, `facility_id`, `user_id`, `receive_notifications`, `created_by`)
             VALUES (?, ?, ?, ?, ?, ?)",
        )
        .bind(&fm_id)
        .bind(&user.tenant_id)
        .bind(&id)
        .bind(&uid)
        .bind(receive_notifications)
        .bind(&user.id)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;

    let updated = fetch_facility_managers_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(updated))
}

// ==========================================
// Desk APIs — Facility Groups, Facilities & Timeline (/api/desk/...)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/desk/facility-groups",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "활성 시설 그룹 목록 조회", body = Vec<FacilityGroupDto>))
)]
pub async fn desk_list_facility_groups(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<FacilityGroupDto>>, AppError> {
    let rows = sqlx::query(
        "SELECT fg.`id`, fg.`tenant_id`, fg.`name`, fg.`description`, fg.`icon`, fg.`color`,
                fg.`sort_order`, fg.`is_active`, fg.`allow_visitor_management`, fg.`created_by`, fg.`created_at`, fg.`updated_at`,
                (SELECT COUNT(*) FROM `facilities` f
                 WHERE f.`group_id` = fg.`id`
                   AND f.`tenant_id` = fg.`tenant_id`
                   AND f.`status` IN ('ACTIVE', 'MAINTENANCE')) AS `facility_count`
         FROM `facility_groups` fg
         WHERE fg.`tenant_id` = ? AND fg.`is_active` = TRUE
         ORDER BY fg.`sort_order` ASC, fg.`created_at` ASC",
    )
    .bind(&user.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|row| FacilityGroupDto {
            id: row.get("id"),
            tenant_id: row.get("tenant_id"),
            name: row.get("name"),
            description: row.try_get("description").ok().flatten(),
            icon: row.get("icon"),
            color: row.get("color"),
            sort_order: row.try_get("sort_order").unwrap_or(0),
            is_active: row.try_get("is_active").unwrap_or(true),
            allow_visitor_management: row.try_get("allow_visitor_management").unwrap_or(false),
            facility_count: row.try_get::<i64, _>("facility_count").ok(),
            created_by: row.try_get("created_by").ok().flatten(),
            created_at: ts_to_iso(&row, "created_at"),
            updated_at: ts_to_iso(&row, "updated_at"),
        })
        .collect();

    Ok(Json(items))
}

#[utoipa::path(
    get,
    path = "/api/desk/facilities",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    params(DeskFacilityListQuery),
    responses((status = 200, description = "예약 가능한 시설 목록 조회", body = Vec<FacilityDto>))
)]
pub async fn desk_list_facilities(
    user: AuthUser,
    Query(query): Query<DeskFacilityListQuery>,
    State(state): State<AppState>,
) -> Result<Json<Vec<FacilityDto>>, AppError> {
    if query.status == Some(FacilityStatus::Inactive) {
        return Ok(Json(Vec::new()));
    }

    let group_id = query
        .group_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let search = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let mut qb = QueryBuilder::<MySql>::new(
        "SELECT f.`id`, f.`tenant_id`, f.`group_id`, fg.`name` AS `group_name`,
                f.`name`, f.`code`, f.`location`, f.`capacity`, f.`description`,
                f.`amenities_json`, f.`image_url`,
                CAST(f.`status` AS CHAR) AS `status`,
                CAST(f.`approval_policy` AS CHAR) AS `approval_policy`,
                f.`max_advance_days`, f.`max_duration_minutes`, f.`allow_recurring`,
                f.`operating_start_time`, f.`operating_end_time`, f.`sort_order`,
                f.`created_by`, f.`created_at`, f.`updated_at`,
                (SELECT COUNT(*) FROM `facility_managers` fm
                 WHERE fm.`facility_id` = f.`id` AND fm.`tenant_id` = f.`tenant_id`) AS `manager_count`,
                EXISTS(SELECT 1 FROM `facility_managers` fm2
                       WHERE fm2.`facility_id` = f.`id`
                         AND fm2.`tenant_id` = f.`tenant_id`
                         AND fm2.`user_id` = ",
    );
    qb.push_bind(&user.id);
    qb.push(
        ") AS `is_manager`
         FROM `facilities` f
         LEFT JOIN `facility_groups` fg ON fg.`id` = f.`group_id` AND fg.`tenant_id` = f.`tenant_id`
         WHERE f.`tenant_id` = ",
    );
    qb.push_bind(&user.tenant_id);
    qb.push(" AND f.`status` IN ('ACTIVE', 'MAINTENANCE')");
    qb.push(" AND (f.`group_id` IS NULL OR fg.`is_active` = TRUE)");

    if let Some(ref gid) = group_id {
        qb.push(" AND f.`group_id` = ");
        qb.push_bind(gid);
    }
    if let Some(status) = query.status {
        qb.push(" AND f.`status` = ");
        qb.push_bind(status.as_str());
    }
    if let Some(ref pat) = search {
        qb.push(" AND (f.`name` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR f.`code` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR f.`location` LIKE ");
        qb.push_bind(pat);
        qb.push(")");
    }
    if query.only_manageable == Some(true) {
        qb.push(
            " AND EXISTS(SELECT 1 FROM `facility_managers` fm3
                         WHERE fm3.`facility_id` = f.`id`
                           AND fm3.`tenant_id` = f.`tenant_id`
                           AND fm3.`user_id` = ",
        );
        qb.push_bind(&user.id);
        qb.push(")");
    }

    qb.push(" ORDER BY f.`sort_order` ASC, f.`created_at` ASC");

    let rows = qb.build().fetch_all(&state.db).await?;
    let mut items = Vec::with_capacity(rows.len());
    for row in &rows {
        items.push(row_to_facility_dto(row)?);
    }

    Ok(Json(items))
}

#[utoipa::path(
    get,
    path = "/api/desk/facilities/{id}",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "시설 ID")),
    responses((status = 200, description = "시설 상세 정보 및 내 담당자 여부 조회", body = FacilityDetailDto))
)]
pub async fn desk_get_facility(
    user: AuthUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<FacilityDetailDto>, AppError> {
    let row = sqlx::query(
        "SELECT f.`id`, f.`tenant_id`, f.`group_id`, fg.`name` AS `group_name`,
                f.`name`, f.`code`, f.`location`, f.`capacity`, f.`description`,
                f.`amenities_json`, f.`image_url`,
                CAST(f.`status` AS CHAR) AS `status`,
                CAST(f.`approval_policy` AS CHAR) AS `approval_policy`,
                f.`max_advance_days`, f.`max_duration_minutes`, f.`allow_recurring`,
                f.`operating_start_time`, f.`operating_end_time`, f.`sort_order`,
                f.`created_by`, f.`created_at`, f.`updated_at`,
                (SELECT COUNT(*) FROM `facility_managers` fm
                 WHERE fm.`facility_id` = f.`id` AND fm.`tenant_id` = f.`tenant_id`) AS `manager_count`,
                EXISTS(SELECT 1 FROM `facility_managers` fm2
                       WHERE fm2.`facility_id` = f.`id`
                         AND fm2.`tenant_id` = f.`tenant_id`
                         AND fm2.`user_id` = ?) AS `is_manager`
         FROM `facilities` f
         LEFT JOIN `facility_groups` fg ON fg.`id` = f.`group_id` AND fg.`tenant_id` = f.`tenant_id`
         WHERE f.`id` = ?
           AND f.`tenant_id` = ?
           AND f.`status` IN ('ACTIVE', 'MAINTENANCE')
           AND (f.`group_id` IS NULL OR fg.`is_active` = TRUE)
         LIMIT 1",
    )
    .bind(&user.id)
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("시설을 찾을 수 없습니다.".to_string()))?;

    let facility = row_to_facility_dto(&row)?;
    let managers = fetch_facility_managers_dto(&state, &user.tenant_id, &id).await?;

    Ok(Json(FacilityDetailDto { facility, managers }))
}

#[utoipa::path(
    get,
    path = "/api/desk/facility-bookings/timeline",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    params(FacilityTimelineQuery),
    responses((status = 200, description = "지정 기간·시설/그룹의 예약 타임라인 조회", body = FacilityTimelineResponse))
)]
pub async fn desk_get_facility_timeline(
    user: AuthUser,
    Query(query): Query<FacilityTimelineQuery>,
    State(state): State<AppState>,
) -> Result<Json<FacilityTimelineResponse>, AppError> {
    let (start_dt, end_dt) = validate_timeline_range(&query.start_at, &query.end_at)?;

    let facility_id = query
        .facility_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let group_id = query
        .group_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let mut fac_qb = QueryBuilder::<MySql>::new(
        "SELECT f.`id`, f.`tenant_id`, f.`group_id`, fg.`name` AS `group_name`,
                f.`name`, f.`code`, f.`location`, f.`capacity`, f.`description`,
                f.`amenities_json`, f.`image_url`,
                CAST(f.`status` AS CHAR) AS `status`,
                CAST(f.`approval_policy` AS CHAR) AS `approval_policy`,
                f.`max_advance_days`, f.`max_duration_minutes`, f.`allow_recurring`,
                f.`operating_start_time`, f.`operating_end_time`, f.`sort_order`,
                f.`created_by`, f.`created_at`, f.`updated_at`,
                (SELECT COUNT(*) FROM `facility_managers` fm
                 WHERE fm.`facility_id` = f.`id` AND fm.`tenant_id` = f.`tenant_id`) AS `manager_count`,
                EXISTS(SELECT 1 FROM `facility_managers` fm2
                       WHERE fm2.`facility_id` = f.`id`
                         AND fm2.`tenant_id` = f.`tenant_id`
                         AND fm2.`user_id` = ",
    );
    fac_qb.push_bind(&user.id);
    fac_qb.push(
        ") AS `is_manager`
         FROM `facilities` f
         LEFT JOIN `facility_groups` fg ON fg.`id` = f.`group_id` AND fg.`tenant_id` = f.`tenant_id`
         WHERE f.`tenant_id` = ",
    );
    fac_qb.push_bind(&user.tenant_id);
    fac_qb.push(" AND f.`status` IN ('ACTIVE', 'MAINTENANCE')");
    fac_qb.push(" AND (f.`group_id` IS NULL OR fg.`is_active` = TRUE)");

    if let Some(ref fid) = facility_id {
        fac_qb.push(" AND f.`id` = ");
        fac_qb.push_bind(fid);
    }
    if let Some(ref gid) = group_id {
        fac_qb.push(" AND f.`group_id` = ");
        fac_qb.push_bind(gid);
    }
    fac_qb.push(" ORDER BY f.`sort_order` ASC, f.`created_at` ASC");

    let fac_rows = fac_qb.build().fetch_all(&state.db).await?;
    let mut facilities = Vec::with_capacity(fac_rows.len());
    for row in &fac_rows {
        facilities.push(row_to_facility_dto(row)?);
    }

    if facilities.is_empty() {
        return Ok(Json(FacilityTimelineResponse {
            start_at: start_dt.to_rfc3339(),
            end_at: end_dt.to_rfc3339(),
            facilities: Vec::new(),
        }));
    }

    let mut slot_qb = QueryBuilder::<MySql>::new(
        "SELECT fb.`id` AS `booking_id`, fb.`facility_id`, fb.`title`,
                fb.`requester_id`, u.`name` AS `requester_name`,
                fb.`start_at`, fb.`end_at`, CAST(fb.`status` AS CHAR) AS `status`
         FROM `facility_bookings` fb
         INNER JOIN `user` u ON u.`id` = fb.`requester_id` AND u.`tenant_id` = fb.`tenant_id`
         WHERE fb.`tenant_id` = ",
    );
    slot_qb.push_bind(&user.tenant_id);
    slot_qb.push(" AND fb.`status` IN ('APPROVED', 'PENDING')");
    slot_qb.push(" AND fb.`start_at` < ");
    slot_qb.push_bind(end_dt);
    slot_qb.push(" AND fb.`end_at` > ");
    slot_qb.push_bind(start_dt);
    slot_qb.push(" AND fb.`facility_id` IN (");
    let mut separated = slot_qb.separated(", ");
    for fac in &facilities {
        separated.push_bind(&fac.id);
    }
    separated.push_unseparated(") ORDER BY fb.`start_at` ASC, fb.`created_at` ASC");

    let slot_rows = slot_qb.build().fetch_all(&state.db).await?;
    let mut slots = Vec::with_capacity(slot_rows.len());
    for row in &slot_rows {
        let requester_id: String = row.get("requester_id");
        let status_raw: String = row.get("status");
        slots.push(FacilityTimelineSlotDto {
            booking_id: row.get("booking_id"),
            facility_id: row.get("facility_id"),
            title: row.get("title"),
            is_mine: requester_id == user.id,
            requester_id,
            requester_name: row.get("requester_name"),
            start_at: ts_to_iso(row, "start_at"),
            end_at: ts_to_iso(row, "end_at"),
            status: FacilityBookingStatus::from_db(&status_raw)?,
        });
    }

    let items = build_timeline_items(facilities, slots);

    Ok(Json(FacilityTimelineResponse {
        start_at: start_dt.to_rfc3339(),
        end_at: end_dt.to_rfc3339(),
        facilities: items,
    }))
}

#[utoipa::path(
    post,
    path = "/api/desk/facility-bookings",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    request_body = CreateFacilityBookingRequest,
    responses(
        (status = 201, description = "시설 예약 신청 성공", body = CreateFacilityBookingResponse),
        (status = 400, description = "입력값 또는 시설 예약 정책 위반"),
        (status = 404, description = "시설을 찾을 수 없음"),
        (status = 409, description = "선택한 시간대에 중복 예약 존재")
    )
)]
pub async fn desk_create_facility_booking(
    user: AuthUser,
    State(state): State<AppState>,
    Json(req): Json<CreateFacilityBookingRequest>,
) -> Result<(StatusCode, Json<CreateFacilityBookingResponse>), AppError> {
    let facility_id = req.facility_id.trim().to_string();
    if facility_id.is_empty() {
        return Err(AppError::BadRequest(
            "시설 ID(facilityId)는 필수입니다.".to_string(),
        ));
    }

    let title = validate_booking_title(&req.title)?;
    let purpose = normalize_opt_str(req.purpose);
    let timezone = validate_booking_timezone(req.timezone.as_deref())?;
    let recurrence_rule = normalize_opt_str(req.recurrence_rule);
    if let Some(ref rr) = recurrence_rule {
        if rr.chars().count() > 255 {
            return Err(AppError::BadRequest(
                "반복 규칙(recurrenceRule)은 255자 이내여야 합니다.".to_string(),
            ));
        }
    }

    let now = Utc::now();
    let (start_at, end_at) = parse_booking_time_range(&req.start_at, &req.end_at, now)?;

    let mut tx = state.db.begin().await?;

    // 부모 시설 행 비관적 락(FOR UPDATE) 획득으로 동일 시설에 대한 예약 생성 직렬화
    let fac_row = sqlx::query(
        "SELECT f.`id`, CAST(f.`status` AS CHAR) AS `status`,
                CAST(f.`approval_policy` AS CHAR) AS `approval_policy`,
                f.`max_advance_days`, f.`max_duration_minutes`, f.`allow_recurring`,
                f.`operating_start_time`, f.`operating_end_time`,
                fg.`is_active` AS `group_is_active`
         FROM `facilities` f
         LEFT JOIN `facility_groups` fg ON fg.`id` = f.`group_id` AND fg.`tenant_id` = f.`tenant_id`
         WHERE f.`id` = ? AND f.`tenant_id` = ?
         FOR UPDATE",
    )
    .bind(&facility_id)
    .bind(&user.tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("시설을 찾을 수 없습니다.".to_string()))?;

    let status_raw: String = fac_row.get("status");
    let policy_raw: String = fac_row.get("approval_policy");
    let fac_status = FacilityStatus::from_db(&status_raw)?;
    let approval_policy = FacilityApprovalPolicy::from_db(&policy_raw)?;
    let max_advance_days = fac_row.try_get::<u32, _>("max_advance_days").unwrap_or(30);
    let max_duration_minutes = fac_row
        .try_get::<u32, _>("max_duration_minutes")
        .unwrap_or(240);
    let allow_recurring = fac_row.try_get::<bool, _>("allow_recurring").unwrap_or(false);
    let op_start: Option<String> = fac_row.try_get("operating_start_time").ok().flatten();
    let op_end: Option<String> = fac_row.try_get("operating_end_time").ok().flatten();
    let group_is_active: Option<bool> = fac_row.try_get("group_is_active").ok().flatten();

    validate_facility_booking_policy(
        fac_status,
        group_is_active,
        max_advance_days,
        max_duration_minutes,
        allow_recurring,
        op_start.as_deref(),
        op_end.as_deref(),
        start_at,
        end_at,
        now,
        &timezone,
        recurrence_rule.is_some(),
    )?;

    // 반개구간 [start_at, end_at) 겹침 검사
    let conflict_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(1)
         FROM `facility_bookings`
         WHERE `tenant_id` = ?
           AND `facility_id` = ?
           AND `status` IN ('APPROVED', 'PENDING')
           AND `start_at` < ?
           AND `end_at` > ?",
    )
    .bind(&user.tenant_id)
    .bind(&facility_id)
    .bind(end_at)
    .bind(start_at)
    .fetch_one(&mut *tx)
    .await?;

    if conflict_count > 0 {
        return Err(AppError::Conflict(
            "선택한 시간대에 이미 예약이 존재합니다.".to_string(),
        ));
    }

    let booking_id = uuid::Uuid::new_v4().to_string();
    let initial_status = determine_initial_booking_status(approval_policy);
    let approved_at = (initial_status == FacilityBookingStatus::Approved).then_some(now);

    sqlx::query(
        "INSERT INTO `facility_bookings`
         (`id`, `tenant_id`, `facility_id`, `requester_id`, `title`, `purpose`, `attendee_count`,
          `start_at`, `end_at`, `timezone`, `status`, `recurrence_group_id`, `recurrence_rule`,
          `approved_by`, `approved_at`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, NULL, ?)",
    )
    .bind(&booking_id)
    .bind(&user.tenant_id)
    .bind(&facility_id)
    .bind(&user.id)
    .bind(&title)
    .bind(&purpose)
    .bind(req.attendee_count)
    .bind(start_at)
    .bind(end_at)
    .bind(&timezone)
    .bind(initial_status.as_str())
    .bind(&recurrence_rule)
    .bind(approved_at)
    .execute(&mut *tx)
    .await?;

    let history_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `facility_booking_histories`
         (`id`, `tenant_id`, `booking_id`, `actor_id`, `actor_role`, `action`,
          `from_status`, `to_status`, `reason`)
         VALUES (?, ?, ?, ?, 'REQUESTER', 'CREATED', NULL, ?, NULL)",
    )
    .bind(&history_id)
    .bind(&user.tenant_id)
    .bind(&booking_id)
    .bind(&user.id)
    .bind(initial_status.as_str())
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    let is_admin = is_tenant_admin_role(&user.role);
    let booking =
        fetch_facility_booking_dto(&state, &user.tenant_id, &booking_id, &user.id, is_admin)
            .await?;

    // 캘린더 일정 자동 연동 및 외부 참석자 방문 초대 자동 연동
    let loc_str = match booking.facility_location.as_deref().filter(|s| !s.trim().is_empty()) {
        Some(l) => format!("{} ({l})", booking.facility_name),
        None => booking.facility_name.clone(),
    };
    let cal_event_id = crate::services::cross_sync::create_calendar_event_linked(
        &state.db,
        &user.tenant_id,
        &user.id,
        &format!("[시설예약] {}", booking.title),
        booking.purpose.as_deref(),
        Some(&loc_str),
        start_at.naive_utc(),
        end_at.naive_utc(),
        Some(&booking.facility_id),
        Some(&booking.id),
    )
    .await;
    if let Some(ref eid) = cal_event_id {
        let _ = sqlx::query("UPDATE `facility_bookings` SET `calendar_event_id` = ? WHERE `id` = ?")
            .bind(eid)
            .bind(&booking.id)
            .execute(&state.db)
            .await;
    }
    if let Some(ext_atts) = req.external_attendees.as_ref().filter(|v| !v.is_empty()) {
        let seeds: Vec<crate::services::cross_sync::ExternalAttendeeSeed> = ext_atts
            .iter()
            .map(|a| crate::services::cross_sync::ExternalAttendeeSeed {
                name: a.name.clone(),
                email: a.email.clone(),
                phone: a.phone.clone(),
                company: a.company.clone(),
            })
            .collect();
        let created_invites = crate::services::cross_sync::create_visitor_invites_for_external_attendees(
            &state.db,
            &state.crypto,
            &user.tenant_id,
            &user.id,
            &booking.facility_id,
            Some(booking.title.as_str()),
            booking.purpose.as_deref().unwrap_or(&booking.title),
            start_at.naive_utc(),
            end_at.naive_utc(),
            cal_event_id.as_deref(),
            Some(&booking.id),
            &seeds,
        )
        .await;
        for (req_id, init_status, qr_token_id) in created_invites {
            let pass_url = crate::routes::visitor::issue_visitor_pass_token(
                &state.config.auth.jwt_secret,
                &req_id,
                &user.tenant_id,
                &qr_token_id,
                end_at.naive_utc(),
            )
            .ok()
            .map(|t| format!("/visitor/pass/{t}"));
            let st_notif = state.clone();
            tokio::spawn(async move {
                if init_status == "APPROVED" {
                    crate::services::visitor_notifier::notify_visitor_approved(st_notif, req_id, pass_url).await;
                } else {
                    crate::services::visitor_notifier::notify_visitor_invited(st_notif, req_id, pass_url).await;
                }
            });
        }
    }

    if booking.status == FacilityBookingStatus::Pending {
        let st_notify = state.clone();
        let tid_notify = user.tenant_id.clone();
        let info = crate::services::facility_notifier::ApprovalRequestNotification {
            booking_id: booking.id.clone(),
            facility_id: booking.facility_id.clone(),
            facility_name: booking.facility_name.clone(),
            facility_location: booking.facility_location.clone(),
            title: booking.title.clone(),
            purpose: booking.purpose.clone(),
            requester_name: booking.requester_name.clone(),
            start_at: booking.start_at.clone(),
            end_at: booking.end_at.clone(),
            timezone: booking.timezone.clone(),
        };
        tokio::spawn(async move {
            crate::services::facility_notifier::notify_approval_requested(
                st_notify, tid_notify, info,
            )
            .await;
        });
    }

    Ok((
        StatusCode::CREATED,
        Json(CreateFacilityBookingResponse {
            booking,
            created_count: 1,
            recurrence_group_id: None,
        }),
    ))
}

#[utoipa::path(
    get,
    path = "/api/desk/facility-bookings/my",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    params(MyFacilityBookingListQuery),
    responses((status = 200, description = "내 시설 예약 목록 조회", body = FacilityBookingListResponse))
)]
pub async fn desk_list_my_facility_bookings(
    user: AuthUser,
    Query(query): Query<MyFacilityBookingListQuery>,
    State(state): State<AppState>,
) -> Result<Json<FacilityBookingListResponse>, AppError> {
    let page = query.page.unwrap_or(1).max(1);
    let page_size = query.page_size.unwrap_or(20).clamp(1, 100);
    let offset = (page - 1) * page_size;

    let start_from = query
        .start_from
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| {
            DateTime::parse_from_rfc3339(s)
                .map(|dt| dt.with_timezone(&Utc))
                .map_err(|_| {
                    AppError::BadRequest(
                        "startFrom은 유효한 ISO 8601(RFC3339) 형식이어야 합니다.".to_string(),
                    )
                })
        })
        .transpose()?;

    let end_to = query
        .end_to
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| {
            DateTime::parse_from_rfc3339(s)
                .map(|dt| dt.with_timezone(&Utc))
                .map_err(|_| {
                    AppError::BadRequest(
                        "endTo는 유효한 ISO 8601(RFC3339) 형식이어야 합니다.".to_string(),
                    )
                })
        })
        .transpose()?;

    let mut count_qb = QueryBuilder::<MySql>::new(
        "SELECT COUNT(*) FROM `facility_bookings` fb WHERE fb.`tenant_id` = ",
    );
    count_qb.push_bind(&user.tenant_id);
    count_qb.push(" AND fb.`requester_id` = ");
    count_qb.push_bind(&user.id);

    if let Some(status) = query.status {
        count_qb.push(" AND fb.`status` = ");
        count_qb.push_bind(status.as_str());
    }
    if query.upcoming_only == Some(true) {
        count_qb.push(" AND fb.`end_at` > ");
        count_qb.push_bind(Utc::now());
    }
    if let Some(sf) = start_from {
        count_qb.push(" AND fb.`end_at` > ");
        count_qb.push_bind(sf);
    }
    if let Some(et) = end_to {
        count_qb.push(" AND fb.`start_at` < ");
        count_qb.push_bind(et);
    }

    let total: i64 = count_qb.build_query_scalar().fetch_one(&state.db).await?;

    let mut qb = QueryBuilder::<MySql>::new("SELECT ");
    qb.push(BOOKING_SELECT_COLUMNS);
    qb.push(
        ", EXISTS(SELECT 1 FROM `facility_managers` fm
                  WHERE fm.`tenant_id` = fb.`tenant_id`
                    AND fm.`facility_id` = fb.`facility_id`
                    AND fm.`user_id` = ",
    );
    qb.push_bind(&user.id);
    qb.push(") AS `is_facility_manager` ");
    qb.push(BOOKING_FROM_JOINS);
    qb.push(" WHERE fb.`tenant_id` = ");
    qb.push_bind(&user.tenant_id);
    qb.push(" AND fb.`requester_id` = ");
    qb.push_bind(&user.id);

    if let Some(status) = query.status {
        qb.push(" AND fb.`status` = ");
        qb.push_bind(status.as_str());
    }
    if query.upcoming_only == Some(true) {
        qb.push(" AND fb.`end_at` > ");
        qb.push_bind(Utc::now());
    }
    if let Some(sf) = start_from {
        qb.push(" AND fb.`end_at` > ");
        qb.push_bind(sf);
    }
    if let Some(et) = end_to {
        qb.push(" AND fb.`start_at` < ");
        qb.push_bind(et);
    }

    qb.push(" ORDER BY fb.`start_at` DESC, fb.`created_at` DESC LIMIT ");
    qb.push_bind(page_size);
    qb.push(" OFFSET ");
    qb.push_bind(offset);

    let rows = qb.build().fetch_all(&state.db).await?;
    let is_admin = is_tenant_admin_role(&user.role);
    let mut items = Vec::with_capacity(rows.len());
    for row in &rows {
        items.push(row_to_facility_booking_dto(row, &user.id, is_admin)?);
    }

    Ok(Json(FacilityBookingListResponse {
        items,
        total,
        page,
        page_size,
    }))
}

#[utoipa::path(
    get,
    path = "/api/desk/facility-bookings/{id}",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "예약 ID")),
    responses(
        (status = 200, description = "시설 예약 상세 조회", body = FacilityBookingDetailDto),
        (status = 403, description = "조회 권한 없음"),
        (status = 404, description = "예약을 찾을 수 없음")
    )
)]
pub async fn desk_get_facility_booking(
    user: AuthUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<FacilityBookingDetailDto>, AppError> {
    let is_admin = is_tenant_admin_role(&user.role);
    let booking =
        fetch_facility_booking_dto(&state, &user.tenant_id, &id, &user.id, is_admin).await?;

    let is_requester = booking.requester_id == user.id;
    let can_manage = booking.can_manage.unwrap_or(false);
    if !is_requester && !can_manage {
        return Err(AppError::Forbidden(
            "이 예약을 조회할 권한이 없습니다.".to_string(),
        ));
    }

    let histories = fetch_facility_booking_histories_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(FacilityBookingDetailDto { booking, histories }))
}

#[utoipa::path(
    get,
    path = "/api/desk/facility-bookings/{id}/histories",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "예약 ID")),
    responses(
        (status = 200, description = "시설 예약 상태 변경 이력 조회", body = Vec<FacilityBookingHistoryDto>),
        (status = 403, description = "조회 권한 없음"),
        (status = 404, description = "예약을 찾을 수 없음")
    )
)]
pub async fn desk_get_facility_booking_histories(
    user: AuthUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<FacilityBookingHistoryDto>>, AppError> {
    let row = sqlx::query(
        "SELECT `facility_id`, `requester_id`
         FROM `facility_bookings`
         WHERE `id` = ? AND `tenant_id` = ?
         LIMIT 1",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?
    .ok_or_else(|| AppError::NotFound("예약을 찾을 수 없습니다.".to_string()))?;

    let facility_id: String = row.get("facility_id");
    let requester_id: String = row.get("requester_id");
    let is_admin = is_tenant_admin_role(&user.role);

    if requester_id != user.id
        && !is_admin
        && !is_user_facility_manager(&state, &user.tenant_id, &facility_id, &user.id).await?
    {
        return Err(AppError::Forbidden(
            "이 예약의 이력을 조회할 권한이 없습니다.".to_string(),
        ));
    }

    let histories = fetch_facility_booking_histories_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(histories))
}

#[utoipa::path(
    post,
    path = "/api/desk/facility-bookings/{id}/cancel",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "예약 ID")),
    request_body = CancelFacilityBookingRequest,
    responses(
        (status = 200, description = "시설 예약 취소 성공", body = FacilityBookingDto),
        (status = 400, description = "취소 사유 누락/형식 오류"),
        (status = 403, description = "취소 권한 없음 또는 이미 시작된 확정 예약"),
        (status = 404, description = "예약을 찾을 수 없음"),
        (status = 409, description = "이미 반려되었거나 취소된 예약")
    )
)]
pub async fn desk_cancel_facility_booking(
    user: AuthUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(req): Json<CancelFacilityBookingRequest>,
) -> Result<Json<FacilityBookingDto>, AppError> {
    let cancel_reason = validate_cancel_reason(&req.cancel_reason)?;

    let mut tx = state.db.begin().await?;

    let row = sqlx::query(
        "SELECT `id`, `facility_id`, `requester_id`, `start_at`, CAST(`status` AS CHAR) AS `status`
         FROM `facility_bookings`
         WHERE `id` = ? AND `tenant_id` = ?
         FOR UPDATE",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&mut *tx)
    .await?
    .ok_or_else(|| AppError::NotFound("예약을 찾을 수 없습니다.".to_string()))?;

    let facility_id: String = row.get("facility_id");
    let requester_id: String = row.get("requester_id");
    let start_at: DateTime<Utc> = row.get("start_at");
    let status_raw: String = row.get("status");
    let current_status = FacilityBookingStatus::from_db(&status_raw)?;

    let is_requester = requester_id == user.id;
    let is_manager = sqlx::query_scalar::<_, i64>(
        "SELECT 1 FROM `facility_managers`
         WHERE `tenant_id` = ? AND `facility_id` = ? AND `user_id` = ?
         LIMIT 1",
    )
    .bind(&user.tenant_id)
    .bind(&facility_id)
    .bind(&user.id)
    .fetch_optional(&mut *tx)
    .await?
    .is_some();

    let now = Utc::now();
    let actor_role =
        validate_cancel_transition(current_status, is_requester, is_manager, start_at, now)?;

    sqlx::query(
        "UPDATE `facility_bookings`
         SET `status` = 'CANCELLED',
             `cancel_reason` = ?,
             `cancelled_by` = ?,
             `cancelled_at` = ?
         WHERE `id` = ? AND `tenant_id` = ?",
    )
    .bind(&cancel_reason)
    .bind(&user.id)
    .bind(now)
    .bind(&id)
    .bind(&user.tenant_id)
    .execute(&mut *tx)
    .await?;

    let history_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `facility_booking_histories`
         (`id`, `tenant_id`, `booking_id`, `actor_id`, `actor_role`, `action`,
          `from_status`, `to_status`, `reason`)
         VALUES (?, ?, ?, ?, ?, 'CANCELLED', ?, 'CANCELLED', ?)",
    )
    .bind(&history_id)
    .bind(&user.tenant_id)
    .bind(&id)
    .bind(&user.id)
    .bind(actor_role.as_str())
    .bind(current_status.as_str())
    .bind(&cancel_reason)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;

    let is_admin = is_tenant_admin_role(&user.role);
    let updated =
        fetch_facility_booking_dto(&state, &user.tenant_id, &id, &user.id, is_admin).await?;

    crate::services::cross_sync::cancel_linked_from_booking(
        &state.db,
        &user.tenant_id,
        &id,
        &format!("연동된 시설예약 취소 ({cancel_reason})"),
    )
    .await;

    if actor_role != FacilityBookingActorRole::Requester && updated.requester_id != user.id {
        let st_notify = state.clone();
        let tid_notify = user.tenant_id.clone();
        let info = crate::services::facility_notifier::BookingTerminatedNotification {
            kind: crate::services::facility_notifier::BookingTerminationKind::Cancelled,
            booking_id: updated.id.clone(),
            facility_name: updated.facility_name.clone(),
            facility_location: updated.facility_location.clone(),
            title: updated.title.clone(),
            requester_id: updated.requester_id.clone(),
            actor_name: updated
                .cancelled_by_name
                .clone()
                .unwrap_or_else(|| "담당자".to_string()),
            reason: updated.cancel_reason.clone().unwrap_or(cancel_reason),
            start_at: updated.start_at.clone(),
            end_at: updated.end_at.clone(),
            timezone: updated.timezone.clone(),
        };
        tokio::spawn(async move {
            crate::services::facility_notifier::notify_booking_terminated(
                st_notify, tid_notify, info,
            )
            .await;
        });
    }

    Ok(Json(updated))
}

// ==========================================
// Desk Manager APIs (/api/desk/facility-bookings/...)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/desk/facility-bookings/pending-approvals",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    params(PendingApprovalListQuery),
    responses((status = 200, description = "내가 담당자인 시설의 승인 대기 예약 목록 조회", body = FacilityBookingListResponse))
)]
pub async fn desk_list_pending_approvals(
    user: AuthUser,
    Query(query): Query<PendingApprovalListQuery>,
    State(state): State<AppState>,
) -> Result<Json<FacilityBookingListResponse>, AppError> {
    let page = query.page.unwrap_or(1).max(1);
    let page_size = query.page_size.unwrap_or(20).clamp(1, 100);
    let offset = (page - 1) * page_size;
    let facility_id = query
        .facility_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let mut count_qb = QueryBuilder::<MySql>::new(
        "SELECT COUNT(*)
         FROM `facility_bookings` fb
         WHERE fb.`tenant_id` = ",
    );
    count_qb.push_bind(&user.tenant_id);
    count_qb.push(" AND fb.`status` = 'PENDING' ");
    count_qb.push(
        "AND EXISTS(
            SELECT 1 FROM `facility_managers` fm
            WHERE fm.`tenant_id` = fb.`tenant_id`
              AND fm.`facility_id` = fb.`facility_id`
              AND fm.`user_id` = ",
    );
    count_qb.push_bind(&user.id);
    count_qb.push(")");

    if let Some(fid) = facility_id {
        count_qb.push(" AND fb.`facility_id` = ");
        count_qb.push_bind(fid);
    }

    let total: i64 = count_qb.build_query_scalar().fetch_one(&state.db).await?;

    let mut qb = QueryBuilder::<MySql>::new("SELECT ");
    qb.push(BOOKING_SELECT_COLUMNS);
    qb.push(", TRUE AS `is_facility_manager` ");
    qb.push(BOOKING_FROM_JOINS);
    qb.push(" WHERE fb.`tenant_id` = ");
    qb.push_bind(&user.tenant_id);
    qb.push(" AND fb.`status` = 'PENDING' ");
    qb.push(
        "AND EXISTS(
            SELECT 1 FROM `facility_managers` fm
            WHERE fm.`tenant_id` = fb.`tenant_id`
              AND fm.`facility_id` = fb.`facility_id`
              AND fm.`user_id` = ",
    );
    qb.push_bind(&user.id);
    qb.push(")");

    if let Some(fid) = facility_id {
        qb.push(" AND fb.`facility_id` = ");
        qb.push_bind(fid);
    }

    qb.push(" ORDER BY fb.`start_at` ASC, fb.`created_at` ASC LIMIT ");
    qb.push_bind(page_size);
    qb.push(" OFFSET ");
    qb.push_bind(offset);

    let rows = qb.build().fetch_all(&state.db).await?;
    let is_admin = is_tenant_admin_role(&user.role);
    let mut items = Vec::with_capacity(rows.len());
    for row in &rows {
        items.push(row_to_facility_booking_dto(row, &user.id, is_admin)?);
    }

    Ok(Json(FacilityBookingListResponse {
        items,
        total,
        page,
        page_size,
    }))
}

#[utoipa::path(
    post,
    path = "/api/desk/facility-bookings/{id}/approve",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "예약 ID")),
    request_body = Option<ApproveFacilityBookingRequest>,
    responses(
        (status = 200, description = "담당자/관리자 예약 승인 성공", body = FacilityBookingDto),
        (status = 400, description = "승인 불가능한 시설 상태 또는 메모 길이 초과"),
        (status = 403, description = "승인 권한 없음"),
        (status = 404, description = "예약을 찾을 수 없음"),
        (status = 409, description = "이미 처리된 예약이거나 승인된 예약과 시간 충돌")
    )
)]
pub async fn desk_approve_facility_booking(
    user: AuthUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    body: Option<Json<ApproveFacilityBookingRequest>>,
) -> Result<Json<FacilityBookingDto>, AppError> {
    let is_admin = is_tenant_admin_role(&user.role);
    let note = body.as_ref().and_then(|Json(b)| b.note.as_deref());
    let updated = approve_facility_booking_core(
        &state,
        &user.tenant_id,
        &id,
        &user.id,
        is_admin,
        false,
        note,
    )
    .await?;
    Ok(Json(updated))
}

#[utoipa::path(
    post,
    path = "/api/desk/facility-bookings/{id}/reject",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "예약 ID")),
    request_body = RejectFacilityBookingRequest,
    responses(
        (status = 200, description = "담당자/관리자 예약 반려 성공", body = FacilityBookingDto),
        (status = 400, description = "반려 사유 누락/형식 오류"),
        (status = 403, description = "반려 권한 없음"),
        (status = 404, description = "예약을 찾을 수 없음"),
        (status = 409, description = "이미 처리된 예약")
    )
)]
pub async fn desk_reject_facility_booking(
    user: AuthUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(req): Json<RejectFacilityBookingRequest>,
) -> Result<Json<FacilityBookingDto>, AppError> {
    let is_admin = is_tenant_admin_role(&user.role);
    let updated = reject_facility_booking_core(
        &state,
        &user.tenant_id,
        &id,
        &user.id,
        is_admin,
        false,
        &req.reject_reason,
    )
    .await?;
    Ok(Json(updated))
}

#[utoipa::path(
    post,
    path = "/api/desk/facility-bookings/{id}/manager-cancel",
    tag = "DeskFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "예약 ID")),
    request_body = CancelFacilityBookingRequest,
    responses(
        (status = 200, description = "담당자/관리자 예약 취소 성공", body = FacilityBookingDto),
        (status = 400, description = "취소 사유 누락/형식 오류"),
        (status = 403, description = "취소 권한 없음"),
        (status = 404, description = "예약을 찾을 수 없음"),
        (status = 409, description = "이미 반려되었거나 취소된 예약")
    )
)]
pub async fn desk_manager_cancel_facility_booking(
    user: AuthUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(req): Json<CancelFacilityBookingRequest>,
) -> Result<Json<FacilityBookingDto>, AppError> {
    let is_admin = is_tenant_admin_role(&user.role);
    let updated = force_cancel_facility_booking_core(
        &state,
        &user.tenant_id,
        &id,
        &user.id,
        is_admin,
        false,
        &req.cancel_reason,
    )
    .await?;
    Ok(Json(updated))
}

// ==========================================
// Admin APIs — Facility Bookings (/api/admin/facility-bookings)
// ==========================================

#[utoipa::path(
    get,
    path = "/api/admin/facility-bookings",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(AdminFacilityBookingListQuery),
    responses((status = 200, description = "관리자 테넌트 전체 시설 예약 목록 조회", body = FacilityBookingListResponse))
)]
pub async fn admin_list_facility_bookings(
    AdminUser(user): AdminUser,
    Query(query): Query<AdminFacilityBookingListQuery>,
    State(state): State<AppState>,
) -> Result<Json<FacilityBookingListResponse>, AppError> {
    let page = query.page.unwrap_or(1).max(1);
    let page_size = query.page_size.unwrap_or(20).clamp(1, 100);
    let offset = (page - 1) * page_size;

    let start_from = parse_optional_rfc3339(query.start_from.as_deref(), "startFrom")?;
    let end_to = parse_optional_rfc3339(query.end_to.as_deref(), "endTo")?;

    let facility_id = query
        .facility_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let group_id = query
        .group_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let requester_id = query
        .requester_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let search_pattern = query
        .search
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| format!("%{s}%"));

    let mut count_qb = QueryBuilder::<MySql>::new("SELECT COUNT(*) ");
    count_qb.push(BOOKING_FROM_JOINS);
    count_qb.push(" WHERE fb.`tenant_id` = ");
    count_qb.push_bind(&user.tenant_id);

    if let Some(fid) = facility_id {
        count_qb.push(" AND fb.`facility_id` = ");
        count_qb.push_bind(fid);
    }
    if let Some(gid) = group_id {
        count_qb.push(" AND f.`group_id` = ");
        count_qb.push_bind(gid);
    }
    if let Some(status) = query.status {
        count_qb.push(" AND fb.`status` = ");
        count_qb.push_bind(status.as_str());
    }
    if let Some(rid) = requester_id {
        count_qb.push(" AND fb.`requester_id` = ");
        count_qb.push_bind(rid);
    }
    if let Some(sf) = start_from {
        count_qb.push(" AND fb.`end_at` > ");
        count_qb.push_bind(sf);
    }
    if let Some(et) = end_to {
        count_qb.push(" AND fb.`start_at` < ");
        count_qb.push_bind(et);
    }
    if let Some(ref pat) = search_pattern {
        count_qb.push(" AND (fb.`title` LIKE ");
        count_qb.push_bind(pat);
        count_qb.push(" OR f.`name` LIKE ");
        count_qb.push_bind(pat);
        count_qb.push(" OR req.`name` LIKE ");
        count_qb.push_bind(pat);
        count_qb.push(")");
    }

    let total: i64 = count_qb.build_query_scalar().fetch_one(&state.db).await?;

    let mut qb = QueryBuilder::<MySql>::new("SELECT ");
    qb.push(BOOKING_SELECT_COLUMNS);
    qb.push(
        ", EXISTS(SELECT 1 FROM `facility_managers` fm
                  WHERE fm.`tenant_id` = fb.`tenant_id`
                    AND fm.`facility_id` = fb.`facility_id`
                    AND fm.`user_id` = ",
    );
    qb.push_bind(&user.id);
    qb.push(") AS `is_facility_manager` ");
    qb.push(BOOKING_FROM_JOINS);
    qb.push(" WHERE fb.`tenant_id` = ");
    qb.push_bind(&user.tenant_id);

    if let Some(fid) = facility_id {
        qb.push(" AND fb.`facility_id` = ");
        qb.push_bind(fid);
    }
    if let Some(gid) = group_id {
        qb.push(" AND f.`group_id` = ");
        qb.push_bind(gid);
    }
    if let Some(status) = query.status {
        qb.push(" AND fb.`status` = ");
        qb.push_bind(status.as_str());
    }
    if let Some(rid) = requester_id {
        qb.push(" AND fb.`requester_id` = ");
        qb.push_bind(rid);
    }
    if let Some(sf) = start_from {
        qb.push(" AND fb.`end_at` > ");
        qb.push_bind(sf);
    }
    if let Some(et) = end_to {
        qb.push(" AND fb.`start_at` < ");
        qb.push_bind(et);
    }
    if let Some(ref pat) = search_pattern {
        qb.push(" AND (fb.`title` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR f.`name` LIKE ");
        qb.push_bind(pat);
        qb.push(" OR req.`name` LIKE ");
        qb.push_bind(pat);
        qb.push(")");
    }

    qb.push(" ORDER BY fb.`start_at` DESC, fb.`created_at` DESC LIMIT ");
    qb.push_bind(page_size);
    qb.push(" OFFSET ");
    qb.push_bind(offset);

    let rows = qb.build().fetch_all(&state.db).await?;
    let mut items = Vec::with_capacity(rows.len());
    for row in &rows {
        items.push(row_to_facility_booking_dto(row, &user.id, true)?);
    }

    Ok(Json(FacilityBookingListResponse {
        items,
        total,
        page,
        page_size,
    }))
}

#[utoipa::path(
    get,
    path = "/api/admin/facility-bookings/{id}",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "예약 ID")),
    responses(
        (status = 200, description = "관리자 시설 예약 상세 조회", body = FacilityBookingDetailDto),
        (status = 404, description = "예약을 찾을 수 없음")
    )
)]
pub async fn admin_get_facility_booking(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<FacilityBookingDetailDto>, AppError> {
    let booking =
        fetch_facility_booking_dto(&state, &user.tenant_id, &id, &user.id, true).await?;
    let histories = fetch_facility_booking_histories_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(FacilityBookingDetailDto { booking, histories }))
}

#[utoipa::path(
    get,
    path = "/api/admin/facility-bookings/{id}/histories",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "예약 ID")),
    responses(
        (status = 200, description = "관리자 시설 예약 상태 변경 감사 이력 조회", body = Vec<FacilityBookingHistoryDto>),
        (status = 404, description = "예약을 찾을 수 없음")
    )
)]
pub async fn admin_get_facility_booking_histories(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Json<Vec<FacilityBookingHistoryDto>>, AppError> {
    let exists: Option<String> = sqlx::query_scalar(
        "SELECT `id` FROM `facility_bookings`
         WHERE `id` = ? AND `tenant_id` = ?
         LIMIT 1",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .fetch_optional(&state.db)
    .await?;

    if exists.is_none() {
        return Err(AppError::NotFound("예약을 찾을 수 없습니다.".to_string()));
    }

    let histories = fetch_facility_booking_histories_dto(&state, &user.tenant_id, &id).await?;
    Ok(Json(histories))
}

#[utoipa::path(
    post,
    path = "/api/admin/facility-bookings/{id}/approve",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "예약 ID")),
    request_body = Option<ApproveFacilityBookingRequest>,
    responses(
        (status = 200, description = "관리자 권한 예약 승인 성공", body = FacilityBookingDto),
        (status = 400, description = "승인 불가능한 시설 상태 또는 메모 길이 초과"),
        (status = 404, description = "예약을 찾을 수 없음"),
        (status = 409, description = "이미 처리된 예약이거나 승인된 예약과 시간 충돌")
    )
)]
pub async fn admin_approve_facility_booking(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    body: Option<Json<ApproveFacilityBookingRequest>>,
) -> Result<Json<FacilityBookingDto>, AppError> {
    let note = body.as_ref().and_then(|Json(b)| b.note.as_deref());
    let updated =
        approve_facility_booking_core(&state, &user.tenant_id, &id, &user.id, true, true, note)
            .await?;
    Ok(Json(updated))
}

#[utoipa::path(
    post,
    path = "/api/admin/facility-bookings/{id}/reject",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "예약 ID")),
    request_body = RejectFacilityBookingRequest,
    responses(
        (status = 200, description = "관리자 권한 예약 반려 성공", body = FacilityBookingDto),
        (status = 400, description = "반려 사유 누락/형식 오류"),
        (status = 404, description = "예약을 찾을 수 없음"),
        (status = 409, description = "이미 처리된 예약")
    )
)]
pub async fn admin_reject_facility_booking(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(req): Json<RejectFacilityBookingRequest>,
) -> Result<Json<FacilityBookingDto>, AppError> {
    let updated = reject_facility_booking_core(
        &state,
        &user.tenant_id,
        &id,
        &user.id,
        true,
        true,
        &req.reject_reason,
    )
    .await?;
    Ok(Json(updated))
}

#[utoipa::path(
    post,
    path = "/api/admin/facility-bookings/{id}/cancel",
    tag = "AdminFacility",
    security(("bearerAuth" = [])),
    params(("id" = String, Path, description = "예약 ID")),
    request_body = CancelFacilityBookingRequest,
    responses(
        (status = 200, description = "관리자 직권 예약 취소 성공", body = FacilityBookingDto),
        (status = 400, description = "취소 사유 누락/형식 오류"),
        (status = 404, description = "예약을 찾을 수 없음"),
        (status = 409, description = "이미 반려되었거나 취소된 예약")
    )
)]
pub async fn admin_cancel_facility_booking(
    AdminUser(user): AdminUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
    Json(req): Json<CancelFacilityBookingRequest>,
) -> Result<Json<FacilityBookingDto>, AppError> {
    let updated = force_cancel_facility_booking_core(
        &state,
        &user.tenant_id,
        &id,
        &user.id,
        true,
        true,
        &req.cancel_reason,
    )
    .await?;
    Ok(Json(updated))
}

// ==========================================
// Unit Tests
// ==========================================

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn test_validate_approval_managers_count() {
        // INSTANT allows 0 managers
        assert!(validate_approval_managers_count(FacilityApprovalPolicy::Instant, 0).is_ok());
        assert!(validate_approval_managers_count(FacilityApprovalPolicy::Instant, 2).is_ok());

        // APPROVAL rejects 0 managers with BadRequest
        let err = validate_approval_managers_count(FacilityApprovalPolicy::Approval, 0)
            .expect_err("APPROVAL with 0 managers must fail");
        assert!(matches!(err, AppError::BadRequest(_)));

        // APPROVAL allows >= 1 managers
        assert!(validate_approval_managers_count(FacilityApprovalPolicy::Approval, 1).is_ok());
        assert!(validate_approval_managers_count(FacilityApprovalPolicy::Approval, 3).is_ok());
    }

    #[test]
    fn test_validate_group_and_facility_names() {
        assert!(validate_group_name("   ").is_err());
        assert!(validate_group_name(&"a".repeat(101)).is_err());
        assert_eq!(validate_group_name("  회의실  ").unwrap(), "회의실");
        assert!(validate_group_name(&"가".repeat(100)).is_ok());

        assert!(validate_facility_name("").is_err());
        assert!(validate_facility_name(&"a".repeat(121)).is_err());
        assert_eq!(validate_facility_name(" 대회의실 A ").unwrap(), "대회의실 A");
    }

    #[test]
    fn test_validate_operating_hours() {
        assert_eq!(validate_operating_hours(None, None).unwrap(), (None, None));
        assert_eq!(
            validate_operating_hours(Some("  "), Some("")).unwrap(),
            (None, None)
        );
        assert!(validate_operating_hours(Some("09:00"), None).is_err());
        assert!(validate_operating_hours(None, Some("18:00")).is_err());
        assert!(validate_operating_hours(Some("24:00"), Some("25:00")).is_err());
        assert!(validate_operating_hours(Some("09:60"), Some("18:00")).is_err());
        assert!(validate_operating_hours(Some("9:00"), Some("18:00")).is_err());
        assert!(validate_operating_hours(Some("18:00"), Some("09:00")).is_err());
        assert!(validate_operating_hours(Some("09:00"), Some("09:00")).is_err());
        assert_eq!(
            validate_operating_hours(Some("09:00"), Some("18:00")).unwrap(),
            (Some("09:00".to_string()), Some("18:00".to_string()))
        );
    }

    #[test]
    fn test_dedup_manager_inputs() {
        let deduped = dedup_manager_inputs(vec![
            FacilityManagerInput {
                user_id: " u1 ".to_string(),
                receive_notifications: None,
            },
            FacilityManagerInput {
                user_id: "u1".to_string(),
                receive_notifications: Some(false),
            },
            FacilityManagerInput {
                user_id: "u2".to_string(),
                receive_notifications: Some(false),
            },
        ])
        .unwrap();
        assert_eq!(
            deduped,
            vec![("u1".to_string(), true), ("u2".to_string(), false)]
        );

        let err = dedup_manager_inputs(vec![FacilityManagerInput {
            user_id: "   ".to_string(),
            receive_notifications: None,
        }])
        .expect_err("empty user_id must fail");
        assert!(matches!(err, AppError::BadRequest(_)));
    }

    fn make_test_facility(id: &str, name: &str) -> FacilityDto {
        FacilityDto {
            id: id.to_string(),
            tenant_id: "t1".to_string(),
            group_id: Some("g1".to_string()),
            group_name: Some("회의실".to_string()),
            name: name.to_string(),
            code: None,
            location: None,
            capacity: Some(10),
            description: None,
            amenities: vec![],
            image_url: None,
            status: FacilityStatus::Active,
            approval_policy: FacilityApprovalPolicy::Instant,
            max_advance_days: 30,
            max_duration_minutes: 240,
            allow_recurring: false,
            operating_start_time: Some("09:00".to_string()),
            operating_end_time: Some("18:00".to_string()),
            sort_order: 0,
            manager_count: Some(1),
            is_manager: Some(false),
            created_by: None,
            created_at: "2026-12-11T00:00:00Z".to_string(),
            updated_at: "2026-12-11T00:00:00Z".to_string(),
        }
    }

    fn make_test_slot(
        booking_id: &str,
        facility_id: &str,
        requester_id: &str,
        status: FacilityBookingStatus,
    ) -> FacilityTimelineSlotDto {
        FacilityTimelineSlotDto {
            booking_id: booking_id.to_string(),
            facility_id: facility_id.to_string(),
            title: format!("Booking {booking_id}"),
            requester_id: requester_id.to_string(),
            requester_name: "Tester".to_string(),
            start_at: "2026-12-11T01:00:00Z".to_string(),
            end_at: "2026-12-11T02:00:00Z".to_string(),
            status,
            is_mine: requester_id == "u1",
        }
    }

    #[test]
    fn test_validate_timeline_range() {
        // Invalid RFC3339
        assert!(matches!(
            validate_timeline_range("2026-12-11", "2026-12-12T00:00:00Z"),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            validate_timeline_range("2026-12-11T00:00:00Z", "invalid"),
            Err(AppError::BadRequest(_))
        ));

        // startAt >= endAt
        assert!(matches!(
            validate_timeline_range("2026-12-11T09:00:00Z", "2026-12-11T09:00:00Z"),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            validate_timeline_range("2026-12-12T09:00:00Z", "2026-12-11T09:00:00Z"),
            Err(AppError::BadRequest(_))
        ));

        // > 31 days rejected
        assert!(matches!(
            validate_timeline_range("2026-12-01T00:00:00Z", "2027-01-01T00:00:01Z"),
            Err(AppError::BadRequest(_))
        ));

        // Exactly 31 days allowed
        let (s, e) =
            validate_timeline_range("2026-12-01T00:00:00Z", "2027-01-01T00:00:00Z").unwrap();
        assert_eq!(e - s, Duration::days(31));
    }

    #[test]
    fn test_timeline_status_and_overlap_filtering() {
        assert!(is_timeline_occupying_status(FacilityBookingStatus::Pending));
        assert!(is_timeline_occupying_status(FacilityBookingStatus::Approved));
        assert!(!is_timeline_occupying_status(FacilityBookingStatus::Rejected));
        assert!(!is_timeline_occupying_status(
            FacilityBookingStatus::Cancelled
        ));

        let w_start = DateTime::parse_from_rfc3339("2026-12-11T09:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let w_end = DateTime::parse_from_rfc3339("2026-12-11T18:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let before_touch = DateTime::parse_from_rfc3339("2026-12-11T08:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let after_touch = DateTime::parse_from_rfc3339("2026-12-11T19:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let mid = DateTime::parse_from_rfc3339("2026-12-11T12:00:00Z")
            .unwrap()
            .with_timezone(&Utc);

        // Touching boundaries do not overlap
        assert!(!intervals_overlap(before_touch, w_start, w_start, w_end));
        assert!(!intervals_overlap(w_end, after_touch, w_start, w_end));
        // Overlapping intervals
        assert!(intervals_overlap(before_touch, mid, w_start, w_end));
        assert!(intervals_overlap(mid, after_touch, w_start, w_end));
        assert!(intervals_overlap(before_touch, after_touch, w_start, w_end));
    }

    #[test]
    fn test_build_timeline_items_groups_and_filters_statuses() {
        let facilities = vec![
            make_test_facility("f1", "대회의실"),
            make_test_facility("f2", "소회의실"),
        ];
        let slots = vec![
            make_test_slot("b1", "f1", "u1", FacilityBookingStatus::Approved),
            make_test_slot("b2", "f1", "u2", FacilityBookingStatus::Pending),
            make_test_slot("b3", "f1", "u1", FacilityBookingStatus::Rejected),
            make_test_slot("b4", "f2", "u2", FacilityBookingStatus::Cancelled),
        ];

        let items = build_timeline_items(facilities, slots);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].facility.id, "f1");
        assert_eq!(items[0].slots.len(), 2);
        assert_eq!(items[0].slots[0].booking_id, "b1");
        assert!(items[0].slots[0].is_mine);
        assert_eq!(items[0].slots[1].booking_id, "b2");
        assert!(!items[0].slots[1].is_mine);

        assert_eq!(items[1].facility.id, "f2");
        assert!(items[1].slots.is_empty());
    }

    #[test]
    fn test_validate_booking_title_and_cancel_reason_and_timezone() {
        assert!(matches!(
            validate_booking_title("   "),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            validate_booking_title(&"a".repeat(201)),
            Err(AppError::BadRequest(_))
        ));
        assert_eq!(validate_booking_title("  주간 회의  ").unwrap(), "주간 회의");
        assert!(validate_booking_title(&"가".repeat(200)).is_ok());

        assert!(matches!(
            validate_cancel_reason(""),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            validate_cancel_reason("   \t\n "),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            validate_cancel_reason(&"x".repeat(501)),
            Err(AppError::BadRequest(_))
        ));
        assert_eq!(
            validate_cancel_reason("  일정 변경으로 취소  ").unwrap(),
            "일정 변경으로 취소"
        );
        assert!(validate_cancel_reason(&"가".repeat(500)).is_ok());

        assert_eq!(validate_booking_timezone(None).unwrap(), "Asia/Seoul");
        assert_eq!(validate_booking_timezone(Some("  ")).unwrap(), "Asia/Seoul");
        assert_eq!(validate_booking_timezone(Some(" UTC ")).unwrap(), "UTC");
        assert!(matches!(
            validate_booking_timezone(Some(&"a".repeat(51))),
            Err(AppError::BadRequest(_))
        ));
    }

    #[test]
    fn test_parse_booking_time_range() {
        let now = DateTime::parse_from_rfc3339("2026-12-11T02:00:00Z")
            .unwrap()
            .with_timezone(&Utc);

        // Invalid format
        assert!(matches!(
            parse_booking_time_range("2026-12-11", "2026-12-11T04:00:00Z", now),
            Err(AppError::BadRequest(_))
        ));

        // startAt >= endAt
        assert!(matches!(
            parse_booking_time_range("2026-12-11T04:00:00Z", "2026-12-11T04:00:00Z", now),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            parse_booking_time_range("2026-12-11T05:00:00Z", "2026-12-11T04:00:00Z", now),
            Err(AppError::BadRequest(_))
        ));

        // Past or equal to now
        assert!(matches!(
            parse_booking_time_range("2026-12-11T01:00:00Z", "2026-12-11T03:00:00Z", now),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            parse_booking_time_range("2026-12-11T02:00:00Z", "2026-12-11T03:00:00Z", now),
            Err(AppError::BadRequest(_))
        ));

        // Valid future range
        let (s, e) =
            parse_booking_time_range("2026-12-11T03:00:00Z", "2026-12-11T04:30:00Z", now)
                .unwrap();
        assert_eq!(e - s, Duration::minutes(90));
    }

    #[test]
    fn test_validate_facility_booking_policy() {
        // 2026-12-11 09:30 KST = 2026-12-11 00:30 UTC
        let now = DateTime::parse_from_rfc3339("2026-12-11T00:30:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let valid_start = DateTime::parse_from_rfc3339("2026-12-11T10:00:00+09:00")
            .unwrap()
            .with_timezone(&Utc);
        let valid_end = DateTime::parse_from_rfc3339("2026-12-11T12:00:00+09:00")
            .unwrap()
            .with_timezone(&Utc);

        // Happy path
        assert!(validate_facility_booking_policy(
            FacilityStatus::Active,
            Some(true),
            30,
            240,
            false,
            Some("09:00"),
            Some("18:00"),
            valid_start,
            valid_end,
            now,
            "Asia/Seoul",
            false,
        )
        .is_ok());

        // MAINTENANCE / INACTIVE / inactive group
        assert!(matches!(
            validate_facility_booking_policy(
                FacilityStatus::Maintenance,
                Some(true),
                30,
                240,
                false,
                Some("09:00"),
                Some("18:00"),
                valid_start,
                valid_end,
                now,
                "Asia/Seoul",
                false,
            ),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            validate_facility_booking_policy(
                FacilityStatus::Active,
                Some(false),
                30,
                240,
                false,
                Some("09:00"),
                Some("18:00"),
                valid_start,
                valid_end,
                now,
                "Asia/Seoul",
                false,
            ),
            Err(AppError::BadRequest(_))
        ));

        // max_advance_days = 0 (same-day only)
        let next_day_start = DateTime::parse_from_rfc3339("2026-12-12T10:00:00+09:00")
            .unwrap()
            .with_timezone(&Utc);
        let next_day_end = DateTime::parse_from_rfc3339("2026-12-12T11:00:00+09:00")
            .unwrap()
            .with_timezone(&Utc);
        assert!(matches!(
            validate_facility_booking_policy(
                FacilityStatus::Active,
                None,
                0,
                240,
                false,
                None,
                None,
                next_day_start,
                next_day_end,
                now,
                "Asia/Seoul",
                false,
            ),
            Err(AppError::BadRequest(_))
        ));

        // max_advance_days = 7 exceeded
        let far_start = now + Duration::days(8);
        let far_end = far_start + Duration::hours(1);
        assert!(matches!(
            validate_facility_booking_policy(
                FacilityStatus::Active,
                None,
                7,
                240,
                false,
                None,
                None,
                far_start,
                far_end,
                now,
                "Asia/Seoul",
                false,
            ),
            Err(AppError::BadRequest(_))
        ));

        // max_duration_minutes = 60 exceeded (120 mins)
        assert!(matches!(
            validate_facility_booking_policy(
                FacilityStatus::Active,
                None,
                30,
                60,
                false,
                None,
                None,
                valid_start,
                valid_end,
                now,
                "Asia/Seoul",
                false,
            ),
            Err(AppError::BadRequest(_))
        ));

        // Outside operating hours (17:00 ~ 19:00 vs 09:00 ~ 18:00)
        let late_start = DateTime::parse_from_rfc3339("2026-12-11T17:00:00+09:00")
            .unwrap()
            .with_timezone(&Utc);
        let late_end = DateTime::parse_from_rfc3339("2026-12-11T19:00:00+09:00")
            .unwrap()
            .with_timezone(&Utc);
        assert!(matches!(
            validate_facility_booking_policy(
                FacilityStatus::Active,
                None,
                30,
                240,
                false,
                Some("09:00"),
                Some("18:00"),
                late_start,
                late_end,
                now,
                "Asia/Seoul",
                false,
            ),
            Err(AppError::BadRequest(_))
        ));

        // Recurring not allowed
        assert!(matches!(
            validate_facility_booking_policy(
                FacilityStatus::Active,
                None,
                30,
                240,
                false,
                None,
                None,
                valid_start,
                valid_end,
                now,
                "Asia/Seoul",
                true,
            ),
            Err(AppError::BadRequest(_))
        ));
    }

    #[test]
    fn test_initial_booking_status_and_cancel_transitions() {
        assert_eq!(
            determine_initial_booking_status(FacilityApprovalPolicy::Instant),
            FacilityBookingStatus::Approved
        );
        assert_eq!(
            determine_initial_booking_status(FacilityApprovalPolicy::Approval),
            FacilityBookingStatus::Pending
        );

        let now = DateTime::parse_from_rfc3339("2026-12-11T05:00:00Z")
            .unwrap()
            .with_timezone(&Utc);
        let future_start = now + Duration::hours(2);
        let past_start = now - Duration::minutes(10);

        // Unauthorized user
        assert!(matches!(
            validate_cancel_transition(
                FacilityBookingStatus::Pending,
                false,
                false,
                future_start,
                now
            ),
            Err(AppError::Forbidden(_))
        ));

        // Terminal states
        assert!(matches!(
            validate_cancel_transition(
                FacilityBookingStatus::Rejected,
                true,
                false,
                future_start,
                now
            ),
            Err(AppError::Conflict(_))
        ));
        assert!(matches!(
            validate_cancel_transition(
                FacilityBookingStatus::Cancelled,
                true,
                true,
                future_start,
                now
            ),
            Err(AppError::Conflict(_))
        ));

        // Requester cancelling PENDING (even if past_start) and future APPROVED
        assert_eq!(
            validate_cancel_transition(
                FacilityBookingStatus::Pending,
                true,
                false,
                past_start,
                now
            )
            .unwrap(),
            FacilityBookingActorRole::Requester
        );
        assert_eq!(
            validate_cancel_transition(
                FacilityBookingStatus::Approved,
                true,
                false,
                future_start,
                now
            )
            .unwrap(),
            FacilityBookingActorRole::Requester
        );

        // Requester cannot cancel already-started APPROVED
        assert!(matches!(
            validate_cancel_transition(
                FacilityBookingStatus::Approved,
                true,
                false,
                past_start,
                now
            ),
            Err(AppError::Forbidden(_))
        ));

        // Facility manager can cancel started APPROVED
        assert_eq!(
            validate_cancel_transition(
                FacilityBookingStatus::Approved,
                false,
                true,
                past_start,
                now
            )
            .unwrap(),
            FacilityBookingActorRole::FacilityManager
        );
    }

    #[test]
    fn test_validate_reject_reason_and_approve_note() {
        assert!(matches!(
            validate_reject_reason(""),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            validate_reject_reason("   \t\n "),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            validate_reject_reason(&"가".repeat(501)),
            Err(AppError::BadRequest(_))
        ));
        assert_eq!(
            validate_reject_reason("  정기 점검 일정 중복  ").unwrap(),
            "정기 점검 일정 중복"
        );
        assert!(validate_reject_reason(&"가".repeat(500)).is_ok());

        // RejectFacilityBookingRequest accepts both rejectReason and cancelReason alias
        let req1: RejectFacilityBookingRequest =
            serde_json::from_str(r#"{"rejectReason":"회의실 점검"}"#).unwrap();
        assert_eq!(req1.reject_reason, "회의실 점검");
        let req2: RejectFacilityBookingRequest =
            serde_json::from_str(r#"{"cancelReason":"대체 호실 배정"}"#).unwrap();
        assert_eq!(req2.reject_reason, "대체 호실 배정");

        assert_eq!(validate_approve_note(None).unwrap(), None);
        assert_eq!(validate_approve_note(Some("   ")).unwrap(), None);
        assert_eq!(
            validate_approve_note(Some("  승인 완료  ")).unwrap(),
            Some("승인 완료".to_string())
        );
        assert!(matches!(
            validate_approve_note(Some(&"a".repeat(501))),
            Err(AppError::BadRequest(_))
        ));
    }

    #[test]
    fn test_manager_or_admin_authorization_and_transitions() {
        // Neither manager nor admin -> Forbidden
        assert!(matches!(
            resolve_manager_or_admin_actor_role(false, false, "승인"),
            Err(AppError::Forbidden(_))
        ));
        assert_eq!(
            resolve_manager_or_admin_actor_role(true, false, "승인").unwrap(),
            FacilityBookingActorRole::FacilityManager
        );
        assert_eq!(
            resolve_manager_or_admin_actor_role(true, true, "승인").unwrap(),
            FacilityBookingActorRole::FacilityManager
        );
        assert_eq!(
            resolve_manager_or_admin_actor_role(false, true, "승인").unwrap(),
            FacilityBookingActorRole::Admin
        );

        // Approve transitions
        assert!(
            validate_approve_transition(FacilityBookingStatus::Pending, FacilityStatus::Active)
                .is_ok()
        );
        assert!(matches!(
            validate_approve_transition(FacilityBookingStatus::Pending, FacilityStatus::Maintenance),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            validate_approve_transition(FacilityBookingStatus::Pending, FacilityStatus::Inactive),
            Err(AppError::BadRequest(_))
        ));
        for terminal_or_approved in [
            FacilityBookingStatus::Approved,
            FacilityBookingStatus::Rejected,
            FacilityBookingStatus::Cancelled,
        ] {
            assert!(matches!(
                validate_approve_transition(terminal_or_approved, FacilityStatus::Active),
                Err(AppError::Conflict(_))
            ));
        }

        // Reject transitions
        assert!(validate_reject_transition(FacilityBookingStatus::Pending).is_ok());
        for non_pending in [
            FacilityBookingStatus::Approved,
            FacilityBookingStatus::Rejected,
            FacilityBookingStatus::Cancelled,
        ] {
            assert!(matches!(
                validate_reject_transition(non_pending),
                Err(AppError::Conflict(_))
            ));
        }

        // Force-cancel transitions (manager-cancel & admin cancel)
        assert!(validate_force_cancel_transition(FacilityBookingStatus::Pending).is_ok());
        assert!(validate_force_cancel_transition(FacilityBookingStatus::Approved).is_ok());
        assert!(matches!(
            validate_force_cancel_transition(FacilityBookingStatus::Rejected),
            Err(AppError::Conflict(_))
        ));
        assert!(matches!(
            validate_force_cancel_transition(FacilityBookingStatus::Cancelled),
            Err(AppError::Conflict(_))
        ));
    }

    // ==========================================
    // FAC-15: Concurrency, Permission Guards & Data Integrity Tests
    // ==========================================

    #[tokio::test]
    async fn test_concurrent_booking_mutex_serialization_prevents_double_booking() {
        use std::collections::HashMap;
        use std::sync::Arc;
        use tokio::sync::{Barrier, Mutex};

        type Slot = (DateTime<Utc>, DateTime<Utc>);
        let facility_locks: Arc<Mutex<HashMap<String, Arc<Mutex<Vec<Slot>>>>>> =
            Arc::new(Mutex::new(HashMap::new()));

        {
            let mut map = facility_locks.lock().await;
            map.insert("fac-1".to_string(), Arc::new(Mutex::new(Vec::new())));
            map.insert("fac-2".to_string(), Arc::new(Mutex::new(Vec::new())));
        }

        async fn try_book_serialized(
            locks: Arc<Mutex<HashMap<String, Arc<Mutex<Vec<Slot>>>>>>,
            facility_id: &str,
            start_at: DateTime<Utc>,
            end_at: DateTime<Utc>,
        ) -> Result<(), AppError> {
            let fac_lock = {
                let map = locks.lock().await;
                map.get(facility_id)
                    .cloned()
                    .ok_or_else(|| AppError::NotFound("시설 없음".to_string()))?
            };
            let mut bookings = fac_lock.lock().await;
            // Yield inside critical section to stress-test serialization
            tokio::task::yield_now().await;
            let has_overlap = bookings
                .iter()
                .any(|(s, e)| *s < end_at && *e > start_at);
            if has_overlap {
                return Err(AppError::Conflict(
                    "선택한 시간대에 이미 예약이 존재합니다.".to_string(),
                ));
            }
            bookings.push((start_at, end_at));
            Ok(())
        }

        let base = Utc::now() + Duration::days(1);
        let t10 = base;
        let t11 = base + Duration::hours(1);
        let t09 = base - Duration::hours(1);
        let t12 = base + Duration::hours(2);
        let t1030 = base + Duration::minutes(30);
        let t1130 = base + Duration::minutes(90);

        // 1) 6 concurrent overlapping requests on fac-1 [10:00, 11:00) -> exactly 1 Ok, 5 Conflict
        let barrier = Arc::new(Barrier::new(6));
        let f1 = |b: Arc<Barrier>, locks: Arc<Mutex<HashMap<String, Arc<Mutex<Vec<Slot>>>>>>| async move {
            b.wait().await;
            try_book_serialized(locks, "fac-1", t10, t11).await
        };

        let (r1, r2, r3, r4, r5, r6) = tokio::join!(
            f1(barrier.clone(), facility_locks.clone()),
            f1(barrier.clone(), facility_locks.clone()),
            f1(barrier.clone(), facility_locks.clone()),
            f1(barrier.clone(), facility_locks.clone()),
            f1(barrier.clone(), facility_locks.clone()),
            f1(barrier.clone(), facility_locks.clone()),
        );

        let results = [r1, r2, r3, r4, r5, r6];
        let ok_count = results.iter().filter(|r| r.is_ok()).count();
        let conflict_count = results
            .iter()
            .filter(|r| matches!(r, Err(AppError::Conflict(_))))
            .count();
        assert_eq!(ok_count, 1, "동시 6건 중 정확히 1건만 성공해야 합니다.");
        assert_eq!(
            conflict_count, 5,
            "동시 6건 중 나머지 5건은 409 Conflict여야 합니다."
        );

        // 2) Boundary-touching slots [09:00, 10:00) and [11:00, 12:00) concurrently -> both Ok
        //    Partial overlap [10:30, 11:30) -> Conflict
        //    Different facility fac-2 [10:00, 11:00) -> Ok
        let (adj_before, adj_after, partial, other_fac) = tokio::join!(
            try_book_serialized(facility_locks.clone(), "fac-1", t09, t10),
            try_book_serialized(facility_locks.clone(), "fac-1", t11, t12),
            try_book_serialized(facility_locks.clone(), "fac-1", t1030, t1130),
            try_book_serialized(facility_locks.clone(), "fac-2", t10, t11),
        );
        assert!(adj_before.is_ok(), "경계 접촉 [09:00, 10:00) 허용");
        assert!(adj_after.is_ok(), "경계 접촉 [11:00, 12:00) 허용");
        assert!(
            matches!(partial, Err(AppError::Conflict(_))),
            "부분 겹침 [10:30, 11:30) 차단"
        );
        assert!(other_fac.is_ok(), "다른 시설 동일 시간대 허용");
    }

    #[test]
    fn test_permission_guards_admin_role_and_jwt_claims() {
        use crate::middleware::auth::{is_tenant_admin_role, JwtClaims};
        use jsonwebtoken::{decode, encode, DecodingKey, EncodingKey, Header, Validation};

        // 1) Admin role guard
        assert!(!is_tenant_admin_role("USER"));
        assert!(!is_tenant_admin_role(""));
        assert!(is_tenant_admin_role("SYSTEM_ADMIN"));
        assert!(is_tenant_admin_role("TENANT_ADMIN"));
        assert!(is_tenant_admin_role("PLATFORM_ADMIN"));

        // 2) JWT sign & verify roundtrip + tamper/expiry rejection
        let secret = "fac15_test_jwt_secret_key_2026";
        let future_exp = (Utc::now() + Duration::hours(1)).timestamp() as usize;
        let claims = JwtClaims {
            sub: "user-123".to_string(),
            tenant_id: "default".to_string(),
            email: "user@example.com".to_string(),
            role: "USER".to_string(),
            exp: future_exp,
            is_mcp: false,
            scopes: Vec::new(),
            client_id: None,
        };
        let token = encode(
            &Header::default(),
            &claims,
            &EncodingKey::from_secret(secret.as_bytes()),
        )
        .expect("JWT encode failed");

        let decoded = decode::<JwtClaims>(
            &token,
            &DecodingKey::from_secret(secret.as_bytes()),
            &Validation::default(),
        )
        .expect("JWT decode failed");
        assert_eq!(decoded.claims.sub, "user-123");
        assert!(!is_tenant_admin_role(&decoded.claims.role));

        assert!(decode::<JwtClaims>(
            &token,
            &DecodingKey::from_secret(b"wrong_secret"),
            &Validation::default(),
        )
        .is_err());

        let expired_claims = JwtClaims {
            exp: 1_000_000,
            ..claims
        };
        let expired_token = encode(
            &Header::default(),
            &expired_claims,
            &EncodingKey::from_secret(secret.as_bytes()),
        )
        .unwrap();
        assert!(decode::<JwtClaims>(
            &expired_token,
            &DecodingKey::from_secret(secret.as_bytes()),
            &Validation::default(),
        )
        .is_err());

        // 3) Non-manager / non-admin cannot approve, reject, or manager-cancel
        for action in ["승인", "반려", "취소"] {
            assert!(matches!(
                resolve_manager_or_admin_actor_role(false, false, action),
                Err(AppError::Forbidden(_))
            ));
        }

        // 4) Non-requester / non-manager cannot cancel another user's booking
        let now = Utc::now();
        let future_start = now + Duration::hours(2);
        for status in [
            FacilityBookingStatus::Pending,
            FacilityBookingStatus::Approved,
        ] {
            assert!(matches!(
                validate_cancel_transition(status, false, false, future_start, now),
                Err(AppError::Forbidden(_))
            ));
        }
    }

    #[test]
    fn test_data_integrity_booking_and_facility_validation_edge_cases() {
        let now = DateTime::parse_from_rfc3339("2026-06-10T02:00:00Z")
            .unwrap()
            .with_timezone(&Utc); // 11:00 KST

        // 1) start_at >= end_at -> 400 BadRequest
        assert!(matches!(
            parse_booking_time_range("2026-06-11T03:00:00Z", "2026-06-11T03:00:00Z", now),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            parse_booking_time_range("2026-06-11T04:00:00Z", "2026-06-11T03:00:00Z", now),
            Err(AppError::BadRequest(_))
        ));

        // 2) Past start_at -> 400 BadRequest
        assert!(matches!(
            parse_booking_time_range("2026-06-10T01:00:00Z", "2026-06-10T02:30:00Z", now),
            Err(AppError::BadRequest(_))
        ));

        // 3) MAINTENANCE / INACTIVE facility or inactive group -> 400 BadRequest
        let valid_start = DateTime::parse_from_rfc3339("2026-06-11T01:00:00Z")
            .unwrap()
            .with_timezone(&Utc); // 10:00 KST
        let valid_end = valid_start + Duration::hours(1); // 11:00 KST

        for bad_status in [FacilityStatus::Maintenance, FacilityStatus::Inactive] {
            assert!(matches!(
                validate_facility_booking_policy(
                    bad_status,
                    Some(true),
                    30,
                    240,
                    false,
                    Some("09:00"),
                    Some("18:00"),
                    valid_start,
                    valid_end,
                    now,
                    "Asia/Seoul",
                    false,
                ),
                Err(AppError::BadRequest(_))
            ));
        }

        // 4) APPROVAL facility with 0 managers -> 400 BadRequest
        assert!(matches!(
            validate_approval_managers_count(FacilityApprovalPolicy::Approval, 0),
            Err(AppError::BadRequest(_))
        ));

        // 5) Empty / whitespace-only rejectReason & cancelReason -> 400 BadRequest
        for blank in ["", "   ", "\t\n"] {
            assert!(matches!(
                validate_reject_reason(blank),
                Err(AppError::BadRequest(_))
            ));
            assert!(matches!(
                validate_cancel_reason(blank),
                Err(AppError::BadRequest(_))
            ));
        }

        // 6) max_advance_days, max_duration_minutes, operating hours, allow_recurring violations -> 400 BadRequest
        assert!(matches!(
            validate_facility_booking_policy(
                FacilityStatus::Active,
                Some(true),
                0, // same-day only
                240,
                false,
                Some("09:00"),
                Some("18:00"),
                valid_start,
                valid_end,
                now,
                "Asia/Seoul",
                false,
            ),
            Err(AppError::BadRequest(_))
        ));
        assert!(matches!(
            validate_facility_booking_policy(
                FacilityStatus::Active,
                Some(true),
                30,
                30, // max 30m, requested 60m
                false,
                Some("09:00"),
                Some("18:00"),
                valid_start,
                valid_end,
                now,
                "Asia/Seoul",
                false,
            ),
            Err(AppError::BadRequest(_))
        ));
        // Outside operating hours (08:00~09:30 KST)
        let early_start = DateTime::parse_from_rfc3339("2026-06-10T23:00:00Z")
            .unwrap()
            .with_timezone(&Utc); // 2026-06-11 08:00 KST
        let early_end = early_start + Duration::minutes(90);
        assert!(matches!(
            validate_facility_booking_policy(
                FacilityStatus::Active,
                Some(true),
                30,
                240,
                false,
                Some("09:00"),
                Some("18:00"),
                early_start,
                early_end,
                now,
                "Asia/Seoul",
                false,
            ),
            Err(AppError::BadRequest(_))
        ));
        // allow_recurring = false with recurrence_rule
        assert!(matches!(
            validate_facility_booking_policy(
                FacilityStatus::Active,
                Some(true),
                30,
                240,
                false,
                Some("09:00"),
                Some("18:00"),
                valid_start,
                valid_end,
                now,
                "Asia/Seoul",
                true,
            ),
            Err(AppError::BadRequest(_))
        ));
    }

    // ==========================================
    // Real-DB + Axum Router Integration Tests
    // (Gracefully skips if local MySQL is unreachable)
    // ==========================================

    struct FacilityTestEnv {
        app: axum::Router,
        db: sqlx::MySqlPool,
        jwt_secret: String,
        prefix: String,
    }

    impl FacilityTestEnv {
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
                    eprintln!("[FAC-15] DB connect skipped: {e}");
                    return None;
                }
            };

            // Ensure schema is synced when DB is reachable
            if sqlx::query_scalar::<_, i64>("SELECT 1 FROM `facilities` LIMIT 1")
                .fetch_optional(&pool)
                .await
                .is_err()
            {
                if let Err(e) = crate::db::sync_schema(&pool).await {
                    eprintln!("[FAC-15] sync_schema failed: {e}");
                    return None;
                }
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
            let prefix = format!("fac15-{}", &uuid::Uuid::new_v4().to_string()[..8]);

            Some(Self {
                app,
                db: pool,
                jwt_secret: cfg.auth.jwt_secret,
                prefix,
            })
        }

        fn mint_jwt(&self, user_id: &str, email: &str, role: &str) -> String {
            use crate::middleware::auth::JwtClaims;
            use jsonwebtoken::{encode, EncodingKey, Header};

            let claims = JwtClaims {
                sub: user_id.to_string(),
                tenant_id: crate::db::DEFAULT_TENANT_ID.to_string(),
                email: email.to_string(),
                role: role.to_string(),
                exp: (Utc::now() + Duration::hours(1)).timestamp() as usize,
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

        async fn seed_user(&self, suffix: &str, role: &str) -> (String, String, String) {
            let id = format!("{}-user-{}", self.prefix, suffix);
            let email = format!("{}-{}@fac15.test", self.prefix, suffix);
            sqlx::query(
                "INSERT INTO `user` (`id`, `tenant_id`, `email`, `password_hash`, `name`, `role`, `is_active`, `mailbox_quota_mb`)
                 VALUES (?, ?, ?, 'test_hash', ?, ?, TRUE, 2048)",
            )
            .bind(&id)
            .bind(crate::db::DEFAULT_TENANT_ID)
            .bind(&email)
            .bind(format!("FAC15 {suffix}"))
            .bind(role)
            .execute(&self.db)
            .await
            .expect("seed_user failed");
            let token = self.mint_jwt(&id, &email, role);
            (id, email, token)
        }

        async fn seed_group(&self, suffix: &str) -> String {
            let id = format!("{}-grp-{}", self.prefix, suffix);
            sqlx::query(
                "INSERT INTO `facility_groups` (`id`, `tenant_id`, `name`, `sort_order`, `is_active`)
                 VALUES (?, ?, ?, 999, TRUE)",
            )
            .bind(&id)
            .bind(crate::db::DEFAULT_TENANT_ID)
            .bind(format!("{}-그룹-{}", self.prefix, suffix))
            .execute(&self.db)
            .await
            .expect("seed_group failed");
            id
        }

        #[allow(clippy::too_many_arguments)]
        async fn seed_facility(
            &self,
            suffix: &str,
            group_id: &str,
            status: &str,
            approval_policy: &str,
            max_advance_days: u32,
            max_duration_minutes: u32,
            allow_recurring: bool,
            op_start: Option<&str>,
            op_end: Option<&str>,
        ) -> String {
            let id = format!("{}-fac-{}", self.prefix, suffix);
            sqlx::query(
                "INSERT INTO `facilities` (
                    `id`, `tenant_id`, `group_id`, `name`, `code`, `status`, `approval_policy`,
                    `max_advance_days`, `max_duration_minutes`, `allow_recurring`,
                    `operating_start_time`, `operating_end_time`, `sort_order`
                 ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 999)",
            )
            .bind(&id)
            .bind(crate::db::DEFAULT_TENANT_ID)
            .bind(group_id)
            .bind(format!("{}-시설-{}", self.prefix, suffix))
            .bind(format!("{}-{}", self.prefix, suffix))
            .bind(status)
            .bind(approval_policy)
            .bind(max_advance_days)
            .bind(max_duration_minutes)
            .bind(allow_recurring)
            .bind(op_start)
            .bind(op_end)
            .execute(&self.db)
            .await
            .expect("seed_facility failed");
            id
        }

        async fn seed_manager(&self, facility_id: &str, user_id: &str) {
            let id = format!("{}-mgr-{}", self.prefix, &uuid::Uuid::new_v4().to_string()[..8]);
            sqlx::query(
                "INSERT INTO `facility_managers` (`id`, `tenant_id`, `facility_id`, `user_id`, `receive_notifications`)
                 VALUES (?, ?, ?, ?, FALSE)",
            )
            .bind(&id)
            .bind(crate::db::DEFAULT_TENANT_ID)
            .bind(facility_id)
            .bind(user_id)
            .execute(&self.db)
            .await
            .expect("seed_manager failed");
        }

        async fn send_json(
            &self,
            method: axum::http::Method,
            uri: &str,
            token: &str,
            body: Option<serde_json::Value>,
        ) -> (StatusCode, serde_json::Value) {
            use axum::body::{to_bytes, Body};
            use axum::http::{header, Request};
            use tower::ServiceExt;

            let payload = match body {
                Some(v) => Body::from(serde_json::to_vec(&v).unwrap()),
                None => Body::empty(),
            };
            let req = Request::builder()
                .method(method)
                .uri(uri)
                .header(header::AUTHORIZATION, format!("Bearer {token}"))
                .header(header::CONTENT_TYPE, "application/json")
                .body(payload)
                .unwrap();

            let resp = self
                .app
                .clone()
                .oneshot(req)
                .await
                .expect("router oneshot failed");
            let status = resp.status();
            let bytes = to_bytes(resp.into_body(), 1024 * 1024)
                .await
                .unwrap_or_default();
            let json = serde_json::from_slice(&bytes).unwrap_or(serde_json::Value::Null);
            (status, json)
        }

        async fn cleanup(&self) {
            let pattern = format!("{}%", self.prefix);
            let _ = sqlx::query(
                "DELETE h FROM `facility_booking_histories` h
                 INNER JOIN `facility_bookings` b ON b.`id` = h.`booking_id`
                 WHERE b.`facility_id` LIKE ? OR b.`requester_id` LIKE ?",
            )
            .bind(&pattern)
            .bind(&pattern)
            .execute(&self.db)
            .await;

            let _ = sqlx::query(
                "DELETE FROM `facility_bookings` WHERE `facility_id` LIKE ? OR `requester_id` LIKE ?",
            )
            .bind(&pattern)
            .bind(&pattern)
            .execute(&self.db)
            .await;

            let _ = sqlx::query(
                "DELETE FROM `facility_managers` WHERE `facility_id` LIKE ? OR `user_id` LIKE ?",
            )
            .bind(&pattern)
            .bind(&pattern)
            .execute(&self.db)
            .await;

            let _ = sqlx::query("DELETE FROM `facilities` WHERE `id` LIKE ?")
                .bind(&pattern)
                .execute(&self.db)
                .await;

            let _ = sqlx::query("DELETE FROM `facility_groups` WHERE `id` LIKE ?")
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
    async fn test_db_integration_concurrent_double_booking_for_update() {
        let Some(env) = FacilityTestEnv::try_new().await else {
            eprintln!("[FAC-15] Skipping DB integration test: local MySQL unavailable");
            return;
        };

        let (_, _, tok_a) = env.seed_user("a", "USER").await;
        let (_, _, tok_b) = env.seed_user("b", "USER").await;
        let grp_id = env.seed_group("conc").await;
        let fac_id = env
            .seed_facility(
                "conc",
                &grp_id,
                "ACTIVE",
                "INSTANT",
                30,
                240,
                false,
                Some("09:00"),
                Some("18:00"),
            )
            .await;

        // Tomorrow 10:00 ~ 11:00 KST (01:00 ~ 02:00 UTC)
        let kst = FixedOffset::east_opt(9 * 3600).unwrap();
        let tomorrow = (Utc::now().with_timezone(&kst) + Duration::days(1)).date_naive();
        let start_10 = kst
            .from_local_datetime(&tomorrow.and_hms_opt(10, 0, 0).unwrap())
            .unwrap()
            .with_timezone(&Utc);
        let end_11 = start_10 + Duration::hours(1);
        let end_12 = start_10 + Duration::hours(2);

        let make_body = |title: &str, s: DateTime<Utc>, e: DateTime<Utc>| {
            serde_json::json!({
                "facilityId": fac_id,
                "title": title,
                "startAt": s.to_rfc3339(),
                "endAt": e.to_rfc3339(),
                "timezone": "Asia/Seoul"
            })
        };

        // Fire 5 concurrent requests for the exact same [10:00, 11:00) slot
        let (r1, r2, r3, r4, r5) = tokio::join!(
            env.send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_a,
                Some(make_body("동시예약1", start_10, end_11))
            ),
            env.send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_b,
                Some(make_body("동시예약2", start_10, end_11))
            ),
            env.send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_a,
                Some(make_body("동시예약3", start_10, end_11))
            ),
            env.send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_b,
                Some(make_body("동시예약4", start_10, end_11))
            ),
            env.send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_a,
                Some(make_body("동시예약5", start_10, end_11))
            ),
        );

        let statuses = [r1.0, r2.0, r3.0, r4.0, r5.0];
        let created_count = statuses
            .iter()
            .filter(|&&s| s == StatusCode::CREATED)
            .count();
        let conflict_count = statuses
            .iter()
            .filter(|&&s| s == StatusCode::CONFLICT)
            .count();

        // Boundary-touching [11:00, 12:00) must succeed
        let (adj_status, _) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_b,
                Some(make_body("연속예약", end_11, end_12)),
            )
            .await;

        env.cleanup().await;

        assert_eq!(
            created_count, 1,
            "실 DB FOR UPDATE 하에 동시 5건 중 1건만 201 Created여야 합니다: {statuses:?}"
        );
        assert_eq!(
            conflict_count, 4,
            "실 DB FOR UPDATE 하에 나머지 4건은 409 Conflict여야 합니다: {statuses:?}"
        );
        assert_eq!(
            adj_status,
            StatusCode::CREATED,
            "경계 접촉 [11:00, 12:00) 예약은 201 Created여야 합니다."
        );
    }

    #[tokio::test]
    async fn test_db_integration_permission_guards_http() {
        let Some(env) = FacilityTestEnv::try_new().await else {
            eprintln!("[FAC-15] Skipping DB integration test: local MySQL unavailable");
            return;
        };

        let (mgr_id, _, tok_mgr) = env.seed_user("mgr", "USER").await;
        let (_, _, tok_req) = env.seed_user("req", "USER").await;
        let (_, _, tok_other) = env.seed_user("other", "USER").await;
        let grp_id = env.seed_group("perm").await;
        let fac_id = env
            .seed_facility(
                "perm",
                &grp_id,
                "ACTIVE",
                "APPROVAL",
                30,
                240,
                false,
                Some("09:00"),
                Some("18:00"),
            )
            .await;
        env.seed_manager(&fac_id, &mgr_id).await;

        // 1) Normal USER calling Console Admin API -> 403 Forbidden
        let (admin_api_status, _) = env
            .send_json(
                axum::http::Method::POST,
                "/admin/facility-groups",
                &tok_req,
                Some(serde_json::json!({ "name": "불법그룹" })),
            )
            .await;

        // 2) Requester creates PENDING booking -> 201 Created
        let kst = FixedOffset::east_opt(9 * 3600).unwrap();
        let tomorrow = (Utc::now().with_timezone(&kst) + Duration::days(1)).date_naive();
        let start = kst
            .from_local_datetime(&tomorrow.and_hms_opt(13, 0, 0).unwrap())
            .unwrap()
            .with_timezone(&Utc);
        let end = start + Duration::hours(1);

        let (create_status, create_json) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_req,
                Some(serde_json::json!({
                    "facilityId": fac_id,
                    "title": "권한테스트예약",
                    "startAt": start.to_rfc3339(),
                    "endAt": end.to_rfc3339(),
                    "timezone": "Asia/Seoul"
                })),
            )
            .await;
        let booking_id = create_json["booking"]["id"]
            .as_str()
            .unwrap_or_default()
            .to_string();

        // 3) Outsider (non-requester, non-manager, non-admin) blocked with 403 on detail, cancel, approve, reject, manager-cancel
        let (other_detail, _) = env
            .send_json(
                axum::http::Method::GET,
                &format!("/desk/facility-bookings/{booking_id}"),
                &tok_other,
                None,
            )
            .await;
        let (other_cancel, _) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/facility-bookings/{booking_id}/cancel"),
                &tok_other,
                Some(serde_json::json!({ "cancelReason": "타인 취소 시도" })),
            )
            .await;
        let (other_approve, _) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/facility-bookings/{booking_id}/approve"),
                &tok_other,
                Some(serde_json::json!({ "note": "무단 승인" })),
            )
            .await;
        let (other_reject, _) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/facility-bookings/{booking_id}/reject"),
                &tok_other,
                Some(serde_json::json!({ "rejectReason": "무단 반려" })),
            )
            .await;
        let (other_mgr_cancel, _) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/facility-bookings/{booking_id}/manager-cancel"),
                &tok_other,
                Some(serde_json::json!({ "cancelReason": "무단 담당자 취소" })),
            )
            .await;

        // 4) Assigned facility manager CAN approve -> 200 OK
        let (mgr_approve, _) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/facility-bookings/{booking_id}/approve"),
                &tok_mgr,
                Some(serde_json::json!({ "note": "담당자 승인" })),
            )
            .await;

        env.cleanup().await;

        assert_eq!(admin_api_status, StatusCode::FORBIDDEN);
        assert_eq!(create_status, StatusCode::CREATED);
        assert_eq!(other_detail, StatusCode::FORBIDDEN);
        assert_eq!(other_cancel, StatusCode::FORBIDDEN);
        assert_eq!(other_approve, StatusCode::FORBIDDEN);
        assert_eq!(other_reject, StatusCode::FORBIDDEN);
        assert_eq!(other_mgr_cancel, StatusCode::FORBIDDEN);
        assert_eq!(mgr_approve, StatusCode::OK);
    }

    #[tokio::test]
    async fn test_db_integration_data_integrity_http() {
        let Some(env) = FacilityTestEnv::try_new().await else {
            eprintln!("[FAC-15] Skipping DB integration test: local MySQL unavailable");
            return;
        };

        let (_, _, tok_admin) = env.seed_user("adm", "SYSTEM_ADMIN").await;
        let (mgr_id, _, tok_mgr) = env.seed_user("mgr2", "USER").await;
        let (_, _, tok_req) = env.seed_user("req2", "USER").await;
        let grp_id = env.seed_group("int").await;

        let active_fac = env
            .seed_facility(
                "act",
                &grp_id,
                "ACTIVE",
                "INSTANT",
                7,
                120,
                false,
                Some("09:00"),
                Some("18:00"),
            )
            .await;
        let maint_fac = env
            .seed_facility(
                "mnt",
                &grp_id,
                "MAINTENANCE",
                "INSTANT",
                30,
                240,
                false,
                Some("09:00"),
                Some("18:00"),
            )
            .await;
        let appr_fac = env
            .seed_facility(
                "apr",
                &grp_id,
                "ACTIVE",
                "APPROVAL",
                30,
                240,
                false,
                Some("09:00"),
                Some("18:00"),
            )
            .await;
        env.seed_manager(&appr_fac, &mgr_id).await;

        // 1) APPROVAL facility with 0 managers on create & replace -> 400 Bad Request
        let (create_zero_mgr, _) = env
            .send_json(
                axum::http::Method::POST,
                "/admin/facilities",
                &tok_admin,
                Some(serde_json::json!({
                    "name": "담당자없는승인시설",
                    "groupId": grp_id,
                    "approvalPolicy": "APPROVAL",
                    "managers": []
                })),
            )
            .await;
        let (replace_zero_mgr, _) = env
            .send_json(
                axum::http::Method::PUT,
                &format!("/admin/facilities/{appr_fac}/managers"),
                &tok_admin,
                Some(serde_json::json!({ "managers": [] })),
            )
            .await;

        let kst = FixedOffset::east_opt(9 * 3600).unwrap();
        let tomorrow = (Utc::now().with_timezone(&kst) + Duration::days(1)).date_naive();
        let t10 = kst
            .from_local_datetime(&tomorrow.and_hms_opt(10, 0, 0).unwrap())
            .unwrap()
            .with_timezone(&Utc);
        let t11 = t10 + Duration::hours(1);

        // 2) start_at >= end_at -> 400
        let (bad_range, _) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_req,
                Some(serde_json::json!({
                    "facilityId": active_fac,
                    "title": "역전시간",
                    "startAt": t11.to_rfc3339(),
                    "endAt": t10.to_rfc3339()
                })),
            )
            .await;

        // 3) past start_at -> 400
        let past_s = Utc::now() - Duration::hours(2);
        let past_e = Utc::now() - Duration::hours(1);
        let (bad_past, _) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_req,
                Some(serde_json::json!({
                    "facilityId": active_fac,
                    "title": "과거시간",
                    "startAt": past_s.to_rfc3339(),
                    "endAt": past_e.to_rfc3339()
                })),
            )
            .await;

        // 4) MAINTENANCE facility -> 400
        let (bad_maint, _) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_req,
                Some(serde_json::json!({
                    "facilityId": maint_fac,
                    "title": "점검중시설",
                    "startAt": t10.to_rfc3339(),
                    "endAt": t11.to_rfc3339()
                })),
            )
            .await;

        // 5) max_advance_days (7) exceeded -> 400
        let far_s = t10 + Duration::days(10);
        let far_e = far_s + Duration::hours(1);
        let (bad_advance, _) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_req,
                Some(serde_json::json!({
                    "facilityId": active_fac,
                    "title": "사전예약초과",
                    "startAt": far_s.to_rfc3339(),
                    "endAt": far_e.to_rfc3339()
                })),
            )
            .await;

        // 6) max_duration_minutes (120) exceeded -> 400
        let (bad_duration, _) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_req,
                Some(serde_json::json!({
                    "facilityId": active_fac,
                    "title": "최대시간초과",
                    "startAt": t10.to_rfc3339(),
                    "endAt": (t10 + Duration::hours(3)).to_rfc3339()
                })),
            )
            .await;

        // 7) Outside operating hours (08:00~09:00 KST) -> 400
        let early_s = kst
            .from_local_datetime(&tomorrow.and_hms_opt(8, 0, 0).unwrap())
            .unwrap()
            .with_timezone(&Utc);
        let (bad_hours, _) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_req,
                Some(serde_json::json!({
                    "facilityId": active_fac,
                    "title": "운영시간외",
                    "startAt": early_s.to_rfc3339(),
                    "endAt": (early_s + Duration::hours(1)).to_rfc3339()
                })),
            )
            .await;

        // 8) allow_recurring = false with recurrenceRule -> 400
        let (bad_recur, _) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_req,
                Some(serde_json::json!({
                    "facilityId": active_fac,
                    "title": "반복미허용",
                    "startAt": t10.to_rfc3339(),
                    "endAt": t11.to_rfc3339(),
                    "recurrenceRule": "FREQ=DAILY"
                })),
            )
            .await;

        // 9) Blank rejectReason / cancelReason -> 400
        let (appr_create, appr_json) = env
            .send_json(
                axum::http::Method::POST,
                "/desk/facility-bookings",
                &tok_req,
                Some(serde_json::json!({
                    "facilityId": appr_fac,
                    "title": "사유검증예약",
                    "startAt": t10.to_rfc3339(),
                    "endAt": t11.to_rfc3339()
                })),
            )
            .await;
        let appr_booking_id = appr_json["booking"]["id"]
            .as_str()
            .unwrap_or_default()
            .to_string();

        let (blank_reject, _) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/facility-bookings/{appr_booking_id}/reject"),
                &tok_mgr,
                Some(serde_json::json!({ "rejectReason": "   \t " })),
            )
            .await;
        let (blank_cancel, _) = env
            .send_json(
                axum::http::Method::POST,
                &format!("/desk/facility-bookings/{appr_booking_id}/cancel"),
                &tok_req,
                Some(serde_json::json!({ "cancelReason": "   " })),
            )
            .await;

        env.cleanup().await;

        assert_eq!(create_zero_mgr, StatusCode::BAD_REQUEST);
        assert_eq!(replace_zero_mgr, StatusCode::BAD_REQUEST);
        assert_eq!(bad_range, StatusCode::BAD_REQUEST);
        assert_eq!(bad_past, StatusCode::BAD_REQUEST);
        assert_eq!(bad_maint, StatusCode::BAD_REQUEST);
        assert_eq!(bad_advance, StatusCode::BAD_REQUEST);
        assert_eq!(bad_duration, StatusCode::BAD_REQUEST);
        assert_eq!(bad_hours, StatusCode::BAD_REQUEST);
        assert_eq!(bad_recur, StatusCode::BAD_REQUEST);
        assert_eq!(appr_create, StatusCode::CREATED);
        assert_eq!(blank_reject, StatusCode::BAD_REQUEST);
        assert_eq!(blank_cancel, StatusCode::BAD_REQUEST);
    }
}
