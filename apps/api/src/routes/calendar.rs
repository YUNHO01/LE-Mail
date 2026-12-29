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

#[derive(Debug, Serialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CalendarDto {
    pub id: String,
    pub user_id: String,
    pub owner_name: Option<String>,
    pub name: String,
    pub color: String,
    #[serde(rename = "type")]
    pub cal_type: String,
    pub is_default: bool,
    pub is_visible: bool,
    pub sort_order: i32,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateCalendarDto {
    pub name: String,
    pub color: Option<String>,
    #[serde(rename = "type")]
    pub cal_type: Option<String>,
    pub is_visible: Option<bool>,
    pub sort_order: Option<i32>,
}

#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub struct CreateEventDto {
    pub calendar_id: String,
    pub title: String,
    pub description: Option<String>,
    pub location: Option<String>,
    pub start_at: String,
    pub end_at: String,
    pub is_all_day: Option<bool>,
    pub timezone: Option<String>,
    pub rrule: Option<String>,
    pub recurrence_end_at: Option<String>,
    pub reminder_minutes_before: Option<i32>,
    pub reminder_channel: Option<String>,
    pub source_mail_id: Option<String>,
    pub facility_id: Option<String>,
    pub attendees: Option<Vec<serde_json::Value>>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventQuery {
    pub start: Option<String>,
    pub end: Option<String>,
    pub calendar_ids: Option<String>,
    pub search: Option<String>,
}

fn dt_to_iso(dt: Option<NaiveDateTime>) -> String {
    dt.map(|n| DateTime::<Utc>::from_naive_utc_and_offset(n, Utc).to_rfc3339())
        .unwrap_or_else(|| Utc::now().to_rfc3339())
}

#[utoipa::path(
    get,
    path = "/api/calendar/calendars",
    tag = "Calendar",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "캘린더 목록 조회", body = Vec<CalendarDto>))
)]
pub async fn list_calendars(
    user: AuthUser,
    State(state): State<AppState>,
) -> Result<Json<Vec<CalendarDto>>, AppError> {
    let own_count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM `calendar` WHERE `user_id` = ? AND `tenant_id` = ?")
        .bind(&user.id)
        .bind(&user.tenant_id)
        .fetch_one(&state.db)
        .await
        .unwrap_or(0);

    if own_count == 0 {
        let cal_id = uuid::Uuid::new_v4().to_string();
        let _ = sqlx::query(
            "INSERT INTO `calendar` (`id`, `tenant_id`, `user_id`, `name`, `color`, `type`, `is_default`, `is_visible`, `sort_order`)
             VALUES (?, ?, ?, '내 일정', '#0284c7', 'PERSONAL', TRUE, TRUE, 0)",
        )
        .bind(&cal_id)
        .bind(&user.tenant_id)
        .bind(&user.id)
        .execute(&state.db)
        .await;
    }

    let rows = sqlx::query(
        "SELECT c.`id`, c.`user_id`, c.`name`, c.`color`, c.`type`, c.`is_default`, c.`is_visible`, c.`sort_order`, u.`name` AS `owner_name`
         FROM `calendar` c
         LEFT JOIN `user` u ON u.`id` = c.`user_id`
         WHERE c.`tenant_id` = ? AND (c.`user_id` = ? OR c.`type` = 'SHARED')
         ORDER BY (c.`user_id` = ?) DESC, c.`is_default` DESC, c.`sort_order` ASC, c.`created_at` ASC",
    )
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(&user.id)
    .fetch_all(&state.db)
    .await?;

    let items = rows
        .into_iter()
        .map(|r| {
            let uid: String = r.try_get("user_id").unwrap_or_else(|_| user.id.clone());
            let owner_name = if uid == user.id {
                None
            } else {
                r.try_get::<Option<String>, _>("owner_name").ok().flatten()
            };
            CalendarDto {
                id: r.try_get("id").unwrap_or_default(),
                user_id: uid,
                owner_name,
                name: r.try_get("name").unwrap_or_default(),
                color: r.try_get("color").unwrap_or_else(|_| "#0284c7".to_string()),
                cal_type: r.try_get("type").unwrap_or_else(|_| "PERSONAL".to_string()),
                is_default: r.try_get("is_default").unwrap_or(false),
                is_visible: r.try_get("is_visible").unwrap_or(true),
                sort_order: r.try_get("sort_order").unwrap_or(0),
            }
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/calendar/calendars",
    tag = "Calendar",
    security(("bearerAuth" = [])),
    request_body = CreateCalendarDto,
    responses((status = 201, description = "캘린더 생성", body = CalendarDto))
)]
pub async fn create_calendar(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateCalendarDto>,
) -> Result<(StatusCode, Json<CalendarDto>), AppError> {
    let id = uuid::Uuid::new_v4().to_string();
    let color = dto.color.unwrap_or_else(|| "#0284c7".to_string());
    let cal_type = dto.cal_type.unwrap_or_else(|| "PERSONAL".to_string());
    let is_visible = dto.is_visible.unwrap_or(true);
    let sort_order = dto.sort_order.unwrap_or(1);
    sqlx::query(
        "INSERT INTO `calendar` (`id`, `tenant_id`, `user_id`, `name`, `color`, `type`, `is_visible`, `sort_order`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&user.id)
    .bind(dto.name.trim())
    .bind(&color)
    .bind(&cal_type)
    .bind(is_visible)
    .bind(sort_order)
    .execute(&state.db)
    .await?;

    Ok((
        StatusCode::CREATED,
        Json(CalendarDto {
            id,
            user_id: user.id,
            owner_name: None,
            name: dto.name,
            color,
            cal_type,
            is_default: false,
            is_visible,
            sort_order,
        }),
    ))
}

#[utoipa::path(
    delete,
    path = "/api/calendar/calendars/{id}",
    tag = "Calendar",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "캘린더 삭제"))
)]
pub async fn delete_calendar(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let row = sqlx::query("SELECT `is_default`, `type` FROM `calendar` WHERE `id` = ? AND `user_id` = ? LIMIT 1")
        .bind(&id)
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await?
        .ok_or_else(|| AppError::NotFound("캘린더를 찾을 수 없습니다.".to_string()))?;
    if row.try_get::<bool, _>("is_default").unwrap_or(false)
        || row.try_get::<String, _>("type").unwrap_or_default() == "HOLIDAY"
    {
        return Err(AppError::BadRequest(
            "기본 캘린더 또는 공휴일 캘린더는 삭제할 수 없습니다.".to_string(),
        ));
    }
    sqlx::query("DELETE FROM `calendar` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(
    get,
    path = "/api/calendar/events",
    tag = "Calendar",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "일정 목록 조회"))
)]
pub async fn list_events(
    user: AuthUser,
    State(state): State<AppState>,
    Query(q): Query<EventQuery>,
) -> Result<Json<Vec<serde_json::Value>>, AppError> {
    let start_dt = q
        .start
        .as_deref()
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.naive_utc());
    let end_dt = q
        .end
        .as_deref()
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.naive_utc());

    let rows = sqlx::query(
        "SELECT e.*, c.`color` AS `calendar_color`, c.`name` AS `calendar_name`, c.`type` AS `calendar_type`
         FROM `calendar_event` e
         LEFT JOIN `calendar` c ON c.`id` = e.`calendar_id`
         WHERE (e.`user_id` = ? OR c.`type` = 'SHARED')
           AND (? IS NULL OR e.`end_at` >= ?)
           AND (? IS NULL OR e.`start_at` <= ?)
         ORDER BY e.`start_at` ASC",
    )
    .bind(&user.id)
    .bind(start_dt)
    .bind(start_dt)
    .bind(end_dt)
    .bind(end_dt)
    .fetch_all(&state.db)
    .await?;

    let mut items: Vec<serde_json::Value> = Vec::new();
    let range_end = end_dt.unwrap_or_else(|| Utc::now().naive_utc() + chrono::Duration::days(365));
    let range_start = start_dt.unwrap_or_else(|| Utc::now().naive_utc() - chrono::Duration::days(30));

    let filter_cal_ids: Option<Vec<String>> = q.calendar_ids.as_deref().and_then(|s| {
        let list: Vec<String> = s
            .split(',')
            .map(|part| part.trim().to_string())
            .filter(|part| !part.is_empty())
            .collect();
        if list.is_empty() {
            None
        } else {
            Some(list)
        }
    });
    let search_term: Option<String> = q
        .search
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty());

    for r in rows {
        let eid: String = r.try_get("id").unwrap_or_default();
        let ev_user_id: String = r.try_get("user_id").unwrap_or_default();
        let cal_id: String = r.try_get("calendar_id").unwrap_or_default();
        if let Some(ref ids) = filter_cal_ids {
            if !ids.contains(&cal_id) {
                continue;
            }
        }
        let cal_color: Option<String> = r.try_get("calendar_color").ok().flatten();
        let cal_name: Option<String> = r.try_get("calendar_name").ok().flatten();
        let cal_type: String = r
            .try_get::<Option<String>, _>("calendar_type")
            .ok()
            .flatten()
            .unwrap_or_default();
        let is_read_only = cal_type == "HOLIDAY" || ev_user_id != user.id;
        let title: String = r.try_get("title").unwrap_or_default();
        let desc: Option<String> = r.try_get("description").ok().flatten();
        let loc: Option<String> = r.try_get("location").ok().flatten();
        if let Some(ref term) = search_term {
            let matches = title.to_lowercase().contains(term)
                || desc
                    .as_deref()
                    .is_some_and(|d| d.to_lowercase().contains(term))
                || loc
                    .as_deref()
                    .is_some_and(|l| l.to_lowercase().contains(term));
            if !matches {
                continue;
            }
        }
        let s_at: Option<NaiveDateTime> = r.try_get("start_at").ok().flatten();
        let e_at: Option<NaiveDateTime> = r.try_get("end_at").ok().flatten();
        let is_all_day: bool = r.try_get("is_all_day").unwrap_or(false);
        let tz: String = r.try_get("timezone").unwrap_or_else(|_| "Asia/Seoul".to_string());
        let rrule_opt: Option<String> = r.try_get("rrule").ok().flatten();
        let rec_end: Option<NaiveDateTime> = r.try_get("recurrence_end_at").ok().flatten();
        let rem_mins: Option<i32> = r.try_get("reminder_minutes_before").ok().flatten();
        let rem_chan: String = r
            .try_get::<Option<String>, _>("reminder_channel")
            .ok()
            .flatten()
            .unwrap_or_else(|| "BOTH".to_string());

        if let (Some(s0), Some(e0), Some(ref rr)) = (s_at, e_at, &rrule_opt) {
            if !rr.trim().is_empty() {
                let mut freq = "DAILY";
                let mut interval: i64 = 1;
                let mut count_limit: usize = 500;
                for part in rr.split(';') {
                    if let Some((k, v)) = part.split_once('=') {
                        match k.trim().to_uppercase().as_str() {
                            "FREQ" => match v.trim().to_uppercase().as_str() {
                                "WEEKLY" => freq = "WEEKLY",
                                "MONTHLY" => freq = "MONTHLY",
                                "YEARLY" => freq = "YEARLY",
                                _ => freq = "DAILY",
                            },
                            "INTERVAL" => {
                                interval = v.trim().parse::<i64>().unwrap_or(1).max(1);
                            }
                            "COUNT" => {
                                count_limit = v.trim().parse::<usize>().unwrap_or(500).min(500);
                            }
                            _ => {}
                        }
                    }
                }
                let duration = e0 - s0;
                let until = rec_end.map(|u| u.min(range_end)).unwrap_or(range_end);
                let mut cur = s0;
                let mut occ = 0usize;
                while cur <= until && occ < count_limit {
                    if cur + duration >= range_start && cur <= range_end {
                        items.push(serde_json::json!({
                            "id": if occ == 0 { eid.clone() } else { format!("{eid}_{occ}") },
                            "calendarId": cal_id,
                            "calendarColor": cal_color,
                            "calendarName": cal_name,
                            "userId": ev_user_id,
                            "isReadOnly": is_read_only,
                            "title": title,
                            "description": desc,
                            "location": loc,
                            "startAt": dt_to_iso(Some(cur)),
                            "endAt": dt_to_iso(Some(cur + duration)),
                            "isAllDay": is_all_day,
                            "timezone": tz,
                            "rrule": rr,
                            "reminderMinutesBefore": rem_mins,
                            "reminderChannel": rem_chan,
                            "isRecurringInstance": occ > 0,
                        }));
                    }
                    occ += 1;
                    cur = match freq {
                        "WEEKLY" => cur + chrono::Duration::weeks(interval),
                        "MONTHLY" => cur + chrono::Duration::days(30 * interval),
                        "YEARLY" => cur + chrono::Duration::days(365 * interval),
                        _ => cur + chrono::Duration::days(interval),
                    };
                }
                continue;
            }
        }

        items.push(serde_json::json!({
            "id": eid,
            "calendarId": cal_id,
            "calendarColor": cal_color,
            "calendarName": cal_name,
            "userId": ev_user_id,
            "isReadOnly": is_read_only,
            "title": title,
            "description": desc,
            "location": loc,
            "startAt": dt_to_iso(s_at),
            "endAt": dt_to_iso(e_at),
            "isAllDay": is_all_day,
            "timezone": tz,
            "rrule": rrule_opt,
            "reminderMinutesBefore": rem_mins,
            "reminderChannel": rem_chan,
            "isRecurringInstance": false,
        }));
    }

    // Include active system holidays in range (using KST +09:00 dates)
    let holiday_cal = sqlx::query(
        "SELECT `id`, `name`, `color` FROM `calendar` WHERE `tenant_id` = ? AND `user_id` = ? AND `type` = 'HOLIDAY' LIMIT 1",
    )
    .bind(&user.tenant_id)
    .bind(&user.id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let holiday_cal_id = holiday_cal
        .as_ref()
        .and_then(|r| r.try_get::<String, _>("id").ok())
        .unwrap_or_else(|| "holiday".to_string());
    let holiday_cal_name = holiday_cal
        .as_ref()
        .and_then(|r| r.try_get::<String, _>("name").ok())
        .unwrap_or_else(|| "대한민국 공휴일".to_string());
    let holiday_cal_color = holiday_cal
        .as_ref()
        .and_then(|r| r.try_get::<String, _>("color").ok())
        .unwrap_or_else(|| "#e11d48".to_string());

    let include_holidays = filter_cal_ids
        .as_ref()
        .is_none_or(|ids| ids.contains(&holiday_cal_id));

    if include_holidays {
        let kst_offset = chrono::Duration::hours(9);
        let start_str = (range_start + kst_offset).format("%Y-%m-%d").to_string();
        let end_str = (range_end + kst_offset).format("%Y-%m-%d").to_string();
        if let Ok(holidays) = sqlx::query(
            "SELECT `holiday_date`, `name` FROM `system_holiday` WHERE `tenant_id` = ? AND `is_active` = TRUE AND `holiday_date` >= ? AND `holiday_date` <= ? ORDER BY `holiday_date` ASC",
        )
        .bind(&user.tenant_id)
        .bind(&start_str)
        .bind(&end_str)
        .fetch_all(&state.db)
        .await
        {
            for h in holidays {
                let hd: String = h.try_get("holiday_date").unwrap_or_default();
                let hname: String = h.try_get("name").unwrap_or_default();
                if let Some(ref term) = search_term {
                    if !hname.to_lowercase().contains(term) {
                        continue;
                    }
                }
                items.push(serde_json::json!({
                    "id": format!("holiday-{hd}"),
                    "calendarId": holiday_cal_id,
                    "calendarColor": holiday_cal_color,
                    "calendarName": holiday_cal_name,
                    "userId": user.id,
                    "title": hname,
                    "startAt": format!("{hd}T00:00:00+09:00"),
                    "endAt": format!("{hd}T23:59:59+09:00"),
                    "isAllDay": true,
                    "timezone": "Asia/Seoul",
                    "isReadOnly": true,
                    "isHoliday": true,
                }));
            }
        }
    }

    Ok(Json(items))
}

#[utoipa::path(
    post,
    path = "/api/calendar/events",
    tag = "Calendar",
    security(("bearerAuth" = [])),
    request_body = CreateEventDto,
    responses((status = 201, description = "일정 생성"))
)]
pub async fn create_event(
    user: AuthUser,
    State(state): State<AppState>,
    Json(dto): Json<CreateEventDto>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    let start_at = DateTime::parse_from_rfc3339(&dto.start_at)
        .map_err(|_| AppError::BadRequest("유효한 startAt(ISO8601) 형식이 아닙니다.".to_string()))?
        .naive_utc();
    let end_at = DateTime::parse_from_rfc3339(&dto.end_at)
        .map_err(|_| AppError::BadRequest("유효한 endAt(ISO8601) 형식이 아닙니다.".to_string()))?
        .naive_utc();
    if end_at < start_at {
        return Err(AppError::BadRequest(
            "종료 시각은 시작 시각보다 이후여야 합니다.".to_string(),
        ));
    }
    let recurrence_end_at = match dto.recurrence_end_at.as_deref() {
        Some(s) if !s.trim().is_empty() => Some(
            DateTime::parse_from_rfc3339(s)
                .map_err(|_| AppError::BadRequest("유효한 recurrenceEndAt(ISO8601) 형식이 아닙니다.".to_string()))?
                .naive_utc(),
        ),
        _ => None,
    };

    let reminder_channel = match dto.reminder_channel.as_deref() {
        Some("EMAIL") => "EMAIL".to_string(),
        Some("PUSH") => "PUSH".to_string(),
        Some("BOTH") => "BOTH".to_string(),
        _ => sqlx::query_scalar::<_, String>(
            "SELECT `calendar_notify_channel` FROM `user` WHERE `id` = ? LIMIT 1",
        )
        .bind(&user.id)
        .fetch_optional(&state.db)
        .await
        .ok()
        .flatten()
        .unwrap_or_else(|| "BOTH".to_string()),
    };

    let id = uuid::Uuid::new_v4().to_string();
    let facility_id = dto.facility_id.as_deref().map(str::trim).filter(|s| !s.is_empty());
    let mut facility_booking_id: Option<String> = None;
    let mut resolved_location = dto.location.clone();

    if let Some(fid) = facility_id {
        let (booking_id, fac_loc) = crate::services::cross_sync::create_facility_booking_linked(
            &state.db,
            &user.tenant_id,
            fid,
            &user.id,
            dto.title.trim(),
            dto.description.as_deref(),
            start_at,
            end_at,
            Some(&id),
        )
        .await?;
        facility_booking_id = Some(booking_id);
        if resolved_location.as_deref().map(str::trim).unwrap_or("").is_empty() {
            resolved_location = fac_loc;
        }
    }

    sqlx::query(
        "INSERT INTO `calendar_event` (`id`, `tenant_id`, `calendar_id`, `user_id`, `title`, `description`, `location`, `start_at`, `end_at`, `is_all_day`, `timezone`, `rrule`, `recurrence_end_at`, `reminder_minutes_before`, `reminder_channel`, `source_mail_id`, `facility_id`, `facility_booking_id`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&id)
    .bind(&user.tenant_id)
    .bind(&dto.calendar_id)
    .bind(&user.id)
    .bind(dto.title.trim())
    .bind(&dto.description)
    .bind(&resolved_location)
    .bind(start_at)
    .bind(end_at)
    .bind(dto.is_all_day.unwrap_or(false))
    .bind(dto.timezone.as_deref().unwrap_or("Asia/Seoul"))
    .bind(&dto.rrule)
    .bind(recurrence_end_at)
    .bind(dto.reminder_minutes_before)
    .bind(&reminder_channel)
    .bind(&dto.source_mail_id)
    .bind(facility_id)
    .bind(&facility_booking_id)
    .execute(&state.db)
    .await?;

    let mut external_seeds: Vec<crate::services::cross_sync::ExternalAttendeeSeed> = Vec::new();
    if let Some(attendees) = &dto.attendees {
        for att in attendees {
            let email = att
                .get("email")
                .and_then(|v| v.as_str())
                .or_else(|| att.as_str())
                .unwrap_or("")
                .trim();
            if email.is_empty() {
                continue;
            }
            let name = att.get("name").and_then(|v| v.as_str()).map(|s| s.trim());
            let rsvp = att
                .get("rsvpStatus")
                .and_then(|v| v.as_str())
                .unwrap_or("PENDING");
            let att_id = uuid::Uuid::new_v4().to_string();
            let _ = sqlx::query(
                "INSERT INTO `calendar_event_attendee` (`id`, `tenant_id`, `event_id`, `email`, `name`, `rsvp_status`) VALUES (?, ?, ?, ?, ?, ?)",
            )
            .bind(att_id)
            .bind(&user.tenant_id)
            .bind(&id)
            .bind(email)
            .bind(name)
            .bind(rsvp)
            .execute(&state.db)
            .await;

            external_seeds.push(crate::services::cross_sync::ExternalAttendeeSeed {
                name: name.unwrap_or("").to_string(),
                email: email.to_string(),
                phone: None,
                company: None,
            });
        }
    }

    if let Some(fid) = facility_id {
        if !external_seeds.is_empty() {
            let created_invites = crate::services::cross_sync::create_visitor_invites_for_external_attendees(
                &state.db,
                &state.crypto,
                &user.tenant_id,
                &user.id,
                fid,
                Some(dto.title.trim()),
                dto.title.trim(),
                start_at,
                end_at,
                Some(&id),
                facility_booking_id.as_deref(),
                &external_seeds,
            )
            .await;
            for (req_id, init_status, qr_token_id) in created_invites {
                let pass_url = crate::routes::visitor::issue_visitor_pass_token(
                    &state.config.auth.jwt_secret,
                    &req_id,
                    &user.tenant_id,
                    &qr_token_id,
                    end_at,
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
    }

    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id,
            "calendarId": dto.calendar_id,
            "title": dto.title,
            "startAt": dto.start_at,
            "endAt": dto.end_at,
        })),
    ))
}

#[utoipa::path(
    delete,
    path = "/api/calendar/events/{id}",
    tag = "Calendar",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "일정 삭제"))
)]
pub async fn delete_event(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let res = sqlx::query("DELETE FROM `calendar_event` WHERE `id` = ? AND `user_id` = ?")
        .bind(&id)
        .bind(&user.id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("일정을 찾을 수 없습니다.".to_string()));
    }
    crate::services::cross_sync::cancel_linked_from_calendar(&state.db, &user.tenant_id, &user.id, &id).await;
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(
    get,
    path = "/api/admin/holidays",
    tag = "Holidays",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "시스템 공휴일 목록"))
)]
pub async fn list_holidays(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Query(q): Query<std::collections::HashMap<String, String>>,
) -> Result<Json<Vec<serde_json::Value>>, AppError> {
    let year_filter = q.get("year").and_then(|v| v.parse::<i32>().ok());
    let rows = if let Some(y) = year_filter {
        sqlx::query(
            "SELECT `id`, `holiday_date`, `year`, `name`, `is_substitute`, `source`, `is_active`
             FROM `system_holiday` WHERE `tenant_id` = ? AND `year` = ? ORDER BY `holiday_date` ASC",
        )
        .bind(&admin.tenant_id)
        .bind(y)
        .fetch_all(&state.db)
        .await?
    } else {
        sqlx::query(
            "SELECT `id`, `holiday_date`, `year`, `name`, `is_substitute`, `source`, `is_active`
             FROM `system_holiday` WHERE `tenant_id` = ? ORDER BY `holiday_date` ASC",
        )
        .bind(&admin.tenant_id)
        .fetch_all(&state.db)
        .await?
    };

    let items = rows
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.try_get::<String, _>("id").unwrap_or_default(),
                "holidayDate": r.try_get::<String, _>("holiday_date").unwrap_or_default(),
                "year": r.try_get::<i32, _>("year").unwrap_or(2026),
                "name": r.try_get::<String, _>("name").unwrap_or_default(),
                "isSubstitute": r.try_get::<bool, _>("is_substitute").unwrap_or(false),
                "source": r.try_get::<String, _>("source").unwrap_or_else(|_| "SEED".to_string()),
                "isActive": r.try_get::<bool, _>("is_active").unwrap_or(true),
            })
        })
        .collect();
    Ok(Json(items))
}

#[utoipa::path(
    delete,
    path = "/api/admin/holidays/{id}",
    tag = "Holidays",
    security(("bearerAuth" = [])),
    responses((status = 200, description = "공휴일 삭제"))
)]
pub async fn delete_holiday(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
) -> Result<Json<serde_json::Value>, AppError> {
    let res = sqlx::query("DELETE FROM `system_holiday` WHERE `id` = ? AND `tenant_id` = ?")
        .bind(&id)
        .bind(&admin.tenant_id)
        .execute(&state.db)
        .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("공휴일을 찾을 수 없습니다.".to_string()));
    }
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(patch, path = "/api/calendar/calendars/{id}", tag = "Calendar", security(("bearerAuth" = [])), responses((status = 200, description = "캘린더 수정")))]
pub async fn update_calendar(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let name = body.get("name").and_then(|v| v.as_str());
    let color = body.get("color").and_then(|v| v.as_str());
    let is_visible = body.get("isVisible").and_then(|v| v.as_bool());
    let cal_type = body
        .get("type")
        .and_then(|v| v.as_str())
        .filter(|s| matches!(*s, "PERSONAL" | "SHARED"));
    sqlx::query(
        "UPDATE `calendar` SET
            `name` = COALESCE(?, `name`),
            `color` = COALESCE(?, `color`),
            `is_visible` = COALESCE(?, `is_visible`),
            `type` = CASE WHEN `is_default` = FALSE AND `type` != 'HOLIDAY' AND ? IS NOT NULL THEN ? ELSE `type` END
         WHERE `id` = ? AND `user_id` = ?",
    )
    .bind(name)
    .bind(color)
    .bind(is_visible)
    .bind(cal_type)
    .bind(cal_type)
    .bind(&id)
    .bind(&user.id)
    .execute(&state.db)
    .await?;
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(patch, path = "/api/calendar/events/{id}", tag = "Calendar", security(("bearerAuth" = [])), responses((status = 200, description = "일정 수정")))]
pub async fn update_event(
    user: AuthUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let calendar_id = body
        .get("calendarId")
        .and_then(|v| v.as_str())
        .filter(|s| !s.trim().is_empty());
    let title = body.get("title").and_then(|v| v.as_str());
    let description = body.get("description").and_then(|v| v.as_str());
    let location = body.get("location").and_then(|v| v.as_str());
    let is_all_day = body.get("isAllDay").and_then(|v| v.as_bool());
    let rrule = body.get("rrule").and_then(|v| v.as_str());
    let reminder_minutes = body.get("reminderMinutesBefore").and_then(|v| v.as_i64()).map(|n| n as i32);
    let clear_reminder = body.get("reminderMinutesBefore").is_some_and(|v| v.is_null());
    let reminder_channel = body
        .get("reminderChannel")
        .and_then(|v| v.as_str())
        .filter(|s| matches!(*s, "EMAIL" | "PUSH" | "BOTH"));
    let start_at = body
        .get("startAt")
        .and_then(|v| v.as_str())
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.naive_utc());
    let end_at = body
        .get("endAt")
        .and_then(|v| v.as_str())
        .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
        .map(|d| d.naive_utc());

    let res = sqlx::query(
        "UPDATE `calendar_event` SET
            `calendar_id` = COALESCE(?, `calendar_id`),
            `title` = COALESCE(?, `title`),
            `description` = COALESCE(?, `description`),
            `location` = COALESCE(?, `location`),
            `start_at` = COALESCE(?, `start_at`),
            `end_at` = COALESCE(?, `end_at`),
            `is_all_day` = COALESCE(?, `is_all_day`),
            `rrule` = COALESCE(?, `rrule`),
            `reminder_minutes_before` = CASE WHEN ? THEN NULL ELSE COALESCE(?, `reminder_minutes_before`) END,
            `reminder_channel` = COALESCE(?, `reminder_channel`),
            `reminder_sent_at` = CASE WHEN ? IS NOT NULL OR ? IS NOT NULL OR ? THEN NULL ELSE `reminder_sent_at` END
         WHERE `id` = ? AND `user_id` = ?",
    )
    .bind(calendar_id)
    .bind(title)
    .bind(description)
    .bind(location)
    .bind(start_at)
    .bind(end_at)
    .bind(is_all_day)
    .bind(rrule)
    .bind(clear_reminder)
    .bind(reminder_minutes)
    .bind(reminder_channel)
    .bind(start_at)
    .bind(reminder_minutes)
    .bind(clear_reminder)
    .bind(&id)
    .bind(&user.id)
    .execute(&state.db)
    .await?;
    if res.rows_affected() == 0 {
        return Err(AppError::NotFound("일정을 찾을 수 없습니다.".to_string()));
    }
    crate::services::cross_sync::cancel_linked_from_calendar(&state.db, &user.tenant_id, &user.id, &id).await;
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}

#[utoipa::path(get, path = "/api/calendar/export-ics", tag = "Calendar", security(("bearerAuth" = [])), responses((status = 200, description = "일정 ICS 내보내기")))]
pub async fn export_ics(user: AuthUser, State(state): State<AppState>) -> Result<axum::response::Response, AppError> {
    let rows = sqlx::query("SELECT `id`, `title`, `description`, `location`, `start_at`, `end_at`, `rrule` FROM `calendar_event` WHERE `user_id` = ?")
        .bind(&user.id).fetch_all(&state.db).await?;
    let mut ics = String::from("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//LEMail//Calendar//KO\r\n");
    for r in rows {
        let eid: String = r.try_get("id").unwrap_or_default();
        let title: String = r.try_get("title").unwrap_or_default();
        let desc: Option<String> = r.try_get("description").ok().flatten();
        let loc: Option<String> = r.try_get("location").ok().flatten();
        let start_at: Option<NaiveDateTime> = r.try_get("start_at").ok().flatten();
        let end_at: Option<NaiveDateTime> = r.try_get("end_at").ok().flatten();
        let rrule: Option<String> = r.try_get("rrule").ok().flatten();
        ics.push_str(&format!("BEGIN:VEVENT\r\nUID:{eid}\r\nSUMMARY:{title}\r\n"));
        if let Some(s) = start_at {
            ics.push_str(&format!("DTSTART:{}Z\r\n", s.format("%Y%m%dT%H%M%S")));
        }
        if let Some(e) = end_at {
            ics.push_str(&format!("DTEND:{}Z\r\n", e.format("%Y%m%dT%H%M%S")));
        }
        if let Some(d) = desc.filter(|s| !s.is_empty()) {
            ics.push_str(&format!("DESCRIPTION:{}\r\n", d.replace('\n', "\\n")));
        }
        if let Some(l) = loc.filter(|s| !s.is_empty()) {
            ics.push_str(&format!("LOCATION:{l}\r\n"));
        }
        if let Some(rr) = rrule.filter(|s| !s.is_empty()) {
            ics.push_str(&format!("RRULE:{rr}\r\n"));
        }
        ics.push_str("END:VEVENT\r\n");
    }
    ics.push_str("END:VCALENDAR\r\n");
    let resp = axum::response::Response::builder()
        .status(StatusCode::OK)
        .header(axum::http::header::CONTENT_TYPE, "text/calendar; charset=utf-8")
        .header(axum::http::header::CONTENT_DISPOSITION, "attachment; filename=\"calendar.ics\"")
        .body(axum::body::Body::from(ics))
        .map_err(|e| AppError::Internal(e.to_string()))?;
    Ok(resp)
}

fn parse_ics_dt(raw: &str) -> Option<NaiveDateTime> {
    let val = raw.split(':').last().unwrap_or(raw).trim().trim_end_matches('Z');
    if let Ok(dt) = NaiveDateTime::parse_from_str(val, "%Y%m%dT%H%M%S") {
        return Some(dt);
    }
    if let Ok(d) = chrono::NaiveDate::parse_from_str(val, "%Y%m%d") {
        return d.and_hms_opt(0, 0, 0);
    }
    None
}

#[utoipa::path(post, path = "/api/calendar/import-ics", tag = "Calendar", security(("bearerAuth" = [])), responses((status = 200, description = "일정 ICS 가져오기")))]
pub async fn import_ics(
    user: AuthUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let ics = body
        .get("icsContent")
        .or_else(|| body.get("content"))
        .or_else(|| body.get("ics"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    if ics.trim().is_empty() {
        return Ok(Json(serde_json::json!({ "success": true, "imported": 0 })));
    }

    let cal_id: String = if let Some(cid) = body.get("calendarId").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
        cid.to_string()
    } else {
        sqlx::query_scalar::<_, String>("SELECT `id` FROM `calendar` WHERE `user_id` = ? ORDER BY `is_default` DESC LIMIT 1")
            .bind(&user.id)
            .fetch_optional(&state.db)
            .await?
            .ok_or_else(|| AppError::NotFound("캘린더를 찾을 수 없습니다.".to_string()))?
    };

    let mut imported = 0i32;
    for block in ics.split("BEGIN:VEVENT").skip(1) {
        let end_block = block.split("END:VEVENT").next().unwrap_or("");
        let mut summary = String::new();
        let mut desc: Option<String> = None;
        let mut loc: Option<String> = None;
        let mut dt_start: Option<NaiveDateTime> = None;
        let mut dt_end: Option<NaiveDateTime> = None;
        let mut rrule: Option<String> = None;
        for line in end_block.lines() {
            let l = line.trim();
            if let Some(v) = l.strip_prefix("SUMMARY:") {
                summary = v.trim().to_string();
            } else if let Some(v) = l.strip_prefix("DESCRIPTION:") {
                desc = Some(v.trim().replace("\\n", "\n"));
            } else if let Some(v) = l.strip_prefix("LOCATION:") {
                loc = Some(v.trim().to_string());
            } else if l.starts_with("DTSTART") {
                dt_start = parse_ics_dt(l);
            } else if l.starts_with("DTEND") {
                dt_end = parse_ics_dt(l);
            } else if let Some(v) = l.strip_prefix("RRULE:") {
                rrule = Some(v.trim().to_string());
            }
        }
        if summary.is_empty() {
            continue;
        }
        let s = dt_start.unwrap_or_else(|| Utc::now().naive_utc());
        let e = dt_end.unwrap_or_else(|| s + chrono::Duration::hours(1));
        if sqlx::query(
            "INSERT INTO `calendar_event` (`id`, `tenant_id`, `calendar_id`, `user_id`, `title`, `description`, `location`, `start_at`, `end_at`, `rrule`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(uuid::Uuid::new_v4().to_string())
        .bind(&user.tenant_id)
        .bind(&cal_id)
        .bind(&user.id)
        .bind(&summary)
        .bind(&desc)
        .bind(&loc)
        .bind(s)
        .bind(e)
        .bind(&rrule)
        .execute(&state.db)
        .await
        .is_ok()
        {
            imported += 1;
        }
    }
    Ok(Json(serde_json::json!({ "success": true, "imported": imported })))
}

struct HolidaySettingKeys;

impl HolidaySettingKeys {
    const KASI_API_KEY: &'static str = "HOLIDAY_KASI_API_KEY";
    const AUTO_SYNC: &'static str = "HOLIDAY_AUTO_SYNC";
    const ICS_URL: &'static str = "HOLIDAY_ICS_URL";
    const LAST_SYNCED_AT: &'static str = "HOLIDAY_LAST_SYNCED_AT";
    const LAST_SYNC_STATUS: &'static str = "HOLIDAY_LAST_SYNC_STATUS";
}

async fn upsert_holiday_setting(
    db: &sqlx::MySqlPool,
    tenant_id: &str,
    key: &str,
    value: &str,
    value_type: &str,
) -> Result<(), AppError> {
    let is_secret = key == HolidaySettingKeys::KASI_API_KEY;
    sqlx::query(
        "INSERT INTO `system_settings` (`id`, `tenant_id`, `key`, `value`, `category`, `value_type`, `is_encrypted`, `is_secret`)
         VALUES (?, ?, ?, ?, 'SERVER', ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           `value` = VALUES(`value`),
           `is_encrypted` = VALUES(`is_encrypted`),
           `is_secret` = VALUES(`is_secret`)",
    )
    .bind(uuid::Uuid::new_v4().to_string())
    .bind(tenant_id)
    .bind(key)
    .bind(value)
    .bind(value_type)
    .bind(is_secret)
    .bind(is_secret)
    .execute(db)
    .await?;
    Ok(())
}

async fn load_holiday_settings_dto(
    db: &sqlx::MySqlPool,
    tenant_id: &str,
) -> Result<serde_json::Value, AppError> {
    let rows = sqlx::query(
        "SELECT `key`, `value` FROM `system_settings`
         WHERE `tenant_id` = ?
           AND `key` IN (
             'HOLIDAY_KASI_API_KEY',
             'HOLIDAY_AUTO_SYNC',
             'HOLIDAY_ICS_URL',
             'HOLIDAY_LAST_SYNCED_AT',
             'HOLIDAY_LAST_SYNC_STATUS'
           )",
    )
    .bind(tenant_id)
    .fetch_all(db)
    .await?;

    let mut map = std::collections::HashMap::<String, String>::new();
    for r in rows {
        let k: String = r.try_get("key").unwrap_or_default();
        if let Ok(Some(v)) = r.try_get::<Option<String>, _>("value") {
            map.insert(k, v);
        }
    }

    let auto_sync_enabled = map
        .get(HolidaySettingKeys::AUTO_SYNC)
        .map(|v| v == "true" || v == "1")
        .unwrap_or(true);
    let has_kasi_api_key = map
        .get(HolidaySettingKeys::KASI_API_KEY)
        .is_some_and(|v| !v.trim().is_empty());
    let ics_feed_url = map
        .get(HolidaySettingKeys::ICS_URL)
        .cloned()
        .unwrap_or_default();
    let last_synced_at = map
        .get(HolidaySettingKeys::LAST_SYNCED_AT)
        .filter(|v| !v.is_empty())
        .cloned();
    let last_sync_status = map
        .get(HolidaySettingKeys::LAST_SYNC_STATUS)
        .filter(|v| !v.is_empty())
        .cloned();

    Ok(serde_json::json!({
        "autoSyncEnabled": auto_sync_enabled,
        "hasKasiApiKey": has_kasi_api_key,
        "kasiApiKey": "",
        "icsFeedUrl": ics_feed_url,
        "lastSyncedAt": last_synced_at,
        "lastSyncStatus": last_sync_status,
    }))
}

fn encode_service_key(raw: &str) -> String {
    let trimmed = raw.trim();
    // Encoding keys from data.go.kr already contain percent-encoded sequences (e.g. %2B, %2F, %3D)
    if trimmed.contains('%') {
        return trimmed.to_string();
    }
    let mut out = String::with_capacity(trimmed.len() * 2);
    for b in trimmed.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            _ => {
                out.push_str(&format!("%{:02X}", b));
            }
        }
    }
    out
}

fn extract_xml_tag(xml: &str, tag: &str) -> Option<String> {
    let start_tag = format!("<{}>", tag);
    let end_tag = format!("</{}>", tag);
    let start = xml.find(&start_tag)? + start_tag.len();
    let end = xml[start..].find(&end_tag)? + start;
    Some(xml[start..end].trim().to_string())
}

async fn fetch_kasi_holidays(
    client: &reqwest::Client,
    api_key: &str,
    year: i32,
) -> Result<Vec<(String, i32, String, bool)>, String> {
    let encoded_key = encode_service_key(api_key);
    let url = format!(
        "https://apis.data.go.kr/B090041/openapi/service/SpcdeInfoService/getRestDeInfo?serviceKey={}&solYear={}&numOfRows=100&_type=json",
        encoded_key, year
    );
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("천문연 API 호출 실패 ({}년): {}", year, e.without_url()))?;

    let status = resp.status();
    let text = resp
        .text()
        .await
        .map_err(|e| format!("천문연 API 응답 읽기 실패 ({}년): {}", year, e.without_url()))?;

    if !status.is_success() {
        return Err(format!("천문연 API HTTP 오류 ({}): {}", status.as_u16(), text));
    }

    let json: serde_json::Value = match serde_json::from_str(&text) {
        Ok(v) => v,
        Err(_) => {
            let auth_msg = extract_xml_tag(&text, "returnAuthMsg")
                .or_else(|| extract_xml_tag(&text, "errMsg"))
                .unwrap_or_else(|| "JSON 파싱 실패".to_string());
            return Err(format!("천문연 API 오류 ({}년): {}", year, auth_msg));
        }
    };

    let header = &json["response"]["header"];
    let result_code = header["resultCode"].as_str().unwrap_or("");
    if !result_code.is_empty() && result_code != "00" {
        let result_msg = header["resultMsg"].as_str().unwrap_or("알 수 없는 오류");
        return Err(format!(
            "천문연 API 오류 ({}년, {}): {}",
            year, result_code, result_msg
        ));
    }

    let items_val = &json["response"]["body"]["items"]["item"];
    let item_list: Vec<&serde_json::Value> = match items_val {
        serde_json::Value::Array(arr) => arr.iter().collect(),
        serde_json::Value::Object(_) => vec![items_val],
        _ => vec![],
    };

    let mut results = Vec::new();
    for item in item_list {
        let is_holiday = item
            .get("isHoliday")
            .and_then(|v| v.as_str())
            .unwrap_or("Y");
        if is_holiday != "Y" {
            continue;
        }
        let name = item
            .get("dateName")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .trim()
            .to_string();
        if name.is_empty() {
            continue;
        }
        let loc_str = if let Some(n) = item.get("locdate").and_then(|v| v.as_i64()) {
            n.to_string()
        } else if let Some(s) = item.get("locdate").and_then(|v| v.as_str()) {
            s.trim().to_string()
        } else {
            continue;
        };
        if loc_str.len() != 8 {
            continue;
        }
        let holiday_date = format!("{}-{}-{}", &loc_str[0..4], &loc_str[4..6], &loc_str[6..8]);
        let item_year = loc_str[0..4].parse::<i32>().unwrap_or(year);
        let is_sub = name.contains("대체");
        results.push((holiday_date, item_year, name, is_sub));
    }

    Ok(results)
}

fn parse_ics_holidays(ics_text: &str, filter_years: Option<&[i32]>) -> Vec<(String, i32, String, bool)> {
    let unfolded = ics_text.replace("\r\n ", "").replace("\n ", "");
    let mut results = Vec::new();
    for block in unfolded.split("BEGIN:VEVENT").skip(1) {
        let end_block = block.split("END:VEVENT").next().unwrap_or("");
        let mut summary = String::new();
        let mut dt_opt: Option<NaiveDateTime> = None;
        for line in end_block.lines() {
            let l = line.trim();
            if let Some(v) = l.strip_prefix("SUMMARY:") {
                summary = v
                    .trim()
                    .replace("\\,", ",")
                    .replace("\\;", ";");
            } else if l.starts_with("DTSTART") {
                dt_opt = parse_ics_dt(l);
            }
        }
        if !summary.is_empty() {
            if let Some(dt) = dt_opt {
                let y = chrono::Datelike::year(&dt);
                if let Some(years) = filter_years {
                    if !years.contains(&y) {
                        continue;
                    }
                }
                let hd = dt.format("%Y-%m-%d").to_string();
                let is_sub = summary.contains("대체");
                results.push((hd, y, summary, is_sub));
            }
        }
    }
    results
}

async fn upsert_holiday_record(
    db: &sqlx::MySqlPool,
    tenant_id: &str,
    holiday_date: &str,
    year: i32,
    name: &str,
    is_substitute: bool,
    source: &str,
) -> Result<(i32, i32), AppError> {
    let exact = sqlx::query(
        "SELECT `id`, `source` FROM `system_holiday` WHERE `tenant_id` = ? AND `holiday_date` = ? AND `name` = ? LIMIT 1",
    )
    .bind(tenant_id)
    .bind(holiday_date)
    .bind(name)
    .fetch_optional(db)
    .await?;

    let existing = if exact.is_some() {
        exact
    } else {
        sqlx::query(
            "SELECT `id`, `source` FROM `system_holiday` WHERE `tenant_id` = ? AND `holiday_date` = ? LIMIT 1",
        )
        .bind(tenant_id)
        .bind(holiday_date)
        .fetch_optional(db)
        .await?
    };

    if let Some(row) = existing {
        let existing_source: String = row.try_get("source").unwrap_or_default();
        if existing_source == "ADMIN_MANUAL" {
            return Ok((0, 1));
        }
        let existing_id: String = row.try_get("id").unwrap_or_default();
        sqlx::query(
            "UPDATE `system_holiday` SET `name` = ?, `year` = ?, `is_substitute` = ?, `source` = ? WHERE `id` = ? AND `tenant_id` = ?",
        )
        .bind(name)
        .bind(year)
        .bind(is_substitute)
        .bind(source)
        .bind(&existing_id)
        .bind(tenant_id)
        .execute(db)
        .await?;
        Ok((1, 0))
    } else {
        sqlx::query(
            "INSERT INTO `system_holiday` (`id`, `tenant_id`, `holiday_date`, `year`, `name`, `is_substitute`, `source`) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(uuid::Uuid::new_v4().to_string())
        .bind(tenant_id)
        .bind(holiday_date)
        .bind(year)
        .bind(name)
        .bind(is_substitute)
        .bind(source)
        .execute(db)
        .await?;
        Ok((1, 0))
    }
}

#[utoipa::path(get, path = "/api/admin/holidays/settings", tag = "Holidays", security(("bearerAuth" = [])), responses((status = 200, description = "공휴일 동기화 설정 조회")))]
pub async fn get_holiday_settings(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
) -> Result<Json<serde_json::Value>, AppError> {
    let dto = load_holiday_settings_dto(&state.db, &admin.tenant_id).await?;
    Ok(Json(dto))
}

#[utoipa::path(patch, path = "/api/admin/holidays/settings", tag = "Holidays", security(("bearerAuth" = [])), responses((status = 200, description = "공휴일 동기화 설정 저장")))]
pub async fn update_holiday_settings(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    if body
        .get("clearKasiApiKey")
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        upsert_holiday_setting(
            &state.db,
            &admin.tenant_id,
            HolidaySettingKeys::KASI_API_KEY,
            "",
            "string",
        )
        .await?;
    } else if let Some(kasi_key) = body
        .get("kasiApiKey")
        .and_then(|v| v.as_str())
        .map(str::trim)
        .filter(|s| !s.is_empty() && !s.contains("••••"))
    {
        let encrypted_key = state
            .crypto
            .encrypt(kasi_key)
            .map_err(AppError::Internal)?;
        upsert_holiday_setting(
            &state.db,
            &admin.tenant_id,
            HolidaySettingKeys::KASI_API_KEY,
            &encrypted_key,
            "string",
        )
        .await?;
    }

    if let Some(auto_sync) = body
        .get("autoSyncEnabled")
        .or_else(|| body.get("autoSync"))
        .and_then(|v| v.as_bool())
    {
        upsert_holiday_setting(
            &state.db,
            &admin.tenant_id,
            HolidaySettingKeys::AUTO_SYNC,
            if auto_sync { "true" } else { "false" },
            "boolean",
        )
        .await?;
    }

    if let Some(ics_url) = body
        .get("icsFeedUrl")
        .or_else(|| body.get("icsUrl"))
        .and_then(|v| v.as_str())
    {
        upsert_holiday_setting(
            &state.db,
            &admin.tenant_id,
            HolidaySettingKeys::ICS_URL,
            ics_url.trim(),
            "string",
        )
        .await?;
    }

    let dto = load_holiday_settings_dto(&state.db, &admin.tenant_id).await?;
    Ok(Json(dto))
}

#[utoipa::path(post, path = "/api/admin/holidays/sync", tag = "Holidays", security(("bearerAuth" = [])), responses((status = 200, description = "공휴일 동기화")))]
pub async fn sync_holidays(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    raw_body: String,
) -> Result<Json<serde_json::Value>, AppError> {
    let body = serde_json::from_str::<serde_json::Value>(&raw_body).ok();
    let current_year = chrono::Datelike::year(&Utc::now());
    let target_years: Vec<i32> = if let Some(arr) = body
        .as_ref()
        .and_then(|b| b.get("years"))
        .and_then(|v| v.as_array())
    {
        let parsed: Vec<i32> = arr
            .iter()
            .filter_map(|v| v.as_i64().map(|y| y as i32))
            .collect();
        if parsed.is_empty() {
            vec![current_year, current_year + 1]
        } else {
            parsed
        }
    } else if let Some(y) = body
        .as_ref()
        .and_then(|b| b.get("year"))
        .and_then(|v| v.as_i64())
    {
        vec![y as i32]
    } else {
        vec![current_year, current_year + 1]
    };

    let rows = sqlx::query(
        "SELECT `key`, `value` FROM `system_settings` WHERE `tenant_id` = ? AND `key` IN ('HOLIDAY_KASI_API_KEY', 'HOLIDAY_ICS_URL')",
    )
    .bind(&admin.tenant_id)
    .fetch_all(&state.db)
    .await?;

    let mut kasi_key: Option<String> = None;
    let mut ics_url: Option<String> = None;
    for r in rows {
        let k: String = r.try_get("key").unwrap_or_default();
        let v: String = r.try_get::<Option<String>, _>("value").ok().flatten().unwrap_or_default();
        let trimmed = v.trim().to_string();
        if trimmed.is_empty() {
            continue;
        }
        if k == HolidaySettingKeys::KASI_API_KEY {
            let plain = state.crypto.decrypt(&trimmed).unwrap_or(trimmed);
            let plain_trimmed = plain.trim().to_string();
            if !plain_trimmed.is_empty() {
                kasi_key = Some(plain_trimmed);
            }
        } else if k == HolidaySettingKeys::ICS_URL {
            ics_url = Some(trimmed);
        }
    }

    if kasi_key.is_none() && ics_url.is_none() {
        return Err(AppError::BadRequest(
            "KASI API 인증키 또는 보조 ICS 피드 URL을 먼저 저장해 주세요.".to_string(),
        ));
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|e| AppError::Internal(format!("HTTP 클라이언트 초기화 실패: {}", e)))?;

    let mut collected: Vec<(String, i32, String, bool)> = Vec::new();
    let mut used_source = "KASI_API";
    let mut kasi_error: Option<String> = None;

    if let Some(ref key) = kasi_key {
        let mut all_ok = true;
        let mut temp = Vec::new();
        for &y in &target_years {
            match fetch_kasi_holidays(&client, key, y).await {
                Ok(items) => temp.extend(items),
                Err(e) => {
                    all_ok = false;
                    kasi_error = Some(e);
                    break;
                }
            }
        }
        if all_ok {
            collected = temp;
            used_source = "KASI_API";
        }
    }

    if collected.is_empty() && (kasi_key.is_none() || kasi_error.is_some()) {
        if let Some(ref url) = ics_url {
            match client.get(url).send().await {
                Ok(resp) if resp.status().is_success() => {
                    let ics_text = resp.text().await.map_err(|e| {
                        AppError::BadRequest(format!("ICS 피드 응답 읽기 실패: {}", e))
                    })?;
                    collected = parse_ics_holidays(&ics_text, Some(&target_years));
                    used_source = "ICS_IMPORT";
                }
                Ok(resp) => {
                    let err_msg = format!(
                        "ICS 피드 호출 실패 (HTTP {}){}",
                        resp.status().as_u16(),
                        kasi_error
                            .as_ref()
                            .map(|e| format!(" / {}", e))
                            .unwrap_or_default()
                    );
                    let synced_at = Utc::now().to_rfc3339();
                    let _ = upsert_holiday_setting(&state.db, &admin.tenant_id, HolidaySettingKeys::LAST_SYNCED_AT, &synced_at, "string").await;
                    let _ = upsert_holiday_setting(&state.db, &admin.tenant_id, HolidaySettingKeys::LAST_SYNC_STATUS, &format!("실패: {}", err_msg), "string").await;
                    return Err(AppError::BadRequest(err_msg));
                }
                Err(e) => {
                    let err_msg = format!(
                        "ICS 피드 연결 실패: {}{}",
                        e,
                        kasi_error
                            .as_ref()
                            .map(|ke| format!(" / {}", ke))
                            .unwrap_or_default()
                    );
                    let synced_at = Utc::now().to_rfc3339();
                    let _ = upsert_holiday_setting(&state.db, &admin.tenant_id, HolidaySettingKeys::LAST_SYNCED_AT, &synced_at, "string").await;
                    let _ = upsert_holiday_setting(&state.db, &admin.tenant_id, HolidaySettingKeys::LAST_SYNC_STATUS, &format!("실패: {}", err_msg), "string").await;
                    return Err(AppError::BadRequest(err_msg));
                }
            }
        } else if let Some(err_msg) = kasi_error {
            let synced_at = Utc::now().to_rfc3339();
            let _ = upsert_holiday_setting(&state.db, &admin.tenant_id, HolidaySettingKeys::LAST_SYNCED_AT, &synced_at, "string").await;
            let _ = upsert_holiday_setting(&state.db, &admin.tenant_id, HolidaySettingKeys::LAST_SYNC_STATUS, &format!("실패: {}", err_msg), "string").await;
            return Err(AppError::BadRequest(err_msg));
        }
    }

    let mut upserted = 0i32;
    let mut skipped_manual = 0i32;
    for (hd, y, name, is_sub) in collected {
        let (u, s) = upsert_holiday_record(
            &state.db,
            &admin.tenant_id,
            &hd,
            y,
            &name,
            is_sub,
            used_source,
        )
        .await?;
        upserted += u;
        skipped_manual += s;
    }

    let synced_at = Utc::now().to_rfc3339();
    let status_text = format!("성공 ({}, 반영 {}건)", used_source, upserted);
    upsert_holiday_setting(
        &state.db,
        &admin.tenant_id,
        HolidaySettingKeys::LAST_SYNCED_AT,
        &synced_at,
        "string",
    )
    .await?;
    upsert_holiday_setting(
        &state.db,
        &admin.tenant_id,
        HolidaySettingKeys::LAST_SYNC_STATUS,
        &status_text,
        "string",
    )
    .await?;

    Ok(Json(serde_json::json!({
        "syncedYears": target_years,
        "upserted": upserted,
        "skippedManual": skipped_manual,
        "source": used_source,
        "syncedAt": synced_at,
    })))
}

#[utoipa::path(post, path = "/api/admin/holidays/import-ics", tag = "Holidays", security(("bearerAuth" = [])), responses((status = 200, description = "공휴일 ICS 가져오기")))]
pub async fn import_holidays_ics(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let ics = body
        .get("icsContent")
        .or_else(|| body.get("content"))
        .or_else(|| body.get("ics"))
        .and_then(|v| v.as_str())
        .unwrap_or("");
    let parsed = parse_ics_holidays(ics, None);
    let mut upserted = 0i32;
    let mut skipped_manual = 0i32;
    let mut synced_years = Vec::new();
    for (hd, y, name, is_sub) in parsed {
        if !synced_years.contains(&y) {
            synced_years.push(y);
        }
        let (u, s) = upsert_holiday_record(
            &state.db,
            &admin.tenant_id,
            &hd,
            y,
            &name,
            is_sub,
            "ICS_IMPORT",
        )
        .await?;
        upserted += u;
        skipped_manual += s;
    }
    let synced_at = Utc::now().to_rfc3339();
    Ok(Json(serde_json::json!({
        "syncedYears": synced_years,
        "upserted": upserted,
        "skippedManual": skipped_manual,
        "source": "ICS_IMPORT",
        "syncedAt": synced_at,
    })))
}

#[utoipa::path(post, path = "/api/admin/holidays", tag = "Holidays", security(("bearerAuth" = [])), responses((status = 201, description = "공휴일 추가")))]
pub async fn create_holiday(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Json(body): Json<serde_json::Value>,
) -> Result<(StatusCode, Json<serde_json::Value>), AppError> {
    let id = uuid::Uuid::new_v4().to_string();
    let holiday_date = body
        .get("holidayDate")
        .and_then(|v| v.as_str())
        .unwrap_or("2026-01-01");
    let name = body
        .get("name")
        .and_then(|v| v.as_str())
        .unwrap_or("공휴일");
    let parsed_year = holiday_date
        .get(0..4)
        .and_then(|s| s.parse::<i32>().ok())
        .unwrap_or_else(|| chrono::Datelike::year(&Utc::now()));
    let year = body
        .get("year")
        .and_then(|v| v.as_i64())
        .map(|y| y as i32)
        .unwrap_or(parsed_year);
    let is_sub = body
        .get("isSubstitute")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let is_active = body
        .get("isActive")
        .and_then(|v| v.as_bool())
        .unwrap_or(true);
    let existing_name: Option<String> = sqlx::query_scalar(
        "SELECT `name` FROM `system_holiday` WHERE `tenant_id` = ? AND `holiday_date` = ? LIMIT 1",
    )
    .bind(&admin.tenant_id)
    .bind(holiday_date)
    .fetch_optional(&state.db)
    .await?;
    if let Some(dup_name) = existing_name {
        return Err(AppError::Conflict(format!(
            "{} 날짜에 이미 공휴일({})이 등록되어 있습니다.",
            holiday_date, dup_name
        )));
    }
    sqlx::query("INSERT INTO `system_holiday` (`id`, `tenant_id`, `holiday_date`, `year`, `name`, `is_substitute`, `source`, `is_active`) VALUES (?, ?, ?, ?, ?, ?, 'ADMIN_MANUAL', ?)")
        .bind(&id)
        .bind(&admin.tenant_id)
        .bind(holiday_date)
        .bind(year)
        .bind(name)
        .bind(is_sub)
        .bind(is_active)
        .execute(&state.db)
        .await?;
    Ok((
        StatusCode::CREATED,
        Json(serde_json::json!({
            "id": id,
            "holidayDate": holiday_date,
            "year": year,
            "name": name,
            "isSubstitute": is_sub,
            "source": "ADMIN_MANUAL",
            "isActive": is_active,
        })),
    ))
}

#[utoipa::path(patch, path = "/api/admin/holidays/{id}", tag = "Holidays", security(("bearerAuth" = [])), responses((status = 200, description = "공휴일 수정")))]
pub async fn update_holiday(
    AdminUser(admin): AdminUser,
    State(state): State<AppState>,
    Path(id): Path<String>,
    Json(body): Json<serde_json::Value>,
) -> Result<Json<serde_json::Value>, AppError> {
    let name = body.get("name").and_then(|v| v.as_str());
    let is_active = body.get("isActive").and_then(|v| v.as_bool());
    sqlx::query("UPDATE `system_holiday` SET `name` = COALESCE(?, `name`), `is_active` = COALESCE(?, `is_active`) WHERE `id` = ? AND `tenant_id` = ?")
        .bind(name).bind(is_active).bind(&id).bind(&admin.tenant_id)
        .execute(&state.db).await?;
    Ok(Json(serde_json::json!({ "success": true, "id": id })))
}
