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
    pub sender_name: String,
    pub sender_email: String,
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

async fn send_smtp_mail(
    pool: &MySqlPool,
    from_name: &str,
    from_email: &str,
    to_email: &str,
    subject: &str,
    text_body: &str,
    html_body: &str,
) {
    let from_mb = if !from_email.trim().is_empty() {
        from_email
            .trim()
            .parse::<lettre::Address>()
            .ok()
            .map(|addr| {
                let display = from_name.trim();
                Mailbox::new(
                    (!display.is_empty()).then_some(display.to_string()),
                    addr,
                )
            })
    } else {
        None
    }
    .or_else(|| "noreply@lemail.local".parse::<Mailbox>().ok());

    let Some(from_mb) = from_mb else {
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

    let relay_host: Option<String> = sqlx::query_scalar(
        "SELECT `value` FROM `system_settings` WHERE `key` = 'SMTP_RELAY_HOST' LIMIT 1",
    )
    .fetch_optional(pool)
    .await
    .ok()
    .flatten()
    .filter(|s: &String| !s.trim().is_empty());

    let mailer = if let Some(host) = relay_host.as_deref() {
        match SmtpTransport::relay(host.trim()) {
            Ok(b) => b.build(),
            Err(e) => {
                tracing::warn!("SMTP_RELAY_HOST({host}) 연결 구성 실패, 로컬 릴레이로 폴백: {e}");
                SmtpTransport::builder_dangerous("127.0.0.1")
                    .port(2526)
                    .build()
            }
        }
    } else {
        SmtpTransport::builder_dangerous("127.0.0.1")
            .port(2526)
            .build()
    };

    let to_addr = to_email.to_string();
    let res = tokio::task::spawn_blocking(move || mailer.send(&email)).await;
    match res {
        Ok(Err(e)) => tracing::warn!("방문 안내 메일 발송 실패 (to={to_addr}): {e}"),
        Err(e) => tracing::warn!("방문 안내 메일 태스크 실패 (to={to_addr}): {e}"),
        Ok(Ok(_)) => {}
    }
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
                s.`name` AS `site_name`, z.`name` AS `zone_name`,
                COALESCE(u.`name`, '') AS `host_name`,
                COALESCE(NULLIF(c.`name`, ''), u.`name`, '') AS `sender_name`,
                COALESCE(NULLIF(c.`email`, ''), u.`email`, '') AS `sender_email`
         FROM `visitor_requests` r
         INNER JOIN `facility_groups` s ON s.`id` = r.`site_id`
         LEFT JOIN `facilities` z ON z.`id` = r.`zone_id`
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`
         LEFT JOIN `user` c ON c.`id` = r.`created_by`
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
        sender_name: row.try_get("sender_name").unwrap_or_default(),
        sender_email: row.try_get("sender_email").unwrap_or_default(),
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
            &state.db,
            &info.sender_name,
            &info.sender_email,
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
            &state.db,
            &info.sender_name,
            &info.sender_email,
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
            &state.db,
            &info.sender_name,
            &info.sender_email,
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

/// 안내데스크가 현장 방문객을 담당자에게 배정·요청했을 때 담당자에게 이메일 + Web Push 발송
pub async fn notify_host_walk_in_request(state: AppState, request_id: String) {
    let row = sqlx::query(
        "SELECT r.`reservation_code`, r.`visitor_name`, r.`visitor_company`, r.`visitor_position`,
                r.`companion_count`, r.`purpose`, r.`host_user_id`,
                s.`name` AS `site_name`,
                COALESCE(u.`name`, '') AS `host_name`, COALESCE(u.`email`, '') AS `host_email`
         FROM `visitor_requests` r
         INNER JOIN `facility_groups` s ON s.`id` = r.`site_id`
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`
         WHERE r.`id` = ? LIMIT 1",
    )
    .bind(&request_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some(row) = row else {
        return;
    };

    let host_user_id: String = row.try_get::<Option<String>, _>("host_user_id").ok().flatten().unwrap_or_default();
    if host_user_id.is_empty() {
        return;
    }
    let host_email: String = row.try_get("host_email").unwrap_or_default();
    let code: String = row.try_get("reservation_code").unwrap_or_default();
    let visitor_name: String = row.try_get("visitor_name").unwrap_or_default();
    let visitor_company: String = row.try_get::<Option<String>, _>("visitor_company").ok().flatten().unwrap_or_default();
    let visitor_position: String = row.try_get::<Option<String>, _>("visitor_position").ok().flatten().unwrap_or_default();
    let companion_count: i32 = row.try_get("companion_count").unwrap_or(0);
    let purpose: String = row.try_get("purpose").unwrap_or_default();
    let site_name: String = row.try_get("site_name").unwrap_or_default();

    let title = format!("현장 방문 승인 요청: {visitor_name}");
    let company_part = if visitor_company.is_empty() {
        String::new()
    } else if visitor_position.is_empty() {
        format!(" ({visitor_company})")
    } else {
        format!(" ({visitor_company} / {visitor_position})")
    };
    let companion_part = if companion_count > 0 {
        format!(" · 동반 {companion_count}명")
    } else {
        String::new()
    };
    let body = format!("{visitor_name}{company_part}{companion_part}님이 {site_name} 안내데스크에서 방문 승인을 요청했습니다. 목적: {purpose}");

    let payload = serde_json::json!({
        "title": title,
        "body": body,
        "url": "/visitor/approvals",
    });
    webpush::send_web_push_to_user(&state.db, &state.crypto, &host_user_id, &payload).await;

    if !host_email.trim().is_empty() {
        let html = format!(
            "<div style=\"font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px;\">\
             <h2 style=\"color:#1d1d1f;margin-top:0;\">현장 방문 승인 요청 ({})</h2>\
             <p>{}</p>\
             <ul><li>방문자: {}{}</li><li>동반자: {}명</li><li>방문 목적: {}</li></ul>\
             <p>LEMail Desk 승인 대기 목록에서 접견 장소를 지정하여 승인 또는 거부해 주세요.</p>\
             </div>",
            escape_html(&code),
            escape_html(&body),
            escape_html(&visitor_name),
            escape_html(&company_part),
            companion_count,
            escape_html(&purpose),
        );
        send_smtp_mail(
            &state.db,
            "LEMail 방문관리",
            "noreply@lemail.local",
            &host_email,
            &format!("[LEMail] 현장 방문 승인 요청 ({code}) - {visitor_name}"),
            &body,
            &html,
        )
        .await;
    }
}

/// 담당자가 현장 방문 요청을 승인/거부했을 때 해당 사업장 안내데스크(RECEPTIONIST)에게 결과 알림 발송
pub async fn notify_reception_decision(
    state: AppState,
    request_id: String,
    approved: bool,
    reason: Option<String>,
) {
    let row = sqlx::query(
        "SELECT r.`tenant_id`, r.`site_id`, r.`reservation_code`, r.`visitor_name`, r.`visitor_company`,
                s.`name` AS `site_name`, COALESCE(z.`name`, '미지정') AS `zone_name`,
                COALESCE(u.`name`, '') AS `host_name`
         FROM `visitor_requests` r
         INNER JOIN `facility_groups` s ON s.`id` = r.`site_id`
         LEFT JOIN `facilities` z ON z.`id` = r.`zone_id`
         LEFT JOIN `user` u ON u.`id` = r.`host_user_id`
         WHERE r.`id` = ? LIMIT 1",
    )
    .bind(&request_id)
    .fetch_optional(&state.db)
    .await
    .ok()
    .flatten();

    let Some(row) = row else {
        return;
    };

    let tenant_id: String = row.try_get("tenant_id").unwrap_or_default();
    let site_id: String = row.try_get("site_id").unwrap_or_default();
    let code: String = row.try_get("reservation_code").unwrap_or_default();
    let visitor_name: String = row.try_get("visitor_name").unwrap_or_default();
    let site_name: String = row.try_get("site_name").unwrap_or_default();
    let zone_name: String = row.try_get("zone_name").unwrap_or_default();
    let host_name: String = row.try_get("host_name").unwrap_or_default();

    let status_text = if approved { "승인" } else { "거부" };
    let detail_text = if approved {
        format!("접견 장소: {site_name} / {zone_name}")
    } else {
        format!("사유: {}", reason.as_deref().unwrap_or("사유 없음"))
    };

    let title = format!("현장 방문 {status_text}: {visitor_name}");
    let body = format!("{host_name}님이 {visitor_name}({code})님의 방문을 {status_text}했습니다. ({detail_text})");

    let recs = sqlx::query(
        "SELECT DISTINCT u.`id`, u.`email`
         FROM `visitor_staff_roles` r
         INNER JOIN `user` u ON u.`id` = r.`user_id`
         WHERE r.`tenant_id` = ? AND r.`role_type` = 'RECEPTIONIST'
           AND (r.`site_id` IS NULL OR r.`site_id` = ?)
           AND u.`is_active` = TRUE",
    )
    .bind(&tenant_id)
    .bind(&site_id)
    .fetch_all(&state.db)
    .await
    .unwrap_or_default();

    let payload = serde_json::json!({
        "title": title,
        "body": body,
        "url": "/visitor/reception",
    });

    for rec in recs {
        let uid: String = rec.try_get("id").unwrap_or_default();
        let email: String = rec.try_get("email").unwrap_or_default();
        if !uid.is_empty() {
            webpush::send_web_push_to_user(&state.db, &state.crypto, &uid, &payload).await;
        }
        if !email.trim().is_empty() {
            let html = format!(
                "<div style=\"font-family:-apple-system,BlinkMacSystemFont,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px;\">\
                 <h2 style=\"color:{};margin-top:0;\">현장 방문 {} 안내 ({})</h2>\
                 <p>{}</p>\
                 </div>",
                if approved { "#059669" } else { "#dc2626" },
                status_text,
                escape_html(&code),
                escape_html(&body),
            );
            send_smtp_mail(
                &state.db,
                "LEMail 방문관리",
                "noreply@lemail.local",
                &email,
                &format!("[LEMail] 현장 방문 {status_text} ({code}) - {visitor_name}"),
                &body,
                &html,
            )
            .await;
        }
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
