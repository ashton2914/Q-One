use crate::crypto::QoneCryptoError;
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};
use ed25519_dalek::{Signature, Signer, SigningKey, Verifier, VerifyingKey};
use hkdf::Hkdf;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use x25519_dalek::{EphemeralSecret, PublicKey as X25519PublicKey};

pub const PROTOCOL_VERSION: u32 = 1;
pub const REQUIRED_SERVER_VERSION: &str = "0.3.0";
pub const MIN_CLIENT_VERSION: &str = "0.2.0-beta.2";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandshakeRequest {
    pub client_ephemeral_pub: String,
    pub client_nonce: String,
    pub client_version: String,
    pub protocol_version: u32,
    #[serde(default)]
    pub client_type: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandshakeResponse {
    pub session_id: String,
    pub server_ephemeral_pub: String,
    pub server_nonce: String,
    pub server_identity_pub: String,
    pub signature: String,
    pub server_version: String,
    pub protocol_version: u32,
    pub min_client_version: String,
    pub server_locked: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncryptedRpcEnvelope {
    pub session_id: String,
    pub seq: u64,
    pub nonce: String,
    pub ciphertext: String,
}

#[derive(Debug, Clone)]
pub struct SessionKeys {
    pub c2s_rpc: [u8; 32],
    pub s2c_rpc: [u8; 32],
    pub c2s_ws: [u8; 32],
    pub s2c_ws: [u8; 32],
}

pub fn server_identity_fingerprint(pub_key: &[u8; 32]) -> String {
    let digest = Sha256::digest(pub_key);
    let hex: String = digest.iter().map(|b| format!("{b:02x}")).collect();
    format!("SHA256:{hex}")
}

fn handshake_transcript_hash(
    client_eph_pub: &[u8; 32],
    server_eph_pub: &[u8; 32],
    client_nonce: &[u8; 16],
    server_nonce: &[u8; 16],
    server_version: &str,
    protocol_version: u32,
) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(b"qone-hs-v1");
    hasher.update(client_eph_pub);
    hasher.update(server_eph_pub);
    hasher.update(client_nonce);
    hasher.update(server_nonce);
    hasher.update(server_version.as_bytes());
    hasher.update(protocol_version.to_le_bytes());
    hasher.finalize().into()
}

fn derive_session_keys(
    shared_secret: &[u8; 32],
    client_nonce: &[u8; 16],
    server_nonce: &[u8; 16],
) -> Result<SessionKeys, QoneCryptoError> {
    let mut salt = [0u8; 32];
    salt[..16].copy_from_slice(client_nonce);
    salt[16..].copy_from_slice(server_nonce);
    let hk = Hkdf::<Sha256>::new(Some(&salt), shared_secret);
    let mut c2s_rpc = [0u8; 32];
    let mut s2c_rpc = [0u8; 32];
    let mut c2s_ws = [0u8; 32];
    let mut s2c_ws = [0u8; 32];
    hk.expand(b"qone-e2ee-c2s-rpc-v1", &mut c2s_rpc)
        .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;
    hk.expand(b"qone-e2ee-s2c-rpc-v1", &mut s2c_rpc)
        .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;
    hk.expand(b"qone-e2ee-c2s-ws-v1", &mut c2s_ws)
        .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;
    hk.expand(b"qone-e2ee-s2c-ws-v1", &mut s2c_ws)
        .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;
    Ok(SessionKeys {
        c2s_rpc,
        s2c_rpc,
        c2s_ws,
        s2c_ws,
    })
}

fn decode_fixed<const N: usize>(b64: &str) -> Result<[u8; N], QoneCryptoError> {
    let bytes = B64
        .decode(b64)
        .map_err(|_| QoneCryptoError::InvalidFormat)?;
    bytes
        .try_into()
        .map_err(|_| QoneCryptoError::InvalidFormat)
}

pub fn server_complete_handshake(
    req: &HandshakeRequest,
    identity_signing_key: &SigningKey,
    session_id: String,
    server_version: &str,
    server_locked: bool,
) -> Result<(HandshakeResponse, SessionKeys), QoneCryptoError> {
    if req.protocol_version != PROTOCOL_VERSION {
        return Err(QoneCryptoError::CryptoFailure(format!(
            "Unsupported protocol version {} (expected {PROTOCOL_VERSION})",
            req.protocol_version
        )));
    }
    let client_eph_bytes = decode_fixed::<32>(&req.client_ephemeral_pub)?;
    let client_nonce = decode_fixed::<16>(&req.client_nonce)?;

    let server_eph_sk = EphemeralSecret::random_from_rng(rand::thread_rng());
    let server_eph_pk = X25519PublicKey::from(&server_eph_sk);
    let server_eph_bytes = server_eph_pk.to_bytes();

    let mut server_nonce = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut server_nonce);

    let shared = server_eph_sk.diffie_hellman(&X25519PublicKey::from(client_eph_bytes));
    let keys = derive_session_keys(shared.as_bytes(), &client_nonce, &server_nonce)?;

    let transcript = handshake_transcript_hash(
        &client_eph_bytes,
        &server_eph_bytes,
        &client_nonce,
        &server_nonce,
        server_version,
        PROTOCOL_VERSION,
    );
    let sig = identity_signing_key.sign(&transcript);
    let identity_pub = identity_signing_key.verifying_key().to_bytes();

    let resp = HandshakeResponse {
        session_id,
        server_ephemeral_pub: B64.encode(server_eph_bytes),
        server_nonce: B64.encode(server_nonce),
        server_identity_pub: B64.encode(identity_pub),
        signature: B64.encode(sig.to_bytes()),
        server_version: server_version.to_string(),
        protocol_version: PROTOCOL_VERSION,
        min_client_version: MIN_CLIENT_VERSION.to_string(),
        server_locked,
    };
    Ok((resp, keys))
}

pub fn client_verify_handshake(
    client_eph_sk: EphemeralSecret,
    client_eph_pub: &[u8; 32],
    client_nonce: &[u8; 16],
    resp: &HandshakeResponse,
    expected_fingerprint: Option<&str>,
) -> Result<(SessionKeys, String), QoneCryptoError> {
    if resp.protocol_version != PROTOCOL_VERSION {
        return Err(QoneCryptoError::CryptoFailure(format!(
            "Unsupported server protocol version {}",
            resp.protocol_version
        )));
    }
    let server_eph_bytes = decode_fixed::<32>(&resp.server_ephemeral_pub)?;
    let server_nonce = decode_fixed::<16>(&resp.server_nonce)?;
    let server_id_bytes = decode_fixed::<32>(&resp.server_identity_pub)?;
    let sig_bytes = decode_fixed::<64>(&resp.signature)?;

    let fingerprint = server_identity_fingerprint(&server_id_bytes);
    if let Some(expected) = expected_fingerprint {
        if expected != fingerprint {
            return Err(QoneCryptoError::CryptoFailure(format!(
                "Server identity fingerprint mismatch: expected {expected}, got {fingerprint}"
            )));
        }
    }

    let verifying_key = VerifyingKey::from_bytes(&server_id_bytes)
        .map_err(|_| QoneCryptoError::InvalidFormat)?;
    let sig = Signature::from_bytes(&sig_bytes);
    let transcript = handshake_transcript_hash(
        client_eph_pub,
        &server_eph_bytes,
        client_nonce,
        &server_nonce,
        &resp.server_version,
        resp.protocol_version,
    );
    verifying_key
        .verify(&transcript, &sig)
        .map_err(|_| QoneCryptoError::WrongPassword)?;

    let shared = client_eph_sk.diffie_hellman(&X25519PublicKey::from(server_eph_bytes));
    let keys = derive_session_keys(shared.as_bytes(), client_nonce, &server_nonce)?;
    Ok((keys, fingerprint))
}

fn rpc_aad(session_id: &str, seq: u64) -> Vec<u8> {
    let mut aad = Vec::with_capacity(session_id.len() + 8);
    aad.extend_from_slice(session_id.as_bytes());
    aad.extend_from_slice(&seq.to_le_bytes());
    aad
}

pub fn seal_envelope(
    key: &[u8; 32],
    session_id: &str,
    seq: u64,
    plaintext: &[u8],
) -> Result<EncryptedRpcEnvelope, QoneCryptoError> {
    let mut nonce = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce);
    let cipher = ChaCha20Poly1305::new(key.into());
    let aad = rpc_aad(session_id, seq);
    let ct = cipher
        .encrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: plaintext,
                aad: &aad,
            },
        )
        .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;
    Ok(EncryptedRpcEnvelope {
        session_id: session_id.to_string(),
        seq,
        nonce: B64.encode(nonce),
        ciphertext: B64.encode(ct),
    })
}

pub fn open_envelope(
    key: &[u8; 32],
    session_id: &str,
    expected_min_seq: u64,
    env: &EncryptedRpcEnvelope,
) -> Result<Vec<u8>, QoneCryptoError> {
    if env.session_id != session_id {
        return Err(QoneCryptoError::InvalidFormat);
    }
    if env.seq < expected_min_seq {
        return Err(QoneCryptoError::CryptoFailure(
            "Replayed or out-of-order RPC sequence number".to_string(),
        ));
    }
    let nonce = decode_fixed::<12>(&env.nonce)?;
    let ct = B64
        .decode(&env.ciphertext)
        .map_err(|_| QoneCryptoError::InvalidFormat)?;
    let cipher = ChaCha20Poly1305::new(key.into());
    let aad = rpc_aad(session_id, env.seq);
    cipher
        .decrypt(Nonce::from_slice(&nonce), Payload { msg: &ct, aad: &aad })
        .map_err(|_| QoneCryptoError::WrongPassword)
}

pub fn seal_ws_frame(
    key: &[u8; 32],
    seq: u64,
    plaintext: &[u8],
) -> Result<Vec<u8>, QoneCryptoError> {
    let mut nonce = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut nonce);
    let cipher = ChaCha20Poly1305::new(key.into());
    let aad = seq.to_le_bytes();
    let ct = cipher
        .encrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: plaintext,
                aad: &aad,
            },
        )
        .map_err(|e| QoneCryptoError::CryptoFailure(e.to_string()))?;
    let mut frame = Vec::with_capacity(20 + ct.len());
    frame.extend_from_slice(&seq.to_le_bytes());
    frame.extend_from_slice(&nonce);
    frame.extend_from_slice(&ct);
    Ok(frame)
}

pub fn open_ws_frame(
    key: &[u8; 32],
    expected_min_seq: u64,
    frame: &[u8],
) -> Result<(u64, Vec<u8>), QoneCryptoError> {
    if frame.len() < 20 + 16 {
        return Err(QoneCryptoError::InvalidFormat);
    }
    let seq = u64::from_le_bytes(frame[0..8].try_into().unwrap());
    if seq < expected_min_seq {
        return Err(QoneCryptoError::CryptoFailure(
            "Replayed or out-of-order WebSocket sequence number".to_string(),
        ));
    }
    let nonce = &frame[8..20];
    let ct = &frame[20..];
    let cipher = ChaCha20Poly1305::new(key.into());
    let aad = seq.to_le_bytes();
    let plain = cipher
        .decrypt(Nonce::from_slice(nonce), Payload { msg: ct, aad: &aad })
        .map_err(|_| QoneCryptoError::WrongPassword)?;
    Ok((seq, plain))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn e2ee_handshake_rpc_envelope_and_replay_protection() {
        let server_sk = SigningKey::generate(&mut rand::thread_rng());
        let client_sk = EphemeralSecret::random_from_rng(rand::thread_rng());
        let client_pub = X25519PublicKey::from(&client_sk).to_bytes();
        let client_nonce = [7u8; 16];

        let req = HandshakeRequest {
            client_ephemeral_pub: B64.encode(client_pub),
            client_nonce: B64.encode(client_nonce),
            client_version: "0.2.0-beta.2".to_string(),
            protocol_version: PROTOCOL_VERSION,
            client_type: None,
        };
        let (resp, server_keys) =
            server_complete_handshake(&req, &server_sk, "sess-1".to_string(), "0.3.0", false)
                .unwrap();

        let expected_fp = server_identity_fingerprint(&server_sk.verifying_key().to_bytes());
        let (client_keys, fp) =
            client_verify_handshake(client_sk, &client_pub, &client_nonce, &resp, Some(&expected_fp))
                .unwrap();
        assert_eq!(fp, expected_fp);
        assert_eq!(client_keys.c2s_rpc, server_keys.c2s_rpc);
        assert_eq!(client_keys.s2c_ws, server_keys.s2c_ws);

        let env = seal_envelope(&client_keys.c2s_rpc, "sess-1", 1, b"hello-rpc").unwrap();
        let plain = open_envelope(&server_keys.c2s_rpc, "sess-1", 1, &env).unwrap();
        assert_eq!(plain, b"hello-rpc");

        // Replay seq 1 when min_seq is 2 must fail
        assert!(open_envelope(&server_keys.c2s_rpc, "sess-1", 2, &env).is_err());

        // WS frame round-trip + replay rejection
        let ws_frame = seal_ws_frame(&server_keys.s2c_ws, 1, b"unit-updated").unwrap();
        let (ws_seq, ws_plain) = open_ws_frame(&client_keys.s2c_ws, 1, &ws_frame).unwrap();
        assert_eq!(ws_seq, 1);
        assert_eq!(ws_plain, b"unit-updated");
        assert!(open_ws_frame(&client_keys.s2c_ws, 2, &ws_frame).is_err());
    }
}
