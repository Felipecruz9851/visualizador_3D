import * as THREE from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AcabamentoSummary, PecaResponse } from "../api/types";
import { MaterialResolver } from "../three/materialResolver";
import { mergeInstanceMeshes } from "../three/configurator/performanceMerge";
import type { PreparedClonedModel } from "../three/configurator/cloneModelScene";
import {
  dragFeedbackSignature,
  useConfiguratorStore,
} from "../store/useConfiguratorStore";
import type { SnapResult } from "../three/configurator/snapEngine";

function madeiraPeca(nodeName: string, subconjuntoId: string | null): PecaResponse {
  const acabamento = {
    id: "acab-madeira",
    cor_hex: "#8B5A2B",
    categoria: "madeira",
    possui_material_usdz: false,
    material_pbr: null,
    parametros_visuais: null,
  };
  return {
    id: `p-${nodeName}`,
    node_name_3d: nodeName,
    tem_material_glb: false,
    subconjunto_id: subconjuntoId,
    visivel_padrao: true,
    status_conciliacao: "ativa",
    atributos: {
      id: "attr",
      acabamento_id: "acab-madeira",
      acabamento,
      sentido_veio: null,
      angulo_veio_graus: null,
      sentido_trama: null,
    },
  } as unknown as PecaResponse;
}

describe("otimizacoes de desempenho", () => {
  let ctxSpy: { mockRestore: () => void };

  beforeEach(() => {
    const ctx = {
      fillRect: vi.fn(),
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
    } as unknown as CanvasRenderingContext2D;
    ctxSpy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation((id: string) => (id === "2d" ? ctx : null));
  });
  afterEach(() => ctxSpy.mockRestore());

  it("compartilha a geometria derivada entre meshes e so da dispose na ultima referencia", () => {
    const resolver = new MaterialResolver();
    const orig = new THREE.BoxGeometry(1, 0.03, 0.6);
    orig.deleteAttribute("uv");
    const meshA = new THREE.Mesh(orig, new THREE.MeshStandardMaterial());
    const meshB = new THREE.Mesh(orig, new THREE.MeshStandardMaterial());
    const peca = madeiraPeca("Tampo", null);

    resolver.applyMaterialToMesh(meshA, peca);
    resolver.applyMaterialToMesh(meshB, peca);
    expect(meshA.geometry).toBe(meshB.geometry);
    expect(meshA.geometry).not.toBe(orig);
    expect(resolver.cacheStats.clonedGeometries).toBe(1);

    const shared = meshA.geometry;
    const disposeSpy = vi.spyOn(shared, "dispose");

    // Reaplicar nao deve recriar nem descartar.
    resolver.applyMaterialToMesh(meshA, peca);
    expect(meshA.geometry).toBe(shared);
    expect(disposeSpy).not.toHaveBeenCalled();

    // Remover o modulo A nao pode destruir o que o modulo B ainda usa.
    const sceneA = new THREE.Group().add(meshA);
    resolver.releaseScene(sceneA);
    expect(disposeSpy).not.toHaveBeenCalled();
    expect(meshB.geometry).toBe(shared);

    const sceneB = new THREE.Group().add(meshB);
    resolver.releaseScene(sceneB);
    expect(disposeSpy).toHaveBeenCalledTimes(1);
    expect(meshB.geometry).toBe(orig);
    expect(resolver.cacheStats.clonedGeometries).toBe(0);
  });

  it("mescla meshes por subconjunto e material reduzindo draw calls", () => {
    const root = new THREE.Group();
    const matA = new THREE.MeshStandardMaterial();
    const matB = new THREE.MeshStandardMaterial();
    const meshToNodeName = new WeakMap<THREE.Mesh, string>();
    const meshes: THREE.Mesh[] = [];
    for (let i = 0; i < 4; i += 1) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), i < 3 ? matA : matB);
      m.position.x = i * 2;
      root.add(m);
      meshToNodeName.set(m, `n${i}`);
      meshes.push(m);
    }
    const prepared = {
      sceneRoot: root,
      meshToNodeName,
      nodeNameToMeshes: new Map(),
    } as unknown as PreparedClonedModel;
    const pecas = [
      madeiraPeca("n0", "sub1"),
      madeiraPeca("n1", "sub1"),
      madeiraPeca("n2", null),
      madeiraPeca("n3", null),
    ];

    const merged = mergeInstanceMeshes(prepared, pecas);
    expect(merged).not.toBeNull();
    expect(merged!.drawCallsBefore).toBe(4);
    expect(merged!.drawCallsAfter).toBe(3);
    expect(meshes[0].visible).toBe(false);
    expect(meshes[1].visible).toBe(false);
    expect(meshes[2].visible).toBe(true);
    expect(merged!.group.children).toHaveLength(1);

    merged!.dispose();
    expect(root.children).not.toContain(merged!.group);
  });

  it("setDragFeedback ignora atualizacoes sem mudanca visual (sem re-render por pointermove)", () => {
    const base: SnapResult = {
      posX: 0,
      posZ: 0,
      rotYRad: 0,
      snapped: false,
      rotationAdjusted: false,
      targetType: null,
      targetId: null,
      movingEdgeIndex: null,
      targetEdgeIndex: null,
      contactSegment: null,
      planeNormal: null,
      planeAngleDeg: null,
      lateralSnapType: null,
      collidingIds: [],
    };
    useConfiguratorStore.getState().setDragFeedback(base);
    const first = useConfiguratorStore.getState().activeSnapResult;
    const listener = vi.fn();
    const unsub = useConfiguratorStore.subscribe(listener);

    useConfiguratorStore
      .getState()
      .setDragFeedback({ ...base, posX: 1.2, posZ: 0.4 });
    expect(listener).not.toHaveBeenCalled();
    expect(useConfiguratorStore.getState().activeSnapResult).toBe(first);

    useConfiguratorStore
      .getState()
      .setDragFeedback({ ...base, collidingIds: ["x"] });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(dragFeedbackSignature(base)).toBe(dragFeedbackSignature({ ...base, posX: 9 }));
    unsub();
  });

  it("usa MeshStandardMaterial quando clearcoat=0 e reutiliza ormMap ignorando mapas separados", async () => {
    const loadTexture = vi.fn(async (_url: string) => new THREE.Texture());
    const resolver = new MaterialResolver({ loadTexture });

    const asset = (file: string, color_space: "srgb" | "linear") => ({
      url: `/api/v1/acabamentos/acab-orm/material-assets/${file}`,
      mime_type: "image/png",
      width: 1024,
      height: 1024,
      color_space,
      wrap_s: "repeat" as const,
      wrap_t: "repeat" as const,
    });

    const acabamento: AcabamentoSummary = {
      id: "acab-orm",
      codigo_acabamento: "MAD-ORM",
      categoria: "madeira",
      descricao: "Madeira ORM",
      cor_hex: "#7A5230",
      codigo_lamina: null,
      cor_codigo: null,
      brilho: null,
      textura: null,
      codigo_tecido: null,
      parametros_visuais: null,
      possui_material_usdz: true,
      material_usdz_versao: 1,
      material_pbr: {
        shader_type: "UsdPreviewSurface",
        material_name: "MadeiraORM",
        tile_width_mm: 1000,
        tile_height_mm: 1000,
        default_scale_u: 1,
        default_scale_v: 1,
        default_rotation_graus: 0,
        scalars: { diffuse_hex: "#7A5230", clearcoat: 0 },
        maps: {
          map: asset("map.png", "srgb"),
          ormMap: asset("orm.png", "linear"),
          aoMap: asset("ao.png", "linear"),
          roughnessMap: asset("roughness.png", "linear"),
          metalnessMap: asset("metalness.png", "linear"),
        },
        warnings: [],
      },
    };

    const peca = {
      ...madeiraPeca("Tampo", null),
      atributos: {
        id: "attr-orm",
        acabamento_id: acabamento.id,
        acabamento,
        sentido_veio: "comprimento",
        angulo_veio_graus: 0,
        sentido_trama: null,
      },
    } as unknown as PecaResponse;

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.03, 0.6));
    const res = resolver.applyMaterialToMesh(mesh, peca);
    await new Promise((r) => setTimeout(r, 0));

    expect(res.material).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(res.material).not.toBeInstanceOf(THREE.MeshPhysicalMaterial);

    const std = res.material as THREE.MeshStandardMaterial;
    const calledUrls = loadTexture.mock.calls.map(([u]) => String(u));
    expect(calledUrls.some((u) => u.endsWith("/map.png"))).toBe(true);
    expect(calledUrls.some((u) => u.endsWith("/orm.png"))).toBe(true);
    expect(calledUrls.some((u) => u.endsWith("/ao.png"))).toBe(false);
    expect(calledUrls.some((u) => u.endsWith("/roughness.png"))).toBe(false);
    expect(calledUrls.some((u) => u.endsWith("/metalness.png"))).toBe(false);

    expect(std.aoMap).not.toBeNull();
    expect(std.aoMap).toBe(std.roughnessMap);
    expect(std.roughnessMap).toBe(std.metalnessMap);
    expect(std.aoMap!.anisotropy).toBe(4);
  });

  it("usa MeshPhysicalMaterial apenas quando clearcoat > 0", () => {
    const resolver = new MaterialResolver({
      loadTexture: vi.fn(async () => new THREE.Texture()),
    });
    const acabamento: AcabamentoSummary = {
      id: "acab-cc",
      codigo_acabamento: "MAD-CC",
      categoria: "madeira",
      descricao: "Madeira Clearcoat",
      cor_hex: "#7A5230",
      codigo_lamina: null,
      cor_codigo: null,
      brilho: null,
      textura: null,
      codigo_tecido: null,
      parametros_visuais: null,
      possui_material_usdz: true,
      material_usdz_versao: 1,
      material_pbr: {
        shader_type: "UsdPreviewSurface",
        material_name: "MadeiraCC",
        tile_width_mm: 1000,
        tile_height_mm: 1000,
        default_scale_u: 1,
        default_scale_v: 1,
        default_rotation_graus: 0,
        scalars: { diffuse_hex: "#7A5230", clearcoat: 0.5 },
        maps: {},
        warnings: [],
      },
    };
    const peca = {
      ...madeiraPeca("Tampo", null),
      atributos: {
        id: "attr-cc",
        acabamento_id: acabamento.id,
        acabamento,
        sentido_veio: "comprimento",
        angulo_veio_graus: 0,
        sentido_trama: null,
      },
    } as unknown as PecaResponse;

    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 0.03, 0.6));
    const res = resolver.applyMaterialToMesh(mesh, peca);
    expect(res.material).toBeInstanceOf(THREE.MeshPhysicalMaterial);
  });
});
