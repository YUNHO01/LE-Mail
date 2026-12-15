use chrono::{DateTime, Datelike};
use lettre::message::{header::ContentType, Mailbox, MultiPart, SinglePart};
use lettre::Message;
use sqlx::Row;
use std::path::PathBuf;

use crate::routes::facility::resolve_timezone_offset;
use crate::services::webpush;
use crate::state::AppState;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FacilityMailContent {
    pub subject: String,
    pub text_body: String,
    pub html_body: String,
}

#[derive(Debug, Clone)]
pub struct ApprovalRequestNotification {
    pub booking_id: String,
    pub facility_id: String,
    pub facility_name: String,
    pub facility_location: Option<String>,
    pub title: String,
    pub purpose: Option<String>,
    pub requester_name: String,
    pub start_at: String,
    pub end_at: String,
    pub timezone: String,
}

#[derive(Debug, Clone)]
pub struct BookingApprovedNotification {
    pub booking_id: String,
    pub facility_name: String,
    pub facility_location: Option<String>,
    pub title: String,
    pub requester_id: String,
    pub approver_name: String,
    pub start_at: String,
    pub end_at: String,
    pub timezone: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BookingTerminationKind {
    Rejected,
    Cancelled,
}

#[derive(Debug, Clone)]
pub struct BookingTerminatedNotification {
    pub kind: BookingTerminationKind,
    pub booking_id: String,
    pub facility_name: String,
    pub facility_location: Option<String>,
    pub title: String,
    pub requester_id: String,
    pub actor_name: String,
    pub reason: String,
    pub start_at: String,
    pub end_at: String,
    pub timezone: String,
}

pub fn escape_html(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

pub fn format_booking_time_range(start_at: &str, end_at: &str, timezone: &str) -> String {
    let Ok(start_dt) = DateTime::parse_from_rfc3339(start_at.trim()) else {
        return format!("{start_at} ~ {end_at}");
    };
    let Ok(end_dt) = DateTime::parse_from_rfc3339(end_at.trim()) else {
        return format!("{start_at} ~ {end_at}");
    };
    let offset = resolve_timezone_offset(timezone);
    let s = start_dt.with_timezone(&offset);
    let e = end_dt.with_timezone(&offset);
    if s.date_naive() == e.date_naive() {
        format!(
            "{} ~ {} ({})",
            s.format("%Y-%m-%d %H:%M"),
            e.format("%H:%M"),
            timezone
        )
    } else {
        format!(
            "{} ~ {} ({})",
            s.format("%Y-%m-%d %H:%M"),
            e.format("%Y-%m-%d %H:%M"),
            timezone
        )
    }
}

pub fn build_approval_request_mail(info: &ApprovalRequestNotification) -> FacilityMailContent {
    let time_range = format_booking_time_range(&info.start_at, &info.end_at, &info.timezone);
    let location_text = info
        .facility_location
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("-");
    let purpose_text = info
        .purpose
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("-");

    let subject = format!(
        "[시설 예약 승인 요청] {} - {}",
        info.facility_name, info.title
    );

    let text_body = format!(
        "시설 예약 승인 요청이 접수되었습니다.\n\n\
         - 시설명: {}\n\
         - 위치: {}\n\
         - 예약 제목: {}\n\
         - 신청자: {}\n\
         - 이용 시간: {}\n\
         - 이용 목적: {}\n\n\
         시설 예약 관리 화면에서 승인 또는 반려 처리를 진행해 주세요.",
        info.facility_name,
        location_text,
        info.title,
        info.requester_name,
        time_range,
        purpose_text
    );

    let esc_facility = escape_html(&info.facility_name);
    let esc_location = escape_html(location_text);
    let esc_title = escape_html(&info.title);
    let esc_requester = escape_html(&info.requester_name);
    let esc_time = escape_html(&time_range);
    let esc_purpose = escape_html(purpose_text);

    let html_body = format!(
        r#"<div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
  <h2 style="color: #0284c7; margin-top: 0;">시설 예약 승인 요청</h2>
  <p>새로운 시설 예약 승인 요청이 접수되었습니다.</p>
  <div style="background: #f8fafc; padding: 16px; border-radius: 8px; margin: 16px 0;">
    <p style="margin: 4px 0;"><strong>시설명:</strong> {esc_facility}</p>
    <p style="margin: 4px 0;"><strong>위치:</strong> {esc_location}</p>
    <p style="margin: 4px 0;"><strong>예약 제목:</strong> {esc_title}</p>
    <p style="margin: 4px 0;"><strong>신청자:</strong> {esc_requester}</p>
    <p style="margin: 4px 0;"><strong>이용 시간:</strong> {esc_time}</p>
    <p style="margin: 4px 0;"><strong>이용 목적:</strong> {esc_purpose}</p>
  </div>
  <p style="color: #64748b; font-size: 13px;">시설 예약 관리 화면에서 승인 또는 반려 처리를 진행해 주세요.</p>
</div>"#
    );

    FacilityMailContent {
        subject,
        text_body,
        html_body,
    }
}

pub fn build_booking_approved_mail(info: &BookingApprovedNotification) -> FacilityMailContent {
    let time_range = format_booking_time_range(&info.start_at, &info.end_at, &info.timezone);
    let location_text = info
        .facility_location
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("-");

    let subject = format!("[시설 예약 확정] {} - {}", info.facility_name, info.title);

    let text_body = format!(
        "신청하신 시설 예약이 승인 확정되었습니다.\n\n\
         - 시설명: {}\n\
         - 위치: {}\n\
         - 예약 제목: {}\n\
         - 이용 시간: {}\n\
         - 승인자: {}\n\n\
         예약 시간에 맞추어 시설을 이용해 주시기 바랍니다.",
        info.facility_name, location_text, info.title, time_range, info.approver_name
    );

    let esc_facility = escape_html(&info.facility_name);
    let esc_location = escape_html(location_text);
    let esc_title = escape_html(&info.title);
    let esc_time = escape_html(&time_range);
    let esc_approver = escape_html(&info.approver_name);

    let html_body = format!(
        r#"<div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
  <h2 style="color: #059669; margin-top: 0;">시설 예약 확정 안내</h2>
  <p>신청하신 시설 예약이 승인 확정되었습니다.</p>
  <div style="background: #f0fdf4; padding: 16px; border-radius: 8px; margin: 16px 0;">
    <p style="margin: 4px 0;"><strong>시설명:</strong> {esc_facility}</p>
    <p style="margin: 4px 0;"><strong>위치:</strong> {esc_location}</p>
    <p style="margin: 4px 0;"><strong>예약 제목:</strong> {esc_title}</p>
    <p style="margin: 4px 0;"><strong>이용 시간:</strong> {esc_time}</p>
    <p style="margin: 4px 0;"><strong>승인자:</strong> {esc_approver}</p>
  </div>
  <p style="color: #64748b; font-size: 13px;">예약 시간에 맞추어 시설을 이용해 주시기 바랍니다.</p>
</div>"#
    );

    FacilityMailContent {
        subject,
        text_body,
        html_body,
    }
}

pub fn build_booking_terminated_mail(info: &BookingTerminatedNotification) -> FacilityMailContent {
    let time_range = format_booking_time_range(&info.start_at, &info.end_at, &info.timezone);
    let location_text = info
        .facility_location
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("-");

    let (status_label, reason_label, heading_color, box_bg) = match info.kind {
        BookingTerminationKind::Rejected => ("반려", "반려 사유", "#dc2626", "#fef2f2"),
        BookingTerminationKind::Cancelled => ("취소", "취소 사유", "#d97706", "#fffbeb"),
    };

    let subject = format!(
        "[시설 예약 {}] {} - {}",
        status_label, info.facility_name, info.title
    );

    let text_body = format!(
        "신청하신 시설 예약이 {}되었습니다.\n\n\
         - 시설명: {}\n\
         - 위치: {}\n\
         - 예약 제목: {}\n\
         - 이용 시간: {}\n\
         - 처리자: {}\n\
         - {}: {}\n\n\
         필요한 경우 시설 예약 화면에서 다시 신청해 주세요.",
        status_label,
        info.facility_name,
        location_text,
        info.title,
        time_range,
        info.actor_name,
        reason_label,
        info.reason
    );

    let esc_facility = escape_html(&info.facility_name);
    let esc_location = escape_html(location_text);
    let esc_title = escape_html(&info.title);
    let esc_time = escape_html(&time_range);
    let esc_actor = escape_html(&info.actor_name);
    let esc_reason = escape_html(&info.reason);

    let html_body = format!(
        r#"<div style="font-family: 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px;">
  <h2 style="color: {heading_color}; margin-top: 0;">시설 예약 {status_label} 안내</h2>
  <p>신청하신 시설 예약이 {status_label}되었습니다.</p>
  <div style="background: {box_bg}; padding: 16px; border-radius: 8px; margin: 16px 0;">
    <p style="margin: 4px 0;"><strong>시설명:</strong> {esc_facility}</p>
    <p style="margin: 4px 0;"><strong>위치:</strong> {esc_location}</p>
    <p style="margin: 4px 0;"><strong>예약 제목:</strong> {esc_title}</p>
    <p style="margin: 4px 0;"><strong>이용 시간:</strong> {esc_time}</p>
    <p style="margin: 4px 0;"><strong>처리자:</strong> {esc_actor}</p>
    <p style="margin: 4px 0;"><strong>{reason_label}:</strong> {esc_reason}</p>
  </div>
  <p style="color: #64748b; font-size: 13px;">필요한 경우 시설 예약 화면에서 다시 신청해 주세요.</p>
</div>"#
    );

    FacilityMailContent {
        subject,
        text_body,
        html_body,
    }
}

pub async fn send_internal_notification_mail(
    state: &AppState,
    user_id: &str,
    email: &str,
    name: &str,
    sender_label: &str,
    id_prefix: &str,
    subject: &str,
    text_body: &str,
    html_body: &str,
) -> Result<(), String> {
    let domain = email
        .split_once('@')
        .map(|(_, d)| d)
        .filter(|d| !d.trim().is_empty())
        .unwrap_or("lemail.local");
    let sender_addr = format!("noreply@{domain}");
    let from_mb: Mailbox = format!("{sender_label} <{sender_addr}>")
        .parse()
        .or_else(|_| sender_addr.parse())
        .map_err(|e| format!("Invalid sender: {e}"))?;
    let to_mb: Mailbox = format!("{name} <{email}>")
        .parse()
        .or_else(|_| email.parse())
        .map_err(|e| format!("Invalid recipient: {e}"))?;

    let msg = Message::builder()
        .from(from_mb)
        .to(to_mb)
        .subject(subject)
        .multipart(
            MultiPart::alternative()
                .singlepart(
                    SinglePart::builder()
                        .header(ContentType::TEXT_PLAIN)
                        .body(text_body.to_string()),
                )
                .singlepart(
                    SinglePart::builder()
                        .header(ContentType::TEXT_HTML)
                        .body(html_body.to_string()),
                ),
        )
        .map_err(|e| format!("Failed to build notification mail: {e}"))?;

    let eml_bytes = msg.formatted();
    let mail_id = uuid::Uuid::new_v4().to_string();
    let now = chrono::Utc::now();
    let archive_dir = PathBuf::from(&state.config.smtp.archive_dir)
        .join(format!("{:04}", now.year()))
        .join(format!("{:02}", now.month()))
        .join(format!("{:02}", now.day()));
    tokio::fs::create_dir_all(&archive_dir)
        .await
        .map_err(|e| format!("Archive mkdir failed: {e}"))?;
    let eml_path = archive_dir.join(format!("{mail_id}.eml"));
    tokio::fs::write(&eml_path, &eml_bytes)
        .await
        .map_err(|e| format!("Archive write failed: {e}"))?;

    let rfc_id = format!("<{id_prefix}-{mail_id}@{domain}>");
    sqlx::query(
        "INSERT INTO `mail_message` (`id`, `direction`, `message_id`, `sender`, `subject`, `raw_file_path`, `status`)
         VALUES (?, 'INBOUND', ?, ?, ?, ?, 'PROCESSED')",
    )
    .bind(&mail_id)
    .bind(&rfc_id)
    .bind(&sender_addr)
    .bind(subject)
    .bind(eml_path.to_string_lossy().to_string())
    .execute(&state.db)
    .await
    .map_err(|e| format!("Insert mail_message failed: {e}"))?;

    if let Err(e) = sqlx::query(
        "INSERT INTO `mail_recipient` (`message_id`, `type`, `address`) VALUES (?, 'TO', ?)",
    )
    .bind(&mail_id)
    .bind(email)
    .execute(&state.db)
    .await
    {
        tracing::warn!(
            "내부 알림 mail_recipient 삽입 실패 (mail_id={mail_id}, email={email}): {e}"
        );
    }

    match sqlx::query(
        "SELECT `id`, `uidnext` FROM `mail_folder` WHERE `user_id` = ? AND `type` = 'INBOX' LIMIT 1",
    )
    .bind(user_id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(inbox_row)) => {
            let folder_id: String = inbox_row.try_get("id").unwrap_or_default();
            let uidnext: u32 = inbox_row.try_get("uidnext").unwrap_or(1);
            let um_id = uuid::Uuid::new_v4().to_string();
            if let Err(e) = sqlx::query(
                "INSERT INTO `user_mail` (`id`, `user_id`, `folder_id`, `message_id`, `uid`)
                 VALUES (?, ?, ?, ?, ?)",
            )
            .bind(um_id)
            .bind(user_id)
            .bind(&folder_id)
            .bind(&mail_id)
            .bind(uidnext)
            .execute(&state.db)
            .await
            {
                tracing::warn!(
                    "내부 알림 user_mail 삽입 실패 (mail_id={mail_id}, user_id={user_id}): {e}"
                );
            } else if let Err(e) = sqlx::query(
                "UPDATE `mail_folder` SET `uidnext` = `uidnext` + 1 WHERE `id` = ?",
            )
            .bind(&folder_id)
            .execute(&state.db)
            .await
            {
                tracing::warn!(
                    "내부 알림 mail_folder uidnext 갱신 실패 (folder_id={folder_id}): {e}"
                );
            }
        }
        Ok(None) => {
            tracing::warn!("내부 알림 INBOX 폴더를 찾을 수 없습니다 (user_id={user_id})");
        }
        Err(e) => {
            tracing::warn!("내부 알림 INBOX 조회 실패 (user_id={user_id}): {e}");
        }
    }

    Ok(())
}

async fn send_facility_mail_to_user(
    state: &AppState,
    user_id: &str,
    email: &str,
    name: &str,
    content: &FacilityMailContent,
) -> Result<(), String> {
    send_internal_notification_mail(
        state,
        user_id,
        email,
        name,
        "LEMail 시설예약",
        "facility",
        &content.subject,
        &content.text_body,
        &content.html_body,
    )
    .await
}

#[allow(clippy::too_many_arguments)]
async fn dispatch_facility_notification(
    state: &AppState,
    user_id: &str,
    email: &str,
    name: &str,
    channel: &str,
    push_enabled: bool,
    mail_content: &FacilityMailContent,
    push_payload: &serde_json::Value,
    label: &str,
    booking_id: &str,
) {
    if matches!(channel, "EMAIL" | "BOTH") {
        if let Err(e) = send_facility_mail_to_user(state, user_id, email, name, mail_content).await
        {
            tracing::warn!(
                "{label} 메일 발송 실패 (booking_id={booking_id}, user_id={user_id}): {e}"
            );
        }
    }

    if matches!(channel, "PUSH" | "BOTH") && push_enabled {
        let (_sent, failed) =
            webpush::send_web_push_to_user(&state.db, &state.crypto, user_id, push_payload).await;
        if failed > 0 {
            tracing::warn!(
                "{label} WebPush 일부 실패 (booking_id={booking_id}, user_id={user_id}, failed={failed})"
            );
        }
    }
}

pub async fn notify_approval_requested(
    state: AppState,
    tenant_id: String,
    info: ApprovalRequestNotification,
) {
    let rows = match sqlx::query(
        "SELECT u.`id`, u.`email`, u.`name`, u.`calendar_notify_channel`, u.`push_enabled`
         FROM `facility_managers` fm
         INNER JOIN `user` u ON u.`id` = fm.`user_id` AND u.`tenant_id` = fm.`tenant_id`
         WHERE fm.`tenant_id` = ?
           AND fm.`facility_id` = ?
           AND fm.`receive_notifications` = TRUE
           AND u.`is_active` = TRUE",
    )
    .bind(&tenant_id)
    .bind(&info.facility_id)
    .fetch_all(&state.db)
    .await
    {
        Ok(r) => r,
        Err(e) => {
            tracing::warn!(
                "시설 예약 승인 요청 담당자 조회 실패 (booking_id={}, facility_id={}): {e}",
                info.booking_id,
                info.facility_id
            );
            return;
        }
    };

    if rows.is_empty() {
        return;
    }

    let mail_content = build_approval_request_mail(&info);
    let time_range = format_booking_time_range(&info.start_at, &info.end_at, &info.timezone);
    let push_payload = serde_json::json!({
        "type": "FACILITY_APPROVAL_REQUEST",
        "title": format!("[시설 예약 승인 요청] {}", info.facility_name),
        "body": format!("{}님이 '{}' 예약을 신청했습니다 ({})", info.requester_name, info.title, time_range),
        "url": "/desk/facilities",
        "tag": format!("facility-booking-{}", info.booking_id),
    });

    for row in rows {
        let uid: String = row.try_get("id").unwrap_or_default();
        let email: String = row.try_get("email").unwrap_or_default();
        let name: String = row.try_get("name").unwrap_or_default();
        if uid.is_empty() || email.is_empty() {
            continue;
        }
        let channel: String = row
            .try_get::<Option<String>, _>("calendar_notify_channel")
            .ok()
            .flatten()
            .unwrap_or_else(|| "BOTH".to_string());
        let push_enabled: bool = row.try_get("push_enabled").unwrap_or(true);

        dispatch_facility_notification(
            &state,
            &uid,
            &email,
            &name,
            &channel,
            push_enabled,
            &mail_content,
            &push_payload,
            "시설 예약 승인 요청",
            &info.booking_id,
        )
        .await;
    }
}

pub async fn notify_booking_approved(
    state: AppState,
    tenant_id: String,
    info: BookingApprovedNotification,
) {
    let row = match sqlx::query(
        "SELECT `id`, `email`, `name`, `is_active`, `calendar_notify_channel`, `push_enabled`
         FROM `user`
         WHERE `id` = ? AND `tenant_id` = ?
         LIMIT 1",
    )
    .bind(&info.requester_id)
    .bind(&tenant_id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(r)) => r,
        Ok(None) => return,
        Err(e) => {
            tracing::warn!(
                "시설 예약 확정 신청자 조회 실패 (booking_id={}, user_id={}): {e}",
                info.booking_id,
                info.requester_id
            );
            return;
        }
    };

    let is_active: bool = row.try_get("is_active").unwrap_or(false);
    if !is_active {
        return;
    }

    let uid: String = row.try_get("id").unwrap_or_default();
    let email: String = row.try_get("email").unwrap_or_default();
    let name: String = row.try_get("name").unwrap_or_default();
    if uid.is_empty() || email.is_empty() {
        return;
    }

    let channel: String = row
        .try_get::<Option<String>, _>("calendar_notify_channel")
        .ok()
        .flatten()
        .unwrap_or_else(|| "BOTH".to_string());
    let push_enabled: bool = row.try_get("push_enabled").unwrap_or(true);

    let mail_content = build_booking_approved_mail(&info);
    let time_range = format_booking_time_range(&info.start_at, &info.end_at, &info.timezone);
    let push_payload = serde_json::json!({
        "type": "FACILITY_BOOKING_APPROVED",
        "title": format!("[시설 예약 확정] {}", info.facility_name),
        "body": format!("'{}' 예약이 승인되었습니다 ({})", info.title, time_range),
        "url": "/desk/facilities",
        "tag": format!("facility-booking-{}", info.booking_id),
    });
    dispatch_facility_notification(
        &state,
        &uid,
        &email,
        &name,
        &channel,
        push_enabled,
        &mail_content,
        &push_payload,
        "시설 예약 확정",
        &info.booking_id,
    )
    .await;
}

pub async fn notify_booking_terminated(
    state: AppState,
    tenant_id: String,
    info: BookingTerminatedNotification,
) {
    let row = match sqlx::query(
        "SELECT `id`, `email`, `name`, `is_active`, `calendar_notify_channel`, `push_enabled`
         FROM `user`
         WHERE `id` = ? AND `tenant_id` = ?
         LIMIT 1",
    )
    .bind(&info.requester_id)
    .bind(&tenant_id)
    .fetch_optional(&state.db)
    .await
    {
        Ok(Some(r)) => r,
        Ok(None) => return,
        Err(e) => {
            tracing::warn!(
                "시설 예약 반려/취소 신청자 조회 실패 (booking_id={}, user_id={}): {e}",
                info.booking_id,
                info.requester_id
            );
            return;
        }
    };

    let is_active: bool = row.try_get("is_active").unwrap_or(false);
    if !is_active {
        return;
    }

    let uid: String = row.try_get("id").unwrap_or_default();
    let email: String = row.try_get("email").unwrap_or_default();
    let name: String = row.try_get("name").unwrap_or_default();
    if uid.is_empty() || email.is_empty() {
        return;
    }

    let channel: String = row
        .try_get::<Option<String>, _>("calendar_notify_channel")
        .ok()
        .flatten()
        .unwrap_or_else(|| "BOTH".to_string());
    let push_enabled: bool = row.try_get("push_enabled").unwrap_or(true);

    let mail_content = build_booking_terminated_mail(&info);
    let (push_type, action_label) = match info.kind {
        BookingTerminationKind::Rejected => ("FACILITY_BOOKING_REJECTED", "반려"),
        BookingTerminationKind::Cancelled => ("FACILITY_BOOKING_CANCELLED", "취소"),
    };
    let push_payload = serde_json::json!({
        "type": push_type,
        "title": format!("[시설 예약 {}] {}", action_label, info.facility_name),
        "body": format!("'{}' 예약이 {}되었습니다. 사유: {}", info.title, action_label, info.reason),
        "url": "/desk/facilities",
        "tag": format!("facility-booking-{}", info.booking_id),
    });
    dispatch_facility_notification(
        &state,
        &uid,
        &email,
        &name,
        &channel,
        push_enabled,
        &mail_content,
        &push_payload,
        "시설 예약 반려/취소",
        &info.booking_id,
    )
    .await;
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_build_approval_request_mail_contains_details_and_escapes_html() {
        let info = ApprovalRequestNotification {
            booking_id: "b-1".to_string(),
            facility_id: "f-1".to_string(),
            facility_name: "대회의실 <A>".to_string(),
            facility_location: Some("본관 3층".to_string()),
            title: "주간 점검 & 공유".to_string(),
            purpose: Some("<script>alert(1)</script> 회의".to_string()),
            requester_name: "홍길동".to_string(),
            start_at: "2026-12-11T05:00:00Z".to_string(),
            end_at: "2026-12-11T06:30:00Z".to_string(),
            timezone: "Asia/Seoul".to_string(),
        };

        let mail = build_approval_request_mail(&info);
        assert_eq!(mail.subject, "[시설 예약 승인 요청] 대회의실 <A> - 주간 점검 & 공유");
        assert!(mail.text_body.contains("홍길동"));
        assert!(mail.text_body.contains("대회의실 <A>"));
        assert!(mail.text_body.contains("2026-12-11 14:00 ~ 15:30 (Asia/Seoul)"));
        assert!(mail.text_body.contains("<script>alert(1)</script> 회의"));

        assert!(mail.html_body.contains("대회의실 &lt;A&gt;"));
        assert!(mail.html_body.contains("주간 점검 &amp; 공유"));
        assert!(mail.html_body.contains("&lt;script&gt;alert(1)&lt;/script&gt; 회의"));
        assert!(!mail.html_body.contains("<script>"));
    }

    #[test]
    fn test_build_booking_approved_mail_contains_approver_and_time() {
        let info = BookingApprovedNotification {
            booking_id: "b-2".to_string(),
            facility_name: "소회의실 B".to_string(),
            facility_location: None,
            title: "디자인 리뷰".to_string(),
            requester_id: "u-1".to_string(),
            approver_name: "김담당".to_string(),
            start_at: "2026-12-11T01:00:00Z".to_string(),
            end_at: "2026-12-11T02:00:00Z".to_string(),
            timezone: "Asia/Seoul".to_string(),
        };

        let mail = build_booking_approved_mail(&info);
        assert_eq!(mail.subject, "[시설 예약 확정] 소회의실 B - 디자인 리뷰");
        assert!(mail.text_body.contains("김담당"));
        assert!(mail.text_body.contains("소회의실 B"));
        assert!(mail.text_body.contains("2026-12-11 10:00 ~ 11:00 (Asia/Seoul)"));
        assert!(mail.html_body.contains("시설 예약 확정 안내"));
        assert!(mail.html_body.contains("김담당"));
    }

    #[test]
    fn test_build_booking_terminated_mail_includes_reason_and_escapes_xss() {
        let rejected = BookingTerminatedNotification {
            kind: BookingTerminationKind::Rejected,
            booking_id: "b-3".to_string(),
            facility_name: "강당".to_string(),
            facility_location: Some("별관 1층".to_string()),
            title: "전사 타운홀".to_string(),
            requester_id: "u-2".to_string(),
            actor_name: "박관리".to_string(),
            reason: "외부 행사 중복 <img src=x onerror=alert('xss')>".to_string(),
            start_at: "2026-12-12T00:00:00Z".to_string(),
            end_at: "2026-12-12T03:00:00Z".to_string(),
            timezone: "Asia/Seoul".to_string(),
        };

        let rej_mail = build_booking_terminated_mail(&rejected);
        assert_eq!(rej_mail.subject, "[시설 예약 반려] 강당 - 전사 타운홀");
        assert!(rej_mail.text_body.contains("반려 사유: 외부 행사 중복 <img src=x onerror=alert('xss')>"));
        assert!(rej_mail
            .html_body
            .contains("외부 행사 중복 &lt;img src=x onerror=alert(&#39;xss&#39;)&gt;"));
        assert!(!rej_mail.html_body.contains("<img "));

        let cancelled = BookingTerminatedNotification {
            kind: BookingTerminationKind::Cancelled,
            booking_id: "b-4".to_string(),
            facility_name: "차량 1호".to_string(),
            facility_location: None,
            title: "외근".to_string(),
            requester_id: "u-3".to_string(),
            actor_name: "이관리".to_string(),
            reason: "긴급 정비로 인한 취소".to_string(),
            start_at: "2026-12-12T04:00:00Z".to_string(),
            end_at: "2026-12-12T08:00:00Z".to_string(),
            timezone: "Asia/Seoul".to_string(),
        };

        let cancel_mail = build_booking_terminated_mail(&cancelled);
        assert_eq!(cancel_mail.subject, "[시설 예약 취소] 차량 1호 - 외근");
        assert!(cancel_mail.text_body.contains("취소 사유: 긴급 정비로 인한 취소"));
        assert!(cancel_mail.html_body.contains("<strong>취소 사유:</strong> 긴급 정비로 인한 취소"));
    }
}
