use aes_gcm::aead::{Aead, KeyInit};
use aes_gcm::{Aes256Gcm, Key, Nonce};
use rand::RngCore;
use sha2::{Digest, Sha256};
use std::env;
use std::fs;
use std::path::Path;

const PREFIX: &str = "ENC:v1:";
const IV_LENGTH: usize = 12;

/// AES-256-GCM encryption service 100% binary-compatible with `apps/api` CryptoService.
/// Format: `ENC:v1:<iv_hex>:<auth_tag_hex>:<cipher_hex>`
pub struct CryptoService {
    key: [u8; 32],
}

impl CryptoService {
    pub fn new() -> Self {
        Self {
            key: Self::resolve_encryption_key(),
        }
    }

    #[allow(dead_code)]
    pub fn from_raw_key(key: [u8; 32]) -> Self {
        Self { key }
    }

    fn resolve_encryption_key() -> [u8; 32] {
        // 1. APP_ENCRYPTION_KEY env var (64-char hex or arbitrary UTF-8 hashed with SHA-256)
        if let Ok(env_key) = env::var("APP_ENCRYPTION_KEY") {
            if !env_key.is_empty() {
                if env_key.len() == 64 {
                    if let Ok(bytes) = hex::decode(&env_key) {
                        if bytes.len() == 32 {
                            let mut key = [0u8; 32];
                            key.copy_from_slice(&bytes);
                            return key;
                        }
                    }
                }
                let hash = Sha256::digest(env_key.as_bytes());
                let mut key = [0u8; 32];
                key.copy_from_slice(&hash);
                return key;
            }
        }

        // 2. Local .encryption_key file
        let candidates = [
            ".encryption_key",
            "apps/api/.encryption_key",
            "../.encryption_key",
            "../../.encryption_key",
        ];

        for candidate in candidates {
            let p = Path::new(candidate);
            if p.exists() {
                if let Ok(content) = fs::read_to_string(p) {
                    let trimmed = content.trim();
                    if trimmed.len() == 64 {
                        if let Ok(bytes) = hex::decode(trimmed) {
                            if bytes.len() == 32 {
                                let mut key = [0u8; 32];
                                key.copy_from_slice(&bytes);
                                return key;
                            }
                        }
                    }
                }
            }
        }

        // Generate new 32-byte key and persist to .encryption_key if possible
        let mut generated = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut generated);
        if fs::write(".encryption_key", hex::encode(generated)).is_ok() {
            tracing::info!("Generated new AES-256 master encryption key in .encryption_key");
            return generated;
        }

        // 3. Fallback: deterministic derivation from JWT_SECRET
        tracing::warn!("Failed to persist .encryption_key file. Falling back to seed derivation.");
        let secret = env::var("JWT_SECRET")
            .ok()
            .filter(|v| !v.is_empty())
            .unwrap_or_else(|| "lemail_default_secure_secret_key_2026!".to_string());
        let hash = Sha256::digest(format!("lemail:crypto:{secret}").as_bytes());
        let mut key = [0u8; 32];
        key.copy_from_slice(&hash);
        key
    }

    pub fn is_encrypted(&self, value: &str) -> bool {
        value.starts_with(PREFIX)
    }

    pub fn encrypt(&self, plain_text: &str) -> Result<String, String> {
        if plain_text.is_empty() {
            return Ok(String::new());
        }
        if self.is_encrypted(plain_text) {
            return Ok(plain_text.to_string());
        }

        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&self.key));
        let mut iv = [0u8; IV_LENGTH];
        rand::thread_rng().fill_bytes(&mut iv);
        let nonce = Nonce::from_slice(&iv);

        let ciphertext_with_tag = cipher
            .encrypt(nonce, plain_text.as_bytes())
            .map_err(|e| format!("AES-GCM encrypt error: {e}"))?;

        // aes-gcm appends the 16-byte authentication tag at the end of ciphertext
        let split_at = ciphertext_with_tag.len().saturating_sub(16);
        let (ciphertext, tag) = ciphertext_with_tag.split_at(split_at);

        Ok(format!(
            "{PREFIX}{}:{}:{}",
            hex::encode(iv),
            hex::encode(tag),
            hex::encode(ciphertext)
        ))
    }

    pub fn decrypt(&self, encrypted_text: &str) -> Result<String, String> {
        if encrypted_text.is_empty() {
            return Ok(String::new());
        }
        if !self.is_encrypted(encrypted_text) {
            return Ok(encrypted_text.to_string());
        }

        let payload = &encrypted_text[PREFIX.len()..];
        let parts: Vec<&str> = payload.split(':').collect();
        if parts.len() != 3 || parts[0].is_empty() || parts[1].is_empty() || parts[2].is_empty() {
            return Err("Malformed encrypted text payload".to_string());
        }

        let iv = hex::decode(parts[0]).map_err(|e| format!("Invalid IV hex: {e}"))?;
        let tag = hex::decode(parts[1]).map_err(|e| format!("Invalid tag hex: {e}"))?;
        let ciphertext = hex::decode(parts[2]).map_err(|e| format!("Invalid cipher hex: {e}"))?;

        if iv.len() != IV_LENGTH {
            return Err("Invalid IV length".to_string());
        }

        let mut combined = Vec::with_capacity(ciphertext.len() + tag.len());
        combined.extend_from_slice(&ciphertext);
        combined.extend_from_slice(&tag);

        let cipher = Aes256Gcm::new(Key::<Aes256Gcm>::from_slice(&self.key));
        let nonce = Nonce::from_slice(&iv);
        let plaintext = cipher
            .decrypt(nonce, combined.as_ref())
            .map_err(|e| format!("AES-GCM decrypt error: {e}"))?;

        String::from_utf8(plaintext).map_err(|e| format!("Invalid UTF-8 plaintext: {e}"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_encrypt_decrypt_roundtrip() {
        let key = [0x42u8; 32];
        let svc = CryptoService::from_raw_key(key);

        let secret = "my-smtp-relay-password-한글!";
        let enc = svc.encrypt(secret).expect("encrypt failed");
        assert!(svc.is_encrypted(&enc));
        assert!(enc.starts_with("ENC:v1:"));

        // Encrypting an already-encrypted string returns it unchanged
        let enc2 = svc.encrypt(&enc).expect("idempotent encrypt failed");
        assert_eq!(enc, enc2);

        let dec = svc.decrypt(&enc).expect("decrypt failed");
        assert_eq!(dec, secret);
    }

    #[test]
    fn test_decrypt_plaintext_passthrough() {
        let svc = CryptoService::from_raw_key([0x11u8; 32]);
        assert_eq!(svc.decrypt("plain-value").unwrap(), "plain-value");
        assert_eq!(svc.decrypt("").unwrap(), "");
    }
}
