use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rand::RngCore;
use std::fmt;

pub const QONE_ENC_MAGIC: &[u8; 8] = b"QONEENC1";
pub const ZIP_MAGIC: &[u8; 4] = b"PK\x03\x04";
pub const QONE_ENC_FORMAT_VERSION: u8 = 0x01;
pub const QONE_ENC_KDF_ARGON2ID: u8 = 0x01;
pub const QONE_ENC_HEADER_LEN: usize = 62;
pub const QONE_ENC_TAG_LEN: usize = 16;
pub const QONE_ENC_MIN_FILE_LEN: usize = QONE_ENC_HEADER_LEN + QONE_ENC_TAG_LEN;

pub const DEFAULT_ARGON2_M_COST: u32 = 65_536;
pub const DEFAULT_ARGON2_T_COST: u32 = 3;
pub const DEFAULT_ARGON2_P_COST: u32 = 1;

const MAX_ARGON2_M_COST: u32 = 524_288; // 512 MiB cap against DoS headers
const MAX_ARGON2_T_COST: u32 = 32;
const MAX_ARGON2_P_COST: u32 = 16;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct QoneEncHeader {
    pub format_version: u8,
    pub kdf_id: u8,
    pub m_cost: u32,
    pub t_cost: u32,
    pub p_cost: u32,
    pub salt: [u8; 16],
    pub nonce: [u8; 24],
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum QoneContainerFormat {
    PlainZip,
    Encrypted(QoneEncHeader),
    Invalid,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum QoneCryptoError {
    InvalidFormat,
    UnsupportedVersion(u8),
    UnsupportedKdf(u8),
    EmptyPassword,
    WrongPassword,
    CryptoFailure(String),
}

impl fmt::Display for QoneCryptoError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::InvalidFormat => write!(f, "Project file is not a valid encrypted .qone container."),
            Self::UnsupportedVersion(v) => {
                write!(f, "Unsupported encrypted .qone format version: {v}.")
            }
            Self::UnsupportedKdf(k) => write!(f, "Unsupported encrypted .qone KDF id: {k}."),
            Self::EmptyPassword => write!(f, "Project password cannot be empty."),
            Self::WrongPassword => write!(f, "Incorrect project password."),
            Self::CryptoFailure(msg) => write!(f, "Encryption error: {msg}"),
        }
    }
}

impl std::error::Error for QoneCryptoError {}

pub fn inspect_qone_bytes(bytes: &[u8]) -> QoneContainerFormat {
    if bytes.len() >= 4 && &bytes[..4] == ZIP_MAGIC {
        return QoneContainerFormat::PlainZip;
    }
    if bytes.len() >= QONE_ENC_HEADER_LEN && &bytes[..8] == QONE_ENC_MAGIC {
        let mut salt = [0u8; 16];
        salt.copy_from_slice(&bytes[22..38]);
        let mut nonce = [0u8; 24];
        nonce.copy_from_slice(&bytes[38..62]);
        let header = QoneEncHeader {
            format_version: bytes[8],
            kdf_id: bytes[9],
            m_cost: u32::from_le_bytes(bytes[10..14].try_into().unwrap()),
            t_cost: u32::from_le_bytes(bytes[14..18].try_into().unwrap()),
            p_cost: u32::from_le_bytes(bytes[18..22].try_into().unwrap()),
            salt,
            nonce,
        };
        return QoneContainerFormat::Encrypted(header);
    }
    QoneContainerFormat::Invalid
}

fn derive_key(
    password: &str,
    salt: &[u8; 16],
    m_cost: u32,
    t_cost: u32,
    p_cost: u32,
) -> Result<[u8; 32], QoneCryptoError> {
    if m_cost == 0 || m_cost > MAX_ARGON2_M_COST || t_cost == 0 || t_cost > MAX_ARGON2_T_COST || p_cost == 0 || p_cost > MAX_ARGON2_P_COST {
        return Err(QoneCryptoError::InvalidFormat);
    }
    let params = Params::new(m_cost, t_cost, p_cost, Some(32))
        .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;
    let argon2 = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut key = [0u8; 32];
    argon2
        .hash_password_into(password.as_bytes(), salt, &mut key)
        .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;
    Ok(key)
}

pub fn encrypt_qone_payload(zip_bytes: &[u8], password: &str) -> Result<Vec<u8>, QoneCryptoError> {
    encrypt_qone_payload_with_params(
        zip_bytes,
        password,
        DEFAULT_ARGON2_M_COST,
        DEFAULT_ARGON2_T_COST,
        DEFAULT_ARGON2_P_COST,
    )
}

pub fn encrypt_qone_payload_with_params(
    zip_bytes: &[u8],
    password: &str,
    m_cost: u32,
    t_cost: u32,
    p_cost: u32,
) -> Result<Vec<u8>, QoneCryptoError> {
    if password.trim().is_empty() {
        return Err(QoneCryptoError::EmptyPassword);
    }
    let mut salt = [0u8; 16];
    let mut nonce = [0u8; 24];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut nonce);

    let key = derive_key(password, &salt, m_cost, t_cost, p_cost)?;

    let mut header = Vec::with_capacity(QONE_ENC_HEADER_LEN);
    header.extend_from_slice(QONE_ENC_MAGIC);
    header.push(QONE_ENC_FORMAT_VERSION);
    header.push(QONE_ENC_KDF_ARGON2ID);
    header.extend_from_slice(&m_cost.to_le_bytes());
    header.extend_from_slice(&t_cost.to_le_bytes());
    header.extend_from_slice(&p_cost.to_le_bytes());
    header.extend_from_slice(&salt);
    header.extend_from_slice(&nonce);
    debug_assert_eq!(header.len(), QONE_ENC_HEADER_LEN);

    let cipher = XChaCha20Poly1305::new((&key).into());
    let ciphertext = cipher
        .encrypt(
            XNonce::from_slice(&nonce),
            Payload {
                msg: zip_bytes,
                aad: &header,
            },
        )
        .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;

    let mut out = Vec::with_capacity(QONE_ENC_HEADER_LEN + ciphertext.len());
    out.extend_from_slice(&header);
    out.extend_from_slice(&ciphertext);
    Ok(out)
}

pub fn validate_qone_enc_header(header: &QoneEncHeader) -> Result<(), QoneCryptoError> {
    if header.format_version != QONE_ENC_FORMAT_VERSION {
        return Err(QoneCryptoError::UnsupportedVersion(header.format_version));
    }
    if header.kdf_id != QONE_ENC_KDF_ARGON2ID {
        return Err(QoneCryptoError::UnsupportedKdf(header.kdf_id));
    }
    if header.m_cost == 0
        || header.m_cost > MAX_ARGON2_M_COST
        || header.t_cost == 0
        || header.t_cost > MAX_ARGON2_T_COST
        || header.p_cost == 0
        || header.p_cost > MAX_ARGON2_P_COST
    {
        return Err(QoneCryptoError::InvalidFormat);
    }
    Ok(())
}

pub fn decrypt_qone_payload(encrypted_bytes: &[u8], password: &str) -> Result<Vec<u8>, QoneCryptoError> {
    let header = match inspect_qone_bytes(encrypted_bytes) {
        QoneContainerFormat::Encrypted(h) => h,
        _ => return Err(QoneCryptoError::InvalidFormat),
    };
    validate_qone_enc_header(&header)?;
    if encrypted_bytes.len() < QONE_ENC_MIN_FILE_LEN {
        return Err(QoneCryptoError::InvalidFormat);
    }
    if password.trim().is_empty() {
        return Err(QoneCryptoError::WrongPassword);
    }

    let key = derive_key(
        password,
        &header.salt,
        header.m_cost,
        header.t_cost,
        header.p_cost,
    )?;
    let cipher = XChaCha20Poly1305::new((&key).into());
    cipher
        .decrypt(
            XNonce::from_slice(&header.nonce),
            Payload {
                msg: &encrypted_bytes[QONE_ENC_HEADER_LEN..],
                aad: &encrypted_bytes[..QONE_ENC_HEADER_LEN],
            },
        )
        .map_err(|_| QoneCryptoError::WrongPassword)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encrypt_and_decrypt_roundtrip_succeeds_with_production_header_params() {
        let plain = b"PK\x03\x04dummy-zip-payload";
        let encrypted = encrypt_qone_payload(plain, "correct-horse-battery-staple").unwrap();
        assert_eq!(&encrypted[..8], QONE_ENC_MAGIC);
        assert_eq!(encrypted[8], QONE_ENC_FORMAT_VERSION);
        assert_eq!(encrypted[9], QONE_ENC_KDF_ARGON2ID);
        assert!(encrypted.len() > QONE_ENC_HEADER_LEN);

        match inspect_qone_bytes(&encrypted) {
            QoneContainerFormat::Encrypted(h) => {
                assert_eq!(h.m_cost, DEFAULT_ARGON2_M_COST);
                assert_eq!(h.t_cost, DEFAULT_ARGON2_T_COST);
                assert_eq!(h.p_cost, DEFAULT_ARGON2_P_COST);
            }
            other => panic!("Expected Encrypted format, got {:?}", other),
        }

        let decrypted = decrypt_qone_payload(&encrypted, "correct-horse-battery-staple").unwrap();
        assert_eq!(decrypted, plain);
    }

    #[test]
    fn decrypt_with_wrong_password_returns_wrong_password() {
        let encrypted = encrypt_qone_payload_with_params(
            b"PK\x03\x04secret",
            "pw-one",
            1024,
            1,
            1,
        )
        .unwrap();
        let err = decrypt_qone_payload(&encrypted, "pw-two").unwrap_err();
        assert_eq!(err, QoneCryptoError::WrongPassword);
    }

    #[test]
    fn decrypt_rejects_tampered_header_aad_and_truncated_bytes() {
        let encrypted = encrypt_qone_payload_with_params(
            b"PK\x03\x04secret",
            "pw-one",
            1024,
            1,
            1,
        )
        .unwrap();

        let mut tampered_header = encrypted.clone();
        tampered_header[14] ^= 0x01; // flip bit in t_cost
        assert!(decrypt_qone_payload(&tampered_header, "pw-one").is_err());

        let mut tampered_body = encrypted.clone();
        let last = tampered_body.len() - 1;
        tampered_body[last] ^= 0xFF;
        assert_eq!(
            decrypt_qone_payload(&tampered_body, "pw-one").unwrap_err(),
            QoneCryptoError::WrongPassword
        );

        assert_eq!(
            decrypt_qone_payload(&encrypted[..30], "pw-one").unwrap_err(),
            QoneCryptoError::InvalidFormat
        );
        // 70 bytes = 62-byte header + 8 bytes (< 16-byte Poly1305 tag)
        assert_eq!(
            decrypt_qone_payload(&encrypted[..70], "").unwrap_err(),
            QoneCryptoError::InvalidFormat
        );
        let mut bad_ver = encrypted.clone();
        bad_ver[8] = 0x99;
        assert_eq!(
            decrypt_qone_payload(&bad_ver, "").unwrap_err(),
            QoneCryptoError::UnsupportedVersion(0x99)
        );
    }

    #[test]
    fn encrypt_rejects_empty_or_whitespace_password() {
        assert_eq!(
            encrypt_qone_payload(b"data", "").unwrap_err(),
            QoneCryptoError::EmptyPassword
        );
        assert_eq!(
            encrypt_qone_payload(b"data", "   \t ").unwrap_err(),
            QoneCryptoError::EmptyPassword
        );
    }
}
