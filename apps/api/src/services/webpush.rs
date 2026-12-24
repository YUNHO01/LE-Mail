use crate::crypto::CryptoService;
use aes_gcm::{aead::Aead, Aes128Gcm, KeyInit, Nonce};
use base64::Engine as _;
use hkdf::Hkdf;
use p256::ecdsa::{signature::Signer, Signature, SigningKey};
use p256::elliptic_curve::sec1::ToEncodedPoint;
use p256::pkcs8::{DecodePrivateKey, EncodePrivateKey, LineEnding};
use p256::{ecdh::EphemeralSecret, PublicKey, SecretKey};
use rand::RngCore;
use sha2::Sha256;
use sqlx::{MySqlPool, Row};

pub async fn ensure_vapid_keys(db: &MySqlPool, crypto: &CryptoService) -> (String, String, String) {
    let rows = sqlx::query(
        "SELECT `key`, `value` FROM `system_settings` WHERE `key` IN ('VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT')",
    )
    .fetch_all(db)
    .await
    .unwrap_or_default();

    let mut pub_key = String::new();
    let mut priv_pem = String::new();
    let mut subject = String::from("mailto:admin@localhost");
    for r in rows {
        let k: String = r.try_get("key").unwrap_or_default();
        let v: String = r.try_get::<Option<String>, _>("value").ok().flatten().unwrap_or_default();
        if k == "VAPID_PUBLIC_KEY" && !v.is_empty() {
            pub_key = v;
        } else if k == "VAPID_PRIVATE_KEY" && !v.is_empty() {
            priv_pem = crypto.decrypt(&v).unwrap_or(v);
        } else if k == "VAPID_SUBJECT" && !v.is_empty() {
            subject = v;
        }
    }

    if pub_key.is_empty() || priv_pem.is_empty() {
        let secret = SecretKey::random(&mut rand::thread_rng());
        let pk_point = secret.public_key().to_encoded_point(false);
        pub_key = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(pk_point.as_bytes());
        priv_pem = secret
            .to_pkcs8_pem(LineEnding::LF)
            .map(|p| p.to_string())
            .unwrap_or_default();
        let priv_enc = crypto.encrypt(&priv_pem).unwrap_or_else(|_| priv_pem.clone());

        for (k, v, enc) in [
            ("VAPID_PUBLIC_KEY", pub_key.as_str(), false),
            ("VAPID_PRIVATE_KEY", priv_enc.as_str(), true),
            ("VAPID_SUBJECT", subject.as_str(), false),
        ] {
            let _ = sqlx::query(
                "INSERT INTO `system_settings` (`id`, `key`, `value`, `category`, `value_type`, `is_encrypted`, `is_secret`)
                 VALUES (?, ?, ?, 'SERVER', 'string', ?, ?)
                 ON DUPLICATE KEY UPDATE `value` = VALUES(`value`)",
            )
            .bind(uuid::Uuid::new_v4().to_string())
            .bind(k)
            .bind(v)
            .bind(enc)
            .bind(enc)
            .execute(db)
            .await;
        }
    }

    (pub_key, priv_pem, subject)
}

fn decode_b64_any(s: &str) -> Option<Vec<u8>> {
    let normalized = s
        .trim()
        .replace('+', "-")
        .replace('/', "_")
        .trim_end_matches('=')
        .to_string();
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(normalized)
        .ok()
}

fn parse_vapid_private_key(raw: &str) -> Option<SecretKey> {
    let trimmed = raw.trim();
    if trimmed.contains("BEGIN") {
        if let Ok(sk) = SecretKey::from_pkcs8_pem(trimmed) {
            return Some(sk);
        }
    }
    if let Some(bytes) = decode_b64_any(trimmed) {
        if bytes.len() == 32 {
            if let Ok(sk) = SecretKey::from_slice(&bytes) {
                return Some(sk);
            }
        }
        if let Ok(sk) = SecretKey::from_sec1_der(&bytes) {
            return Some(sk);
        }
    }
    None
}

fn build_vapid_jwt(endpoint: &str, subject: &str, priv_raw: &str) -> Option<String> {
    let url = reqwest::Url::parse(endpoint).ok()?;
    let origin = format!(
        "{}://{}{}",
        url.scheme(),
        url.host_str()?,
        url.port().map(|p| format!(":{p}")).unwrap_or_default()
    );
    let exp = chrono::Utc::now().timestamp() + 43200;
    let header_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(r#"{"typ":"JWT","alg":"ES256"}"#.as_bytes());
    let claims_json = serde_json::json!({
        "aud": origin,
        "exp": exp,
        "sub": subject,
    });
    let claims_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .encode(claims_json.to_string().as_bytes());
    let signing_input = format!("{header_b64}.{claims_b64}");

    let sk = parse_vapid_private_key(priv_raw)?;
    let signing_key = SigningKey::from(sk);
    let sig: Signature = signing_key.sign(signing_input.as_bytes());
    let sig_b64 = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(sig.to_bytes());
    Some(format!("{signing_input}.{sig_b64}"))
}

/// Encrypt payload per RFC 8291 (aes128gcm) for Web Push.
fn encrypt_aes128gcm(
    p256dh_b64: &str,
    auth_b64: &str,
    plaintext: &[u8],
) -> Option<Vec<u8>> {
    let ua_pub_bytes = decode_b64_any(p256dh_b64)?;
    let auth_secret = decode_b64_any(auth_b64)?;
    let ua_pub = PublicKey::from_sec1_bytes(&ua_pub_bytes).ok()?;

    let as_secret = EphemeralSecret::random(&mut rand::thread_rng());
    let as_pub = as_secret.public_key().to_encoded_point(false);
    let as_pub_bytes = as_pub.as_bytes();
    let shared_secret = as_secret.diffie_hellman(&ua_pub);

    // PRK_key = HKDF-Extract(auth_secret, ecdh_secret)
    let hk_auth = Hkdf::<Sha256>::new(Some(&auth_secret), shared_secret.raw_secret_bytes());
    let mut key_info = Vec::with_capacity(18 + ua_pub_bytes.len() + as_pub_bytes.len());
    key_info.extend_from_slice(b"WebPush: info\0");
    key_info.extend_from_slice(&ua_pub_bytes);
    key_info.extend_from_slice(as_pub_bytes);
    let mut ikm = [0u8; 32];
    hk_auth.expand(&key_info, &mut ikm).ok()?;

    let mut salt = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt);

    let hk_cek = Hkdf::<Sha256>::new(Some(&salt), &ikm);
    let mut cek = [0u8; 16];
    let mut nonce_bytes = [0u8; 12];
    hk_cek.expand(b"Content-Encoding: aes128gcm\0", &mut cek).ok()?;
    hk_cek.expand(b"Content-Encoding: nonce\0", &mut nonce_bytes).ok()?;

    let mut padded = Vec::with_capacity(plaintext.len() + 1);
    padded.extend_from_slice(plaintext);
    padded.push(0x02); // final record delimiter

    let cipher = Aes128Gcm::new_from_slice(&cek).ok()?;
    let ciphertext = cipher.encrypt(Nonce::from_slice(&nonce_bytes), padded.as_slice()).ok()?;

    // RFC 8291 header: salt(16) || rs(4 BE) || idlen(1) || keyid(65) || ciphertext
    let mut body = Vec::with_capacity(16 + 4 + 1 + as_pub_bytes.len() + ciphertext.len());
    body.extend_from_slice(&salt);
    body.extend_from_slice(&4096u32.to_be_bytes());
    body.push(as_pub_bytes.len() as u8);
    body.extend_from_slice(as_pub_bytes);
    body.extend_from_slice(&ciphertext);
    Some(body)
}

fn is_desk_route_path(path: &str) -> bool {
    path == "/board"
        || path.starts_with("/board/")
        || path == "/booking"
        || path.starts_with("/booking/")
        || path == "/visitor"
        || path.starts_with("/visitor/")
        || path == "/kanban"
        || path.starts_with("/kanban/")
}

async fn enrich_push_payload_links(
    db: &MySqlPool,
    user_id: &str,
    payload: &serde_json::Value,
) -> serde_json::Value {
    let mut enriched = payload.clone();
    let Some(obj) = enriched.as_object_mut() else {
        return enriched;
    };

    let raw_url = obj
        .get("url")
        .and_then(|v| v.as_str())
        .unwrap_or("/mail/inbox")
        .trim()
        .to_string();

    let default_webmail = std::env::var("WEB_URL")
        .or_else(|_| std::env::var("NEXT_PUBLIC_WEB_URL"))
        .unwrap_or_else(|_| "http://localhost:9000".to_string())
        .trim()
        .trim_end_matches('/')
        .to_string();
    let default_desk = std::env::var("DESK_URL")
        .or_else(|_| std::env::var("NEXT_PUBLIC_DESK_URL"))
        .unwrap_or_else(|_| "http://localhost:9500".to_string())
        .trim()
        .trim_end_matches('/')
        .to_string();

    let mut webmail_base = default_webmail;
    let mut desk_base = default_desk;

    if let Ok(Some(tenant_id)) =
        sqlx::query_scalar::<_, String>("SELECT `tenant_id` FROM `user` WHERE `id` = ? LIMIT 1")
            .bind(user_id)
            .fetch_optional(db)
            .await
    {
        if let Ok(rows) = sqlx::query(
            "SELECT `key`, `value` FROM `system_settings`
             WHERE `tenant_id` = ? AND `key` IN ('SERVICE_WEBMAIL_URL', 'SERVICE_DESK_URL')",
        )
        .bind(&tenant_id)
        .fetch_all(db)
        .await
        {
            for row in rows {
                let k: String = row.try_get("key").unwrap_or_default();
                let v: String = row
                    .try_get::<Option<String>, _>("value")
                    .ok()
                    .flatten()
                    .unwrap_or_default()
                    .trim()
                    .trim_end_matches('/')
                    .to_string();
                if v.is_empty() {
                    continue;
                }
                if k == "SERVICE_WEBMAIL_URL" {
                    webmail_base = v;
                } else if k == "SERVICE_DESK_URL" {
                    desk_base = v;
                }
            }
        }
    }

    apply_default_push_icons(obj);

    if raw_url.starts_with("http://") || raw_url.starts_with("https://") {
        let app = if !desk_base.is_empty() && raw_url.starts_with(&desk_base) {
            "desk"
        } else {
            "mail"
        };
        obj.insert("app".to_string(), serde_json::json!(app));
        if app == "desk" {
            obj.insert("deskUrl".to_string(), serde_json::json!(raw_url));
        } else {
            obj.insert("mailUrl".to_string(), serde_json::json!(raw_url));
        }
        return enriched;
    }

    let normalized_path = if raw_url.starts_with('/') {
        raw_url
    } else {
        format!("/{raw_url}")
    };

    if is_desk_route_path(&normalized_path) {
        obj.insert("app".to_string(), serde_json::json!("desk"));
        obj.insert("path".to_string(), serde_json::json!(normalized_path));
        obj.insert(
            "deskUrl".to_string(),
            serde_json::json!(format!("{desk_base}{normalized_path}")),
        );
    } else {
        obj.insert("app".to_string(), serde_json::json!("mail"));
        obj.insert("path".to_string(), serde_json::json!(normalized_path));
        obj.insert(
            "mailUrl".to_string(),
            serde_json::json!(format!("{webmail_base}{normalized_path}")),
        );
    }

    enriched
}

const DEFAULT_PUSH_ICON: &str = "/icons/icon-192x192.png";

fn apply_default_push_icons(obj: &mut serde_json::Map<String, serde_json::Value>) {
    let has_icon = obj
        .get("icon")
        .and_then(|v| v.as_str())
        .is_some_and(|s| !s.trim().is_empty());
    if !has_icon {
        obj.insert("icon".to_string(), serde_json::json!(DEFAULT_PUSH_ICON));
    }

    let has_badge = obj
        .get("badge")
        .and_then(|v| v.as_str())
        .is_some_and(|s| !s.trim().is_empty());
    if !has_badge {
        obj.insert("badge".to_string(), serde_json::json!(DEFAULT_PUSH_ICON));
    }
}

pub async fn send_web_push_to_user(
    db: &MySqlPool,
    crypto: &CryptoService,
    user_id: &str,
    payload: &serde_json::Value,
) -> (usize, usize) {
    let subs = sqlx::query(
        "SELECT `id`, `endpoint`, `p256dh`, `auth` FROM `push_subscription` WHERE `user_id` = ?",
    )
    .bind(user_id)
    .fetch_all(db)
    .await
    .unwrap_or_default();

    if subs.is_empty() {
        return (0, 0);
    }

    let (vapid_pub, vapid_priv, subject) = ensure_vapid_keys(db, crypto).await;
    let enriched_payload = enrich_push_payload_links(db, user_id, payload).await;
    let payload_bytes = enriched_payload.to_string().into_bytes();
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(8))
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    let mut sent = 0usize;
    let mut failed = 0usize;
    for r in subs {
        let sid: String = r.try_get("id").unwrap_or_default();
        let endpoint: String = r.try_get("endpoint").unwrap_or_default();
        let p256dh: String = r.try_get("p256dh").unwrap_or_default();
        let auth: String = r.try_get("auth").unwrap_or_default();

        let Some(jwt) = build_vapid_jwt(&endpoint, &subject, &vapid_priv) else {
            tracing::warn!("WebPush VAPID JWT build failed for subscription {}", sid);
            failed += 1;
            continue;
        };
        let Some(encrypted) = encrypt_aes128gcm(&p256dh, &auth, &payload_bytes) else {
            tracing::warn!("WebPush payload encryption failed for subscription {}", sid);
            failed += 1;
            continue;
        };

        let resp = client
            .post(&endpoint)
            .header("Authorization", format!("vapid t={jwt}, k={vapid_pub}"))
            .header("Content-Encoding", "aes128gcm")
            .header("Content-Type", "application/octet-stream")
            .header("TTL", "86400")
            .body(encrypted)
            .send()
            .await;

        match resp {
            Ok(res) if res.status().is_success() => {
                sent += 1;
                let _ = sqlx::query("UPDATE `push_subscription` SET `last_used_at` = NOW() WHERE `id` = ?")
                    .bind(&sid)
                    .execute(db)
                    .await;
            }
            Ok(res) if res.status().as_u16() == 404 || res.status().as_u16() == 410 => {
                tracing::warn!("WebPush subscription {} expired (HTTP {})", sid, res.status());
                failed += 1;
                let _ = sqlx::query("DELETE FROM `push_subscription` WHERE `id` = ?")
                    .bind(&sid)
                    .execute(db)
                    .await;
            }
            Ok(res) => {
                let status = res.status();
                let err_body = res.text().await.unwrap_or_default();
                tracing::warn!("WebPush delivery failed for {} (HTTP {}): {}", sid, status, err_body);
                failed += 1;
            }
            Err(e) => {
                tracing::warn!("WebPush HTTP error for {}: {}", sid, e);
                failed += 1;
            }
        }
    }

    (sent, failed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn apply_default_push_icons_sets_defaults_when_missing_or_blank() {
        let mut val = serde_json::json!({
            "title": "Test",
            "icon": "   ",
        });
        apply_default_push_icons(val.as_object_mut().unwrap());
        assert_eq!(val["icon"], DEFAULT_PUSH_ICON);
        assert_eq!(val["badge"], DEFAULT_PUSH_ICON);
    }

    #[test]
    fn apply_default_push_icons_preserves_custom_icon_and_badge() {
        let mut val = serde_json::json!({
            "title": "Test",
            "icon": "/icons/notify-mail.png",
            "badge": "/icons/badge-mono.png",
        });
        apply_default_push_icons(val.as_object_mut().unwrap());
        assert_eq!(val["icon"], "/icons/notify-mail.png");
        assert_eq!(val["badge"], "/icons/badge-mono.png");
    }
}
