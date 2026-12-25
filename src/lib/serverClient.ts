import { chacha20poly1305 } from "@noble/ciphers/chacha.js";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { parseVersionString } from "./releaseVersion";

export const PROTOCOL_VERSION = 1;
export const CLIENT_VERSION = "0.2.0-beta.2";
export const REQUIRED_SERVER_VERSION = "0.3.0";

export function isServerVersionSupported(
  serverVersion: string,
  requiredVersion: string = REQUIRED_SERVER_VERSION,
): boolean {
  const parsedServer = parseVersionString(serverVersion);
  const parsedRequired = parseVersionString(requiredVersion);
  if (!parsedServer || !parsedRequired) return false;
  return (
    parsedServer.major === parsedRequired.major &&
    parsedServer.minor === parsedRequired.minor
  );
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

export type WsServerEvent =
  | {
      type: "unitUpdated";
      project_id: string;
      unit_key: string;
      new_version: number;
      unit_data: unknown;
      actor: string;
    }
  | {
      type: "presence";
      project_id: string;
      user_id: string;
      username: string;
      active_unit_key: string | null;
    }
  | {
      type: "aclUpdated";
      project_id: string;
      resource_kind: string;
      resource_id: string;
    }
  | {
      type: "projectMetaUpdated";
      project_id: string;
    };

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

export class ServerFingerprintMismatchError extends Error {
  readonly expectedFingerprint: string;
  readonly actualFingerprint: string;

  constructor(expectedFingerprint: string, actualFingerprint: string) {
    super(
      `Server identity fingerprint mismatch: expected ${expectedFingerprint}, got ${actualFingerprint}`,
    );
    this.name = "ServerFingerprintMismatchError";
    this.expectedFingerprint = expectedFingerprint;
    this.actualFingerprint = actualFingerprint;
  }
}

export function verifyHandshake(
  clientEphSk: Uint8Array,
  clientEphPub: Uint8Array,
  clientNonce: Uint8Array,
  resp: HandshakeResponse,
  expectedFingerprint?: string | null,
): { keys: SessionKeys; fingerprint: string } {
  if (resp.protocolVersion !== PROTOCOL_VERSION) {
    throw new Error(`Protocol version mismatch: ${resp.protocolVersion}`);
  }
  if (!isServerVersionSupported(resp.serverVersion, REQUIRED_SERVER_VERSION)) {
    const parsedRequired = parseVersionString(REQUIRED_SERVER_VERSION);
    const requiredLine = parsedRequired
      ? `${parsedRequired.major}.${parsedRequired.minor}.x`
      : REQUIRED_SERVER_VERSION;
    throw new Error(
      `Server version v${resp.serverVersion} is incompatible. Q-One Desktop requires Q-One Server v${requiredLine} (exact major.minor match).`,
    );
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
    throw new ServerFingerprintMismatchError(expectedFingerprint, fingerprint);
  }

  const transcript = handshakeTranscriptHash(
    clientEphPub,
    serverEphPub,
    clientNonce,
    serverNonce,
    resp.serverVersion,
    resp.protocolVersion,
  );
  if (!ed25519.verify(sigBytes, transcript, serverIdPub)) {
    throw new Error("Server handshake signature verification failed.");
  }

  const shared = x25519.getSharedSecret(clientEphSk, serverEphPub);
  return {
    keys: deriveSessionKeys(shared, clientNonce, serverNonce),
    fingerprint,
  };
}

export function sealEnvelope(
  key: Uint8Array,
  sessionId: string,
  seq: number,
  plaintext: Uint8Array,
): EncryptedRpcEnvelope {
  const nonce = randomBytes(12);
  const aad = concatBytes(textEncoder.encode(sessionId), u64Le(seq));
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
  const aad = concatBytes(textEncoder.encode(sessionId), u64Le(env.seq));
  return chacha20poly1305(key, nonce, aad).decrypt(ct);
}

export function sealWsFrame(key: Uint8Array, seq: number, plaintext: Uint8Array): Uint8Array {
  const nonce = randomBytes(12);
  const seqBytes = u64Le(seq);
  const ct = chacha20poly1305(key, nonce, seqBytes).encrypt(plaintext);
  return concatBytes(seqBytes, nonce, ct);
}

export function openWsFrame(
  key: Uint8Array,
  expectedMinSeq: number,
  frame: Uint8Array,
): { seq: number; plaintext: Uint8Array } {
  if (frame.length < 36) {
    throw new Error("Invalid WebSocket frame length.");
  }
  const seq = Number(new DataView(frame.buffer, frame.byteOffset, 8).getBigUint64(0, true));
  if (seq < expectedMinSeq) {
    throw new Error("Replayed or out-of-order WebSocket sequence number.");
  }
  const seqBytes = frame.subarray(0, 8);
  const nonce = frame.subarray(8, 20);
  const ct = frame.subarray(20);
  const plaintext = chacha20poly1305(key, nonce, seqBytes).decrypt(ct);
  return { seq, plaintext };
}

export class QOneServerClient {
  public readonly baseUrl: string;
  private expectedFingerprint: string | null;
  private sessionId = "";
  private keys: SessionKeys | null = null;
  private c2sSeq = 1;
  private minS2cSeq = 1;
  private connectPromise: Promise<HandshakeResponse> | null = null;
  private rpcQueue: Promise<unknown> = Promise.resolve();
  private ws: WebSocket | null = null;
  private wsC2sSeq = 1;
  private wsMinS2cSeq = 1;
  public fingerprint = "";
  public serverLocked = false;
  public authToken: string | null = null;

  constructor(baseUrl: string, expectedFingerprint?: string | null) {
    this.baseUrl = baseUrl.trim().replace(/\/$/, "");
    this.expectedFingerprint = expectedFingerprint ?? null;
  }

  async ensureConnected(overrideExpectedFingerprint?: string | null): Promise<void> {
    if (overrideExpectedFingerprint !== undefined) {
      this.expectedFingerprint = overrideExpectedFingerprint;
    }
    if (this.keys && this.sessionId) return;
    await this.connect(overrideExpectedFingerprint);
  }

  async connect(overrideExpectedFingerprint?: string | null): Promise<HandshakeResponse> {
    if (overrideExpectedFingerprint !== undefined) {
      this.expectedFingerprint = overrideExpectedFingerprint;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }
    this.connectPromise = (async () => {
      const clientEphSk = x25519.utils.randomSecretKey();
      const clientEphPub = x25519.getPublicKey(clientEphSk);
      const clientNonce = randomBytes(16);

      const res = await fetch(`${this.baseUrl}/api/v1/handshake`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          clientEphemeralPub: toBase64(clientEphPub),
          clientNonce: toBase64(clientNonce),
          clientVersion: CLIENT_VERSION,
          protocolVersion: PROTOCOL_VERSION,
          clientType: "desktop",
        }),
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
        this.expectedFingerprint,
      );
      this.sessionId = hs.sessionId;
      this.keys = keys;
      this.c2sSeq = 1;
      this.minS2cSeq = 1;
      this.fingerprint = fingerprint;
      this.expectedFingerprint = fingerprint;
      this.serverLocked = hs.serverLocked;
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
      this.keys = null;
      this.sessionId = "";
      await this.connect();
      return this.callSerialized<T>(method, params, false);
    }
    if (!res.ok) {
      throw new Error(`RPC transport error (${res.status}): ${await res.text()}`);
    }
    const respEnv = (await res.json()) as EncryptedRpcEnvelope;
    const plain = openEnvelope(keys.s2cRpc, this.sessionId, this.minS2cSeq, respEnv);
    this.minS2cSeq = respEnv.seq + 1;
    return JSON.parse(textDecoder.decode(plain)) as RpcResponse<T>;
  }

  connectWs(
    projectId: string,
    onEvent: (ev: WsServerEvent) => void,
    onClose?: () => void,
  ): void {
    this.disconnectWs();
    if (!this.keys || !this.sessionId || !this.authToken) return;

    const wsBase = this.baseUrl.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
    const ws = new WebSocket(`${wsBase}/api/v1/ws?sessionId=${encodeURIComponent(this.sessionId)}`);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    this.wsC2sSeq = 1;
    this.wsMinS2cSeq = 1;

    const sendEvent = (ev: Record<string, unknown>) => {
      if (!this.keys || ws.readyState !== WebSocket.OPEN) return;
      const seq = this.wsC2sSeq;
      this.wsC2sSeq += 1;
      const frame = sealWsFrame(this.keys.c2sWs, seq, textEncoder.encode(JSON.stringify(ev)));
      ws.send(frame);
    };

    ws.onopen = () => {
      if (!this.authToken) return;
      sendEvent({ type: "authenticate", token: this.authToken });
      sendEvent({ type: "subscribeProject", project_id: projectId });
    };

    ws.onmessage = (msg) => {
      if (!this.keys || !(msg.data instanceof ArrayBuffer)) return;
      try {
        const { seq, plaintext } = openWsFrame(
          this.keys.s2cWs,
          this.wsMinS2cSeq,
          new Uint8Array(msg.data),
        );
        this.wsMinS2cSeq = seq + 1;
        const parsed = JSON.parse(textDecoder.decode(plaintext)) as WsServerEvent;
        onEvent(parsed);
      } catch {
        // Ignore malformed or out-of-order WS frames
      }
    };

    ws.onclose = () => {
      if (this.ws === ws) {
        this.ws = null;
      }
      onClose?.();
    };
  }

  sendPresence(projectId: string, activeUnitKey: string | null): void {
    if (!this.keys || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const seq = this.wsC2sSeq;
    this.wsC2sSeq += 1;
    const frame = sealWsFrame(
      this.keys.c2sWs,
      seq,
      textEncoder.encode(
        JSON.stringify({
          type: "presenceUpdate",
          project_id: projectId,
          active_unit_key: activeUnitKey,
        }),
      ),
    );
    this.ws.send(frame);
  }

  disconnectWs(): void {
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
