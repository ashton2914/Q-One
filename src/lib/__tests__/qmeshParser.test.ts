import { describe, expect, it } from "vitest";
import { parseQmeshBuffer } from "../qmeshParser";

function buildTestQmesh(): ArrayBuffer {
  const positions = new Float32Array([0, 0, 0, 10, 0, 0, 0, 10, 0]);
  const normals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const indices = new Uint32Array([0, 1, 2]);
  const edgePositions = new Float32Array([0, 0, 0, 10, 0, 0]);

  const header = {
    nodes: [
      {
        id: "n1",
        parentId: null,
        name: "Plate",
        isAssembly: false,
        color: [0.5, 0.6, 0.7] as [number, number, number],
        meshIndex: 0,
      },
    ],
    meshes: [
      {
        nodeId: "n1",
        color: [0.5, 0.6, 0.7] as [number, number, number],
        vertexCount: 3,
        indexCount: 3,
        edgeVertexCount: 2,
        posOffset: 0,
        normOffset: positions.byteLength,
        idxOffset: positions.byteLength + normals.byteLength,
        edgeOffset:
          positions.byteLength + normals.byteLength + indices.byteLength,
        brepFaces: [{ faceIndex: 0, firstTriangle: 0, triangleCount: 1 }],
      },
    ],
    bbox: { min: [0, 0, 0], max: [10, 10, 0] },
  };

  const hdrBytes = new TextEncoder().encode(JSON.stringify(header));
  const padLen = (4 - ((12 + hdrBytes.byteLength) % 4)) % 4;
  const binStart = 12 + hdrBytes.byteLength + padLen;
  const binSize =
    positions.byteLength +
    normals.byteLength +
    indices.byteLength +
    edgePositions.byteLength;

  const buf = new ArrayBuffer(binStart + binSize);
  const view = new DataView(buf);
  view.setUint8(0, "Q".charCodeAt(0));
  view.setUint8(1, "M".charCodeAt(0));
  view.setUint8(2, "S".charCodeAt(0));
  view.setUint8(3, "H".charCodeAt(0));
  view.setUint32(4, 1, true);
  view.setUint32(8, hdrBytes.byteLength, true);
  new Uint8Array(buf, 12, hdrBytes.byteLength).set(hdrBytes);

  let offset = binStart;
  new Uint8Array(buf, offset, positions.byteLength).set(
    new Uint8Array(positions.buffer),
  );
  offset += positions.byteLength;
  new Uint8Array(buf, offset, normals.byteLength).set(
    new Uint8Array(normals.buffer),
  );
  offset += normals.byteLength;
  new Uint8Array(buf, offset, indices.byteLength).set(
    new Uint8Array(indices.buffer),
  );
  offset += indices.byteLength;
  new Uint8Array(buf, offset, edgePositions.byteLength).set(
    new Uint8Array(edgePositions.buffer),
  );

  return buf;
}

describe("parseQmeshBuffer", () => {
  it("parses valid QMSH v1 buffer with zero-copy typed array views", () => {
    const buf = buildTestQmesh();
    const parsed = parseQmeshBuffer(buf);

    expect(parsed.nodes).toHaveLength(1);
    expect(parsed.nodes[0].name).toBe("Plate");
    expect(parsed.meshes).toHaveLength(1);
    expect(Array.from(parsed.meshes[0].positions)).toEqual([
      0, 0, 0, 10, 0, 0, 0, 10, 0,
    ]);
    expect(Array.from(parsed.meshes[0].indices)).toEqual([0, 1, 2]);
    expect(Array.from(parsed.meshes[0].edgePositions)).toEqual([
      0, 0, 0, 10, 0, 0,
    ]);
    expect(parsed.meshes[0].brepFaces).toEqual([
      { faceIndex: 0, firstTriangle: 0, triangleCount: 1 },
    ]);
    expect(parsed.bbox).toEqual({ min: [0, 0, 0], max: [10, 10, 0] });
  });

  it("rejects invalid magic headers", () => {
    const buf = new ArrayBuffer(16);
    expect(() => parseQmeshBuffer(buf)).toThrow(/magic/i);
  });

  it("defaults visible and isSolid to true and preserves embeddedViews", () => {
    const buf = buildTestQmesh();
    const parsed = parseQmeshBuffer(buf);
    expect(parsed.nodes[0].visible).toBe(true);
    expect(parsed.meshes[0].isSolid).toBe(true);
    expect(parsed.embeddedViews).toEqual([]);
  });
});
