use crate::services::facility_notifier::escape_html;
use crate::services::visitor_policy::{mask_name, resolve_effective_policy};
use crate::services::webpush;
use crate::state::AppState;
use lettre::message::{header::ContentType, Mailbox, MultiPart, SinglePart};
use lettre::{Message, SmtpTransport, Transport};
use sqlx::{MySqlPool, Row};

#[derive(Debug, Clone)]
pub struct VisitorMailInfo {
    pub reservation_code: String,
    pub visitor_name: String,
    pub visitor_email: String,
    pub site_name: String,
    pub zone_name: String,
    pub host_user_id: String,
    pub host_name: String,
    pub planned_start_at: String,
    pub planned_end_at: String,
    pub pass_url: Option<String>,
    pub reason: Option<String>,
}

pub fn build_visitor_invite_html(info: &VisitorMailInfo) -> String {
    let code = escape_html(&info.reservation_code);
    let name = escape_html(&info.visitor_name);
    let site = escape_html(&info.site_name);
    let zone = escape_html(&info.zone_name);
    let host = escape_html(&info.host_name);
    let start = escape_html(&info.planned_start_at);
    let end = escape_html(&info.planned_end_at);
    let pass_link = info
        .pass_url
        .as_deref()
        .map(escape_html)
        .unwrap_or_default();

    format!(
        "<div style=\"font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px;\">\
         <h2 style=\"color:#1d1d1f;margin-top:0;\">방문 초청 안내 ({code})</h2>\
         <p>{name}님, {host}님이 방문을 초청하였습니다.</p>\
         <ul><li>사업장/구역: {site} / {zone}</li><li>방문 일시: {start} ~ {end}</li></ul>\
         <p><a href=\"{pass_link}\" style=\"display:inline-block;padding:10px 18px;background:#0071e3;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;\">사전 등록 및 QR 패스 확인</a></p>\
         </div>"
    )
}

pub fn build_visitor_approved_html(info: &VisitorMailInfo) -> String {
    let code = escape_html(&info.reservation_code);
    let name = escape_html(&info.visitor_name);
    let site = escape_html(&info.site_name);
    let zone = escape_html(&info.zone_name);
    let start = escape_html(&info.planned_start_at);
    let end = escape_html(&info.planned_end_at);
    let pass_link = info
        .pass_url
        .as_deref()
        .map(escape_html)
        .unwrap_or_default();

    format!(
        "<div style=\"font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px;\">\
         <h2 style=\"color:#059669;margin-top:0;\">방문 승인 및 QR 패스 발급 ({code})</h2>\
         <p>{name}님의 방문 요청이 최종 승인되었습니다.</p>\
         <ul><li>사업장/구역: {site} / {zone}</li><li>방문 일시: {start} ~ {end}</li><li>예약번호: {code}</li></ul>\
         <p><a href=\"{pass_link}\" style=\"display:inline-block;padding:10px 18px;background:#0071e3;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;\">체크인 QR 코드 열기</a></p>\
         </div>"
    )
}

pub fn build_visitor_terminated_html(info: &VisitorMailInfo, action_label: &str) -> String {
    let code = escape_html(&info.reservation_code);
    let name = escape_html(&info.visitor_name);
    let label = escape_html(action_label);
    let reason = escape_html(info.reason.as_deref().unwrap_or("사유 없음"));

    format!(
        "<div style=\"font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px;\">\
         <h2 style=\"color:#dc2626;margin-top:0;\">방문 {label} 안내 ({code})</h2>\
         <p>{name}님의 방문 예약이 {label}되었습니다.</p>\
         <p><strong>사유:</strong> {reason}</p>\
         </div>"
    )
}

async fn send_smtp_mail(to_email: &str, subject: &str, text_body: &str, html_body: &str) {
    let Ok(from_mb) = "noreply@lemail.local".parse::<Mailbox>() else {
        return;
    };
    let Ok(to_mb) = to_email.trim().parse::<Mailbox>() else {
        return;
    };
    let Ok(email) = Message::builder()
        .from(from_mb)
        .to(to_mb)
        .subject(subject)
        .multipart(MultiPart::alternative().singlepart(SinglePart::plain(text_body.to_string())).singlepart(
            SinglePart::builder()
                .header(ContentType::TEXT_HTML)
                .body(html_body.to_string()),
        ))
    else {
        return;
    };

    let mailer = SmtpTransport::builder_dangerous("127.0.0.1")
        .port(2526)
        .build();
    let _ = tokio::task::spawn_blocking(move || {
        let _ = mailer.send(&email);
    })
    .await;
}

pub async fn fetch_visitor_mail_info(
    pool: &MySqlPool,
    request_id: &str,
    pass_url: Option<String>,
    reason: Option<String>,
) -> Option<VisitorMailInfo> {
    let row = sqlx::query(
        "SELECT r.`reservation_code`, r.`visitor_name`, r.`visitor_email`, r.`host_user_id`,
                r.`planned_start_at`, r.`planned_end_at`,
                s.`name` AS `site_name`, z.`name` AS `zone_name`, COALESCE(u.`name`, '') AS `host_name`
         FROM `visitor_requests` r
         INNER JOIN `facility_groups` s ON s.`id` = r.`site_id`
         INNER JOIN `facilities` z ON z.`id` = r.`zone_id`
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`
         WHERE r.`id` = ? LIMIT 1",
    )
    .bind(request_id)
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()?;

    let start = row
        .try_get::<chrono::NaiveDateTime, _>("planned_start_at")
        .map(|d| d.format("%Y-%m-%d %H:%M").to_string())
        .unwrap_or_default();
    let end = row
        .try_get::<chrono::NaiveDateTime, _>("planned_end_at")
        .map(|d| d.format("%Y-%m-%d %H:%M").to_string())
        .unwrap_or_default();

    Some(VisitorMailInfo {
        reservation_code: row.try_get("reservation_code").unwrap_or_default(),
        visitor_name: row.try_get("visitor_name").unwrap_or_default(),
        visitor_email: row.try_get("visitor_email").unwrap_or_default(),
        site_name: row.try_get("site_name").unwrap_or_default(),
        zone_name: row.try_get("zone_name").unwrap_or_default(),
        host_user_id: row.try_get("host_user_id").unwrap_or_default(),
        host_name: row.try_get("host_name").unwrap_or_default(),
        planned_start_at: start,
        planned_end_at: end,
        pass_url,
        reason,
    })
}

pub async fn notify_visitor_invited(state: AppState, request_id: String, pass_url: Option<String>) {
    if let Some(info) = fetch_visitor_mail_info(&state.db, &request_id, pass_url, None).await {
        let html = build_visitor_invite_html(&info);
        let text = format!(
            "[LEMail] 방문 초청 안내 ({}) - {} / {}",
            info.reservation_code, info.site_name, info.zone_name
        );
        send_smtp_mail(
            &info.visitor_email,
            &format!("[LEMail] 방문 초청 안내 ({})", info.reservation_code),
            &text,
            &html,
        )
        .await;
    }
}

pub async fn notify_visitor_approved(state: AppState, request_id: String, pass_url: Option<String>) {
    if let Some(info) = fetch_visitor_mail_info(&state.db, &request_id, pass_url, None).await {
        let html = build_visitor_approved_html(&info);
        let text = format!(
            "[LEMail] 방문 승인 및 QR 패스 발급 ({})",
            info.reservation_code
        );
        send_smtp_mail(
            &info.visitor_email,
            &format!("[LEMail] 방문 승인 및 QR 패스 ({})", info.reservation_code),
            &text,
            &html,
        )
        .await;
    }
}

pub async fn notify_visitor_terminated(
    state: AppState,
    request_id: String,
    action_label: &'static str,
    reason: String,
) {
    if let Some(info) = fetch_visitor_mail_info(&state.db, &request_id, None, Some(reason)).await {
        let html = build_visitor_terminated_html(&info, action_label);
        let text = format!(
            "[LEMail] 방문 {action_label} 안내 ({})",
            info.reservation_code
        );
        send_smtp_mail(
            &info.visitor_email,
            &format!("[LEMail] 방문 {action_label} 안내 ({})", info.reservation_code),
            &text,
            &html,
        )
        .await;
    }
}

pub async fn notify_host_visitor_arrived(state: AppState, request_id: String) {
    let Some(info) = fetch_visitor_mail_info(&state.db, &request_id, None, None).await else {
        return;
    };
    let title = format!("방문객 도착: {}", info.visitor_name);
    let body = format!(
        "{} ({}) 방문객이 {}/{}에 입실(체크인)했습니다.",
        info.visitor_name, info.reservation_code, info.site_name, info.zone_name
    );

    let payload = serde_json::json!({
        "title": title,
        "body": body,
        "url": "/visitor",
    });
    webpush::send_web_push_to_user(&state.db, &state.crypto, &info.host_user_id, &payload).await;

    if let Some(mut conn) = state.redis.clone() {
        let evt = serde_json::json!({
            "type": "VISITOR_ARRIVED",
            "requestId": request_id,
            "visitorName": info.visitor_name,
            "reservationCode": info.reservation_code,
        });
        let _: Result<(), _> = redis::cmd("PUBLISH")
            .arg(format!("mailbox:events:{}", info.host_user_id))
            .arg(evt.to_string())
            .query_async(&mut conn)
            .await;
    }
}

/// Masks expired visitor PII according to tenant/zone retention policy.
pub async fn purge_expired_visitor_pii(pool: &MySqlPool) -> Result<u64, sqlx::Error> {
    let rows = sqlx::query(
        "SELECT `id`, `tenant_id`, `zone_id`, `visitor_name`, `planned_end_at`
         FROM `visitor_requests`
         WHERE `status` IN ('CHECKED_OUT', 'REJECTED', 'CANCELLED', 'NO_SHOW')
           AND `pii_masked_at` IS NULL
           AND `planned_end_at` < DATE_SUB(NOW(), INTERVAL 30 DAY)
         LIMIT 500",
    )
    .fetch_all(pool)
    .await?;

    let now = chrono::Utc::now().naive_utc();
    let mut masked_count = 0u64;

    for r in rows {
        let id: String = r.try_get("id").unwrap_or_default();
        let tenant_id: String = r.try_get("tenant_id").unwrap_or_default();
        let zone_id: String = r.try_get("zone_id").unwrap_or_default();
        let name: String = r.try_get("visitor_name").unwrap_or_default();
        let Ok(planned_end) = r.try_get::<chrono::NaiveDateTime, _>("planned_end_at") else {
            continue;
        };

        let policy = resolve_effective_policy(pool, &tenant_id, &zone_id, "DEFAULT")
            .await
            .unwrap_or_default();
        let cutoff = now - chrono::Duration::days(i64::from(policy.retention_days));
        if planned_end > cutoff {
            continue;
        }

        let masked = mask_name(&name);
        let mut tx = pool.begin().await?;
        sqlx::query(
            "UPDATE `visitor_requests`
             SET `visitor_name` = ?, `visitor_email` = 'masked@purged.local', `visitor_phone` = '***-****-****',
                 `vehicle_number` = NULL, `devices_json` = NULL, `pii_masked_at` = NOW(6)
             WHERE `id` = ?",
        )
        .bind(&masked)
        .bind(&id)
        .execute(&mut *tx)
        .await?;

        sqlx::query(
            "INSERT INTO `visitor_audit_logs` (`id`, `tenant_id`, `request_id`, `actor_role`, `action`, `reason`)
             VALUES (?, ?, ?, 'SYSTEM', 'PII_MASKED', ?)",
        )
        .bind(uuid::Uuid::new_v4().to_string())
        .bind(&tenant_id)
        .bind(&id)
        .bind(format!("보유기간({}일) 경과 자동 파기", policy.retention_days))
        .execute(&mut *tx)
        .await?;
        tx.commit().await?;
        masked_count += 1;
    }

    Ok(masked_count)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_visitor_mail_template_escapes_html() {
        let info = VisitorMailInfo {
            reservation_code: "VIS-20261214-ABCD".to_string(),
            visitor_name: "<script>alert(1)</script>".to_string(),
            visitor_email: "v@example.com".to_string(),
            site_name: "본사".to_string(),
            zone_name: "로비".to_string(),
            host_user_id: "u1".to_string(),
            host_name: "김담당".to_string(),
            planned_start_at: "2026-12-14 10:00".to_string(),
            planned_end_at: "2026-12-14 11:00".to_string(),
            pass_url: Some("https://desk.local/visitor/pass/tok".to_string()),
            reason: Some("일정 변경".to_string()),
        };

        let invite_html = build_visitor_invite_html(&info);
        assert!(!invite_html.contains("<script>"));
        assert!(invite_html.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));

        let approved_html = build_visitor_approved_html(&info);
        assert!(approved_html.contains("VIS-20261214-ABCD"));

        let term_html = build_visitor_terminated_html(&info, "반려");
        assert!(term_html.contains("일정 변경"));
    }
}
