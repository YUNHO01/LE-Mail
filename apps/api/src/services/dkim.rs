use base64::Engine as _;
use rsa::pkcs1::DecodeRsaPrivateKey;
use rsa::pkcs8::DecodePrivateKey;
use rsa::signature::SignatureEncoding;
use rsa::sha2::Digest;
use rsa::RsaPrivateKey;
use sha2::Sha256;

/// Canonicalize a header line per RFC 6376 relaxed header canonicalization.
fn canon_header(name: &str, value: &str) -> String {
    let mut collapsed = String::with_capacity(value.len());
    let mut prev_ws = false;
    for ch in value.trim().chars() {
        if ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n' {
            if !prev_ws {
                collapsed.push(' ');
                prev_ws = true;
            }
        } else {
            collapsed.push(ch);
            prev_ws = false;
        }
    }
    format!("{}:{}", name.to_lowercase(), collapsed.trim())
}

/// Canonicalize email body per RFC 6376 relaxed body canonicalization.
fn canon_body(body: &str) -> String {
    let normalized = body.replace("\r\n", "\n");
    let mut lines: Vec<String> = normalized
        .split('\n')
        .map(|line| {
            let trimmed_end = line.trim_end_matches([' ', '\t']);
            let mut out = String::with_capacity(trimmed_end.len());
            let mut prev_ws = false;
            for ch in trimmed_end.chars() {
                if ch == ' ' || ch == '\t' {
                    if !prev_ws {
                        out.push(' ');
                        prev_ws = true;
                    }
                } else {
                    out.push(ch);
                    prev_ws = false;
                }
            }
            out
        })
        .collect();
    while lines.last().is_some_and(|l| l.is_empty()) {
        lines.pop();
    }
    if lines.is_empty() {
        "\r\n".to_string()
    } else {
        format!("{}\r\n", lines.join("\r\n"))
    }
}

/// Sign raw EML bytes with DKIM-Signature (RFC 6376 relaxed/relaxed rsa-sha256).
pub fn sign_eml(raw_eml: &[u8], domain: &str, selector: &str, private_key_pem: &str) -> Option<Vec<u8>> {
    let key = RsaPrivateKey::from_pkcs8_pem(private_key_pem)
        .or_else(|_| RsaPrivateKey::from_pkcs1_pem(private_key_pem))
        .ok()?;

    let raw_str = String::from_utf8_lossy(raw_eml);
    let (headers_part, body_part) = if let Some(idx) = raw_str.find("\r\n\r\n") {
        (&raw_str[..idx], &raw_str[idx + 4..])
    } else if let Some(idx) = raw_str.find("\n\n") {
        (&raw_str[..idx], &raw_str[idx + 2..])
    } else {
        return None;
    };

    let c_body = canon_body(body_part);
    let bh = base64::engine::general_purpose::STANDARD.encode(Sha256::digest(c_body.as_bytes()));

    // Collect headers to sign (from, to, subject, date, message-id)
    let target_headers = ["from", "to", "subject", "date", "message-id"];
    let mut signed_names = Vec::new();
    let mut canon_headers = Vec::new();
    for line in headers_part.lines() {
        if let Some((k, v)) = line.split_once(':') {
            let kl = k.trim().to_lowercase();
            if target_headers.contains(&kl.as_str()) {
                signed_names.push(kl.clone());
                canon_headers.push(canon_header(&kl, v));
            }
        }
    }
    if signed_names.is_empty() {
        signed_names.push("from".to_string());
    }

    let ts = chrono::Utc::now().timestamp();
    let h_list = signed_names.join(":");
    let dkim_stub = format!(
        "v=1; a=rsa-sha256; c=relaxed/relaxed; d={domain}; s={selector}; t={ts}; h={h_list}; bh={bh}; b="
    );
    let mut sign_input = canon_headers.join("\r\n");
    if !sign_input.is_empty() {
        sign_input.push_str("\r\n");
    }
    sign_input.push_str(&canon_header("dkim-signature", &dkim_stub));

    let signing_key = rsa::pkcs1v15::SigningKey::<Sha256>::new(key);
    use rsa::signature::Signer;
    let sig = signing_key.sign(sign_input.as_bytes());
    let b64_sig = base64::engine::general_purpose::STANDARD.encode(sig.to_bytes());

    let dkim_header = format!("DKIM-Signature: {dkim_stub}{b64_sig}\r\n");
    let mut out = Vec::with_capacity(dkim_header.len() + raw_eml.len());
    out.extend_from_slice(dkim_header.as_bytes());
    out.extend_from_slice(raw_eml);
    Some(out)
}
