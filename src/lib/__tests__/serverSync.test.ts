import { describe, expect, it } from "vitest";
import { ed25519, x25519 } from "@noble/curves/ed25519.js";
import {
  deriveSessionKeys,
  handshakeTranscriptHash,
  isServerVersionSupported,
  openEnvelope,
  openWsFrame,
  PROTOCOL_VERSION,
  randomBytes,
  sealEnvelope,
  sealWsFrame,
  serverIdentityFingerprint,
  toBase64,
  verifyHandshake,
} from "../serverClient";
import {
  applyRemoteUnitUpdate,
  assembleProjectFromUnits,
  classifyRemoteUnitEvent,
  diffDeletedUnits,
  diffDirtyUnits,
  extractUnitsFromProject,
} from "../serverSync";
import type { ProjectData } from "../../types/project";

describe("serverClient & serverSync", () => {
  it("completes E2EE handshake, RPC envelope, and binary WS frame round-trip", () => {
    const serverIdSk = ed25519.utils.randomSecretKey();
    const serverIdPub = ed25519.getPublicKey(serverIdSk);
    const expectedFp = serverIdentityFingerprint(serverIdPub);

    const clientEphSk = x25519.utils.randomSecretKey();
    const clientEphPub = x25519.getPublicKey(clientEphSk);
    const clientNonce = randomBytes(16);

    const serverEphSk = x25519.utils.randomSecretKey();
    const serverEphPub = x25519.getPublicKey(serverEphSk);
    const serverNonce = randomBytes(16);

    const transcript = handshakeTranscriptHash(
      clientEphPub,
      serverEphPub,
      clientNonce,
      serverNonce,
      "1.3.0",
      PROTOCOL_VERSION,
    );
    const signature = ed25519.sign(transcript, serverIdSk);

    const { keys, fingerprint } = verifyHandshake(
      clientEphSk,
      clientEphPub,
      clientNonce,
      {
        sessionId: "s-1",
        serverEphemeralPub: toBase64(serverEphPub),
        serverNonce: toBase64(serverNonce),
        serverIdentityPub: toBase64(serverIdPub),
        signature: toBase64(signature),
        serverVersion: "1.3.0",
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

    const env = sealEnvelope(keys.c2sRpc, "s-1", 1, new TextEncoder().encode('{"ok":true}'));
    expect(new TextDecoder().decode(openEnvelope(serverKeys.c2sRpc, "s-1", 1, env))).toBe(
      '{"ok":true}',
    );
    expect(() => openEnvelope(serverKeys.c2sRpc, "s-1", 2, env)).toThrow(/Replayed/);

    const wsFrame = sealWsFrame(keys.c2sWs, 1, new TextEncoder().encode('{"type":"authenticate"}'));
    const openedWs = openWsFrame(serverKeys.c2sWs, 1, wsFrame);
    expect(openedWs.seq).toBe(1);
    expect(new TextDecoder().decode(openedWs.plaintext)).toBe('{"type":"authenticate"}');
    expect(() => openWsFrame(serverKeys.c2sWs, 2, wsFrame)).toThrow(/Replayed/);
  });

  it("extracts, diffs, assembles, and applies remote unit updates", () => {
    const project: ProjectData = {
      schemaVersion: 4,
      projectId: "p-1",
      name: "Demo",
      createdAt: "2026-12-14T00:00:00Z",
      updatedAt: "2026-12-14T00:00:00Z",
      parts: [
        {
          id: "part-1",
          partNumber: "P-1",
          name: "Bracket",
          notes: "",
          parentId: null,
          drawingIds: ["drw-1"],
        },
      ],
      drawings: [
        {
          id: "drw-1",
          version: "A",
          filename: "d1.pdf",
          archivePath: "drawings/drw-1.pdf",
          pageCount: 1,
          annotsets: [
            {
              id: "ann-1",
              name: "Base",
              createdAt: "2026-12-14T00:00:00Z",
              locked: false,
              reviewResults: {},
              pageGrids: [],
              discussions: [],
            },
          ],
          latestAnnotsetId: "ann-1",
        },
      ],
      dimensions: [],
      pointGroups: [],
      measurements: [],
      assets: [],
      metrologyDesigns: [],
    };

    const unitsA = extractUnitsFromProject(project);
    expect(Object.keys(unitsA).sort()).toEqual(["annotset:ann-1", "drawing:drw-1", "part_tree"]);
    expect((unitsA["drawing:drw-1"] as { partId?: string }).partId).toBe("part-1");

    const updatedProject: ProjectData = {
      ...project,
      drawings: [
        {
          ...project.drawings[0],
          annotsets: [{ ...(project.drawings[0].annotsets ?? [])[0], name: "Edited" }],
        },
      ],
    };
    const unitsB = extractUnitsFromProject(updatedProject);
    expect(diffDirtyUnits(unitsA, unitsB)).toEqual(["annotset:ann-1"]);

    const { project: assembled, versions } = assembleProjectFromUnits(
      { id: "p-1", name: "Demo", units: [] },
      [
        {
          unitKey: "part_tree",
          version: 1,
          updatedAt: "2026-12-14T00:00:00Z",
          updatedBy: "admin",
          payload: unitsA["part_tree"],
        },
        {
          unitKey: "drawing:drw-1",
          version: 1,
          updatedAt: "2026-12-14T00:00:00Z",
          updatedBy: "admin",
          payload: unitsA["drawing:drw-1"],
        },
        {
          unitKey: "annotset:ann-1",
          version: 1,
          updatedAt: "2026-12-14T00:00:00Z",
          updatedBy: "admin",
          payload: unitsA["annotset:ann-1"],
        },
      ],
    );
    expect(versions["annotset:ann-1"]).toBe(1);
    expect(assembled.drawings[0].annotsets?.[0].name).toBe("Base");
    expect((assembled.drawings[0] as unknown as { partId?: string }).partId).toBeUndefined();

    const remoteApplied = applyRemoteUnitUpdate(assembled, "annotset:ann-1", unitsB["annotset:ann-1"]);
    expect(remoteApplied.drawings[0].annotsets?.[0].name).toBe("Edited");

    const withMeas: ProjectData = {
      ...remoteApplied,
      measurements: [
        {
          id: "m-1",
          partId: "part-1",
          drawingId: "drw-1",
          annotsetId: "ann-1",
          name: "Batch 1",
          type: "cpk",
          createdAt: "2026-12-14T00:00:00Z",
          attributeColumns: [],
          rows: [],
        },
      ],
    };
    const unitsWithMeas = extractUnitsFromProject(withMeas);
    expect(diffDeletedUnits(unitsWithMeas, unitsA)).toEqual(["measurement:m-1"]);
    const afterDelete = applyRemoteUnitUpdate(withMeas, "measurement:m-1", null);
    expect(afterDelete.measurements).toEqual([]);
  });

  it("enforces major.minor equality (1.3.x) during handshake while allowing patch differences", () => {
    expect(isServerVersionSupported("1.3.0")).toBe(true);
    expect(isServerVersionSupported("1.3.1")).toBe(true);
    expect(isServerVersionSupported("1.3.9")).toBe(true);
    expect(isServerVersionSupported("1.3.2-beta.1")).toBe(true);
    expect(isServerVersionSupported("0.1.0")).toBe(false);
    expect(isServerVersionSupported("0.2.0")).toBe(false);
    expect(isServerVersionSupported("0.3.0")).toBe(false);
    expect(isServerVersionSupported("1.0.0")).toBe(false);
    expect(isServerVersionSupported("1.1.0")).toBe(false);
    expect(isServerVersionSupported("1.2.0")).toBe(false);
    expect(isServerVersionSupported("")).toBe(false);

    const serverIdSk = ed25519.utils.randomSecretKey();
    const serverIdPub = ed25519.getPublicKey(serverIdSk);
    const clientEphSk = x25519.utils.randomSecretKey();
    const clientEphPub = x25519.getPublicKey(clientEphSk);
    const clientNonce = randomBytes(16);
    const serverEphSk = x25519.utils.randomSecretKey();
    const serverEphPub = x25519.getPublicKey(serverEphSk);
    const serverNonce = randomBytes(16);

    const okTranscript = handshakeTranscriptHash(
      clientEphPub,
      serverEphPub,
      clientNonce,
      serverNonce,
      "1.3.9",
      PROTOCOL_VERSION,
    );
    const okSig = ed25519.sign(okTranscript, serverIdSk);
    expect(() =>
      verifyHandshake(clientEphSk, clientEphPub, clientNonce, {
        sessionId: "s-1.3.9",
        serverEphemeralPub: toBase64(serverEphPub),
        serverNonce: toBase64(serverNonce),
        serverIdentityPub: toBase64(serverIdPub),
        signature: toBase64(okSig),
        serverVersion: "1.3.9",
        protocolVersion: PROTOCOL_VERSION,
        minClientVersion: "0.2.0-beta.2",
        serverLocked: false,
      }),
    ).not.toThrow();

    for (const badVersion of ["0.1.1", "0.2.0", "1.0.0", "1.1.0", "1.2.0", "1.4.0"]) {
      const transcript = handshakeTranscriptHash(
        clientEphPub,
        serverEphPub,
        clientNonce,
        serverNonce,
        badVersion,
        PROTOCOL_VERSION,
      );
      const signature = ed25519.sign(transcript, serverIdSk);

      expect(() =>
        verifyHandshake(clientEphSk, clientEphPub, clientNonce, {
          sessionId: `s-${badVersion}`,
          serverEphemeralPub: toBase64(serverEphPub),
          serverNonce: toBase64(serverNonce),
          serverIdentityPub: toBase64(serverIdPub),
          signature: toBase64(signature),
          serverVersion: badVersion,
          protocolVersion: PROTOCOL_VERSION,
          minClientVersion: "0.2.0-beta.2",
          serverLocked: false,
        }),
      ).toThrow(/incompatible/i);
    }
  });

  it("classifies incoming WS unitUpdated events to prevent self-echo overwrites", () => {
    expect(
      classifyRemoteUnitEvent({
        unitKey: "drawing:drw-1",
        newVersion: 1,
        isDelete: false,
        knownVersion: 1,
        inFlightCommit: null,
      }),
    ).toBe("ignore");

    expect(
      classifyRemoteUnitEvent({
        unitKey: "drawing:drw-1",
        newVersion: 1,
        isDelete: false,
        knownVersion: 0,
        inFlightCommit: { unitKey: "drawing:drw-1", expectedVersion: 1 },
      }),
    ).toBe("ack_only");

    expect(
      classifyRemoteUnitEvent({
        unitKey: "drawing:drw-1",
        newVersion: 2,
        isDelete: false,
        knownVersion: 1,
        inFlightCommit: null,
      }),
    ).toBe("apply");

    expect(
      classifyRemoteUnitEvent({
        unitKey: "drawing:drw-1",
        newVersion: 1,
        isDelete: true,
        knownVersion: 1,
        inFlightCommit: null,
      }),
    ).toBe("apply");
  });
});
