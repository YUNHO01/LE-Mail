use chrono::{NaiveDateTime, Utc};
use sqlx::{MySqlPool, Row};

use crate::error::AppError;
use crate::services::visitor_policy::{compute_initial_status, resolve_effective_policy};

#[derive(Debug, Clone)]
pub struct ExternalAttendeeSeed {
    pub name: String,
    pub email: String,
    pub phone: Option<String>,
    pub company: Option<String>,
}

/// 사용자 기본 캘린더 ID를 조회하거나 생성합니다.
pub async fn ensure_default_calendar_id(
    pool: &MySqlPool,
    tenant_id: &str,
    user_id: &str,
) -> Result<String, AppError> {
    if let Some(id) = sqlx::query_scalar::<_, String>(
        "SELECT `id` FROM `calendar` WHERE `user_id` = ? ORDER BY `is_default` DESC, `created_at` ASC LIMIT 1",
    )
    .bind(user_id)
    .fetch_optional(pool)
    .await?
    {
        return Ok(id);
    }

    let cal_id = uuid::Uuid::new_v4().to_string();
    sqlx::query(
        "INSERT INTO `calendar` (`id`, `tenant_id`, `user_id`, `name`, `color`, `is_default`)
         VALUES (?, ?, ?, '내 캘린더', '#0071e3', TRUE)",
    )
    .bind(&cal_id)
    .bind(tenant_id)
    .bind(user_id)
    .execute(pool)
    .await?;
    Ok(cal_id)
}

/// 캘린더 일정 또는 방문 초대와 연동해 시설 예약을 생성합니다 (시간 충돌 시 409 Conflict).
pub async fn create_facility_booking_linked(
    pool: &MySqlPool,
    tenant_id: &str,
    facility_id: &str,
    requester_id: &str,
    title: &str,
    purpose: Option<&str>,
    start_at: NaiveDateTime,
    end_at: NaiveDateTime,
    calendar_event_id: Option<&str>,
) -> Result<(String, Option<String>), AppError> {
    let fac_row = sqlx::query(
        "SELECT f.`id`, f.`name`, f.`location`, f.`status`, f.`approval_policy`, fg.`is_active` AS `group_is_active`
         FROM `facilities` f
         LEFT JOIN `facility_groups` fg ON fg.`id` = f.`group_id`
         WHERE f.`id` = ? AND f.`tenant_id` = ?
         LIMIT 1",
    )
    .bind(facility_id)
    .bind(tenant_id)
    .fetch_optional(pool)
    .await?
    .ok_or_else(|| AppError::NotFound("선택한 시설을 찾을 수 없습니다.".to_string()))?;

    let status: String = fac_row.try_get("status").unwrap_or_default();
    let group_active: bool = fac_row.try_get("group_is_active").unwrap_or(true);
    if status != "ACTIVE" || !group_active {
        return Err(AppError::BadRequest(
            "현재 운영 중이 아닌 시설은 예약할 수 없습니다.".to_string(),
        ));
    }

    let conflict_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(1)
         FROM `facility_bookings`
         WHERE `tenant_id` = ?
           AND `facility_id` = ?
           AND `status` IN ('APPROVED', 'PENDING')
           AND `start_at` < ?
           AND `end_at` > ?",
    )
    .bind(tenant_id)
    .bind(facility_id)
    .bind(end_at)
    .bind(start_at)
    .fetch_one(pool)
    .await?;

    if conflict_count > 0 {
        return Err(AppError::Conflict(
            "선택한 시간대에 이미 시설 예약이 존재합니다.".to_string(),
        ));
    }

    let approval_policy: String = fac_row
        .try_get("approval_policy")
        .unwrap_or_else(|_| "INSTANT".to_string());
    let initial_status = if approval_policy == "APPROVAL" {
        "PENDING"
    } else {
        "APPROVED"
    };
    let now = Utc::now().naive_utc();
    let approved_at = (initial_status == "APPROVED").then_some(now);
    let booking_id = uuid::Uuid::new_v4().to_string();

    sqlx::query(
        "INSERT INTO `facility_bookings`
         (`id`, `tenant_id`, `facility_id`, `requester_id`, `title`, `purpose`, `attendee_count`,
          `start_at`, `end_at`, `timezone`, `status`, `calendar_event_id`, `approved_at`)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, 'Asia/Seoul', ?, ?, ?)",
    )
    .bind(&booking_id)
    .bind(tenant_id)
    .bind(facility_id)
    .bind(requester_id)
    .bind(title)
    .bind(purpose)
    .bind(start_at)
    .bind(end_at)
    .bind(initial_status)
    .bind(calendar_event_id)
    .bind(approved_at)
    .execute(pool)
    .await?;

    let history_id = uuid::Uuid::new_v4().to_string();
    let _ = sqlx::query(
        "INSERT INTO `facility_booking_histories`
         (`id`, `tenant_id`, `booking_id`, `actor_id`, `actor_role`, `action`, `from_status`, `to_status`)
         VALUES (?, ?, ?, ?, 'REQUESTER', 'CREATED', NULL, ?)",
    )
    .bind(&history_id)
    .bind(tenant_id)
    .bind(&booking_id)
    .bind(requester_id)
    .bind(initial_status)
    .execute(pool)
    .await;

    let fac_name: String = fac_row.try_get("name").unwrap_or_default();
    let fac_loc: Option<String> = fac_row.try_get("location").ok().flatten();
    let display_loc = match fac_loc.filter(|l| !l.trim().is_empty()) {
        Some(l) => format!("{fac_name} ({l})"),
        None => fac_name,
    };

    Ok((booking_id, Some(display_loc)))
}

/// 시설예약과 연동해 신청자 캘린더에 일정을 생성합니다.
pub async fn create_calendar_event_linked(
    pool: &MySqlPool,
    tenant_id: &str,
    user_id: &str,
    title: &str,
    description: Option<&str>,
    location: Option<&str>,
    start_at: NaiveDateTime,
    end_at: NaiveDateTime,
    facility_id: Option<&str>,
    facility_booking_id: Option<&str>,
) -> Option<String> {
    let cal_id = ensure_default_calendar_id(pool, tenant_id, user_id).await.ok()?;
    let event_id = uuid::Uuid::new_v4().to_string();
    let res = sqlx::query(
        "INSERT INTO `calendar_event`
         (`id`, `tenant_id`, `calendar_id`, `user_id`, `title`, `description`, `location`,
          `start_at`, `end_at`, `is_all_day`, `timezone`, `facility_id`, `facility_booking_id`)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, FALSE, 'Asia/Seoul', ?, ?)",
    )
    .bind(&event_id)
    .bind(tenant_id)
    .bind(&cal_id)
    .bind(user_id)
    .bind(title)
    .bind(description)
    .bind(location)
    .bind(start_at)
    .bind(end_at)
    .bind(facility_id)
    .bind(facility_booking_id)
    .execute(pool)
    .await;

    if res.is_ok() {
        Some(event_id)
    } else {
        None
    }
}

/// 외부 참석자(사내 임직원이 아닌 주소록/직접 입력 참석자)에 대해 방문 초대를 자동 생성합니다.
pub async fn create_visitor_invites_for_external_attendees(
    pool: &MySqlPool,
    crypto: &crate::crypto::CryptoService,
    tenant_id: &str,
    host_user_id: &str,
    facility_id: &str,
    visit_title: Option<&str>,
    purpose: &str,
    start_at: NaiveDateTime,
    end_at: NaiveDateTime,
    calendar_event_id: Option<&str>,
    facility_booking_id: Option<&str>,
    attendees: &[ExternalAttendeeSeed],
) -> Vec<(String, String, String)> {
    let mut created = Vec::new();
    if attendees.is_empty() {
        return created;
    }

    // 방문관리가 활성화된 시설 그룹의 시설인지 확인
    let fac_row = sqlx::query(
        "SELECT f.`id`, f.`group_id`
         FROM `facilities` f
         INNER JOIN `facility_groups` fg ON fg.`id` = f.`group_id`
         WHERE f.`id` = ? AND f.`tenant_id` = ?
           AND f.`status` = 'ACTIVE' AND fg.`is_active` = TRUE AND fg.`allow_visitor_management` = TRUE
         LIMIT 1",
    )
    .bind(facility_id)
    .bind(tenant_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten();

    let Some(fac_row) = fac_row else {
        return created;
    };
    let site_id: String = fac_row.try_get("group_id").unwrap_or_default();
    if site_id.is_empty() {
        return created;
    }

    let policy = resolve_effective_policy(pool, tenant_id, facility_id, "DEFAULT")
        .await
        .unwrap_or_default();
    let initial_status = compute_initial_status(policy.approval_policy);

    for att in attendees {
        let email = att.email.trim();
        if email.is_empty() {
            continue;
        }

        // 사내 임직원이면 방문 초청 대상에서 제외
        let is_internal: Option<String> = sqlx::query_scalar(
            "SELECT `id` FROM `user` WHERE `tenant_id` = ? AND LOWER(`email`) = LOWER(?) AND `is_active` = TRUE LIMIT 1",
        )
        .bind(tenant_id)
        .bind(email)
        .fetch_optional(pool)
        .await
        .ok()
        .flatten();
        if is_internal.is_some() {
            continue;
        }

        // 주소록에서 연락처/회사 보완 조회 (암호화된 email/name/phone 복호화 매칭)
        let contact_rows = sqlx::query(
            "SELECT `name`, `email`, `phone`, `company` FROM `contact` WHERE `user_id` = ? AND `email` IS NOT NULL AND `email` != ''",
        )
        .bind(host_user_id)
        .fetch_all(pool)
        .await
        .unwrap_or_default();

        let contact_match = contact_rows.into_iter().find_map(|r| {
            let raw_em: Option<String> = r.try_get("email").ok().flatten();
            let dec_em = raw_em
                .as_deref()
                .map(|v| crypto.decrypt(v).unwrap_or_else(|_| v.to_string()))
                .unwrap_or_default();
            if dec_em.trim().eq_ignore_ascii_case(email) {
                let raw_name: String = r.try_get("name").unwrap_or_default();
                let dec_name = crypto.decrypt(&raw_name).unwrap_or(raw_name);
                let raw_phone: Option<String> = r.try_get("phone").ok().flatten();
                let dec_phone = raw_phone.map(|v| crypto.decrypt(&v).unwrap_or(v));
                let company: Option<String> = r.try_get("company").ok().flatten();
                Some((dec_name, dec_phone, company))
            } else {
                None
            }
        });

        let resolved_name = if !att.name.trim().is_empty() {
            att.name.trim().to_string()
        } else {
            contact_match
                .as_ref()
                .map(|(n, _, _)| n.clone())
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| email.split('@').next().unwrap_or("방문자").to_string())
        };
        let resolved_phone = att
            .phone
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| {
                contact_match
                    .as_ref()
                    .and_then(|(_, p, _)| p.clone())
                    .filter(|s| !s.trim().is_empty())
            })
            .unwrap_or_else(|| "미입력".to_string());
        let resolved_company = att
            .company
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| contact_match.as_ref().and_then(|(_, _, c)| c.clone()));

        let req_id = uuid::Uuid::new_v4().to_string();
        let qr_token_id = uuid::Uuid::new_v4().simple().to_string();
        let short = &uuid::Uuid::new_v4().simple().to_string()[..6].to_uppercase();
        let res_code = format!("VIS-{}-{short}", Utc::now().format("%Y%m%d"));

        let resolved_title = visit_title
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let ins = sqlx::query(
            "INSERT INTO `visitor_requests` (
                `id`, `tenant_id`, `site_id`, `zone_id`, `host_user_id`, `created_by`,
                `reservation_code`, `visit_type`, `status`, `approval_policy_snapshot`,
                `visitor_name`, `visitor_company`, `visitor_email`, `visitor_phone`,
                `purpose`, `visit_title`, `planned_start_at`, `planned_end_at`, `qr_token_id`,
                `calendar_event_id`, `facility_booking_id`
             ) VALUES (?, ?, ?, ?, ?, ?, ?, 'INVITED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&req_id)
        .bind(tenant_id)
        .bind(&site_id)
        .bind(facility_id)
        .bind(host_user_id)
        .bind(host_user_id)
        .bind(&res_code)
        .bind(initial_status.as_str())
        .bind(policy.approval_policy.as_str())
        .bind(&resolved_name)
        .bind(&resolved_company)
        .bind(email)
        .bind(&resolved_phone)
        .bind(purpose)
        .bind(resolved_title)
        .bind(start_at)
        .bind(end_at)
        .bind(&qr_token_id)
        .bind(calendar_event_id)
        .bind(facility_booking_id)
        .execute(pool)
        .await;

        if ins.is_ok() {
            let log_id = uuid::Uuid::new_v4().to_string();
            let _ = sqlx::query(
                "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_id`, `actor_role`, `action`, `to_status`, `reason`)
                 VALUES (?, ?, ?, ?, 'HOST', 'CREATED', ?, '일정/시설예약 연동 자동 초청')",
            )
            .bind(&log_id)
            .bind(tenant_id)
            .bind(&req_id)
            .bind(host_user_id)
            .bind(initial_status.as_str())
            .execute(pool)
            .await;
            created.push((req_id, initial_status.as_str().to_string(), qr_token_id));
        }
    }
    created
}

/// 캘린더 일정 삭제 시 연동된 시설예약 및 방문 초대를 취소합니다.
pub async fn cancel_linked_from_calendar(
    pool: &MySqlPool,
    tenant_id: &str,
    user_id: &str,
    event_id: &str,
) {
    let _ = sqlx::query(
        "UPDATE `facility_bookings`
         SET `status` = 'CANCELLED', `cancel_reason` = '연동된 캘린더 일정 삭제', `cancelled_by` = ?, `cancelled_at` = NOW(6)
         WHERE `tenant_id` = ? AND `calendar_event_id` = ? AND `status` IN ('PENDING', 'APPROVED')",
    )
    .bind(user_id)
    .bind(tenant_id)
    .bind(event_id)
    .execute(pool)
    .await;

    let _ = sqlx::query(
        "UPDATE `visitor_requests`
         SET `status` = 'CANCELLED', `terminated_reason` = '연동된 캘린더 일정 삭제'
         WHERE `tenant_id` = ? AND `calendar_event_id` = ? AND `status` IN ('REQUESTED', 'APPROVED')",
    )
    .bind(tenant_id)
    .bind(event_id)
    .execute(pool)
    .await;
}

/// 시설예약 취소/반려 시 연동된 캘린더 일정 및 방문 초대를 취소합니다.
pub async fn cancel_linked_from_booking(
    pool: &MySqlPool,
    tenant_id: &str,
    booking_id: &str,
    reason: &str,
) {
    let _ = sqlx::query(
        "DELETE FROM `calendar_event` WHERE `tenant_id` = ? AND `facility_booking_id` = ?",
    )
    .bind(tenant_id)
    .bind(booking_id)
    .execute(pool)
    .await;

    let _ = sqlx::query(
        "UPDATE `visitor_requests`
         SET `status` = 'CANCELLED', `terminated_reason` = ?
         WHERE `tenant_id` = ? AND `facility_booking_id` = ? AND `status` IN ('REQUESTED', 'APPROVED')",
    )
    .bind(reason)
    .bind(tenant_id)
    .bind(booking_id)
    .execute(pool)
    .await;
}

/// 방문 초청 취소/반려 시 연동된 시설예약(다른 활성 방문객이 없는 경우)을 취소합니다.
pub async fn cancel_linked_facility_from_visitor(
    pool: &MySqlPool,
    tenant_id: &str,
    actor_id: &str,
    facility_booking_id: &str,
    reason: &str,
) {
    let active_visitors: i64 = sqlx::query_scalar(
        "SELECT COUNT(1) FROM `visitor_requests`
         WHERE `tenant_id` = ? AND `facility_booking_id` = ? AND `status` IN ('REQUESTED', 'APPROVED', 'CHECKED_IN')",
    )
    .bind(tenant_id)
    .bind(facility_booking_id)
    .fetch_one(pool)
    .await
    .unwrap_or(0);

    if active_visitors == 0 {
        let _ = sqlx::query(
            "UPDATE `facility_bookings`
             SET `status` = 'CANCELLED', `cancel_reason` = ?, `cancelled_by` = ?, `cancelled_at` = NOW(6)
             WHERE `tenant_id` = ? AND `id` = ? AND `status` IN ('PENDING', 'APPROVED')",
        )
        .bind(reason)
        .bind(actor_id)
        .bind(tenant_id)
        .bind(facility_booking_id)
        .execute(pool)
        .await;
    }
}
