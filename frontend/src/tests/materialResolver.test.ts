import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcabamentoSummary, PecaResponse } from "../api/types";
import { computeGrainOrientation } from "../three/grainOrientation";
import {
  FALLBACK_GRAY_HEX,
  MaterialResolver,
  computeMeshUvMetrics,
  createBoxProjectedGeometry,
  getFallbackGrayMaterial,
  originalMaterialMap,
} from "../three/materialResolver";

function makePecaWithAcabamento(
  acabamento: AcabamentoSummary | null,
  overrides: {
    tem_material_glb?: boolean;
    sentido_veio?: "comprimento" | "largura" | "nao_aplica" | null;
    angulo_veio_graus?: number | null;
    sentido_trama?: "padrao" | "rotacionado_90" | null;
  } = {},
): PecaResponse {
  return {
    id: "peca-1",
    modelo_id: "mod-1",
    node_name_3d: "Tampo",
    node_path_3d: "Cena/Tampo",
    rotulo_exibicao: "Tampo",
    codigo_peca_externo: null,
    dim_x: 1200,
    dim_y: 30,
    dim_z: 600,
    tem_material_glb: overrides.tem_material_glb ?? true,
    usa_cor_padrao_cinza: !(overrides.tem_material_glb ?? true) && !acabamento,
    cor_padrao_hex: "#9CA3AF",
    visivel_padrao: true,
    status_conciliacao: "ativa",
    observacoes: null,
    ordem_exibicao: 0,
    atributos: acabamento
      ? {
          id: "attr-1",
          peca_id: "peca-1",
          acabamento_id: acabamento.id,
          acabamento,
          sentido_veio: overrides.sentido_veio ?? null,
          angulo_veio_graus: overrides.angulo_veio_graus ?? null,
          sentido_trama: overrides.sentido_trama ?? null,
          observacao_visual: null,
          updated_at: "2026-11-26T00:00:00Z",
        }
      : null,
    created_at: "2026-11-26T00:00:00Z",
    updated_at: "2026-11-26T00:00:00Z",
  };
}

describe("grainOrientation & materialResolver", () => {
  let getContextSpy: { mockRestore: () => void };

  beforeEach(() => {
    const mockCtx = {
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 1,
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      clearRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D;

    getContextSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((contextId: string) =>
        contextId === "2d" ? mockCtx : null,
      );
  });

  afterEach(() => {
    getContextSpy.mockRestore();
  });

  it("computes longest and second-longest local axes ignoring world mesh rotation", () => {
    const legGeometry = new THREE.BoxGeometry(40, 720, 20);
    const legMesh = new THREE.Mesh(legGeometry);
    // Rotate strongly in world space; local Box3 must stay unaffected
    legMesh.rotation.set(Math.PI / 3, Math.PI / 4, Math.PI / 2);
    legMesh.updateMatrixWorld(true);

    const lengthwise = computeGrainOrientation(legMesh.geometry, {
      sentido_veio: "comprimento",
      angulo_veio_graus: 15,
    });
    expect(lengthwise.longestAxis).toBe("y");
    expect(lengthwise.secondLongestAxis).toBe("x");
    expect(lengthwise.shortestAxis).toBe("z");
    expect(lengthwise.baseAngleRad).toBe(0);
    expect(lengthwise.totalAngleRad).toBeCloseTo(
      THREE.MathUtils.degToRad(15),
    );
    expect(lengthwise.targetAxisVector.toArray()).toEqual([0, 1, 0]);

    const widthwise = computeGrainOrientation(legMesh.geometry, {
      sentido_veio: "largura",
      angulo_veio_graus: null,
    });
    expect(widthwise.baseAngleRad).toBeCloseTo(Math.PI / 2);
    expect(widthwise.targetAxisVector.toArray()).toEqual([1, 0, 0]);

    const nonDirectional = computeGrainOrientation(legMesh.geometry, {
      sentido_veio: "nao_aplica",
      angulo_veio_graus: 45,
    });
    expect(nonDirectional.isDirectional).toBe(false);
    expect(nonDirectional.totalAngleRad).toBe(0);
  });

  it("generates deterministic planar/triplanar UVs on cloned BufferGeometry for UV-less meshes", () => {
    const rawGeo = new THREE.BoxGeometry(1200, 30, 600);
    rawGeo.deleteAttribute("uv");
    expect(rawGeo.attributes.uv).toBeUndefined();

    const projected = createBoxProjectedGeometry(rawGeo);
    expect(projected).not.toBe(rawGeo);
    expect(rawGeo.attributes.uv).toBeUndefined();

    const uvAttr = projected.attributes.uv;
    expect(uvAttr).toBeDefined();
    expect(uvAttr.count).toBe(rawGeo.attributes.position.count);
    for (let i = 0; i < uvAttr.count; i += 1) {
      const u = uvAttr.getX(i);
      const v = uvAttr.getY(i);
      expect(Number.isFinite(u)).toBe(true);
      expect(Number.isFinite(v)).toBe(true);
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThanOrEqual(1);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }

    rawGeo.dispose();
    projected.dispose();
  });

  it("resolves Tier 1 PBR materials, restores Tier 2 via originalMaterialMap, applies Tier 3 #9CA3AF, and disposes caches", () => {
    const resolver = new MaterialResolver();
    const nativeMat = new THREE.MeshStandardMaterial({ color: "#112233" });
    const uvLessGeo = new THREE.BoxGeometry(1000, 20, 500);
    uvLessGeo.deleteAttribute("uv");

    const meshWithNative = new THREE.Mesh(uvLessGeo, nativeMat);
    const meshWithoutMat = new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100));
    const meshWithoutMat2 = new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100));

    const scene = new THREE.Group();
    scene.add(meshWithNative, meshWithoutMat, meshWithoutMat2);
    resolver.captureOriginals(scene);

    expect(originalMaterialMap.get(meshWithNative)).toBe(nativeMat);

    // 1. Tier 1: Madeira on UV-less geometry
    const woodFinish: AcabamentoSummary = {
      id: "acab-wood",
      codigo_acabamento: "MAD-FREIJO",
      categoria: "madeira",
      descricao: "Freijó Natural",
      cor_hex: "#B68D5E",
      codigo_lamina: "LAM-01",
      cor_codigo: null,
      brilho: null,
      textura: null,
      codigo_tecido: null,
      parametros_visuais: { grain_contrast: 0.5 },
    };
    const resWood = resolver.applyMaterialToMesh(
      meshWithNative,
      makePecaWithAcabamento(woodFinish, {
        tem_material_glb: true,
        sentido_veio: "comprimento",
        angulo_veio_graus: 10,
      }),
    );
    expect(resWood.tier).toBe(1);
    expect(resWood.usedUvFallback).toBe(true);
    expect(meshWithNative.geometry).not.toBe(uvLessGeo);
    expect(meshWithNative.geometry.attributes.uv).toBeDefined();
    expect(
      (meshWithNative.material as THREE.MeshStandardMaterial).map,
    ).toBeInstanceOf(THREE.CanvasTexture);

    // 2. Tier 1: Laca gloss
    const lacaFinish: AcabamentoSummary = {
      id: "acab-laca",
      codigo_acabamento: "LAC-BRANCO",
      categoria: "laca",
      descricao: "Laca Brilho",
      cor_hex: "#FFFFFF",
      codigo_lamina: null,
      cor_codigo: "RAL-9003",
      brilho: "brilho",
      textura: null,
      codigo_tecido: null,
      parametros_visuais: null,
    };
    const resLaca = resolver.applyMaterialToMesh(
      meshWithNative,
      makePecaWithAcabamento(lacaFinish, { tem_material_glb: true }),
    );
    expect(resLaca.tier).toBe(1);
    expect(meshWithNative.geometry).toBe(uvLessGeo);
    const lacaMat = meshWithNative.material as THREE.MeshPhysicalMaterial;
    expect(lacaMat).toBeInstanceOf(THREE.MeshPhysicalMaterial);
    expect(lacaMat.clearcoat).toBeCloseTo(0.7);

    // 3. Tier 1: Pintura Eletrostática microtexturizada + Tecido 90deg
    const paintFinish: AcabamentoSummary = {
      id: "acab-pin",
      codigo_acabamento: "PIN-PRETO",
      categoria: "pintura_eletrostatica",
      descricao: "Preto Micro",
      cor_hex: "#232323",
      codigo_lamina: null,
      cor_codigo: "RAL-9005",
      brilho: null,
      textura: "microtexturizada",
      codigo_tecido: null,
      parametros_visuais: null,
    };
    resolver.applyMaterialToMesh(
      meshWithNative,
      makePecaWithAcabamento(paintFinish, { tem_material_glb: true }),
    );
    expect(
      (meshWithNative.material as THREE.MeshStandardMaterial).bumpMap,
    ).toBeInstanceOf(THREE.CanvasTexture);

    const fabricFinish: AcabamentoSummary = {
      id: "acab-tec",
      codigo_acabamento: "TEC-LINHO",
      categoria: "tecido",
      descricao: "Linho Cru",
      cor_hex: "#D8CFC2",
      codigo_lamina: null,
      cor_codigo: null,
      brilho: null,
      textura: null,
      codigo_tecido: "LIN-01",
      parametros_visuais: null,
    };
    resolver.applyMaterialToMesh(
      meshWithNative,
      makePecaWithAcabamento(fabricFinish, {
        tem_material_glb: true,
        sentido_trama: "rotacionado_90",
      }),
    );
    const fabricTex = (meshWithNative.material as THREE.MeshStandardMaterial)
      .map as THREE.CanvasTexture;
    expect(fabricTex.rotation).toBeCloseTo(Math.PI / 2);

    // 4. Tier 2 restore (attribute removal on mesh with embedded glb material)
    const resTier2 = resolver.applyMaterialToMesh(
      meshWithNative,
      makePecaWithAcabamento(null, { tem_material_glb: true }),
    );
    expect(resTier2.tier).toBe(2);
    expect(meshWithNative.material).toBe(nativeMat);
    expect(meshWithNative.geometry).toBe(uvLessGeo);

    // 5. Tier 3 fallback (#9CA3AF shared singleton)
    const resTier3a = resolver.applyMaterialToMesh(
      meshWithoutMat,
      makePecaWithAcabamento(null, { tem_material_glb: false }),
    );
    const resTier3b = resolver.applyMaterialToMesh(
      meshWithoutMat2,
      makePecaWithAcabamento(null, { tem_material_glb: false }),
    );
    expect(resTier3a.tier).toBe(3);
    expect(resTier3b.tier).toBe(3);
    expect(resTier3a.material).toBe(getFallbackGrayMaterial());
    expect(resTier3b.material).toBe(resTier3a.material);
    expect(
      `#${getFallbackGrayMaterial().color.getHexString().toUpperCase()}`,
    ).toBe(FALLBACK_GRAY_HEX);

    // 6. GPU disposal
    expect(resolver.cacheStats.materials).toBeGreaterThan(0);
    expect(resolver.cacheStats.textures).toBeGreaterThan(0);
    resolver.dispose();
    expect(resolver.cacheStats).toEqual({
      materials: 0,
      textures: 0,
      clonedGeometries: 0,
    });
    expect(originalMaterialMap.get(meshWithNative)).toBe(nativeMat);
  });

  it("loads USDZ PBR textures once and clones synchronized UV transforms per part without mutating base textures", async () => {
    const loadedByUrl = new Map<string, THREE.Texture>();
    const loadTextureMock = vi.fn(async (url: string) => {
      const tex = new THREE.Texture();
      loadedByUrl.set(url, tex);
      return tex;
    });

    const usdzResolver = new MaterialResolver({ loadTexture: loadTextureMock });
    let updatesCount = 0;
    const unsub = usdzResolver.subscribe(() => {
      updatesCount += 1;
    });

    const usdzFinish: AcabamentoSummary = {
      id: "acab-usdz-1",
      codigo_acabamento: "MAD-USDZ",
      categoria: "madeira",
      descricao: "Nogueira USDZ",
      cor_hex: "#7A5230",
      codigo_lamina: "LAM-NOG",
      cor_codigo: null,
      brilho: null,
      textura: null,
      codigo_tecido: null,
      parametros_visuais: null,
      possui_material_usdz: true,
      material_usdz_versao: 1,
      material_pbr: {
        shader_type: "UsdPreviewSurface",
        material_name: "Nogueira",
        tile_width_mm: 1000,
        tile_height_mm: 1000,
        default_scale_u: 1,
        default_scale_v: 1,
        default_rotation_graus: 0,
        scalars: { diffuse_hex: "#7A5230", roughness: 0.45, metalness: 0.05 },
        maps: {
          map: {
            url: "/api/v1/acabamentos/acab-usdz-1/material-assets/map.png?v=1",
            mime_type: "image/png",
            width: 512,
            height: 512,
            color_space: "srgb",
            wrap_s: "repeat",
            wrap_t: "repeat",
          },
          normalMap: {
            url: "/api/v1/acabamentos/acab-usdz-1/material-assets/normal.png?v=1",
            mime_type: "image/png",
            width: 512,
            height: 512,
            color_space: "linear",
            wrap_s: "repeat",
            wrap_t: "repeat",
          },
          aoMap: {
            url: "/api/v1/acabamentos/acab-usdz-1/material-assets/ao.png?v=1",
            mime_type: "image/png",
            width: 512,
            height: 512,
            color_space: "linear",
            wrap_s: "repeat",
            wrap_t: "repeat",
          },
        },
        warnings: [],
      },
    };

    const meshA = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.03, 1.0));
    const meshB = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.03, 1.0));

    const pecaA = makePecaWithAcabamento(usdzFinish, {
      sentido_veio: "comprimento",
      angulo_veio_graus: 0,
    });
    pecaA.atributos!.escala_textura_u = 2.0;
    pecaA.atributos!.escala_textura_v = 3.0;
    pecaA.atributos!.rotacao_textura_graus = 90;
    pecaA.atributos!.usar_projecao_planar = true;

    const pecaB = makePecaWithAcabamento(usdzFinish, {
      sentido_veio: "comprimento",
      angulo_veio_graus: 0,
    });
    pecaB.atributos!.escala_textura_u = 0.5;
    pecaB.atributos!.escala_textura_v = 0.5;
    pecaB.atributos!.rotacao_textura_graus = 0;

    const resA = usdzResolver.applyMaterialToMesh(meshA, pecaA);
    const resB = usdzResolver.applyMaterialToMesh(meshB, pecaB);
    expect(resA.usedUvFallback).toBe(true);
    expect(resB.usedUvFallback).toBe(false);

    // Wait for async texture loads to resolve
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(loadTextureMock).toHaveBeenCalledTimes(3);
    expect(updatesCount).toBeGreaterThanOrEqual(3);

    const matA = meshA.material as THREE.MeshPhysicalMaterial;
    const matB = meshB.material as THREE.MeshPhysicalMaterial;
    expect(matA.map).not.toBe(matB.map);
    expect(matA.map!.repeat.toArray()).toEqual([2, 3]);
    expect(matA.normalMap!.repeat.toArray()).toEqual([2, 3]);
    expect(matA.map!.rotation).toBeCloseTo(Math.PI / 2);
    expect(matA.normalMap!.rotation).toBeCloseTo(Math.PI / 2);
    expect(matA.aoMap!.channel).toBe(0);
    expect(matB.map!.repeat.toArray()).toEqual([0.5, 0.5]);
    expect(matB.map!.rotation).toBeCloseTo(0);

    // Verify metric UV projection on meshA (2.0m x 1.0m on 1.0m tile gives max U=2, max V=1)
    const uvAttr = meshA.geometry.getAttribute("uv") as THREE.BufferAttribute;
    let maxU = 0;
    for (let i = 0; i < uvAttr.count; i += 1) {
      maxU = Math.max(maxU, uvAttr.getX(i));
    }
    expect(maxU).toBeCloseTo(2.0);
    expect(matA.map!.anisotropy).toBe(8);

    unsub();
    usdzResolver.dispose();
  });

  it("auto-normalizes extreme CAD-scale UVs (e.g. millimeter UVs) while preserving unwrap and falls back on degenerate UVs", async () => {
    const loadTextureMock = vi.fn(async () => new THREE.Texture());
    const resolver = new MaterialResolver({ loadTexture: loadTextureMock });

    const fabricUsdz: AcabamentoSummary = {
      id: "acab-linho",
      codigo_acabamento: "LINHO-CINZA",
      categoria: "tecido",
      descricao: "Linho Cinza USDZ",
      cor_hex: "#A1A1A1",
      codigo_lamina: null,
      cor_codigo: null,
      brilho: null,
      textura: null,
      codigo_tecido: "LINHO",
      parametros_visuais: null,
      rotacao_padrao_graus: 90,
      possui_material_usdz: true,
      material_usdz_versao: 1,
      material_pbr: {
        shader_type: "UsdPreviewSurface",
        material_name: "Fabric030",
        tile_width_mm: 1000,
        tile_height_mm: 1000,
        default_scale_u: 1,
        default_scale_v: 1,
        default_rotation_graus: 15,
        scalars: { diffuse_hex: "#5B5B5B" },
        maps: {
          map: {
            url: "/api/v1/acabamentos/acab-linho/material-assets/map.png?v=1",
            mime_type: "image/png",
            width: 1024,
            height: 1024,
            color_space: "srgb",
            wrap_s: "repeat",
            wrap_t: "repeat",
          },
        },
        warnings: [],
      },
    };

    // 1. CAD-scale mesh: 0.9m x 0.7m x 0.9m sofa cushion with UVs scaled by 3300x
    const cadGeo = new THREE.BoxGeometry(0.9, 0.7, 0.9);
    const cadUv = cadGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < cadUv.count; i += 1) {
      cadUv.setXY(i, (cadUv.getX(i) - 0.5) * 3300, (cadUv.getY(i) - 0.5) * 3300);
    }
    const rawMetrics = computeMeshUvMetrics(cadGeo);
    expect(rawMetrics.isDegenerate).toBe(false);
    expect(rawMetrics.isUnnormalizedCadScale).toBe(true);
    expect(rawMetrics.medianUvPerMeter).toBeGreaterThan(3000);

    const cadMesh = new THREE.Mesh(cadGeo);
    const pecaCad = makePecaWithAcabamento(fabricUsdz, {
      sentido_trama: "padrao",
    });
    pecaCad.atributos!.usar_projecao_planar = false;
    pecaCad.atributos!.rotacao_textura_graus = 30;

    const resCad = resolver.applyMaterialToMesh(cadMesh, pecaCad);
    expect(resCad.tier).toBe(1);
    expect(resCad.usedUvFallback).toBe(true);
    expect(cadMesh.geometry).not.toBe(cadGeo);

    const normalizedMetrics = computeMeshUvMetrics(cadMesh.geometry);
    expect(normalizedMetrics.isUnnormalizedCadScale).toBe(false);
    expect(normalizedMetrics.medianUvPerMeter).toBeCloseTo(1.0, 2);

    // Wait for async USDZ map load and check additive rotation:
    // rotacao_padrao_graus (90) + pbr.default_rotation_graus (15) + rotacao_textura_graus (30) = 135 deg
    await new Promise((resolve) => setTimeout(resolve, 0));
    const cadMat = cadMesh.material as THREE.MeshPhysicalMaterial;
    expect(cadMat.map).toBeDefined();
    expect(cadMat.map!.anisotropy).toBe(8);
    expect(cadMat.map!.rotation).toBeCloseTo(THREE.MathUtils.degToRad(135));

    // 2. Degenerate UV mesh (NaN / collapsed UVs) -> box projection fallback
    const degenGeo = new THREE.BoxGeometry(1.0, 0.5, 0.5);
    const degenUv = degenGeo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < degenUv.count; i += 1) {
      degenUv.setXY(i, 0.5, 0.5);
    }
    expect(computeMeshUvMetrics(degenGeo).isDegenerate).toBe(true);
    const degenMesh = new THREE.Mesh(degenGeo);
    const resDegen = resolver.applyMaterialToMesh(degenMesh, pecaCad);
    expect(resDegen.usedUvFallback).toBe(true);
    const fixedUv = degenMesh.geometry.getAttribute("uv") as THREE.BufferAttribute;
    for (let i = 0; i < fixedUv.count; i += 1) {
      expect(Number.isFinite(fixedUv.getX(i))).toBe(true);
      expect(Number.isFinite(fixedUv.getY(i))).toBe(true);
    }

    // 3. Procedural material also honors acabamento.rotacao_padrao_graus
    const procWood: AcabamentoSummary = {
      id: "acab-proc-rot",
      codigo_acabamento: "MAD-ROT-90",
      categoria: "madeira",
      descricao: "Madeira Nativa 90",
      cor_hex: "#9B6F47",
      codigo_lamina: "LAM-90",
      cor_codigo: null,
      brilho: null,
      textura: null,
      codigo_tecido: null,
      parametros_visuais: null,
      rotacao_padrao_graus: 90,
    };
    const normMesh = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.03, 0.5));
    resolver.applyMaterialToMesh(
      normMesh,
      makePecaWithAcabamento(procWood, { sentido_veio: "comprimento" }),
    );
    const procTex = (normMesh.material as THREE.MeshStandardMaterial)
      .map as THREE.CanvasTexture;
    expect(procTex.anisotropy).toBe(8);
    expect(procTex.rotation).toBeCloseTo(Math.PI / 2);

    resolver.dispose();
  });
});
