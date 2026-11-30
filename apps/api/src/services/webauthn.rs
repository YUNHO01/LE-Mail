use base64::Engine as _;
use p256::ecdsa::signature::Verifier as _;
use p256::pkcs8::{DecodePublicKey as _, EncodePublicKey as _, LineEnding};
use rsa::BigUint;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;

#[derive(Debug, Clone)]
enum CborVal {
    Int(i64),
    Bytes(Vec<u8>),
    Text(String),
    Array(#[allow(dead_code)] Vec<CborVal>),
    Map(BTreeMap<i64, CborVal>, BTreeMap<String, CborVal>),
    Other,
}

fn read_cbor_len(data: &[u8], pos: &mut usize, ai: u8) -> Option<u64> {
    if ai < 24 {
        Some(ai as u64)
    } else if ai == 24 {
        let b = *data.get(*pos)?;
        *pos += 1;
        Some(b as u64)
    } else if ai == 25 {
        let slice = data.get(*pos..*pos + 2)?;
        *pos += 2;
        Some(u16::from_be_bytes([slice[0], slice[1]]) as u64)
    } else if ai == 26 {
        let slice = data.get(*pos..*pos + 4)?;
        *pos += 4;
        Some(u32::from_be_bytes([slice[0], slice[1], slice[2], slice[3]]) as u64)
    } else if ai == 27 {
        let slice = data.get(*pos..*pos + 8)?;
        *pos += 8;
        Some(u64::from_be_bytes(slice.try_into().ok()?))
    } else {
        None
    }
}

fn decode_cbor(data: &[u8], pos: &mut usize) -> Option<CborVal> {
    let initial = *data.get(*pos)?;
    *pos += 1;
    let major = initial >> 5;
    let ai = initial & 0x1f;
    match major {
        0 => Some(CborVal::Int(read_cbor_len(data, pos, ai)? as i64)),
        1 => {
            let n = read_cbor_len(data, pos, ai)? as i64;
            Some(CborVal::Int(-1 - n))
        }
        2 => {
            let len = read_cbor_len(data, pos, ai)? as usize;
            let slice = data.get(*pos..*pos + len)?;
            *pos += len;
            Some(CborVal::Bytes(slice.to_vec()))
        }
        3 => {
            let len = read_cbor_len(data, pos, ai)? as usize;
            let slice = data.get(*pos..*pos + len)?;
            *pos += len;
            Some(CborVal::Text(String::from_utf8_lossy(slice).to_string()))
        }
        4 => {
            let len = read_cbor_len(data, pos, ai)? as usize;
            let mut arr = Vec::with_capacity(len.min(256));
            for _ in 0..len {
                arr.push(decode_cbor(data, pos)?);
            }
            Some(CborVal::Array(arr))
        }
        5 => {
            let len = read_cbor_len(data, pos, ai)? as usize;
            let mut int_map = BTreeMap::new();
            let mut str_map = BTreeMap::new();
            for _ in 0..len {
                let k = decode_cbor(data, pos)?;
                let v = decode_cbor(data, pos)?;
                match k {
                    CborVal::Int(i) => {
                        int_map.insert(i, v);
                    }
                    CborVal::Text(s) => {
                        str_map.insert(s, v);
                    }
                    _ => {}
                }
            }
            Some(CborVal::Map(int_map, str_map))
        }
        _ => Some(CborVal::Other),
    }
}

pub fn decode_b64url(s: &str) -> Result<Vec<u8>, String> {
    let cleaned = s.trim().trim_end_matches('=');
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(cleaned)
        .map_err(|e| format!("base64url decode error: {e}"))
}

pub struct ParsedAttestation {
    pub public_key_pem: String,
    pub algorithm: i32,
    pub counter: u32,
}

pub fn parse_attestation_object(att_b64: &str) -> Result<ParsedAttestation, String> {
    let att_bytes = decode_b64url(att_b64)?;
    let mut pos = 0;
    let cbor = decode_cbor(&att_bytes, &mut pos)
        .ok_or_else(|| "유효하지 않은 attestationObject CBOR입니다.".to_string())?;
    let CborVal::Map(_, str_map) = cbor else {
        return Err("attestationObject가 맵 형식이 아닙니다.".to_string());
    };
    let Some(CborVal::Bytes(auth_data)) = str_map.get("authData") else {
        return Err("attestationObject에 authData가 없습니다.".to_string());
    };
    if auth_data.len() < 55 {
        return Err("authData 길이가 너무 짧습니다.".to_string());
    }
    let flags = auth_data[32];
    if (flags & 0x01) == 0 {
        return Err("WebAuthn UP(User Present) 플래그가 설정되지 않았습니다.".to_string());
    }
    if (flags & 0x40) == 0 {
        return Err("WebAuthn AT(Attested Credential Data) 플래그가 없습니다.".to_string());
    }
    let counter = u32::from_be_bytes([auth_data[33], auth_data[34], auth_data[35], auth_data[36]]);
    let cred_id_len = u16::from_be_bytes([auth_data[53], auth_data[54]]) as usize;
    let cose_start = 55 + cred_id_len;
    if auth_data.len() <= cose_start {
        return Err("COSE 공개키 데이터가 없습니다.".to_string());
    }
    let mut cose_pos = 0;
    let cose = decode_cbor(&auth_data[cose_start..], &mut cose_pos)
        .ok_or_else(|| "COSE 공개키 CBOR 파싱 실패".to_string())?;
    let CborVal::Map(cose_map, _) = cose else {
        return Err("COSE 공개키가 맵 형식이 아닙니다.".to_string());
    };

    let kty = match cose_map.get(&1) {
        Some(CborVal::Int(v)) => *v,
        _ => return Err("COSE kty 누락".to_string()),
    };
    let alg = match cose_map.get(&3) {
        Some(CborVal::Int(v)) => *v as i32,
        _ => -7,
    };

    let pem = if kty == 2 {
        // EC2 (P-256)
        let (Some(CborVal::Bytes(x)), Some(CborVal::Bytes(y))) = (cose_map.get(&-2), cose_map.get(&-3)) else {
            return Err("EC2 x/y 좌표가 누락되었습니다.".to_string());
        };
        if x.len() != 32 || y.len() != 32 {
            return Err("EC2 좌표 길이가 32바이트가 아닙니다.".to_string());
        }
        let mut sec1 = Vec::with_capacity(65);
        sec1.push(0x04);
        sec1.extend_from_slice(x);
        sec1.extend_from_slice(y);
        let pk = p256::PublicKey::from_sec1_bytes(&sec1)
            .map_err(|e| format!("EC2 공개키 생성 실패: {e}"))?;
        pk.to_public_key_pem(LineEnding::LF)
            .map_err(|e| format!("EC2 PEM 변환 실패: {e}"))?
    } else if kty == 3 {
        // RSA
        let (Some(CborVal::Bytes(n)), Some(CborVal::Bytes(e))) = (cose_map.get(&-1), cose_map.get(&-2)) else {
            return Err("RSA n/e 파라미터가 누락되었습니다.".to_string());
        };
        let pk = rsa::RsaPublicKey::new(BigUint::from_bytes_be(n), BigUint::from_bytes_be(e))
            .map_err(|err| format!("RSA 공개키 생성 실패: {err}"))?;
        pk.to_public_key_pem(rsa::pkcs8::LineEnding::LF)
            .map_err(|err| format!("RSA PEM 변환 실패: {err}"))?
    } else {
        return Err(format!("지원하지 않는 COSE kty: {kty}"));
    };

    Ok(ParsedAttestation {
        public_key_pem: pem,
        algorithm: alg,
        counter,
    })
}

pub fn verify_assertion(
    public_key_pem: &str,
    algorithm: i32,
    stored_counter: u32,
    auth_data_b64: &str,
    client_data_b64: &str,
    signature_b64: &str,
) -> Result<u32, String> {
    let auth_data = decode_b64url(auth_data_b64)?;
    let client_data = decode_b64url(client_data_b64)?;
    let sig_bytes = decode_b64url(signature_b64)?;

    if auth_data.len() < 37 {
        return Err("authenticatorData 길이가 올바르지 않습니다.".to_string());
    }
    if (auth_data[32] & 0x01) == 0 {
        return Err("WebAuthn UP(User Present) 플래그가 없습니다.".to_string());
    }
    let sign_count = u32::from_be_bytes([auth_data[33], auth_data[34], auth_data[35], auth_data[36]]);
    if sign_count > 0 && stored_counter > 0 && sign_count <= stored_counter {
        return Err("Passkey 카운터 검증 실패 (재전송 공격 의심)".to_string());
    }

    let client_hash = Sha256::digest(&client_data);
    let mut signed_data = Vec::with_capacity(auth_data.len() + 32);
    signed_data.extend_from_slice(&auth_data);
    signed_data.extend_from_slice(&client_hash);

    if algorithm == -7 {
        let vk = p256::ecdsa::VerifyingKey::from_public_key_pem(public_key_pem)
            .map_err(|e| format!("EC2 공개키 PEM 파싱 실패: {e}"))?;
        let sig = p256::ecdsa::Signature::from_der(&sig_bytes)
            .or_else(|_| p256::ecdsa::Signature::from_slice(&sig_bytes))
            .map_err(|e| format!("EC2 서명 파싱 실패: {e}"))?;
        vk.verify(&signed_data, &sig)
            .map_err(|_| "Passkey ECDSA 서명 검증에 실패했습니다.".to_string())?;
    } else if algorithm == -257 {
        let pk = rsa::RsaPublicKey::from_public_key_pem(public_key_pem)
            .map_err(|e| format!("RSA 공개키 PEM 파싱 실패: {e}"))?;
        let vk = rsa::pkcs1v15::VerifyingKey::<Sha256>::new(pk);
        let sig = rsa::pkcs1v15::Signature::try_from(sig_bytes.as_slice())
            .map_err(|e| format!("RSA 서명 파싱 실패: {e}"))?;
        vk.verify(&signed_data, &sig)
            .map_err(|_| "Passkey RSA 서명 검증에 실패했습니다.".to_string())?;
    } else {
        return Err(format!("지원하지 않는 Passkey 알고리즘: {algorithm}"));
    }

    Ok(sign_count)
}
