import { describe, expect, it } from "vitest";
import { ed25519, x25519 } from "@noble/curves/ed25519";
import {
  deriveSessionKeys,
  handshakeTranscriptHash,
  openEnvelope,
  PROTOCOL_VERSION,
  randomBytes,
  sealEnvelope,
  serverIdentityFingerprint,
  toBase64,
  verifyHandshake,
} from "../e2eeClient";

describe("e2eeClient", () => {
  it("completes X25519 + Ed25519 handshake, derives keys, and seals/opens RPC envelopes", () => {
    const serverIdSk = ed25519.utils.randomPrivateKey();
    const serverIdPub = ed25519.getPublicKey(serverIdSk);
    const expectedFp = serverIdentityFingerprint(serverIdPub);
    expect(expectedFp.startsWith("SHA256:")).toBe(true);
    expect(expectedFp.length).toBe(7 + 64);

    const clientEphSk = x25519.utils.randomPrivateKey();
    const clientEphPub = x25519.getPublicKey(clientEphSk);
    const clientNonce = randomBytes(16);

    const serverEphSk = x25519.utils.randomPrivateKey();
    const serverEphPub = x25519.getPublicKey(serverEphSk);
    const serverNonce = randomBytes(16);

    const transcript = handshakeTranscriptHash(
      clientEphPub,
      serverEphPub,
      clientNonce,
      serverNonce,
      "0.1.0",
      PROTOCOL_VERSION,
    );
    const signature = ed25519.sign(transcript, serverIdSk);

    const { keys, fingerprint } = verifyHandshake(
      clientEphSk,
      clientEphPub,
      clientNonce,
      {
        sessionId: "sess-1",
        serverEphemeralPub: toBase64(serverEphPub),
        serverNonce: toBase64(serverNonce),
        serverIdentityPub: toBase64(serverIdPub),
        signature: toBase64(signature),
        serverVersion: "0.1.0",
        protocolVersion: PROTOCOL_VERSION,
        minClientVersion: "0.2.0-beta.2",
        serverLocked: false,
      },
      expectedFp,
    );
    expect(fingerprint).toBe(expectedFp);

    const serverKeys = deriveSessionKeys(
      x25519.getSharedSecret(serverEphSk, clientEphPub),
      clientNonce,
      serverNonce,
    );
    expect(keys.c2sRpc).toEqual(serverKeys.c2sRpc);
    expect(keys.s2cRpc).toEqual(serverKeys.s2cRpc);

    const payload = new TextEncoder().encode(JSON.stringify({ method: "server.info" }));
    const env = sealEnvelope(keys.c2sRpc, "sess-1", 1, payload);
    const opened = openEnvelope(serverKeys.c2sRpc, "sess-1", 1, env);
    expect(new TextDecoder().decode(opened)).toBe(JSON.stringify({ method: "server.info" }));

    // Replay protection
    expect(() => openEnvelope(serverKeys.c2sRpc, "sess-1", 2, env)).toThrow(/Replayed/);

    // Tampered sequence / AAD rejection
    expect(() =>
      openEnvelope(serverKeys.c2sRpc, "sess-1", 1, { ...env, seq: 2 }),
    ).toThrow();
  });

  it("rejects mismatched server identity fingerprint", () => {
    const serverIdSk = ed25519.utils.randomPrivateKey();
    const serverIdPub = ed25519.getPublicKey(serverIdSk);
    const clientEphSk = x25519.utils.randomPrivateKey();
    const clientEphPub = x25519.getPublicKey(clientEphSk);
    const clientNonce = randomBytes(16);
    const serverEphSk = x25519.utils.randomPrivateKey();
    const serverEphPub = x25519.getPublicKey(serverEphSk);
    const serverNonce = randomBytes(16);
    const transcript = handshakeTranscriptHash(
      clientEphPub,
      serverEphPub,
      clientNonce,
      serverNonce,
      "0.1.0",
      PROTOCOL_VERSION,
    );
    const signature = ed25519.sign(transcript, serverIdSk);

    expect(() =>
      verifyHandshake(
        clientEphSk,
        clientEphPub,
        clientNonce,
        {
          sessionId: "sess-1",
          serverEphemeralPub: toBase64(serverEphPub),
          serverNonce: toBase64(serverNonce),
          serverIdentityPub: toBase64(serverIdPub),
          signature: toBase64(signature),
          serverVersion: "0.1.0",
          protocolVersion: PROTOCOL_VERSION,
          minClientVersion: "0.2.0-beta.2",
          serverLocked: false,
        },
        "SHA256:0000",
      ),
    ).toThrow(/fingerprint mismatch/);
  });
});
