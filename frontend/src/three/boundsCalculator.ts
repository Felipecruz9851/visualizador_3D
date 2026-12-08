import * as THREE from "three";
import type { PecaResponse, UnidadeMedida } from "../api/types";
import {
  isPecaVisivelNaCena,
  type ViewerState,
  type VisibleBounds,
} from "../store/useViewerStore";

export const GLTF_METERS_TO_MM = 1000;

export const UNIT_CONVERSION_FACTORS: Record<UnidadeMedida, number> = {
  mm: 1,
  cm: 0.1,
  m: 0.001,
};

export interface ModelSceneBounds {
  box: THREE.Box3;
  center: THREE.Vector3;
  size: THREE.Vector3;
  minY: number;
  maxDim: number;
  cameraDistance: number;
  near: number;
  far: number;
  minDistance: number;
  maxDistance: number;
  gridSize: number;
  meshCount: number;
}

export type PecaLookup =
  | Map<string, PecaResponse>
  | ReadonlyMap<string, PecaResponse>
  | Record<string, PecaResponse>;

export type MeshNodeLookup =
  | WeakMap<THREE.Mesh, string>
  | Map<THREE.Mesh, string>;

/**
 * Converts a canonical dimension stored in millimeters (`mm`) to the selected visual unit.
 * Never mutates persisted dimensions (`spec.md` Q3, `FR-001`, `FR-013`).
 */
export function convertFromMm(mmValue: number, unit: UnidadeMedida): number {
  if (!Number.isFinite(mmValue)) {
    return 0;
  }
  const factor = UNIT_CONVERSION_FACTORS[unit];
  const converted = mmValue * factor;
  return Object.is(converted, -0) ? 0 : converted;
}

/**
 * Formats a canonical `mm` value for visual display in `mm`, `cm`, or `m`.
 */
export function formatDimension(
  mmValue: number,
  displayUnit: UnidadeMedida,
): string {
  const converted = convertFromMm(mmValue, displayUnit);
  const precision =
    displayUnit === "mm" ? 1 : displayUnit === "cm" ? 2 : 3;
  const rounded = Number(converted.toFixed(precision));
  const safeValue = Object.is(rounded, -0) ? 0 : rounded;
  return safeValue.toString();
}

function getPecaByNodeName(
  lookup: PecaLookup,
  nodeName: string,
): PecaResponse | undefined {
  if (lookup instanceof Map || typeof (lookup as Map<string, PecaResponse>).get === "function") {
    return (lookup as ReadonlyMap<string, PecaResponse>).get(nodeName);
  }
  return (lookup as Record<string, PecaResponse>)[nodeName];
}

function isHelperOrNonModelObject(
  obj: THREE.Object3D,
  sceneRoot: THREE.Object3D,
): boolean {
  let current: THREE.Object3D | null = obj;
  while (current !== null) {
    if (current.userData?.isHelper === true) {
      return true;
    }
    if (
      (current as THREE.Line).isLine === true ||
      (current as THREE.Points).isPoints === true ||
      current.type === "GridHelper" ||
      current.type === "AxesHelper" ||
      current.type === "BoxHelper" ||
      current.type === "Box3Helper"
    ) {
      return true;
    }
    if (current === sceneRoot) {
      break;
    }
    current = current.parent;
  }
  return false;
}

function isFiniteBox(box: THREE.Box3): boolean {
  return (
    Number.isFinite(box.min.x) &&
    Number.isFinite(box.min.y) &&
    Number.isFinite(box.min.z) &&
    Number.isFinite(box.max.x) &&
    Number.isFinite(box.max.y) &&
    Number.isFinite(box.max.z)
  );
}

function hasValidGeometry(mesh: THREE.Mesh): boolean {
  const position = mesh.geometry?.attributes?.position;
  return Boolean(position && position.count > 0);
}

/**
 * Computes real-time world `THREE.Box3` dimensions exclusively across visible model meshes,
 * excluding helpers (`userData.isHelper`), grids, floor shadows, lines, and logical parts.
 * Returns `null` when `visibleCount === 0`.
 */
export function computeVisibleBounds(
  sceneRoot: THREE.Object3D,
  meshToNodeName: MeshNodeLookup,
  pecasByNodeName: PecaLookup,
  state: Pick<ViewerState, "showIgnored" | "isolatedPecaId" | "hiddenPecaIds">,
  sceneUnitToMm: number = GLTF_METERS_TO_MM,
): VisibleBounds | null {
  sceneRoot.updateMatrixWorld(true);

  const unionBox = new THREE.Box3();
  const meshBox = new THREE.Box3();
  const visiblePartIds = new Set<string>();

  sceneRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh !== true) {
      return;
    }
    const mesh = obj as THREE.Mesh;

    if (isHelperOrNonModelObject(mesh, sceneRoot)) {
      return;
    }

    const nodeName = meshToNodeName.get(mesh);
    if (!nodeName) {
      return;
    }

    const peca = getPecaByNodeName(pecasByNodeName, nodeName);
    if (!peca || peca.node_name_3d === null) {
      return;
    }

    if (!isPecaVisivelNaCena(peca, state)) {
      return;
    }

    if (!hasValidGeometry(mesh)) {
      return;
    }

    meshBox.setFromObject(mesh);
    if (meshBox.isEmpty() || !isFiniteBox(meshBox)) {
      return;
    }

    unionBox.union(meshBox);
    visiblePartIds.add(peca.id);
  });

  if (visiblePartIds.size === 0 || unionBox.isEmpty()) {
    return null;
  }

  const size = new THREE.Vector3();
  unionBox.getSize(size);

  if (
    !Number.isFinite(size.x) ||
    !Number.isFinite(size.y) ||
    !Number.isFinite(size.z)
  ) {
    return null;
  }

  const roundMm = (val: number) => Math.round(Math.max(0, val) * 10_000) / 10_000;

  return {
    width: roundMm(size.x * sceneUnitToMm),
    height: roundMm(size.y * sceneUnitToMm),
    depth: roundMm(size.z * sceneUnitToMm),
    visibleCount: visiblePartIds.size,
  };
}

/**
 * Computes real-time visible dimensions exclusively from captured rest-state `Box3` bounds,
 * keeping `L × A × P` immune to temporary exploded-view displacements.
 */
export function computeVisibleBoundsFromRestBoxes(
  restBoxByNodeName: ReadonlyMap<string, THREE.Box3>,
  pecasByNodeName: PecaLookup,
  state: Pick<ViewerState, "showIgnored" | "isolatedPecaId" | "hiddenPecaIds">,
  sceneUnitToMm: number = GLTF_METERS_TO_MM,
): VisibleBounds | null {
  const unionBox = new THREE.Box3();
  const visiblePartIds = new Set<string>();

  for (const [nodeName, box] of restBoxByNodeName.entries()) {
    const peca = getPecaByNodeName(pecasByNodeName, nodeName);
    if (!peca || peca.node_name_3d === null) {
      continue;
    }
    if (!isPecaVisivelNaCena(peca, state)) {
      continue;
    }
    if (box.isEmpty() || !isFiniteBox(box)) {
      continue;
    }
    unionBox.union(box);
    visiblePartIds.add(peca.id);
  }

  if (visiblePartIds.size === 0 || unionBox.isEmpty()) {
    return null;
  }

  const size = new THREE.Vector3();
  unionBox.getSize(size);

  if (
    !Number.isFinite(size.x) ||
    !Number.isFinite(size.y) ||
    !Number.isFinite(size.z)
  ) {
    return null;
  }

  const roundMm = (val: number) => Math.round(Math.max(0, val) * 10_000) / 10_000;

  return {
    width: roundMm(size.x * sceneUnitToMm),
    height: roundMm(size.y * sceneUnitToMm),
    depth: roundMm(size.z * sceneUnitToMm),
    visibleCount: visiblePartIds.size,
  };
}

/**
 * Builds unit-adaptive camera and grid metrics from a precomputed scene `Box3`.
 */
export function buildModelSceneBoundsFromBox(
  unionBox: THREE.Box3,
  meshCount: number,
): ModelSceneBounds | null {
  if (meshCount === 0 || unionBox.isEmpty() || !isFiniteBox(unionBox)) {
    return null;
  }

  const center = new THREE.Vector3();
  const size = new THREE.Vector3();
  unionBox.getCenter(center);
  unionBox.getSize(size);

  const maxDim = Math.max(size.x, size.y, size.z, 1e-3);
  const step = 10 ** Math.floor(Math.log10(maxDim));
  const gridSize = Math.max(step, Math.ceil((maxDim * 2.4) / step) * step);

  return {
    box: unionBox,
    center,
    size,
    minY: unionBox.min.y,
    maxDim,
    cameraDistance: maxDim * 1.85,
    near: Math.max(0.001, maxDim * 0.002),
    far: Math.max(100, maxDim * 100),
    minDistance: Math.max(0.05, maxDim * 0.15),
    maxDistance: Math.max(10, maxDim * 12),
    gridSize,
    meshCount,
  };
}

/**
 * Computes full-model `THREE.Box3` metrics for unit-adaptive camera framing and grid scaling.
 */
export function computeModelSceneBounds(
  sceneRoot: THREE.Object3D,
  meshToNodeName: MeshNodeLookup,
): ModelSceneBounds | null {
  sceneRoot.updateMatrixWorld(true);

  const unionBox = new THREE.Box3();
  const meshBox = new THREE.Box3();
  let meshCount = 0;

  sceneRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh !== true) {
      return;
    }
    const mesh = obj as THREE.Mesh;

    if (isHelperOrNonModelObject(mesh, sceneRoot)) {
      return;
    }
    if (!meshToNodeName.has(mesh) || !hasValidGeometry(mesh)) {
      return;
    }

    meshBox.setFromObject(mesh);
    if (meshBox.isEmpty() || !isFiniteBox(meshBox)) {
      return;
    }

    unionBox.union(meshBox);
    meshCount += 1;
  });

  return buildModelSceneBoundsFromBox(unionBox, meshCount);
}
