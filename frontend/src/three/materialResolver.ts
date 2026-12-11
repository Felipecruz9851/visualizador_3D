import * as THREE from "three";
import { resolveApiUrl } from "../api/client";
import type {
  AcabamentoSummary,
  MaterialPbrMapAsset,
  ParametrosVisuais,
  PecaAtributosResponse,
  PecaResponse,
} from "../api/types";
import {
  computeGrainOrientation,
  type GrainOrientationResult,
  type LocalAxis,
} from "./grainOrientation";
import type { MeshNodeLookup, PecaLookup } from "./boundsCalculator";
import { usePerformanceSettings } from "../store/usePerformanceSettings";

function resolveAnisotropy(): number {
  return usePerformanceSettings.getState().performanceMode ? 2 : 4;
}

export const FALLBACK_GRAY_HEX = "#9CA3AF";

export interface BoxProjectionOptions {
  mode?: "normalized" | "metric";
  tileWidthMeters?: number;
  tileHeightMeters?: number;
}

export interface MeshUvMetrics {
  minU: number;
  maxU: number;
  minV: number;
  maxV: number;
  spanU: number;
  spanV: number;
  maxAbsCoord: number;
  medianUvPerMeter: number;
  isDegenerate: boolean;
  isUnnormalizedCadScale: boolean;
}

const meshUvMetricsCache = new WeakMap<THREE.BufferGeometry, MeshUvMetrics>();

/**
 * Inspects UV coordinate range and physical density (UV units per 3D meter)
 * to detect degenerate UVs and unnormalized CAD/millimeter-scale UVs.
 */
export function computeMeshUvMetrics(
  geometry: THREE.BufferGeometry,
): MeshUvMetrics {
  const cached = meshUvMetricsCache.get(geometry);
  if (cached) {
    return cached;
  }

  const posAttr = geometry.attributes?.position;
  const uvAttr = geometry.attributes?.uv;
  if (!posAttr || posAttr.count === 0 || !uvAttr || uvAttr.count === 0) {
    const emptyMetrics: MeshUvMetrics = {
      minU: 0,
      maxU: 0,
      minV: 0,
      maxV: 0,
      spanU: 0,
      spanV: 0,
      maxAbsCoord: 0,
      medianUvPerMeter: 0,
      isDegenerate: true,
      isUnnormalizedCadScale: false,
    };
    meshUvMetricsCache.set(geometry, emptyMetrics);
    return emptyMetrics;
  }

  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  let maxAbsCoord = 0;
  let hasNonFinite = false;

  for (let i = 0; i < uvAttr.count; i += 1) {
    const u = uvAttr.getX(i);
    const v = uvAttr.getY(i);
    if (!Number.isFinite(u) || !Number.isFinite(v)) {
      hasNonFinite = true;
      continue;
    }
    if (u < minU) minU = u;
    if (u > maxU) maxU = u;
    if (v < minV) minV = v;
    if (v > maxV) maxV = v;
    const absU = Math.abs(u);
    const absV = Math.abs(v);
    if (absU > maxAbsCoord) maxAbsCoord = absU;
    if (absV > maxAbsCoord) maxAbsCoord = absV;
  }

  if (!Number.isFinite(minU) || !Number.isFinite(minV)) {
    minU = 0;
    maxU = 0;
    minV = 0;
    maxV = 0;
    hasNonFinite = true;
  }

  const spanU = maxU - minU;
  const spanV = maxV - minV;
  const isDegenerate = hasNonFinite || Math.max(spanU, spanV) < 1e-4;

  let medianUvPerMeter = 0;
  if (!isDegenerate) {
    const indexAttr = geometry.index;
    const triCount = indexAttr
      ? Math.floor(indexAttr.count / 3)
      : Math.floor(posAttr.count / 3);
    const maxSamples = 2000;
    const step = Math.max(1, Math.floor(triCount / maxSamples));

    const p0 = new THREE.Vector3();
    const p1 = new THREE.Vector3();
    const p2 = new THREE.Vector3();
    const e1 = new THREE.Vector3();
    const e2 = new THREE.Vector3();
    const cross = new THREE.Vector3();
    const densities: number[] = [];

    for (let t = 0; t < triCount; t += step) {
      const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
      const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
      const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

      if (
        i0 >= posAttr.count ||
        i1 >= posAttr.count ||
        i2 >= posAttr.count ||
        i0 >= uvAttr.count ||
        i1 >= uvAttr.count ||
        i2 >= uvAttr.count
      ) {
        continue;
      }

      p0.fromBufferAttribute(posAttr, i0);
      p1.fromBufferAttribute(posAttr, i1);
      p2.fromBufferAttribute(posAttr, i2);
      e1.subVectors(p1, p0);
      e2.subVectors(p2, p0);
      cross.crossVectors(e1, e2);
      const area3d = 0.5 * cross.length();
      if (!(area3d > 1e-8)) {
        continue;
      }

      const u0 = uvAttr.getX(i0);
      const v0 = uvAttr.getY(i0);
      const u1 = uvAttr.getX(i1);
      const v1 = uvAttr.getY(i1);
      const u2 = uvAttr.getX(i2);
      const v2 = uvAttr.getY(i2);
      if (
        !Number.isFinite(u0) ||
        !Number.isFinite(v0) ||
        !Number.isFinite(u1) ||
        !Number.isFinite(v1) ||
        !Number.isFinite(u2) ||
        !Number.isFinite(v2)
      ) {
        continue;
      }

      const areaUv =
        0.5 * Math.abs((u1 - u0) * (v2 - v0) - (v1 - v0) * (u2 - u0));
      if (!(areaUv > 1e-12)) {
        continue;
      }

      const density = Math.sqrt(areaUv / area3d);
      if (Number.isFinite(density)) {
        densities.push(density);
      }
    }

    if (densities.length > 0) {
      densities.sort((a, b) => a - b);
      const mid = Math.floor(densities.length / 2);
      medianUvPerMeter =
        densities.length % 2 === 1
          ? densities[mid]
          : 0.5 * (densities[mid - 1] + densities[mid]);
    }
  }

  const isUnnormalizedCadScale =
    !isDegenerate &&
    medianUvPerMeter > 25 &&
    (Math.max(spanU, spanV) > 25 || maxAbsCoord > 50);

  const result: MeshUvMetrics = {
    minU,
    maxU,
    minV,
    maxV,
    spanU,
    spanV,
    maxAbsCoord,
    medianUvPerMeter,
    isDegenerate,
    isUnnormalizedCadScale,
  };
  meshUvMetricsCache.set(geometry, result);
  return result;
}

/**
 * Normalizes unnormalized CAD/millimeter UVs onto metric tile space (`1 UV = tileWidthMeters`)
 * while preserving the mesh's existing continuous UV unwrap layout.
 */
export function createMetricNormalizedUvGeometry(
  geometry: THREE.BufferGeometry,
  metrics: MeshUvMetrics,
  options?: { tileWidthMeters?: number; tileHeightMeters?: number },
): THREE.BufferGeometry {
  const cloned = geometry.clone();
  if (cloned.attributes.tangent) {
    cloned.deleteAttribute("tangent");
  }

  const uvAttr = cloned.attributes.uv;
  if (!uvAttr || uvAttr.count === 0) {
    return cloned;
  }

  const tileWidth = Math.max(options?.tileWidthMeters ?? 1.0, 1e-4);
  const tileHeight = Math.max(options?.tileHeightMeters ?? 1.0, 1e-4);
  const density = Math.max(metrics.medianUvPerMeter, 1e-4);
  const denomU = density * tileWidth;
  const denomV = density * tileHeight;

  const uvs = new Float32Array(uvAttr.count * 2);
  for (let i = 0; i < uvAttr.count; i += 1) {
    const rawU = uvAttr.getX(i);
    const rawV = uvAttr.getY(i);
    const u = Number.isFinite(rawU) ? (rawU - metrics.minU) / denomU : 0;
    const v = Number.isFinite(rawV) ? (rawV - metrics.minV) / denomV : 0;
    uvs[i * 2] = Number.isFinite(u) ? u : 0;
    uvs[i * 2 + 1] = Number.isFinite(v) ? v : 0;
  }

  cloned.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return cloned;
}

export interface UvTransformValues {
  scaleU: number;
  scaleV: number;
  totalRotationRad: number;
}

type MaterialUpdateListener = () => void;

export interface MaterialResolverOptions {
  loadTexture?: (url: string) => Promise<THREE.Texture>;
}

/**
 * Snapshot cache preserving initial glTF materials prior to Tier 1 / Tier 3 overrides (`FR-010`).
 */
export const originalMaterialMap = new WeakMap<
  THREE.Mesh,
  THREE.Material | THREE.Material[]
>();

let fallbackGraySingleton: THREE.MeshStandardMaterial | null = null;

/**
 * Shared singleton material for parts without embedded `.glb` material and without linked finish (`FR-010`).
 */
export function getFallbackGrayMaterial(): THREE.MeshStandardMaterial {
  if (!fallbackGraySingleton) {
    fallbackGraySingleton = new THREE.MeshStandardMaterial({
      color: FALLBACK_GRAY_HEX,
      roughness: 0.72,
      metalness: 0.05,
    });
  }
  return fallbackGraySingleton;
}

/**
 * Captures initial `.glb` materials into `originalMaterialMap` without overwriting existing snapshots.
 */
export function captureOriginalMaterials(sceneRoot: THREE.Object3D): void {
  sceneRoot.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh === true) {
      const mesh = obj as THREE.Mesh;
      if (!originalMaterialMap.has(mesh)) {
        originalMaterialMap.set(mesh, mesh.material);
      }
    }
  });
}

function getCoordinateByAxis(
  vec: { x: number; y: number; z: number },
  axis: LocalAxis,
): number {
  switch (axis) {
    case "x":
      return vec.x;
    case "y":
      return vec.y;
    case "z":
      return vec.z;
  }
}

/**
 * Generates deterministic planar/triplanar box UVs on a cloned `BufferGeometry` when CAD meshes
 * lack `geometry.attributes.uv` or when physical metric planar projection is enabled.
 */
export function createBoxProjectedGeometry(
  geometry: THREE.BufferGeometry,
  orientationInput?: GrainOrientationResult,
  options?: BoxProjectionOptions,
): THREE.BufferGeometry {
  const cloned = geometry.clone();
  cloned.computeBoundingBox();
  if (cloned.attributes.tangent) {
    cloned.deleteAttribute("tangent");
  }

  const orientation = orientationInput ?? computeGrainOrientation(cloned);
  const posAttr = cloned.attributes.position;
  if (!posAttr || posAttr.count === 0) {
    cloned.setAttribute(
      "uv",
      new THREE.BufferAttribute(new Float32Array(0), 2),
    );
    return cloned;
  }

  if (!cloned.attributes.normal) {
    cloned.computeVertexNormals();
  }
  const normalAttr = cloned.attributes.normal;

  const box = cloned.boundingBox ?? new THREE.Box3();
  const minVec = box.min;
  const maxVec = box.max;
  const extents = {
    x: Math.max(maxVec.x - minVec.x, 1e-6),
    y: Math.max(maxVec.y - minVec.y, 1e-6),
    z: Math.max(maxVec.z - minVec.z, 1e-6),
  };

  const isMetric = options?.mode === "metric";
  const tileWidth = Math.max(options?.tileWidthMeters ?? 1.0, 1e-4);
  const tileHeight = Math.max(options?.tileHeightMeters ?? 1.0, 1e-4);

  const L = orientation.longestAxis;
  const W = orientation.secondLongestAxis;
  const T = orientation.shortestAxis;

  const uvs = new Float32Array(posAttr.count * 2);

  for (let i = 0; i < posAttr.count; i += 1) {
    const px = posAttr.getX(i);
    const py = posAttr.getY(i);
    const pz = posAttr.getZ(i);

    const nx = normalAttr ? Math.abs(normalAttr.getX(i)) : 0;
    const ny = normalAttr ? Math.abs(normalAttr.getY(i)) : 1;
    const nz = normalAttr ? Math.abs(normalAttr.getZ(i)) : 0;

    let dominantAxis: LocalAxis = "y";
    if (nx >= ny && nx >= nz) {
      dominantAxis = "x";
    } else if (nz >= ny && nz >= nx) {
      dominantAxis = "z";
    }

    // Map U along longestAxis whenever the face plane contains it so wood grain tracks `comprimento`.
    let uAxis: LocalAxis;
    let vAxis: LocalAxis;
    if (dominantAxis === T) {
      uAxis = L;
      vAxis = W;
    } else if (dominantAxis === W) {
      uAxis = L;
      vAxis = T;
    } else {
      uAxis = W;
      vAxis = T;
    }

    const pos = { x: px, y: py, z: pz };
    const uDenom = isMetric ? tileWidth : extents[uAxis];
    const vDenom = isMetric ? tileHeight : extents[vAxis];
    const u =
      (getCoordinateByAxis(pos, uAxis) - getCoordinateByAxis(minVec, uAxis)) /
      uDenom;
    const v =
      (getCoordinateByAxis(pos, vAxis) - getCoordinateByAxis(minVec, vAxis)) /
      vDenom;

    uvs[i * 2] = Number.isFinite(u) ? u : 0;
    uvs[i * 2 + 1] = Number.isFinite(v) ? v : 0;
  }

  cloned.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  return cloned;
}

function adjustHexColor(hex: string, delta: number): string {
  const color = new THREE.Color(hex);
  const target = new THREE.Color(delta >= 0 ? 0xffffff : 0x000000);
  color.lerp(target, Math.min(1, Math.abs(delta)));
  return `#${color.getHexString()}`;
}

function createProceduralCanvasTexture(
  kind: "madeira_grain" | "madeira_isotropic" | "tecido" | "micro_bump",
  corHex: string,
  grainContrast: number,
  rotationRad: number,
  scaleU = 1,
  scaleV = 1,
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") {
    return null;
  }

  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }

  const contrast = Math.min(1, Math.max(0, grainContrast));

  if (kind === "madeira_grain") {
    ctx.fillStyle = corHex;
    ctx.fillRect(0, 0, size, size);

    const darkTone = adjustHexColor(corHex, -0.28 * (0.35 + contrast));
    const lightTone = adjustHexColor(corHex, 0.16 * (0.35 + contrast));

    for (let y = 0; y < size; y += 4) {
      const wave = Math.sin((y / size) * Math.PI * 10) * 3;
      ctx.strokeStyle = y % 8 === 0 ? darkTone : lightTone;
      ctx.lineWidth = y % 12 === 0 ? 1.8 : 0.9;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size * 0.5, y + wave);
      ctx.lineTo(size, y);
      ctx.stroke();
    }
  } else if (kind === "madeira_isotropic") {
    ctx.fillStyle = corHex;
    ctx.fillRect(0, 0, size, size);
    const speckleDark = adjustHexColor(corHex, -0.18 * (0.3 + contrast));
    const speckleLight = adjustHexColor(corHex, 0.12 * (0.3 + contrast));
    for (let y = 0; y < size; y += 8) {
      for (let x = 0; x < size; x += 8) {
        const hash = (x * 73856093) ^ (y * 19349663);
        ctx.fillStyle = hash % 2 === 0 ? speckleDark : speckleLight;
        ctx.fillRect(x, y, 3, 3);
      }
    }
  } else if (kind === "tecido") {
    ctx.fillStyle = corHex;
    ctx.fillRect(0, 0, size, size);
    const warpTone = adjustHexColor(corHex, -0.22 * (0.3 + contrast));
    const weftTone = adjustHexColor(corHex, 0.18 * (0.3 + contrast));

    for (let i = 0; i < size; i += 6) {
      ctx.fillStyle = warpTone;
      ctx.fillRect(0, i, size, 2);
      ctx.fillStyle = weftTone;
      ctx.fillRect(i, 0, 1.5, size);
    }
  } else {
    // micro_bump
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, size, size);
    for (let y = 0; y < size; y += 4) {
      for (let x = 0; x < size; x += 4) {
        const val = 108 + (((x * 31 + y * 17) % 5) * 10);
        ctx.fillStyle = `rgb(${val}, ${val}, ${val})`;
        ctx.fillRect(x, y, 2, 2);
      }
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  if (kind !== "micro_bump") {
    texture.colorSpace = THREE.SRGBColorSpace;
  }
  texture.center.set(0.5, 0.5);
  texture.repeat.set(scaleU, scaleV);
  texture.rotation = rotationRad;
  texture.anisotropy = resolveAnisotropy();
  texture.needsUpdate = true;
  return texture;
}

function toThreeWrapping(mode: "repeat" | "clamp" | "mirror"): THREE.Wrapping {
  switch (mode) {
    case "clamp":
      return THREE.ClampToEdgeWrapping;
    case "mirror":
      return THREE.MirroredRepeatWrapping;
    default:
      return THREE.RepeatWrapping;
  }
}

export function resolveUvTransform(
  atributos: PecaAtributosResponse,
  orientation?: GrainOrientationResult,
): UvTransformValues {
  const pbr = atributos.acabamento.material_pbr;
  const rawU = (pbr?.default_scale_u ?? 1) * (atributos.escala_textura_u ?? 1);
  const rawV = (pbr?.default_scale_v ?? 1) * (atributos.escala_textura_v ?? 1);
  const scaleU = Number.isFinite(rawU) ? Math.max(0.05, Math.min(100, rawU)) : 1;
  const scaleV = Number.isFinite(rawV) ? Math.max(0.05, Math.min(100, rawV)) : 1;

  const isUsdzOnlyNonDirectional =
    atributos.acabamento.categoria !== "madeira" &&
    atributos.acabamento.categoria !== "tecido";
  const baseOrientationRad = isUsdzOnlyNonDirectional
    ? 0
    : (orientation?.totalAngleRad ?? 0);
  const extraDeg =
    (atributos.acabamento.rotacao_padrao_graus ?? 0) +
    (pbr?.default_rotation_graus ?? 0) +
    (atributos.rotacao_textura_graus ?? 0);
  const totalRotationRad =
    baseOrientationRad +
    THREE.MathUtils.degToRad(Number.isFinite(extraDeg) ? extraDeg : 0);

  return { scaleU, scaleV, totalRotationRad };
}

function buildParamsHash(params: ParametrosVisuais | null | undefined): string {
  if (!params) {
    return "default";
  }
  return `${params.roughness ?? ""}:${params.metalness ?? ""}:${params.grain_contrast ?? ""}`;
}

function buildOrientacaoKey(
  acabamento: AcabamentoSummary,
  atributos: PecaAtributosResponse,
  orientation: GrainOrientationResult | undefined,
  uvTransform: UvTransformValues,
): string {
  const uvSuffix = `${uvTransform.scaleU.toFixed(4)}:${uvTransform.scaleV.toFixed(4)}:${uvTransform.totalRotationRad.toFixed(4)}`;
  if (acabamento.categoria === "madeira") {
    return `${atributos.sentido_veio ?? "comprimento"}:${atributos.angulo_veio_graus ?? 0}:${orientation ? orientation.totalAngleRad.toFixed(4) : "0"}:${uvSuffix}`;
  }
  if (acabamento.categoria === "tecido") {
    return `${atributos.sentido_trama ?? "padrao"}:${orientation ? orientation.totalAngleRad.toFixed(4) : "0"}:${uvSuffix}`;
  }
  if (acabamento.categoria === "laca") {
    return `${acabamento.brilho ?? "acetinado"}:${uvSuffix}`;
  }
  return `${acabamento.textura ?? "lisa"}:${uvSuffix}`;
}

export interface ResolveMaterialResult {
  tier: 1 | 2 | 3;
  material: THREE.Material | THREE.Material[];
  usedUvFallback: boolean;
  orientation?: GrainOrientationResult;
}

/**
 * Deterministic 3-tier PBR material lifecycle manager (`materialResolver.ts`):
 * - Tier 1: Catalog finish (`CanvasTexture` wood/fabric, physical lacquer, electrostatic paint)
 * - Tier 2: Embedded `.glb` material restored via `originalMaterialMap`
 * - Tier 3: Shared neutral gray `#9CA3AF` singleton (`FR-010`)
 */
export class MaterialResolver {
  private readonly materialCache = new Map<string, THREE.Material>();
  private readonly textureCache = new Map<string, THREE.CanvasTexture>();
  private readonly baseImageTextureCache = new Map<string, THREE.Texture>();
  private readonly uvTextureCloneCache = new Map<string, THREE.Texture>();
  private readonly pendingTextureLoads = new Map<
    string,
    Promise<THREE.Texture | null>
  >();
  private readonly listeners = new Set<MaterialUpdateListener>();
  private readonly textureLoaderFn: (url: string) => Promise<THREE.Texture>;
  private readonly originalGeometryMap = new WeakMap<
    THREE.Mesh,
    THREE.BufferGeometry
  >();
  private readonly meshDerivedKey = new WeakMap<THREE.Mesh, string>();
  private readonly derivedGeometryCache = new Map<
    string,
    { geometry: THREE.BufferGeometry; refs: number }
  >();

  constructor(options?: MaterialResolverOptions) {
    this.textureLoaderFn =
      options?.loadTexture ??
      ((url: string) => {
        const loader = new THREE.TextureLoader();
        return loader.loadAsync(url);
      });
  }

  subscribe(listener: MaterialUpdateListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  captureOriginals(sceneRoot: THREE.Object3D): void {
    sceneRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh === true) {
        const mesh = obj as THREE.Mesh;
        if (!originalMaterialMap.has(mesh)) {
          originalMaterialMap.set(mesh, mesh.material);
        }
        if (!this.originalGeometryMap.has(mesh) && mesh.geometry) {
          this.originalGeometryMap.set(mesh, mesh.geometry);
        }
      }
    });
  }

  private ensureOrigSnapshot(mesh: THREE.Mesh): THREE.BufferGeometry {
    if (!originalMaterialMap.has(mesh)) {
      originalMaterialMap.set(mesh, mesh.material);
    }
    if (!this.originalGeometryMap.has(mesh) && mesh.geometry) {
      this.originalGeometryMap.set(mesh, mesh.geometry);
    }
    return this.originalGeometryMap.get(mesh) ?? mesh.geometry;
  }

  /**
   * Aponta `mesh.geometry` para uma geometria derivada compartilhada (UV fallback) com
   * contagem de referencias, ou restaura a original quando `key === null`.
   * A geometria so recebe `dispose()` quando a ultima mesh que a usa a libera.
   */
  private setDerivedGeometry(
    mesh: THREE.Mesh,
    origGeometry: THREE.BufferGeometry,
    key: string | null,
    factory?: () => THREE.BufferGeometry,
  ): void {
    const current = this.meshDerivedKey.get(mesh);
    if (current === key) {
      if (key) {
        const entry = this.derivedGeometryCache.get(key);
        if (entry && mesh.geometry !== entry.geometry) {
          mesh.geometry = entry.geometry;
        }
      } else if (mesh.geometry !== origGeometry) {
        mesh.geometry = origGeometry;
      }
      return;
    }

    if (current) {
      const entry = this.derivedGeometryCache.get(current);
      if (entry) {
        entry.refs -= 1;
        if (entry.refs <= 0) {
          entry.geometry.dispose();
          this.derivedGeometryCache.delete(current);
        }
      }
      this.meshDerivedKey.delete(mesh);
    }

    if (key && factory) {
      let entry = this.derivedGeometryCache.get(key);
      if (!entry) {
        entry = { geometry: factory(), refs: 0 };
        this.derivedGeometryCache.set(key, entry);
      }
      entry.refs += 1;
      this.meshDerivedKey.set(mesh, key);
      mesh.geometry = entry.geometry;
    } else {
      mesh.geometry = origGeometry;
    }
  }

  private restoreOriginalGeometry(mesh: THREE.Mesh): void {
    const origGeo = this.originalGeometryMap.get(mesh) ?? mesh.geometry;
    this.setDerivedGeometry(mesh, origGeo, null);
  }

  /** Libera as referencias de geometria derivada de uma cena clonada removida do Configurador. */
  releaseScene(sceneRoot: THREE.Object3D): void {
    sceneRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh === true) {
        this.restoreOriginalGeometry(obj as THREE.Mesh);
      }
    });
  }

  private getOrCreateTexture(
    key: string,
    factory: () => THREE.CanvasTexture | null,
  ): THREE.CanvasTexture | null {
    const existing = this.textureCache.get(key);
    if (existing) {
      return existing;
    }
    const created = factory();
    if (created) {
      this.textureCache.set(key, created);
    }
    return created;
  }

  private loadBaseTexture(url: string): Promise<THREE.Texture | null> {
    const cached = this.baseImageTextureCache.get(url);
    if (cached) {
      return Promise.resolve(cached);
    }
    const existingPending = this.pendingTextureLoads.get(url);
    if (existingPending) {
      return existingPending;
    }

    const promise = this.textureLoaderFn(url)
      .then((loaded) => {
        this.baseImageTextureCache.set(url, loaded);
        return loaded;
      })
      .catch(() => null)
      .finally(() => {
        this.pendingTextureLoads.delete(url);
      });

    this.pendingTextureLoads.set(url, promise);
    return promise;
  }

  private getUvTextureClone(
    resolvedUrl: string,
    baseTex: THREE.Texture,
    channel: string,
    mapAsset: MaterialPbrMapAsset,
    uvTransform: UvTransformValues,
  ): THREE.Texture {
    const cloneKey = `${resolvedUrl}|${channel}|${uvTransform.scaleU.toFixed(4)}:${uvTransform.scaleV.toFixed(4)}:${uvTransform.totalRotationRad.toFixed(4)}|${mapAsset.wrap_s}:${mapAsset.wrap_t}|${mapAsset.color_space}`;
    const existing = this.uvTextureCloneCache.get(cloneKey);
    if (existing) {
      return existing;
    }

    const cloned = baseTex.clone();
    cloned.wrapS = toThreeWrapping(mapAsset.wrap_s);
    cloned.wrapT = toThreeWrapping(mapAsset.wrap_t);
    cloned.colorSpace =
      mapAsset.color_space === "srgb"
        ? THREE.SRGBColorSpace
        : THREE.NoColorSpace;
    cloned.center.set(0.5, 0.5);
    cloned.repeat.set(uvTransform.scaleU, uvTransform.scaleV);
    cloned.rotation = uvTransform.totalRotationRad;
    cloned.anisotropy = resolveAnisotropy();
    if (channel === "aoMap" || channel === "ormMap") {
      cloned.channel = 0;
    }
    cloned.needsUpdate = true;
    this.uvTextureCloneCache.set(cloneKey, cloned);
    return cloned;
  }

  private assignTextureChannel(
    material: THREE.MeshStandardMaterial,
    channel: string,
    texture: THREE.Texture,
  ): void {
    const physical = (material as THREE.MeshPhysicalMaterial).isMeshPhysicalMaterial
      ? (material as THREE.MeshPhysicalMaterial)
      : null;
    switch (channel) {
      case "ormMap":
        // R=AO, G=Roughness, B=Metalness: uma unica textura/upload para 3 canais.
        texture.channel = 0;
        material.aoMap = texture;
        material.roughnessMap = texture;
        material.metalnessMap = texture;
        break;
      case "map":
        material.map = texture;
        material.color.set("#FFFFFF");
        break;
      case "normalMap":
        material.normalMap = texture;
        break;
      case "roughnessMap":
        material.roughnessMap = texture;
        break;
      case "metalnessMap":
        material.metalnessMap = texture;
        break;
      case "aoMap":
        texture.channel = 0;
        material.aoMap = texture;
        break;
      case "clearcoatMap":
        if (!physical) return;
        physical.clearcoatMap = texture;
        break;
      case "clearcoatRoughnessMap":
        if (!physical) return;
        physical.clearcoatRoughnessMap = texture;
        break;
      case "emissiveMap":
        material.emissiveMap = texture;
        material.emissive.set("#FFFFFF");
        break;
      case "alphaMap":
        material.alphaMap = texture;
        material.transparent = true;
        break;
      default:
        return;
    }
    material.needsUpdate = true;
  }

  private getOrCreateUsdzTier1Material(
    atributos: PecaAtributosResponse,
    cacheKey: string,
    uvTransform: UvTransformValues,
  ): THREE.Material {
    const acabamento = atributos.acabamento;
    const pbr = acabamento.material_pbr!;
    const params = acabamento.parametros_visuais;
    const scalars = pbr.scalars ?? {};
    const maps = pbr.maps ?? {};

    const hasMap = Boolean(maps.map);
    const hasOrm = Boolean(maps.ormMap);
    const baseHex = scalars.diffuse_hex ?? acabamento.cor_hex;
    const opacity = scalars.opacity ?? 1;

    // MeshPhysicalMaterial so quando ha clearcoat; Standard e bem mais barato no fragment shader.
    const needsPhysical =
      (scalars.clearcoat ?? 0) > 0 ||
      Boolean(maps.clearcoatMap) ||
      Boolean(maps.clearcoatRoughnessMap);
    const baseParams = {
      color: hasMap ? "#FFFFFF" : baseHex,
      roughness:
        params?.roughness ??
        scalars.roughness ??
        (maps.roughnessMap || hasOrm ? 1.0 : 0.65),
      metalness:
        params?.metalness ??
        scalars.metalness ??
        (maps.metalnessMap || hasOrm ? 1.0 : 0.05),
      transparent: opacity < 1 || Boolean(maps.alphaMap),
      opacity,
      emissive: scalars.emissive_hex
        ? new THREE.Color(scalars.emissive_hex)
        : maps.emissiveMap
          ? new THREE.Color("#FFFFFF")
          : new THREE.Color("#000000"),
    };
    const material: THREE.MeshStandardMaterial = needsPhysical
      ? new THREE.MeshPhysicalMaterial({
          ...baseParams,
          clearcoat: scalars.clearcoat ?? 0,
          clearcoatRoughness: scalars.clearcoat_roughness ?? 0.2,
          ior: scalars.ior ?? 1.5,
        })
      : new THREE.MeshStandardMaterial(baseParams);

    for (const [channel, mapAsset] of Object.entries(maps)) {
      // Com ORM, os mapas separados de AO/roughness/metalness sao ignorados (evita 3 uploads).
      if (
        hasOrm &&
        (channel === "aoMap" || channel === "roughnessMap" || channel === "metalnessMap")
      ) {
        continue;
      }
      const resolvedUrl = resolveApiUrl(mapAsset.url);
      const baseCached = this.baseImageTextureCache.get(resolvedUrl);
      if (baseCached) {
        const uvClone = this.getUvTextureClone(
          resolvedUrl,
          baseCached,
          channel,
          mapAsset,
          uvTransform,
        );
        this.assignTextureChannel(material, channel, uvClone);
      } else {
        void this.loadBaseTexture(resolvedUrl).then((loaded) => {
          if (!loaded) {
            return;
          }
          // Skip if material was already disposed
          if (this.materialCache.get(cacheKey) !== material) {
            return;
          }
          const uvClone = this.getUvTextureClone(
            resolvedUrl,
            loaded,
            channel,
            mapAsset,
            uvTransform,
          );
          this.assignTextureChannel(material, channel, uvClone);
          this.notifyListeners();
        });
      }
    }

    this.materialCache.set(cacheKey, material);
    return material;
  }

  private getOrCreateTier1Material(
    atributos: PecaAtributosResponse,
    orientation?: GrainOrientationResult,
  ): THREE.Material {
    const acabamento = atributos.acabamento;
    const uvTransform = resolveUvTransform(atributos, orientation);
    const orientacaoKey = buildOrientacaoKey(
      acabamento,
      atributos,
      orientation,
      uvTransform,
    );
    const paramsHash = buildParamsHash(acabamento.parametros_visuais);
    const usdzVer = acabamento.possui_material_usdz
      ? `|usdz:v${acabamento.material_usdz_versao ?? 0}`
      : "";
    const cacheKey = `${acabamento.id}|${acabamento.cor_hex}|${acabamento.categoria}|${orientacaoKey}|${paramsHash}${usdzVer}`;

    const cached = this.materialCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    if (acabamento.possui_material_usdz && acabamento.material_pbr) {
      return this.getOrCreateUsdzTier1Material(
        atributos,
        cacheKey,
        uvTransform,
      );
    }

    const params = acabamento.parametros_visuais;
    const grainContrast = params?.grain_contrast ?? 0.45;
    let material: THREE.Material;

    switch (acabamento.categoria) {
      case "madeira": {
        const isDirectional = atributos.sentido_veio !== "nao_aplica";
        const texKind = isDirectional
          ? "madeira_grain"
          : "madeira_isotropic";
        const tex = this.getOrCreateTexture(
          `${cacheKey}|tex`,
          () =>
            createProceduralCanvasTexture(
              texKind,
              acabamento.cor_hex,
              grainContrast,
              uvTransform.totalRotationRad,
              uvTransform.scaleU,
              uvTransform.scaleV,
            ),
        );
        material = new THREE.MeshStandardMaterial({
          map: tex ?? undefined,
          color: tex ? "#FFFFFF" : acabamento.cor_hex,
          roughness:
            params?.roughness ?? (isDirectional ? 0.65 : 0.78),
          metalness: params?.metalness ?? 0.04,
        });
        break;
      }

      case "laca": {
        const defaultRoughness =
          acabamento.brilho === "fosco"
            ? 0.85
            : acabamento.brilho === "brilho"
              ? 0.12
              : 0.42;
        const clearcoat =
          acabamento.brilho === "brilho"
            ? 0.7
            : acabamento.brilho === "acetinado"
              ? 0.25
              : 0;
        const lacaBase = {
          color: acabamento.cor_hex,
          roughness: params?.roughness ?? defaultRoughness,
          metalness: params?.metalness ?? 0.05,
        };
        material =
          clearcoat > 0
            ? new THREE.MeshPhysicalMaterial({
                ...lacaBase,
                clearcoat,
                clearcoatRoughness: acabamento.brilho === "brilho" ? 0.1 : 0.35,
              })
            : new THREE.MeshStandardMaterial(lacaBase);
        break;
      }

      case "pintura_eletrostatica": {
        const isMicro = acabamento.textura === "microtexturizada";
        const bumpMap = isMicro
          ? this.getOrCreateTexture(
              `${cacheKey}|bump`,
              () =>
                createProceduralCanvasTexture(
                  "micro_bump",
                  acabamento.cor_hex,
                  grainContrast,
                  uvTransform.totalRotationRad,
                  uvTransform.scaleU,
                  uvTransform.scaleV,
                ),
            )
          : null;
        material = new THREE.MeshStandardMaterial({
          color: acabamento.cor_hex,
          metalness: params?.metalness ?? 0.35,
          roughness: params?.roughness ?? (isMicro ? 0.62 : 0.38),
          bumpMap: bumpMap ?? undefined,
          bumpScale: isMicro ? 0.015 : 0,
        });
        break;
      }

      case "tecido": {
        const tex = this.getOrCreateTexture(
          `${cacheKey}|tex`,
          () =>
            createProceduralCanvasTexture(
              "tecido",
              acabamento.cor_hex,
              grainContrast,
              uvTransform.totalRotationRad,
              uvTransform.scaleU,
              uvTransform.scaleV,
            ),
        );
        material = new THREE.MeshStandardMaterial({
          map: tex ?? undefined,
          color: tex ? "#FFFFFF" : acabamento.cor_hex,
          roughness: params?.roughness ?? 0.9,
          metalness: params?.metalness ?? 0.0,
        });
        break;
      }
    }

    this.materialCache.set(cacheKey, material);
    return material;
  }

  applyMaterialToMesh(
    mesh: THREE.Mesh,
    peca: PecaResponse | null | undefined,
  ): ResolveMaterialResult {
    const origGeometry = this.ensureOrigSnapshot(mesh);

    if (peca && peca.atributos !== null) {
      const acabamento = peca.atributos.acabamento;
      const categoria = acabamento.categoria;
      const hasUsdz = Boolean(
        acabamento.possui_material_usdz && acabamento.material_pbr,
      );
      const needsTexturedUv =
        categoria === "madeira" || categoria === "tecido" || hasUsdz;

      let orientation: GrainOrientationResult | undefined;
      let usedUvFallback = false;

      if (needsTexturedUv) {
        orientation = computeGrainOrientation(origGeometry, {
          sentido_veio: peca.atributos.sentido_veio,
          angulo_veio_graus: peca.atributos.angulo_veio_graus,
          sentido_trama: peca.atributos.sentido_trama,
        });

        const existingUv = origGeometry.attributes?.uv;
        const forcePlanar = Boolean(peca.atributos.usar_projecao_planar);
        const uvMetrics = computeMeshUvMetrics(origGeometry);
        const pbr = acabamento.material_pbr;
        const tileWidthMeters = (pbr?.tile_width_mm ?? 1000) / 1000;
        const tileHeightMeters = (pbr?.tile_height_mm ?? 1000) / 1000;

        if (
          !existingUv ||
          existingUv.count === 0 ||
          forcePlanar ||
          uvMetrics.isDegenerate
        ) {
          const tileKey = `${tileWidthMeters.toFixed(4)}:${tileHeightMeters.toFixed(4)}`;
          const metricMode = hasUsdz || forcePlanar;
          this.setDerivedGeometry(
            mesh,
            origGeometry,
            `${origGeometry.uuid}|box|${metricMode ? `metric:${tileKey}` : "norm"}`,
            () =>
              createBoxProjectedGeometry(
                origGeometry,
                orientation,
                metricMode
                  ? {
                      mode: "metric",
                      tileWidthMeters,
                      tileHeightMeters,
                    }
                  : undefined,
              ),
          );
          usedUvFallback = true;
        } else if (uvMetrics.isUnnormalizedCadScale) {
          this.setDerivedGeometry(
            mesh,
            origGeometry,
            `${origGeometry.uuid}|cad|${tileWidthMeters.toFixed(4)}:${tileHeightMeters.toFixed(4)}`,
            () =>
              createMetricNormalizedUvGeometry(origGeometry, uvMetrics, {
                tileWidthMeters,
                tileHeightMeters,
              }),
          );
          usedUvFallback = true;
        } else {
          this.restoreOriginalGeometry(mesh);
        }
      } else {
        this.restoreOriginalGeometry(mesh);
      }

      const material = this.getOrCreateTier1Material(
        peca.atributos,
        orientation,
      );
      mesh.material = material;

      return {
        tier: 1,
        material,
        usedUvFallback,
        orientation,
      };
    }

    // Tier 2 / Tier 3 both revert any UV-fallback cloned geometry back to the original BufferGeometry
    this.restoreOriginalGeometry(mesh);

    if (!peca || peca.tem_material_glb) {
      const origMaterial = originalMaterialMap.get(mesh) ?? mesh.material;
      mesh.material = origMaterial;
      return {
        tier: 2,
        material: origMaterial,
        usedUvFallback: false,
      };
    }

    const fallback = getFallbackGrayMaterial();
    mesh.material = fallback;
    return {
      tier: 3,
      material: fallback,
      usedUvFallback: false,
    };
  }

  applyMaterialsToScene(
    sceneRoot: THREE.Object3D,
    meshToNodeName: MeshNodeLookup,
    pecasByNodeName: PecaLookup,
  ): void {
    this.captureOriginals(sceneRoot);

    sceneRoot.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh !== true) {
        return;
      }
      const mesh = obj as THREE.Mesh;
      const nodeName = meshToNodeName.get(mesh);
      if (!nodeName) {
        return;
      }

      const peca =
        pecasByNodeName instanceof Map ||
        typeof (pecasByNodeName as Map<string, PecaResponse>).get ===
          "function"
          ? (pecasByNodeName as ReadonlyMap<string, PecaResponse>).get(nodeName)
          : (pecasByNodeName as Record<string, PecaResponse>)[nodeName];

      this.applyMaterialToMesh(mesh, peca);
    });
  }

  get cacheStats(): {
    materials: number;
    textures: number;
    clonedGeometries: number;
  } {
    return {
      materials: this.materialCache.size,
      textures: this.textureCache.size,
      clonedGeometries: this.derivedGeometryCache.size,
    };
  }

  /**
   * Releases all cached Tier 1 `CanvasTexture`s, procedural materials, and UV-fallback
   * cloned geometries from GPU memory while keeping `originalMaterialMap` intact.
   */
  dispose(): void {
    for (const texture of this.textureCache.values()) {
      texture.dispose();
    }
    this.textureCache.clear();

    for (const texture of this.uvTextureCloneCache.values()) {
      texture.dispose();
    }
    this.uvTextureCloneCache.clear();

    for (const texture of this.baseImageTextureCache.values()) {
      texture.dispose();
    }
    this.baseImageTextureCache.clear();
    this.pendingTextureLoads.clear();

    for (const material of this.materialCache.values()) {
      material.dispose();
    }
    this.materialCache.clear();

    for (const entry of this.derivedGeometryCache.values()) {
      entry.geometry.dispose();
    }
    this.derivedGeometryCache.clear();
  }
}

export const defaultMaterialResolver = new MaterialResolver();
