import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { ThreeMFLoader } from "three/examples/jsm/loaders/3MFLoader.js";
import type {
  ParsedModel3D,
  ParsedModelMesh,
  ParsedModelNode,
} from "./qmeshParser";

export interface MeshWorkerRequest {
  format: string;
  filename: string;
  buffer: ArrayBuffer;
}

export type MeshWorkerResponse =
  | { ok: true; model: ParsedModel3D }
  | { ok: false; error: string };

function buildEdgePositionsFromGeometry(
  geom: THREE.BufferGeometry,
): Float32Array {
  const edges = new THREE.EdgesGeometry(geom, 24);
  const posAttr = edges.getAttribute("position");
  const out = posAttr
    ? new Float32Array(posAttr.array as Float32Array)
    : new Float32Array(0);
  edges.dispose();
  return out;
}

function extractMeshesFromObject3D(
  root: THREE.Object3D,
  rootName: string,
): ParsedModel3D {
  root.updateMatrixWorld(true);
  const nodes: ParsedModelNode[] = [];
  const meshes: ParsedModelMesh[] = [];
  let nextId = 1;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];

  const visit = (obj: THREE.Object3D, parentId: string | null) => {
    const id = `n${nextId++}`;
    const isMesh = (obj as THREE.Mesh).isMesh === true;
    const hasChildren = obj.children.length > 0;
    const name = obj.name?.trim() || (parentId === null ? rootName : `Part_${id}`);

    if (isMesh) {
      const meshObj = obj as THREE.Mesh;
      const srcGeom = meshObj.geometry;
      const cloned = srcGeom.clone();
      cloned.applyMatrix4(meshObj.matrixWorld);
      if (!cloned.getAttribute("normal")) {
        cloned.computeVertexNormals();
      }

      const posAttr = cloned.getAttribute("position");
      const normAttr = cloned.getAttribute("normal");
      if (posAttr && posAttr.count > 0) {
        const positions = new Float32Array(posAttr.array as Float32Array);
        const normals = normAttr
          ? new Float32Array(normAttr.array as Float32Array)
          : new Float32Array(positions.length);

        let indices: Uint32Array;
        const idxAttr = cloned.getIndex();
        if (idxAttr) {
          indices = new Uint32Array(idxAttr.array as ArrayLike<number>);
        } else {
          indices = new Uint32Array(posAttr.count);
          for (let i = 0; i < posAttr.count; i++) indices[i] = i;
        }

        for (let i = 0; i < positions.length; i += 3) {
          const x = positions[i];
          const y = positions[i + 1];
          const z = positions[i + 2];
          if (x < min[0]) min[0] = x;
          if (y < min[1]) min[1] = y;
          if (z < min[2]) min[2] = z;
          if (x > max[0]) max[0] = x;
          if (y > max[1]) max[1] = y;
          if (z > max[2]) max[2] = z;
        }

        const edgePositions = buildEdgePositionsFromGeometry(cloned);
        let color: [number, number, number] = [0.72, 0.74, 0.77];
        const mat = Array.isArray(meshObj.material)
          ? meshObj.material[0]
          : meshObj.material;
        if (mat && "color" in mat && (mat as THREE.MeshStandardMaterial).color) {
          const c = (mat as THREE.MeshStandardMaterial).color;
          color = [c.r, c.g, c.b];
        }

        const meshIndex = meshes.length;
        meshes.push({
          nodeId: id,
          color,
          positions,
          normals,
          indices,
          edgePositions,
          brepFaces: [],
        });
        nodes.push({
          id,
          parentId,
          name,
          isAssembly: false,
          color,
          meshIndex,
        });
      }
      cloned.dispose();
    } else if (hasChildren) {
      nodes.push({
        id,
        parentId,
        name,
        isAssembly: true,
        color: [0.72, 0.74, 0.77],
        meshIndex: -1,
      });
      for (const child of obj.children) {
        visit(child, id);
      }
    }
  };

  visit(root, null);

  if (meshes.length === 0) {
    min[0] = min[1] = min[2] = 0;
    max[0] = max[1] = max[2] = 0;
  }

  return {
    nodes,
    meshes,
    bbox: {
      min: [min[0], min[1], min[2]],
      max: [max[0], max[1], max[2]],
    },
  };
}

self.onmessage = async (event: MessageEvent<MeshWorkerRequest>) => {
  const { format, filename, buffer } = event.data;
  const ext = format.toLowerCase();
  const baseName = filename.replace(/\.[^.]+$/, "");

  try {
    let model: ParsedModel3D;

    if (ext === "glb" || ext === "gltf") {
      const loader = new GLTFLoader();
      const gltf = await loader.parseAsync(buffer, "");
      model = extractMeshesFromObject3D(gltf.scene, baseName);
    } else if (ext === "obj") {
      const text = new TextDecoder().decode(buffer);
      const loader = new OBJLoader();
      const group = loader.parse(text);
      model = extractMeshesFromObject3D(group, baseName);
    } else if (ext === "stl") {
      const loader = new STLLoader();
      const geom = loader.parse(buffer);
      const mesh = new THREE.Mesh(
        geom,
        new THREE.MeshStandardMaterial({ color: 0xb8bcc4 }),
      );
      mesh.name = baseName;
      model = extractMeshesFromObject3D(mesh, baseName);
      geom.dispose();
    } else if (ext === "3mf") {
      const loader = new ThreeMFLoader();
      const group = loader.parse(buffer);
      model = extractMeshesFromObject3D(group, baseName);
    } else {
      throw new Error(`Unsupported mesh format: .${ext}`);
    }

    const transferables: Transferable[] = [];
    for (const m of model.meshes) {
      transferables.push(
        m.positions.buffer,
        m.normals.buffer,
        m.indices.buffer,
        m.edgePositions.buffer,
      );
    }

    (self as unknown as Worker).postMessage(
      { ok: true, model } satisfies MeshWorkerResponse,
      transferables,
    );
  } catch (err) {
    (self as unknown as Worker).postMessage({
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } satisfies MeshWorkerResponse);
  }
};
