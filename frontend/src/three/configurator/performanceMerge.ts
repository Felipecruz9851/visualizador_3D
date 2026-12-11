import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { PecaResponse } from "../../api/types";
import type { PreparedClonedModel } from "./cloneModelScene";

export interface MergedScene {
  group: THREE.Group;
  drawCallsBefore: number;
  drawCallsAfter: number;
  dispose: () => void;
}

const AVULSAS_KEY = "__avulsas__";

function toMergeable(mesh: THREE.Mesh, relMatrix: THREE.Matrix4): THREE.BufferGeometry {
  const geo = mesh.geometry.clone();
  for (const name of Object.keys(geo.attributes)) {
    if (name !== "position" && name !== "normal" && name !== "uv") {
      geo.deleteAttribute(name);
    }
  }
  geo.clearGroups();
  if (!geo.attributes.normal) geo.computeVertexNormals();
  if (!geo.attributes.uv) {
    geo.setAttribute(
      "uv",
      new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2),
    );
  }
  geo.applyMatrix4(relMatrix);
  return geo;
}

/**
 * Modo desempenho: mescla as meshes visiveis de cada subconjunto (e as pecas fora de
 * subconjunto em um balde proprio) por material compartilhado, ocultando as originais.
 * Os materiais continuam sendo os mesmos objetos (nao ha clone nem dispose deles); apenas
 * as geometrias mescladas sao proprias e descartadas em `dispose()`.
 */
export function mergeInstanceMeshes(
  prepared: PreparedClonedModel,
  pecas: ReadonlyArray<PecaResponse>,
): MergedScene | null {
  const root = prepared.sceneRoot;
  root.updateWorldMatrix(true, true);
  const inverseRoot = new THREE.Matrix4().copy(root.matrixWorld).invert();

  const subByNode = new Map<string, string>();
  for (const p of pecas) {
    if (p.node_name_3d && p.subconjunto_id) subByNode.set(p.node_name_3d, p.subconjunto_id);
  }

  const buckets = new Map<string, THREE.Mesh[]>();
  let drawCallsBefore = 0;
  root.traverseVisible((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh !== true || Array.isArray(mesh.material)) return;
    drawCallsBefore += 1;
    const nodeName = prepared.meshToNodeName.get(mesh);
    const sub = (nodeName && subByNode.get(nodeName)) || AVULSAS_KEY;
    const key = `${sub}|${mesh.material.uuid}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(mesh);
    else buckets.set(key, [mesh]);
  });

  const group = new THREE.Group();
  group.name = "__perf_merged__";
  const geometries: THREE.BufferGeometry[] = [];
  let drawCallsAfter = 0;

  for (const meshes of buckets.values()) {
    if (meshes.length < 2) {
      drawCallsAfter += meshes.length;
      continue;
    }
    const parts = meshes.map((m) =>
      toMergeable(m, new THREE.Matrix4().multiplyMatrices(inverseRoot, m.matrixWorld)),
    );
    const allIndexed = parts.every((g) => g.index !== null);
    const normalized = allIndexed ? parts : parts.map((g) => (g.index ? g.toNonIndexed() : g));
    const merged = mergeGeometries(normalized, false);
    if (!merged) {
      drawCallsAfter += meshes.length;
      parts.forEach((g) => g.dispose());
      continue;
    }
    parts.forEach((g) => g.dispose());
    const mergedMesh = new THREE.Mesh(merged, meshes[0].material);
    mergedMesh.castShadow = false;
    mergedMesh.receiveShadow = false;
    mergedMesh.matrixAutoUpdate = true;
    group.add(mergedMesh);
    geometries.push(merged);
    meshes.forEach((m) => {
      m.visible = false;
    });
    drawCallsAfter += 1;
  }

  if (geometries.length === 0) return null;
  root.add(group);

  return {
    group,
    drawCallsBefore,
    drawCallsAfter,
    dispose: () => {
      root.remove(group);
      geometries.forEach((g) => g.dispose());
    },
  };
}
