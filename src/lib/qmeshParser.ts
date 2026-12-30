export interface ParsedBrepFace {
  faceIndex: number;
  firstTriangle: number;
  triangleCount: number;
  color?: [number, number, number];
}

export interface ParsedModelNode {
  id: string;
  parentId: string | null;
  name: string;
  isAssembly: boolean;
  visible?: boolean;
  color: [number, number, number];
  meshIndex: number;
}

export interface ParsedModelMesh {
  nodeId: string;
  color: [number, number, number];
  isSolid?: boolean;
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
  edgePositions: Float32Array;
  brepFaces: ParsedBrepFace[];
}

export interface ParsedEmbeddedView {
  name: string;
  projection: "orthographic" | "perspective";
  projectionPoint: [number, number, number];
  viewDirection: [number, number, number];
  upDirection: [number, number, number];
  zoomFactor?: number;
  windowH?: number;
  windowV?: number;
  visibleNodeIds?: string[];
  clippingPlane?: {
    normal: [number, number, number];
    point: [number, number, number];
  };
}

export interface ParsedModel3D {
  nodes: ParsedModelNode[];
  meshes: ParsedModelMesh[];
  embeddedViews?: ParsedEmbeddedView[];
  bbox: {
    min: [number, number, number];
    max: [number, number, number];
  };
}

interface QmeshHeaderMesh {
  nodeId: string;
  color: [number, number, number];
  isSolid?: boolean;
  vertexCount: number;
  indexCount: number;
  edgeVertexCount: number;
  posOffset: number;
  normOffset: number;
  idxOffset: number;
  edgeOffset: number;
  brepFaces?: ParsedBrepFace[];
}

interface QmeshHeader {
  nodes: ParsedModelNode[];
  meshes: QmeshHeaderMesh[];
  embeddedViews?: ParsedEmbeddedView[];
  bbox: {
    min: [number, number, number];
    max: [number, number, number];
  };
}

/**
 * Decodes a binary `.qmesh` v1 buffer produced by `qone-cad-engine` using zero-copy
 * TypedArray views over the underlying ArrayBuffer.
 */
export function parseQmeshBuffer(buffer: ArrayBuffer): ParsedModel3D {
  if (buffer.byteLength < 12) {
    throw new Error("Invalid .qmesh buffer: too small.");
  }
  const view = new DataView(buffer);
  const magic = String.fromCharCode(
    view.getUint8(0),
    view.getUint8(1),
    view.getUint8(2),
    view.getUint8(3),
  );
  if (magic !== "QMSH") {
    throw new Error(`Invalid .qmesh magic header: '${magic}'.`);
  }
  const version = view.getUint32(4, true);
  if (version !== 1) {
    throw new Error(`Unsupported .qmesh version: ${version}.`);
  }
  const headerLen = view.getUint32(8, true);
  if (12 + headerLen > buffer.byteLength) {
    throw new Error("Invalid .qmesh header length.");
  }

  const headerBytes = new Uint8Array(buffer, 12, headerLen);
  const headerText = new TextDecoder().decode(headerBytes);
  const header = JSON.parse(headerText) as QmeshHeader;

  const padLen = (4 - ((12 + headerLen) % 4)) % 4;
  const binStart = 12 + headerLen + padLen;

  const meshes: ParsedModelMesh[] = header.meshes.map((m) => {
    const positions =
      m.vertexCount > 0
        ? new Float32Array(buffer, binStart + m.posOffset, m.vertexCount * 3)
        : new Float32Array(0);
    const normals =
      m.vertexCount > 0
        ? new Float32Array(buffer, binStart + m.normOffset, m.vertexCount * 3)
        : new Float32Array(0);
    const indices =
      m.indexCount > 0
        ? new Uint32Array(buffer, binStart + m.idxOffset, m.indexCount)
        : new Uint32Array(0);
    const edgePositions =
      m.edgeVertexCount > 0
        ? new Float32Array(buffer, binStart + m.edgeOffset, m.edgeVertexCount * 3)
        : new Float32Array(0);

    return {
      nodeId: m.nodeId,
      color: m.color,
      isSolid: m.isSolid ?? true,
      positions,
      normals,
      indices,
      edgePositions,
      brepFaces: m.brepFaces ?? [],
    };
  });

  return {
    nodes: header.nodes.map((n) => ({
      ...n,
      visible: n.visible ?? true,
    })),
    meshes,
    embeddedViews: header.embeddedViews ?? [],
    bbox: header.bbox,
  };
}
