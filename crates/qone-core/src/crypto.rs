use argon2::{Algorithm, Argon2, Params, Version};
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use rand::RngCore;
use std::fmt;
use std::io::{self, Cursor, Read, Seek, SeekFrom, Write};

pub const QONE_ENC_MAGIC: &[u8; 8] = b"QONEENC1";
pub const ZIP_MAGIC: &[u8; 4] = b"PK\x03\x04";
pub const QONE_ENC_FORMAT_VERSION: u8 = 0x01;
pub const QONE_ENC_KDF_ARGON2ID: u8 = 0x01;
pub const QONE_ENC_HEADER_LEN: usize = 66;
pub const QONE_ENC_TAG_LEN: usize = 16;
pub const QONE_ENC_MIN_FILE_LEN: usize = QONE_ENC_HEADER_LEN + QONE_ENC_TAG_LEN;

pub const DEFAULT_ARGON2_M_COST: u32 = 65_536;
pub const DEFAULT_ARGON2_T_COST: u32 = 3;
pub const DEFAULT_ARGON2_P_COST: u32 = 1;

pub const DEFAULT_CHUNK_SIZE: u32 = 65_536; // 64 KiB
pub const MIN_CHUNK_SIZE: u32 = 4_096;
pub const MAX_CHUNK_SIZE: u32 = 16_777_216; // 16 MiB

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
    pub chunk_size: u32,
    pub plaintext_len: u64,
    pub salt: [u8; 16],
    pub nonce_prefix: [u8; 16],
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
            Self::InvalidFormat => {
                write!(f, "Project file is not a valid encrypted .qone container.")
            }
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
        salt.copy_from_slice(&bytes[34..50]);
        let mut nonce_prefix = [0u8; 16];
        nonce_prefix.copy_from_slice(&bytes[50..66]);
        let header = QoneEncHeader {
            format_version: bytes[8],
            kdf_id: bytes[9],
            m_cost: u32::from_le_bytes(bytes[10..14].try_into().unwrap()),
            t_cost: u32::from_le_bytes(bytes[14..18].try_into().unwrap()),
            p_cost: u32::from_le_bytes(bytes[18..22].try_into().unwrap()),
            chunk_size: u32::from_le_bytes(bytes[22..26].try_into().unwrap()),
            plaintext_len: u64::from_le_bytes(bytes[26..34].try_into().unwrap()),
            salt,
            nonce_prefix,
        };
        return QoneContainerFormat::Encrypted(header);
    }
    QoneContainerFormat::Invalid
}

pub fn chunk_count(plaintext_len: u64, chunk_size: u32) -> u64 {
    if plaintext_len == 0 {
        1
    } else {
        let cs = chunk_size as u64;
        plaintext_len.div_ceil(cs)
    }
}

pub fn expected_encrypted_len(header: &QoneEncHeader) -> Option<u64> {
    if header.chunk_size < MIN_CHUNK_SIZE || header.chunk_size > MAX_CHUNK_SIZE {
        return None;
    }
    let chunks = chunk_count(header.plaintext_len, header.chunk_size);
    let tags_total = chunks.checked_mul(QONE_ENC_TAG_LEN as u64)?;
    (QONE_ENC_HEADER_LEN as u64)
        .checked_add(header.plaintext_len)?
        .checked_add(tags_total)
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
    if expected_encrypted_len(header).is_none() {
        return Err(QoneCryptoError::InvalidFormat);
    }
    Ok(())
}

fn encode_header(header: &QoneEncHeader) -> [u8; QONE_ENC_HEADER_LEN] {
    let mut buf = [0u8; QONE_ENC_HEADER_LEN];
    buf[0..8].copy_from_slice(QONE_ENC_MAGIC);
    buf[8] = header.format_version;
    buf[9] = header.kdf_id;
    buf[10..14].copy_from_slice(&header.m_cost.to_le_bytes());
    buf[14..18].copy_from_slice(&header.t_cost.to_le_bytes());
    buf[18..22].copy_from_slice(&header.p_cost.to_le_bytes());
    buf[22..26].copy_from_slice(&header.chunk_size.to_le_bytes());
    buf[26..34].copy_from_slice(&header.plaintext_len.to_le_bytes());
    buf[34..50].copy_from_slice(&header.salt);
    buf[50..66].copy_from_slice(&header.nonce_prefix);
    buf
}

fn chunk_nonce(nonce_prefix: &[u8; 16], chunk_idx: u64) -> [u8; 24] {
    let mut nonce = [0u8; 24];
    nonce[..16].copy_from_slice(nonce_prefix);
    nonce[16..24].copy_from_slice(&chunk_idx.to_le_bytes());
    nonce
}

fn chunk_aad(
    header_bytes: &[u8; QONE_ENC_HEADER_LEN],
    chunk_idx: u64,
    is_final: bool,
) -> [u8; QONE_ENC_HEADER_LEN + 9] {
    let mut aad = [0u8; QONE_ENC_HEADER_LEN + 9];
    aad[..QONE_ENC_HEADER_LEN].copy_from_slice(header_bytes);
    aad[QONE_ENC_HEADER_LEN..QONE_ENC_HEADER_LEN + 8].copy_from_slice(&chunk_idx.to_le_bytes());
    aad[QONE_ENC_HEADER_LEN + 8] = if is_final { 1 } else { 0 };
    aad
}

fn derive_key(
    password: &str,
    salt: &[u8; 16],
    m_cost: u32,
    t_cost: u32,
    p_cost: u32,
) -> Result<[u8; 32], QoneCryptoError> {
    if m_cost == 0
        || m_cost > MAX_ARGON2_M_COST
        || t_cost == 0
        || t_cost > MAX_ARGON2_T_COST
        || p_cost == 0
        || p_cost > MAX_ARGON2_P_COST
    {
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

pub fn encrypt_qone_stream<R: Read, W: Write>(
    reader: &mut R,
    plaintext_len: u64,
    writer: &mut W,
    password: &str,
) -> Result<QoneEncHeader, QoneCryptoError> {
    encrypt_qone_stream_with_params(
        reader,
        plaintext_len,
        writer,
        password,
        DEFAULT_ARGON2_M_COST,
        DEFAULT_ARGON2_T_COST,
        DEFAULT_ARGON2_P_COST,
        DEFAULT_CHUNK_SIZE,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn encrypt_qone_stream_with_params<R: Read, W: Write>(
    reader: &mut R,
    plaintext_len: u64,
    writer: &mut W,
    password: &str,
    m_cost: u32,
    t_cost: u32,
    p_cost: u32,
    chunk_size: u32,
) -> Result<QoneEncHeader, QoneCryptoError> {
    if password.trim().is_empty() {
        return Err(QoneCryptoError::EmptyPassword);
    }
    let mut salt = [0u8; 16];
    let mut nonce_prefix = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut nonce_prefix);

    let header = QoneEncHeader {
        format_version: QONE_ENC_FORMAT_VERSION,
        kdf_id: QONE_ENC_KDF_ARGON2ID,
        m_cost,
        t_cost,
        p_cost,
        chunk_size,
        plaintext_len,
        salt,
        nonce_prefix,
    };
    validate_qone_enc_header(&header)?;

    let key = derive_key(password, &salt, m_cost, t_cost, p_cost)?;
    let cipher = XChaCha20Poly1305::new((&key).into());
    let header_bytes = encode_header(&header);

    writer
        .write_all(&header_bytes)
        .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;

    let total_chunks = chunk_count(plaintext_len, chunk_size);
    let mut buf = vec![0u8; chunk_size as usize];
    let mut remaining = plaintext_len;

    for chunk_idx in 0..total_chunks {
        let to_read = remaining.min(chunk_size as u64) as usize;
        if to_read > 0 {
            reader
                .read_exact(&mut buf[..to_read])
                .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;
        }
        remaining -= to_read as u64;
        let is_final = chunk_idx + 1 == total_chunks;
        let nonce = chunk_nonce(&nonce_prefix, chunk_idx);
        let aad = chunk_aad(&header_bytes, chunk_idx, is_final);

        let ct = cipher
            .encrypt(
                XNonce::from_slice(&nonce),
                Payload {
                    msg: &buf[..to_read],
                    aad: &aad,
                },
            )
            .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;

        writer
            .write_all(&ct)
            .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;
    }

    Ok(header)
}

/// Random-access streaming reader over a `QONEENC1` chunked AEAD container (`O(chunk_size)` RAM).
pub struct EncryptedSeekableReader<R: Read + Seek> {
    inner: R,
    header: QoneEncHeader,
    header_bytes: [u8; QONE_ENC_HEADER_LEN],
    cipher: XChaCha20Poly1305,
    total_chunks: u64,
    pos: u64,
    cached_chunk_idx: Option<u64>,
    cached_plain: Vec<u8>,
}

impl<R: Read + Seek> EncryptedSeekableReader<R> {
    pub fn open(mut inner: R, file_len: u64, password: &str) -> Result<Self, QoneCryptoError> {
        if file_len < QONE_ENC_MIN_FILE_LEN as u64 {
            return Err(QoneCryptoError::InvalidFormat);
        }
        inner
            .seek(SeekFrom::Start(0))
            .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;
        let mut header_bytes = [0u8; QONE_ENC_HEADER_LEN];
        inner
            .read_exact(&mut header_bytes)
            .map_err(|_| QoneCryptoError::InvalidFormat)?;

        let header = match inspect_qone_bytes(&header_bytes) {
            QoneContainerFormat::Encrypted(h) => h,
            _ => return Err(QoneCryptoError::InvalidFormat),
        };
        validate_qone_enc_header(&header)?;
        let expected_len = expected_encrypted_len(&header).ok_or(QoneCryptoError::InvalidFormat)?;
        if file_len != expected_len {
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
        let total_chunks = chunk_count(header.plaintext_len, header.chunk_size);

        let mut reader = Self {
            inner,
            header,
            header_bytes,
            cipher,
            total_chunks,
            pos: 0,
            cached_chunk_idx: None,
            cached_plain: Vec::new(),
        };
        // Eagerly authenticate chunk 0 so wrong passwords fail immediately on open.
        reader.load_chunk(0).map_err(|_| QoneCryptoError::WrongPassword)?;
        Ok(reader)
    }

    pub fn plaintext_len(&self) -> u64 {
        self.header.plaintext_len
    }

    pub fn header(&self) -> &QoneEncHeader {
        &self.header
    }

    fn load_chunk(&mut self, chunk_idx: u64) -> io::Result<()> {
        if self.cached_chunk_idx == Some(chunk_idx) {
            return Ok(());
        }
        let cs = self.header.chunk_size as u64;
        let plain_chunk_len = if self.header.plaintext_len == 0 {
            0usize
        } else {
            let start = chunk_idx * cs;
            (self.header.plaintext_len - start).min(cs) as usize
        };
        let enc_chunk_len = plain_chunk_len + QONE_ENC_TAG_LEN;
        let enc_offset = (QONE_ENC_HEADER_LEN as u64) + chunk_idx * (cs + QONE_ENC_TAG_LEN as u64);

        self.inner.seek(SeekFrom::Start(enc_offset))?;
        let mut ct_buf = vec![0u8; enc_chunk_len];
        self.inner.read_exact(&mut ct_buf)?;

        let is_final = chunk_idx + 1 == self.total_chunks;
        let nonce = chunk_nonce(&self.header.nonce_prefix, chunk_idx);
        let aad = chunk_aad(&self.header_bytes, chunk_idx, is_final);

        let plain = self
            .cipher
            .decrypt(
                XNonce::from_slice(&nonce),
                Payload {
                    msg: &ct_buf,
                    aad: &aad,
                },
            )
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "QONE chunk auth failed"))?;

        self.cached_plain = plain;
        self.cached_chunk_idx = Some(chunk_idx);
        Ok(())
    }
}

impl<R: Read + Seek> Read for EncryptedSeekableReader<R> {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        if out.is_empty() || self.pos >= self.header.plaintext_len {
            return Ok(0);
        }
        let cs = self.header.chunk_size as u64;
        let chunk_idx = self.pos / cs;
        let offset_in_chunk = (self.pos % cs) as usize;
        self.load_chunk(chunk_idx)?;

        let available = self.cached_plain.len().saturating_sub(offset_in_chunk);
        let to_copy = available.min(out.len());
        out[..to_copy]
            .copy_from_slice(&self.cached_plain[offset_in_chunk..offset_in_chunk + to_copy]);
        self.pos += to_copy as u64;
        Ok(to_copy)
    }
}

impl<R: Read + Seek> Seek for EncryptedSeekableReader<R> {
    fn seek(&mut self, style: SeekFrom) -> io::Result<u64> {
        let new_pos: i128 = match style {
            SeekFrom::Start(offset) => offset as i128,
            SeekFrom::End(offset) => (self.header.plaintext_len as i128) + (offset as i128),
            SeekFrom::Current(offset) => (self.pos as i128) + (offset as i128),
        };
        if new_pos < 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Cannot seek before start of decrypted stream",
            ));
        }
        self.pos = new_pos as u64;
        Ok(self.pos)
    }
}

pub fn encrypt_qone_payload(zip_bytes: &[u8], password: &str) -> Result<Vec<u8>, QoneCryptoError> {
    let mut cursor = Cursor::new(zip_bytes);
    let mut out = Vec::new();
    encrypt_qone_stream(&mut cursor, zip_bytes.len() as u64, &mut out, password)?;
    Ok(out)
}

pub fn encrypt_qone_payload_with_params(
    zip_bytes: &[u8],
    password: &str,
    m_cost: u32,
    t_cost: u32,
    p_cost: u32,
) -> Result<Vec<u8>, QoneCryptoError> {
    let mut cursor = Cursor::new(zip_bytes);
    let mut out = Vec::new();
    encrypt_qone_stream_with_params(
        &mut cursor,
        zip_bytes.len() as u64,
        &mut out,
        password,
        m_cost,
        t_cost,
        p_cost,
        DEFAULT_CHUNK_SIZE,
    )?;
    Ok(out)
}

pub fn decrypt_qone_payload(encrypted_bytes: &[u8], password: &str) -> Result<Vec<u8>, QoneCryptoError> {
    let file_len = encrypted_bytes.len() as u64;
    let mut reader = EncryptedSeekableReader::open(Cursor::new(encrypted_bytes), file_len, password)?;
    let mut out = Vec::with_capacity(reader.plaintext_len() as usize);
    reader
        .read_to_end(&mut out)
        .map_err(|_| QoneCryptoError::WrongPassword)?;
    Ok(out)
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
        assert!(encrypted.len() >= QONE_ENC_MIN_FILE_LEN);

        match inspect_qone_bytes(&encrypted) {
            QoneContainerFormat::Encrypted(h) => {
                assert_eq!(h.m_cost, DEFAULT_ARGON2_M_COST);
                assert_eq!(h.t_cost, DEFAULT_ARGON2_T_COST);
                assert_eq!(h.p_cost, DEFAULT_ARGON2_P_COST);
                assert_eq!(h.chunk_size, DEFAULT_CHUNK_SIZE);
                assert_eq!(h.plaintext_len, plain.len() as u64);
            }
            other => panic!("Expected Encrypted format, got {:?}", other),
        }

        let decrypted = decrypt_qone_payload(&encrypted, "correct-horse-battery-staple").unwrap();
        assert_eq!(decrypted, plain);
    }

    #[test]
    fn multi_chunk_seekable_reader_random_access_across_chunk_boundaries() {
        let plain: Vec<u8> = (0..15_000).map(|i| (i % 251) as u8).collect();
        let mut cursor = Cursor::new(&plain);
        let mut encrypted = Vec::new();
        let header = encrypt_qone_stream_with_params(
            &mut cursor,
            plain.len() as u64,
            &mut encrypted,
            "seek-pw",
            1024,
            1,
            1,
            4096,
        )
        .unwrap();
        assert_eq!(
            encrypted.len() as u64,
            expected_encrypted_len(&header).unwrap()
        );

        let file_len = encrypted.len() as u64;
        let mut reader =
            EncryptedSeekableReader::open(Cursor::new(&encrypted), file_len, "seek-pw").unwrap();

        // Seek across chunk 1 -> chunk 2 boundary (4096 * 2 = 8192)
        reader.seek(SeekFrom::Start(8100)).unwrap();
        let mut slice = vec![0u8; 250];
        reader.read_exact(&mut slice).unwrap();
        assert_eq!(slice, plain[8100..8350]);

        // Seek from End to read tail in chunk 3
        reader.seek(SeekFrom::End(-120)).unwrap();
        let mut tail = Vec::new();
        reader.read_to_end(&mut tail).unwrap();
        assert_eq!(tail, plain[14_880..]);
    }

    #[test]
    fn decrypt_with_wrong_password_returns_wrong_password() {
        let encrypted =
            encrypt_qone_payload_with_params(b"PK\x03\x04secret", "pw-one", 1024, 1, 1).unwrap();
        let err = decrypt_qone_payload(&encrypted, "pw-two").unwrap_err();
        assert_eq!(err, QoneCryptoError::WrongPassword);
    }

    #[test]
    fn decrypt_rejects_tampered_header_aad_swapped_chunks_and_truncated_bytes() {
        let plain: Vec<u8> = (0..9_000).map(|i| (i % 199) as u8).collect();
        let mut encrypted = Vec::new();
        encrypt_qone_stream_with_params(
            &mut Cursor::new(&plain),
            plain.len() as u64,
            &mut encrypted,
            "pw-one",
            1024,
            1,
            1,
            4096,
        )
        .unwrap();

        let mut tampered_header = encrypted.clone();
        tampered_header[14] ^= 0x01; // flip bit in t_cost
        assert!(decrypt_qone_payload(&tampered_header, "pw-one").is_err());

        // Swap chunk 0 and chunk 1 (both 4096 + 16 = 4112 bytes) -> must fail chunk_index AAD
        let mut swapped = encrypted.clone();
        let c0 = QONE_ENC_HEADER_LEN;
        let c1 = c0 + 4096 + QONE_ENC_TAG_LEN;
        let (left, right) = swapped[c0..c1 + 4112].split_at_mut(4112);
        left.swap_with_slice(right);
        assert_eq!(
            decrypt_qone_payload(&swapped, "pw-one").unwrap_err(),
            QoneCryptoError::WrongPassword
        );

        // Truncated header / truncated payload
        assert_eq!(
            decrypt_qone_payload(&encrypted[..30], "pw-one").unwrap_err(),
            QoneCryptoError::InvalidFormat
        );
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
