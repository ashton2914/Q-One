import { chacha20poly1305 } from "@noble/ciphers/chacha";
import { ed25519, x25519 } from "@noble/curves/ed25519";
import { hkdf } from "@noble/hashes/hkdf";
import { sha256 } from "@noble/hashes/sha2";

export const PROTOCOL_VERSION = 1;
export const CLIENT_VERSION = "0.2.0-beta.2";

export interface HandshakeRequest {
  clientEphemeralPub: string;
  clientNonce: string;
  clientVersion: string;
  protocolVersion: number;
  clientType?: string;
}

export interface HandshakeResponse {
  sessionId: string;
  serverEphemeralPub: string;
  serverNonce: string;
  serverIdentityPub: string;
  signature: string;
  serverVersion: string;
  protocolVersion: number;
  minClientVersion: string;
  serverLocked: boolean;
}

export interface EncryptedRpcEnvelope {
  sessionId: string;
  seq: number;
  nonce: string;
  ciphertext: string;
}

export interface SessionKeys {
  c2sRpc: Uint8Array;
  s2cRpc: Uint8Array;
  c2sWs: Uint8Array;
  s2cWs: Uint8Array;
}

export interface RpcResponse<T = unknown> {
  status: number;
  result?: T;
  error?: string;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function fromBase64(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

function u32Le(val: number): Uint8Array {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, val, true);
  return buf;
}

function u64Le(val: number): Uint8Array {
  const buf = new Uint8Array(8);
  new DataView(buf.buffer).setBigUint64(0, BigInt(val), true);
  return buf;
}

export function randomBytes(len: number): Uint8Array {
  const out = new Uint8Array(len);
  crypto.getRandomValues(out);
  return out;
}

export function serverIdentityFingerprint(pubKey: Uint8Array): string {
  const digest = sha256(pubKey);
  const hex = Array.from(digest)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return `SHA256:${hex}`;
}

export function handshakeTranscriptHash(
  clientEphPub: Uint8Array,
  serverEphPub: Uint8Array,
  clientNonce: Uint8Array,
  serverNonce: Uint8Array,
  serverVersion: string,
  protocolVersion: number,
): Uint8Array {
  return sha256(
    concatBytes(
      textEncoder.encode("qone-hs-v1"),
      clientEphPub,
      serverEphPub,
      clientNonce,
      serverNonce,
      textEncoder.encode(serverVersion),
      u32Le(protocolVersion),
    ),
  );
}

export function deriveSessionKeys(
  sharedSecret: Uint8Array,
  clientNonce: Uint8Array,
  serverNonce: Uint8Array,
): SessionKeys {
  const salt = concatBytes(clientNonce, serverNonce);
  return {
    c2sRpc: hkdf(sha256, sharedSecret, salt, textEncoder.encode("qone-e2ee-c2s-rpc-v1"), 32),
    s2cRpc: hkdf(sha256, sharedSecret, salt, textEncoder.encode("qone-e2ee-s2c-rpc-v1"), 32),
    c2sWs: hkdf(sha256, sharedSecret, salt, textEncoder.encode("qone-e2ee-c2s-ws-v1"), 32),
    s2cWs: hkdf(sha256, sharedSecret, salt, textEncoder.encode("qone-e2ee-s2c-ws-v1"), 32),
  };
}

export function verifyHandshake(
  clientEphSk: Uint8Array,
  clientEphPub: Uint8Array,
  clientNonce: Uint8Array,
  resp: HandshakeResponse,
  expectedFingerprint?: string,
): { keys: SessionKeys; fingerprint: string } {
  if (resp.protocolVersion !== PROTOCOL_VERSION) {
    throw new Error(`Protocol version mismatch: ${resp.protocolVersion}`);
  }
  const serverEphPub = fromBase64(resp.serverEphemeralPub);
  const serverNonce = fromBase64(resp.serverNonce);
  const serverIdPub = fromBase64(resp.serverIdentityPub);
  const sigBytes = fromBase64(resp.signature);

  if (
    serverEphPub.length !== 32 ||
    serverNonce.length !== 16 ||
    serverIdPub.length !== 32 ||
    sigBytes.length !== 64
  ) {
    throw new Error("Invalid handshake key or signature length.");
  }

  const fingerprint = serverIdentityFingerprint(serverIdPub);
  if (expectedFingerprint && fingerprint !== expectedFingerprint) {
    throw new Error(`Server identity fingerprint mismatch: expected ${expectedFingerprint}, got ${fingerprint}`);
  }

  const transcript = handshakeTranscriptHash(
    clientEphPub,
    serverEphPub,
    clientNonce,
    serverNonce,
    resp.serverVersion,
    resp.protocolVersion,
  );
  const valid = ed25519.verify(sigBytes, transcript, serverIdPub);
  if (!valid) {
    throw new Error("Server handshake signature verification failed.");
  }

  const shared = x25519.getSharedSecret(clientEphSk, serverEphPub);
  const keys = deriveSessionKeys(shared, clientNonce, serverNonce);
  return { keys, fingerprint };
}

export function rpcAad(sessionId: string, seq: number): Uint8Array {
  return concatBytes(textEncoder.encode(sessionId), u64Le(seq));
}

export function sealEnvelope(
  key: Uint8Array,
  sessionId: string,
  seq: number,
  plaintext: Uint8Array,
): EncryptedRpcEnvelope {
  const nonce = randomBytes(12);
  const aad = rpcAad(sessionId, seq);
  const ct = chacha20poly1305(key, nonce, aad).encrypt(plaintext);
  return {
    sessionId,
    seq,
    nonce: toBase64(nonce),
    ciphertext: toBase64(ct),
  };
}

export function openEnvelope(
  key: Uint8Array,
  sessionId: string,
  expectedMinSeq: number,
  env: EncryptedRpcEnvelope,
): Uint8Array {
  if (env.sessionId !== sessionId) {
    throw new Error("Session ID mismatch in RPC envelope.");
  }
  if (env.seq < expectedMinSeq) {
    throw new Error("Replayed or out-of-order RPC sequence number.");
  }
  const nonce = fromBase64(env.nonce);
  const ct = fromBase64(env.ciphertext);
  const aad = rpcAad(sessionId, env.seq);
  return chacha20poly1305(key, nonce, aad).decrypt(ct);
}

export class E2eeRpcClient {
  private baseUrl: string;
  private storageKey?: string;
  private sessionId = "";
  private keys: SessionKeys | null = null;
  private c2sSeq = 1;
  private minS2cSeq = 1;
  private connectPromise: Promise<HandshakeResponse> | null = null;
  private rpcQueue: Promise<unknown> = Promise.resolve();
  public fingerprint = "";
  public serverLocked = false;
  public authToken: string | null = null;

  constructor(baseUrl = "", storageKey?: string) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.storageKey = storageKey;
  }

  private persistSession() {
    if (!this.storageKey || typeof sessionStorage === "undefined" || !this.keys || !this.sessionId) {
      return;
    }
    try {
      sessionStorage.setItem(
        this.storageKey,
        JSON.stringify({
          sessionId: this.sessionId,
          fingerprint: this.fingerprint,
          c2sSeq: this.c2sSeq,
          minS2cSeq: this.minS2cSeq,
          keys: {
            c2sRpc: toBase64(this.keys.c2sRpc),
            s2cRpc: toBase64(this.keys.s2cRpc),
            c2sWs: toBase64(this.keys.c2sWs),
            s2cWs: toBase64(this.keys.s2cWs),
          },
        }),
      );
    } catch {
      // ignore storage quota errors
    }
  }

  private restoreSession(): boolean {
    if (!this.storageKey || typeof sessionStorage === "undefined") return false;
    const raw = sessionStorage.getItem(this.storageKey);
    if (!raw) return false;
    try {
      const parsed = JSON.parse(raw) as {
        sessionId?: string;
        fingerprint?: string;
        c2sSeq?: number;
        minS2cSeq?: number;
        keys?: { c2sRpc?: string; s2cRpc?: string; c2sWs?: string; s2cWs?: string };
      };
      if (
        !parsed.sessionId ||
        typeof parsed.c2sSeq !== "number" ||
        typeof parsed.minS2cSeq !== "number" ||
        !parsed.keys?.c2sRpc ||
        !parsed.keys?.s2cRpc ||
        !parsed.keys?.c2sWs ||
        !parsed.keys?.s2cWs
      ) {
        return false;
      }
      this.sessionId = parsed.sessionId;
      this.fingerprint = parsed.fingerprint ?? "";
      this.c2sSeq = parsed.c2sSeq;
      this.minS2cSeq = parsed.minS2cSeq;
      this.keys = {
        c2sRpc: fromBase64(parsed.keys.c2sRpc),
        s2cRpc: fromBase64(parsed.keys.s2cRpc),
        c2sWs: fromBase64(parsed.keys.c2sWs),
        s2cWs: fromBase64(parsed.keys.s2cWs),
      };
      return true;
    } catch {
      this.clearSession();
      return false;
    }
  }

  clearSession() {
    this.sessionId = "";
    this.keys = null;
    this.c2sSeq = 1;
    this.minS2cSeq = 1;
    if (this.storageKey && typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem(this.storageKey);
    }
  }

  async ensureConnected(): Promise<void> {
    if (this.keys && this.sessionId) return;
    if (this.restoreSession()) return;
    await this.connect();
  }

  async connect(expectedFingerprint?: string): Promise<HandshakeResponse> {
    if (this.connectPromise) {
      return this.connectPromise;
    }
    this.connectPromise = (async () => {
      const clientEphSk = x25519.utils.randomPrivateKey();
      const clientEphPub = x25519.getPublicKey(clientEphSk);
      const clientNonce = randomBytes(16);

      const req: HandshakeRequest = {
        clientEphemeralPub: toBase64(clientEphPub),
        clientNonce: toBase64(clientNonce),
        clientVersion: CLIENT_VERSION,
        protocolVersion: PROTOCOL_VERSION,
        clientType: "webui",
      };

      const res = await fetch(`${this.baseUrl}/api/v1/handshake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(req),
      });
      if (!res.ok) {
        throw new Error(`Handshake failed (${res.status}): ${await res.text()}`);
      }
      const hs = (await res.json()) as HandshakeResponse;
      const { keys, fingerprint } = verifyHandshake(
        clientEphSk,
        clientEphPub,
        clientNonce,
        hs,
        expectedFingerprint,
      );
      this.sessionId = hs.sessionId;
      this.keys = keys;
      this.c2sSeq = 1;
      this.minS2cSeq = 1;
      this.fingerprint = fingerprint;
      this.serverLocked = hs.serverLocked;
      this.persistSession();
      return hs;
    })();
    try {
      return await this.connectPromise;
    } finally {
      this.connectPromise = null;
    }
  }

  call<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    allowReconnect = true,
  ): Promise<RpcResponse<T>> {
    const task = this.rpcQueue.then(() => this.callSerialized<T>(method, params, allowReconnect));
    this.rpcQueue = task.catch(() => undefined);
    return task;
  }

  private async callSerialized<T = unknown>(
    method: string,
    params: Record<string, unknown> = {},
    allowReconnect = true,
  ): Promise<RpcResponse<T>> {
    await this.ensureConnected();
    const keys = this.keys!;
    const seq = this.c2sSeq;
    this.c2sSeq += 1;
    this.persistSession();

    const inner = {
      method,
      authToken: this.authToken,
      params,
    };
    const env = sealEnvelope(
      keys.c2sRpc,
      this.sessionId,
      seq,
      textEncoder.encode(JSON.stringify(inner)),
    );

    const res = await fetch(`${this.baseUrl}/api/v1/rpc`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(env),
    });
    if (res.status === 401 && allowReconnect) {
      this.clearSession();
      await this.connect();
      return this.callSerialized<T>(method, params, false);
    }
    if (!res.ok) {
      throw new Error(`RPC transport error (${res.status}): ${await res.text()}`);
    }

    const respEnv = (await res.json()) as EncryptedRpcEnvelope;
    const plain = openEnvelope(keys.s2cRpc, this.sessionId, this.minS2cSeq, respEnv);
    this.minS2cSeq = respEnv.seq + 1;
    this.persistSession();
    return JSON.parse(textDecoder.decode(plain)) as RpcResponse<T>;
  }
}
