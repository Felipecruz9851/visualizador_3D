import * as THREE from "three";
import type {
  AcabamentoSummary,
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

export const FALLBACK_GRAY_HEX = "#9CA3AF";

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
 * lack `geometry.attributes.uv` (`ui-stitch-layout.md` §5.3).
 */
export function createBoxProjectedGeometry(
  geometry: THREE.BufferGeometry,
  orientationInput?: GrainOrientationResult,
): THREE.BufferGeometry {
  const cloned = geometry.clone();
  cloned.computeBoundingBox();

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
    const u =
      (getCoordinateByAxis(pos, uAxis) - getCoordinateByAxis(minVec, uAxis)) /
      extents[uAxis];
    const v =
      (getCoordinateByAxis(pos, vAxis) - getCoordinateByAxis(minVec, vAxis)) /
      extents[vAxis];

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
  texture.rotation = rotationRad;
  texture.needsUpdate = true;
  return texture;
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
): string {
  if (acabamento.categoria === "madeira") {
    return `${atributos.sentido_veio ?? "comprimento"}:${atributos.angulo_veio_graus ?? 0}:${orientation ? orientation.totalAngleRad.toFixed(4) : "0"}`;
  }
  if (acabamento.categoria === "tecido") {
    return `${atributos.sentido_trama ?? "padrao"}:${orientation ? orientation.totalAngleRad.toFixed(4) : "0"}`;
  }
  if (acabamento.categoria === "laca") {
    return acabamento.brilho ?? "acetinado";
  }
  return acabamento.textura ?? "lisa";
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
  private readonly originalGeometryMap = new WeakMap<
    THREE.Mesh,
    THREE.BufferGeometry
  >();
  private readonly clonedGeometryMap = new WeakMap<
    THREE.Mesh,
    THREE.BufferGeometry
  >();
  private readonly clonedGeometries = new Set<THREE.BufferGeometry>();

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

  private restoreOriginalGeometry(mesh: THREE.Mesh): void {
    const origGeo = this.originalGeometryMap.get(mesh);
    const cloned = this.clonedGeometryMap.get(mesh);
    if (origGeo && mesh.geometry !== origGeo) {
      mesh.geometry = origGeo;
    }
    if (cloned) {
      cloned.dispose();
      this.clonedGeometries.delete(cloned);
      this.clonedGeometryMap.delete(mesh);
    }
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

  private getOrCreateTier1Material(
    atributos: PecaAtributosResponse,
    orientation?: GrainOrientationResult,
  ): THREE.Material {
    const acabamento = atributos.acabamento;
    const orientacaoKey = buildOrientacaoKey(
      acabamento,
      atributos,
      orientation,
    );
    const paramsHash = buildParamsHash(acabamento.parametros_visuais);
    const cacheKey = `${acabamento.id}|${acabamento.cor_hex}|${acabamento.categoria}|${orientacaoKey}|${paramsHash}`;

    const cached = this.materialCache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const params = acabamento.parametros_visuais;
    const grainContrast = params?.grain_contrast ?? 0.45;
    let material: THREE.Material;

    switch (acabamento.categoria) {
      case "madeira": {
        const isDirectional = atributos.sentido_veio !== "nao_aplica";
        const rotationRad = orientation?.totalAngleRad ?? 0;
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
              rotationRad,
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
        material = new THREE.MeshPhysicalMaterial({
          color: acabamento.cor_hex,
          roughness: params?.roughness ?? defaultRoughness,
          metalness: params?.metalness ?? 0.05,
          clearcoat,
          clearcoatRoughness: acabamento.brilho === "brilho" ? 0.1 : 0.35,
        });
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
                  0,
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
        const rotationRad =
          atributos.sentido_trama === "rotacionado_90" ? Math.PI / 2 : 0;
        const tex = this.getOrCreateTexture(
          `${cacheKey}|tex`,
          () =>
            createProceduralCanvasTexture(
              "tecido",
              acabamento.cor_hex,
              grainContrast,
              rotationRad,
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
      const categoria = peca.atributos.acabamento.categoria;
      const needsTexturedUv =
        categoria === "madeira" || categoria === "tecido";

      let orientation: GrainOrientationResult | undefined;
      let usedUvFallback = false;

      if (needsTexturedUv) {
        orientation = computeGrainOrientation(origGeometry, {
          sentido_veio: peca.atributos.sentido_veio,
          angulo_veio_graus: peca.atributos.angulo_veio_graus,
          sentido_trama: peca.atributos.sentido_trama,
        });

        const existingUv = origGeometry.attributes?.uv;
        if (!existingUv || existingUv.count === 0) {
          this.restoreOriginalGeometry(mesh);
          const projected = createBoxProjectedGeometry(
            origGeometry,
            orientation,
          );
          this.clonedGeometryMap.set(mesh, projected);
          this.clonedGeometries.add(projected);
          mesh.geometry = projected;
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
      clonedGeometries: this.clonedGeometries.size,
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

    for (const material of this.materialCache.values()) {
      material.dispose();
    }
    this.materialCache.clear();

    for (const geometry of this.clonedGeometries) {
      geometry.dispose();
    }
    this.clonedGeometries.clear();
  }
}

export const defaultMaterialResolver = new MaterialResolver();
