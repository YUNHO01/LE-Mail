use std::io::Write;
use std::path::PathBuf;
use std::process::Stdio;
use zip::write::SimpleFileOptions;
use zip::{AesMode, ZipWriter};

fn resolve_pdf_script() -> Option<PathBuf> {
    for candidate in [
        "scripts/gen-secure-pdf.js",
        "apps/api/scripts/gen-secure-pdf.js",
        "../api/scripts/gen-secure-pdf.js",
    ] {
        let p = PathBuf::from(candidate);
        if p.exists() {
            return Some(p);
        }
    }
    None
}

pub async fn generate_encrypted_pdf(
    subject: &str,
    sender: &str,
    sender_name: &str,
    recipients: &[String],
    cc: &[String],
    body_html: &str,
    body_text: &str,
    password: &str,
) -> Result<Vec<u8>, String> {
    let script = resolve_pdf_script()
        .ok_or_else(|| "gen-secure-pdf.js 스크립트를 찾을 수 없습니다.".to_string())?;
    let payload = serde_json::json!({
        "subject": subject,
        "sender": sender,
        "senderName": sender_name,
        "recipients": recipients,
        "cc": cc,
        "bodyHtml": body_html,
        "bodyText": body_text,
        "dateIso": chrono::Utc::now().to_rfc3339(),
        "password": password,
    });

    let mut child = tokio::process::Command::new("node")
        .arg(&script)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Node PDF 생성 프로세스 실행 실패: {e}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        use tokio::io::AsyncWriteExt;
        let _ = stdin.write_all(payload.to_string().as_bytes()).await;
    }

    let output = child
        .wait_with_output()
        .await
        .map_err(|e| format!("PDF 생성 대기 실패: {e}"))?;

    if !output.status.success() {
        let err = String::from_utf8_lossy(&output.stderr);
        return Err(format!("보안 PDF 생성 실패: {err}"));
    }
    Ok(output.stdout)
}

pub fn generate_encrypted_zip(
    files: &[(String, Vec<u8>)],
    password: &str,
) -> Result<Vec<u8>, String> {
    let mut buf = std::io::Cursor::new(Vec::new());
    {
        let mut zip = ZipWriter::new(&mut buf);
        let options = SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated)
            .with_aes_encryption(AesMode::Aes256, password);

        for (filename, data) in files {
            zip.start_file(filename, options)
                .map_err(|e| format!("암호화 ZIP 엔트리 생성 실패({filename}): {e}"))?;
            zip.write_all(data)
                .map_err(|e| format!("암호화 ZIP 쓰기 실패({filename}): {e}"))?;
        }
        zip.finish()
            .map_err(|e| format!("암호화 ZIP 마무리 실패: {e}"))?;
    }
    Ok(buf.into_inner())
}

pub fn generate_secure_notification(
    subject: &str,
    sender: &str,
    sender_name: &str,
    pdf_filename: &str,
    zip_filename: Option<&str>,
) -> (String, String) {
    let sender_display = if sender_name.trim().is_empty() {
        sender.to_string()
    } else {
        format!("{sender_name} ({sender})")
    };
    let formatted_date = chrono::Utc::now()
        .with_timezone(&chrono::FixedOffset::east_opt(9 * 3600).unwrap())
        .format("%Y. %m. %d. %H:%M:%S")
        .to_string();

    let att_list_html = match zip_filename {
        Some(zf) => format!(
            "<li><b>{pdf_filename}</b> (본문 암호화 PDF)</li><li><b>{zf}</b> (첨부파일 암호화 ZIP)</li>"
        ),
        None => format!("<li><b>{pdf_filename}</b> (본문 암호화 PDF)</li>"),
    };
    let att_list_txt = match zip_filename {
        Some(zf) => format!("- {pdf_filename} (본문 암호화 PDF)\n- {zf} (첨부파일 암호화 ZIP)"),
        None => format!("- {pdf_filename} (본문 암호화 PDF)"),
    };

    let html = format!(
        "<!DOCTYPE html><html lang=\"ko\"><head><meta charset=\"utf-8\"></head><body style=\"margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Malgun Gothic',sans-serif;color:#1e293b;\"><div style=\"max-width:640px;margin:0 auto;background:#ffffff;border-radius:16px;border:1px solid #e2e8f0;overflow:hidden;\"><div style=\"background:linear-gradient(135deg,#0284c7 0%,#0369a1 100%);padding:28px 24px;text-align:center;color:#ffffff;\"><h1 style=\"margin:0 0 6px 0;font-size:20px;\">🔒 보안 메일이 도착했습니다</h1><p style=\"margin:0;font-size:13px;color:#e0f2fe;\">본 메일은 개인정보 및 기밀 보호를 위해 암호화 처리되었습니다.</p></div><div style=\"padding:24px;\"><table width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" style=\"background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;margin-bottom:20px;font-size:13px;\"><tr><td style=\"padding:10px 14px;border-bottom:1px solid #e2e8f0;width:85px;color:#64748b;font-weight:600;\">보낸사람</td><td style=\"padding:10px 14px;border-bottom:1px solid #e2e8f0;color:#0f172a;font-weight:600;\">{sender_display}</td></tr><tr><td style=\"padding:10px 14px;border-bottom:1px solid #e2e8f0;color:#64748b;font-weight:600;\">발송일시</td><td style=\"padding:10px 14px;border-bottom:1px solid #e2e8f0;color:#334155;\">{formatted_date}</td></tr><tr><td style=\"padding:10px 14px;color:#64748b;font-weight:600;\">메일제목</td><td style=\"padding:10px 14px;color:#0284c7;font-weight:700;\">{subject}</td></tr></table><div style=\"background:#f0f9ff;border:1px solid #bae6fd;border-radius:10px;padding:16px;font-size:13px;color:#0c4a6e;\"><p style=\"margin:0 0 8px 0;font-weight:700;\">첨부된 보안 파일 안내</p><ul style=\"margin:0;padding-left:18px;line-height:1.7;\">{att_list_html}</ul><p style=\"margin:10px 0 0 0;font-size:12px;color:#0369a1;\">※ 발신자에게 전달받은 비밀번호를 입력하여 열람하실 수 있습니다.</p></div></div></div></body></html>"
    );

    let text = format!(
        "[보안 메일 안내]\n보낸사람: {sender_display}\n발송일시: {formatted_date}\n제목: {subject}\n\n첨부된 보안 파일:\n{att_list_txt}\n\n발신자에게 전달받은 비밀번호를 입력하여 열람해 주세요."
    );

    (text, html)
}
