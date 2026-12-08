import * as THREE from "three";
import type { PecaResponse } from "../api/types";
import {
  isPecaVisivelNaCena,
  type ExplodeMode,
  type ViewerState,
} from "../store/useViewerStore";
import {
  buildModelSceneBoundsFromBox,
  type MeshNodeLookup,
  type ModelSceneBounds,
  type PecaLookup,
} from "./boundsCalculator";
import type { MeshMatchResult } from "./meshMatcher";

export const EXPLODE_MAX_SPREAD = 1.15;

/**
 * Snapshot cache storing each mesh's immutable local position at rest (`t = 0`),
 * protecting `useGLTF`'s cached scene graph across navigation and mode switches.
 */
export const restLocalPositionMap = new WeakMap<THREE.Mesh, THREE.Vector3>();

export interface ExplodeMeshSnapshot {
  mesh: THREE.Mesh;
  nodeName: string;
  restLocalPosition: THREE.Vector3;
  restWorldPosition: THREE.Vector3;
  depth: number;
}

export interface ExplodeRestPart {
  nodeName: string;
  restBox: THREE.Box3;
  restCenter: THREE.Vector3;
  volume: number;
  meshes: ExplodeMeshSnapshot[];
}

export interface ExplodeRestSnapshot {
  parts: ExplodeRestPart[];
  restBoxByNodeName: Map<string, THREE.Box3>;
  orderedMeshes: ExplodeMeshSnapshot[];
  meshCount: number;
}

export interface ExplodePlan {
  mode: ExplodeMode;
  assemblyBox: THREE.Box3;
  assemblyCenter: THREE.Vector3;
  assemblyMaxDim: number;
  restMinY: number;
  parts: ExplodeRestPart[];
  rawDisplacementByNode: Map<string, THREE.Vector3>;
  orderedMeshes: ExplodeMeshSnapshot[];
  meshCount: number;
}

export interface EffectiveExplodeResult {
  liftY: number;
  offsetsByNode: Map<string, THREE.Vector3>;
}

function isHelperObject(obj: THREE.Object3D, sceneRoot: THREE.Object3D): boolean {
  let current: THREE.Object3D | null = obj;
  while (current !== null) {
    if (current.userData?.isHelper === true) {
      return true;
    }
    if (current === sceneRoot) {
      break;
    }
    current = current.parent;
  }
  return false;
}

function hasValidGeometry(mesh: THREE.Mesh): boolean {
  const position = mesh.geometry?.attributes?.position;
  return Boolean(position && position.count > 0);
}

function computeDepth(obj: THREE.Object3D, root: THREE.Object3D): number {
  let depth = 0;
  let current: THREE.Object3D | null = obj;
  while (current !== null && current !== root) {
    depth += 1;
    current = current.parent;
  }
  return depth;
}

function getPecaByNodeName(
  lookup: PecaLookup,
  nodeName: string,
): PecaResponse | undefined {
  if (
    lookup instanceof Map ||
    typeof (lookup as ReadonlyMap<string, PecaResponse>).get === "function"
  ) {
    return (lookup as ReadonlyMap<string, PecaResponse>).get(nodeName);
  }
  return (lookup as Record<string, PecaResponse>)[nodeName];
}

/**
 * Restores all matched meshes in `sceneRoot` back to their initial local positions.
 */
export function restoreRestPositions(
  sceneRoot: THREE.Object3D,
  meshToNodeName: MeshNodeLookup,
): void {
  let restoredAny = false;
  sceneRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh !== true) {
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (!meshToNodeName.has(mesh)) {
      return;
    }
    const restPos = restLocalPositionMap.get(mesh);
    if (restPos) {
      mesh.position.copy(restPos);
      mesh.updateMatrix();
      restoredAny = true;
    }
  });
  if (restoredAny) {
    sceneRoot.updateMatrixWorld(true);
  }
}

/**
 * Captures an immutable rest-state snapshot of every matched node in `gltf.scene`.
 * Restores any previously displaced meshes first so `useGLTF` cached scenes are
 * always measured at exact rest (`t = 0`).
 */
export function captureRestSnapshot(
  sceneRoot: THREE.Object3D,
  matchedScene: MeshMatchResult,
): ExplodeRestSnapshot {
  restoreRestPositions(sceneRoot, matchedScene.meshToNodeName);
  sceneRoot.updateMatrixWorld(true);

  const parts: ExplodeRestPart[] = [];
  const restBoxByNodeName = new Map<string, THREE.Box3>();
  const orderedMeshes: ExplodeMeshSnapshot[] = [];
  const meshBox = new THREE.Box3();
  let meshCount = 0;

  for (const [nodeName, meshes] of matchedScene.nodeNameToMeshes.entries()) {
    const partBox = new THREE.Box3();
    const partMeshes: ExplodeMeshSnapshot[] = [];

    for (const mesh of meshes) {
      if (isHelperObject(mesh, sceneRoot) || !hasValidGeometry(mesh)) {
        continue;
      }

      if (!restLocalPositionMap.has(mesh)) {
        restLocalPositionMap.set(mesh, mesh.position.clone());
      }
      const restLocalPosition = restLocalPositionMap.get(mesh)!.clone();
      const restWorldPosition = new THREE.Vector3();
      mesh.getWorldPosition(restWorldPosition);
      const depth = computeDepth(mesh, sceneRoot);

      meshBox.setFromObject(mesh);
      if (!meshBox.isEmpty()) {
        partBox.union(meshBox);
      }

      const snap: ExplodeMeshSnapshot = {
        mesh,
        nodeName,
        restLocalPosition,
        restWorldPosition,
        depth,
      };
      partMeshes.push(snap);
      orderedMeshes.push(snap);
      meshCount += 1;
    }

    if (partMeshes.length === 0 || partBox.isEmpty()) {
      continue;
    }

    const restCenter = new THREE.Vector3();
    const size = new THREE.Vector3();
    partBox.getCenter(restCenter);
    partBox.getSize(size);
    const volume = Math.max(0, size.x * size.y * size.z);

    restBoxByNodeName.set(nodeName, partBox);
    parts.push({
      nodeName,
      restBox: partBox,
      restCenter,
      volume,
      meshes: partMeshes,
    });
  }

  orderedMeshes.sort((a, b) => a.depth - b.depth);

  return {
    parts,
    restBoxByNodeName,
    orderedMeshes,
    meshCount,
  };
}

/**
 * Returns true when the model contains at least one non-ignored geometric part in a
 * subconjunto and at least two distinct geometric groups to separate.
 */
export function hasExplodableSubconjuntos(
  pecas: ReadonlyArray<
    Pick<PecaResponse, "node_name_3d" | "status_conciliacao" | "subconjunto_id">
  >,
): boolean {
  let hasSubconjunto = false;
  const groups = new Set<string>();

  for (const peca of pecas) {
    if (peca.node_name_3d === null || peca.status_conciliacao === "ignorada") {
      continue;
    }
    if (peca.subconjunto_id) {
      hasSubconjunto = true;
      groups.add(peca.subconjunto_id);
    } else {
      groups.add(`__solo__:${peca.node_name_3d}`);
    }
  }

  return hasSubconjunto && groups.size >= 2;
}

function deterministicUnitDirection(index: number): THREE.Vector3 {
  // Golden-angle spherical spiral ensures well-separated deterministic unit vectors
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const y = 1 - ((index + 0.5) / Math.max(index + 2, 3)) * 1.4;
  const radius = Math.sqrt(Math.max(0, 1 - y * y));
  const theta = goldenAngle * (index + 1);
  return new THREE.Vector3(
    Math.cos(theta) * radius,
    Math.abs(y) * 0.55 + 0.15,
    Math.sin(theta) * radius,
  ).normalize();
}

function assignRadialWithTieBreak<T extends { key: string; center: THREE.Vector3; volume: number }>(
  items: T[],
  assemblyCenter: THREE.Vector3,
  assemblyMaxDim: number,
  maxSpread: number,
): Map<string, THREE.Vector3> {
  const result = new Map<string, THREE.Vector3>();
  const nearCenterThreshold = assemblyMaxDim * 0.015;
  const nearCenterItems: T[] = [];

  for (const item of items) {
    const delta = item.center.clone().sub(assemblyCenter);
    if (delta.length() >= nearCenterThreshold) {
      result.set(item.key, delta.multiplyScalar(maxSpread));
    } else {
      nearCenterItems.push(item);
    }
  }

  if (nearCenterItems.length === 1) {
    result.set(nearCenterItems[0].key, new THREE.Vector3(0, 0, 0));
  } else if (nearCenterItems.length > 1) {
    const sorted = [...nearCenterItems].sort((a, b) => {
      const volDiff = b.volume - a.volume;
      if (Math.abs(volDiff) > 1e-12) {
        return volDiff;
      }
      return a.key.localeCompare(b.key);
    });

    // Largest volume stays as core anchor; remaining concentric items spread deterministically
    result.set(sorted[0].key, new THREE.Vector3(0, 0, 0));
    const tieMagnitude = assemblyMaxDim * 0.22 * maxSpread;
    for (let i = 1; i < sorted.length; i += 1) {
      const dir = deterministicUnitDirection(i - 1);
      result.set(sorted[i].key, dir.multiplyScalar(tieMagnitude));
    }
  }

  return result;
}

/**
 * Computes pure rest-based explosion displacement vectors for the selected `ExplodeMode`.
 */
export function computeExplodePlan(
  restSnapshot: ExplodeRestSnapshot,
  pecas: ReadonlyArray<PecaResponse>,
  mode: ExplodeMode,
  maxSpread: number = EXPLODE_MAX_SPREAD,
): ExplodePlan {
  const pecaByNodeName = new Map<string, PecaResponse>();
  for (const peca of pecas) {
    if (peca.node_name_3d !== null) {
      pecaByNodeName.set(peca.node_name_3d, peca);
    }
  }

  const activeParts = restSnapshot.parts.filter((part) => {
    const peca = pecaByNodeName.get(part.nodeName);
    return !peca || peca.status_conciliacao !== "ignorada";
  });
  const referenceParts =
    activeParts.length > 0 ? activeParts : restSnapshot.parts;

  const assemblyBox = new THREE.Box3();
  for (const part of referenceParts) {
    assemblyBox.union(part.restBox);
  }

  const assemblyCenter = new THREE.Vector3();
  const assemblySize = new THREE.Vector3();
  if (!assemblyBox.isEmpty()) {
    assemblyBox.getCenter(assemblyCenter);
    assemblyBox.getSize(assemblySize);
  }
  const assemblyMaxDim = Math.max(
    assemblySize.x,
    assemblySize.y,
    assemblySize.z,
    1e-3,
  );
  const restMinY = assemblyBox.isEmpty() ? 0 : assemblyBox.min.y;

  const rawDisplacementByNode = new Map<string, THREE.Vector3>();

  if (restSnapshot.parts.length <= 1) {
    for (const part of restSnapshot.parts) {
      rawDisplacementByNode.set(part.nodeName, new THREE.Vector3(0, 0, 0));
    }
  } else if (mode === "radial") {
    const items = restSnapshot.parts.map((part) => ({
      key: part.nodeName,
      center: part.restCenter,
      volume: part.volume,
    }));
    const map = assignRadialWithTieBreak(
      items,
      assemblyCenter,
      assemblyMaxDim,
      maxSpread,
    );
    for (const [nodeName, vec] of map.entries()) {
      rawDisplacementByNode.set(nodeName, vec);
    }
  } else if (mode === "subconjunto") {
    const groups = new Map<
      string,
      {
        key: string;
        box: THREE.Box3;
        volume: number;
        parts: ExplodeRestPart[];
      }
    >();

    for (const part of restSnapshot.parts) {
      const peca = pecaByNodeName.get(part.nodeName);
      const groupKey = peca?.subconjunto_id ?? `__solo__:${part.nodeName}`;
      const existing = groups.get(groupKey);
      if (existing) {
        existing.box.union(part.restBox);
        existing.volume += part.volume;
        existing.parts.push(part);
      } else {
        groups.set(groupKey, {
          key: groupKey,
          box: part.restBox.clone(),
          volume: part.volume,
          parts: [part],
        });
      }
    }

    const groupItems = Array.from(groups.values()).map((group) => {
      const center = new THREE.Vector3();
      group.box.getCenter(center);
      return {
        key: group.key,
        center,
        volume: group.volume,
        parts: group.parts,
      };
    });

    const groupDisplacements = assignRadialWithTieBreak(
      groupItems,
      assemblyCenter,
      assemblyMaxDim,
      maxSpread,
    );

    for (const group of groupItems) {
      const groupVec =
        groupDisplacements.get(group.key) ?? new THREE.Vector3(0, 0, 0);
      for (const part of group.parts) {
        rawDisplacementByNode.set(part.nodeName, groupVec.clone());
      }
    }
  } else if (mode === "vertical") {
    let maxAbsY = 0;
    for (const part of restSnapshot.parts) {
      maxAbsY = Math.max(maxAbsY, Math.abs(part.restCenter.y - assemblyCenter.y));
    }

    if (maxAbsY < assemblyMaxDim * 0.01) {
      const sorted = [...restSnapshot.parts].sort((a, b) => {
        const minDiff = a.restBox.min.y - b.restBox.min.y;
        if (Math.abs(minDiff) > 1e-6) {
          return minDiff;
        }
        return a.nodeName.localeCompare(b.nodeName);
      });
      const step = assemblyMaxDim * 0.18 * maxSpread;
      const mid = (sorted.length - 1) / 2;
      sorted.forEach((part, index) => {
        rawDisplacementByNode.set(
          part.nodeName,
          new THREE.Vector3(0, (index - mid) * step, 0),
        );
      });
    } else {
      for (const part of restSnapshot.parts) {
        const dy = (part.restCenter.y - assemblyCenter.y) * maxSpread;
        rawDisplacementByNode.set(part.nodeName, new THREE.Vector3(0, dy, 0));
      }
    }
  } else {
    // mode === "horizontal" (strictly XZ plane, dy === 0)
    const thresholdXZ = assemblyMaxDim * 0.015;
    let maxHorizDist = 0;
    for (const part of restSnapshot.parts) {
      const dx = part.restCenter.x - assemblyCenter.x;
      const dz = part.restCenter.z - assemblyCenter.z;
      maxHorizDist = Math.max(maxHorizDist, Math.hypot(dx, dz));
    }

    if (maxHorizDist < thresholdXZ) {
      const sorted = [...restSnapshot.parts].sort((a, b) => {
        const volDiff = b.volume - a.volume;
        if (Math.abs(volDiff) > 1e-12) {
          return volDiff;
        }
        return a.nodeName.localeCompare(b.nodeName);
      });
      rawDisplacementByNode.set(sorted[0].nodeName, new THREE.Vector3(0, 0, 0));
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      const radius = assemblyMaxDim * 0.25 * maxSpread;
      for (let i = 1; i < sorted.length; i += 1) {
        const angle = goldenAngle * i;
        rawDisplacementByNode.set(
          sorted[i].nodeName,
          new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius),
        );
      }
    } else {
      for (const part of restSnapshot.parts) {
        const dx = (part.restCenter.x - assemblyCenter.x) * maxSpread;
        const dz = (part.restCenter.z - assemblyCenter.z) * maxSpread;
        rawDisplacementByNode.set(part.nodeName, new THREE.Vector3(dx, 0, dz));
      }
    }
  }

  return {
    mode,
    assemblyBox,
    assemblyCenter,
    assemblyMaxDim,
    restMinY,
    parts: restSnapshot.parts,
    rawDisplacementByNode,
    orderedMeshes: restSnapshot.orderedMeshes,
    meshCount: restSnapshot.meshCount,
  };
}

/**
 * Computes effective per-node offsets at `factor ∈ [0, 1]`, applying a uniform upward
 * `liftY` shift so no part sinks below the original floor plane (`plan.restMinY`).
 */
export function computeEffectiveOffsets(
  plan: ExplodePlan,
  factor: number,
): EffectiveExplodeResult {
  const t = Number.isFinite(factor) ? Math.min(1, Math.max(0, factor)) : 0;
  const offsetsByNode = new Map<string, THREE.Vector3>();

  if (t <= 1e-5 || plan.parts.length === 0) {
    for (const part of plan.parts) {
      offsetsByNode.set(part.nodeName, new THREE.Vector3(0, 0, 0));
    }
    return { liftY: 0, offsetsByNode };
  }

  let explodedMinY = Infinity;
  for (const part of plan.parts) {
    const raw = plan.rawDisplacementByNode.get(part.nodeName);
    const dy = (raw?.y ?? 0) * t;
    explodedMinY = Math.min(explodedMinY, part.restBox.min.y + dy);
  }

  const liftY = Number.isFinite(explodedMinY)
    ? Math.max(0, plan.restMinY - explodedMinY)
    : 0;

  for (const part of plan.parts) {
    const raw = plan.rawDisplacementByNode.get(part.nodeName);
    offsetsByNode.set(
      part.nodeName,
      new THREE.Vector3(
        (raw?.x ?? 0) * t,
        (raw?.y ?? 0) * t + liftY,
        (raw?.z ?? 0) * t,
      ),
    );
  }

  return { liftY, offsetsByNode };
}

/**
 * Applies the explosion offsets hierarchically (top-down by `depth`) using world-to-local
 * conversion so nested parent-child nodes and rotated/scaled groups never double-translate.
 */
export function applyExplodeToScene(
  sceneRoot: THREE.Object3D,
  plan: ExplodePlan,
  factor: number,
): EffectiveExplodeResult {
  const effective = computeEffectiveOffsets(plan, factor);

  if (!Number.isFinite(factor) || factor <= 1e-5) {
    for (const snap of plan.orderedMeshes) {
      snap.mesh.position.copy(snap.restLocalPosition);
      snap.mesh.updateMatrix();
    }
    sceneRoot.updateMatrixWorld(true);
    return effective;
  }

  const desiredWorld = new THREE.Vector3();

  for (const snap of plan.orderedMeshes) {
    const offset = effective.offsetsByNode.get(snap.nodeName);
    if (!offset) {
      continue;
    }

    desiredWorld.copy(snap.restWorldPosition).add(offset);
    const parent = snap.mesh.parent;

    if (parent) {
      parent.updateWorldMatrix(true, false);
      if (Math.abs(parent.matrixWorld.determinant()) > 1e-12) {
        parent.worldToLocal(desiredWorld);
        snap.mesh.position.copy(desiredWorld);
      } else {
        snap.mesh.position.copy(snap.restLocalPosition).add(offset);
      }
    } else {
      snap.mesh.position.copy(desiredWorld);
    }

    snap.mesh.updateMatrix();
  }

  sceneRoot.updateMatrixWorld(true);
  return effective;
}

/**
 * Computes full-scene bounds in the current exploded state for adaptive camera framing.
 */
export function computeExplodedSceneBounds(
  plan: ExplodePlan,
  factor: number,
): ModelSceneBounds | null {
  if (plan.parts.length === 0) {
    return null;
  }

  const effective = computeEffectiveOffsets(plan, factor);
  const unionBox = new THREE.Box3();
  const tempBox = new THREE.Box3();

  for (const part of plan.parts) {
    const offset = effective.offsetsByNode.get(part.nodeName);
    tempBox.copy(part.restBox);
    if (offset) {
      tempBox.translate(offset);
    }
    unionBox.union(tempBox);
  }

  return buildModelSceneBoundsFromBox(unionBox, plan.meshCount);
}

/**
 * Builds dashed trajectory line segment endpoints `[x1, y1, z1, x2, y2, z2, ...]`
 * exclusively for visible parts whose displacement is non-zero.
 */
export function fillExplodeGuidePositions(
  plan: ExplodePlan,
  effective: EffectiveExplodeResult,
  pecasByNodeName: PecaLookup,
  visibilityState: Pick<
    ViewerState,
    "showIgnored" | "isolatedPecaId" | "hiddenPecaIds"
  >,
): Float32Array {
  const coords: number[] = [];

  for (const part of plan.parts) {
    const peca = getPecaByNodeName(pecasByNodeName, part.nodeName);
    if (peca && !isPecaVisivelNaCena(peca, visibilityState)) {
      continue;
    }

    const offset = effective.offsetsByNode.get(part.nodeName);
    if (!offset) {
      continue;
    }

    const relDx = offset.x;
    const relDy = offset.y - effective.liftY;
    const relDz = offset.z;
    if (Math.hypot(relDx, relDy, relDz) <= 1e-4) {
      continue;
    }

    const sx = part.restCenter.x;
    const sy = part.restCenter.y + effective.liftY;
    const sz = part.restCenter.z;

    const ex = part.restCenter.x + offset.x;
    const ey = part.restCenter.y + offset.y;
    const ez = part.restCenter.z + offset.z;

    coords.push(sx, sy, sz, ex, ey, ez);
  }

  return new Float32Array(coords);
}
