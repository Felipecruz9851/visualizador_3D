import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { PecaResponse } from "../api/types";
import {
  computeModelSceneBounds,
  computeVisibleBounds,
  convertFromMm,
  formatDimension,
} from "../three/boundsCalculator";

function makePeca(
  id: string,
  nodeName: string | null,
  overrides: Partial<PecaResponse> = {},
): PecaResponse {
  return {
    id,
    modelo_id: "mod-1",
    node_name_3d: nodeName,
    node_path_3d: nodeName ? `Cena/${nodeName}` : null,
    rotulo_exibicao: nodeName ?? "Peça Lógica",
    codigo_peca_externo: null,
    dim_x: 100,
    dim_y: 50,
    dim_z: 20,
    tem_material_glb: true,
    usa_cor_padrao_cinza: false,
    cor_padrao_hex: "#9CA3AF",
    visivel_padrao: true,
    status_conciliacao: "ativa",
    observacoes: null,
    ordem_exibicao: 0,
    atributos: null,
    created_at: "2026-11-26T00:00:00Z",
    updated_at: "2026-11-26T00:00:00Z",
    ...overrides,
  };
}

function makeBoxMesh(
  w: number,
  h: number,
  d: number,
  x = 0,
  y = 0,
  z = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial(),
  );
  mesh.position.set(x, y, z);
  return mesh;
}

describe("boundsCalculator", () => {
  it("calls updateMatrixWorld(true) and excludes helpers, grids, lines, logical, and ignored parts", () => {
    const scene = new THREE.Group();
    // glTF 2.0 coordinates in meters -> computeVisibleBounds converts to canonical mm
    const m1 = makeBoxMesh(0.1, 0.02, 0.05, 0.05, 0.01, 0.025);
    const m2 = makeBoxMesh(0.1, 0.02, 0.05, 0.25, 0.01, 0.025); // extends X to 0.3 m (300 mm)
    const mIgnored = makeBoxMesh(2, 2, 2, 0, 0, 0);

    // Scene helpers that MUST be ignored
    const helperMesh = makeBoxMesh(5, 5, 5);
    helperMesh.userData.isHelper = true;
    const helperGroup = new THREE.Group();
    helperGroup.userData.isHelper = true;
    helperGroup.add(makeBoxMesh(9, 9, 9));
    const grid = new THREE.GridHelper(10, 10);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(-5, 0, 0),
        new THREE.Vector3(5, 0, 0),
      ]),
    );

    scene.add(m1, m2, mIgnored, helperMesh, helperGroup, grid, line);

    const meshToNodeName = new WeakMap<THREE.Mesh, string>();
    meshToNodeName.set(m1, "Peca1");
    meshToNodeName.set(m2, "Peca2");
    meshToNodeName.set(mIgnored, "Auxiliar");

    const pecas = new Map<string, PecaResponse>([
      ["Peca1", makePeca("p1", "Peca1")],
      ["Peca2", makePeca("p2", "Peca2")],
      [
        "Auxiliar",
        makePeca("p-ign", "Auxiliar", { status_conciliacao: "ignorada" }),
      ],
      ["Logica", makePeca("p-log", null, { dim_x: 9999 })],
    ]);

    const boundsDefault = computeVisibleBounds(scene, meshToNodeName, pecas, {
      showIgnored: false,
      isolatedPecaId: null,
      hiddenPecaIds: [],
    });

    expect(boundsDefault).toEqual({
      width: 300,
      height: 20,
      depth: 50,
      visibleCount: 2,
    });

    // Hiding Peca2 shrinks bounds immediately without reloading
    const boundsHidden = computeVisibleBounds(scene, meshToNodeName, pecas, {
      showIgnored: false,
      isolatedPecaId: null,
      hiddenPecaIds: ["p2"],
    });
    expect(boundsHidden).toEqual({
      width: 100,
      height: 20,
      depth: 50,
      visibleCount: 1,
    });

    // Enabling showIgnored includes Auxiliar
    const boundsWithIgnored = computeVisibleBounds(
      scene,
      meshToNodeName,
      pecas,
      {
        showIgnored: true,
        isolatedPecaId: null,
        hiddenPecaIds: ["p2"],
      },
    );
    expect(boundsWithIgnored).toEqual({
      width: 2000,
      height: 2000,
      depth: 2000,
      visibleCount: 2,
    });
  });

  it("counts multi-primitive Group as 1 visible part and returns null when all parts are hidden", () => {
    const scene = new THREE.Group();
    const primA = makeBoxMesh(0.04, 0.1, 0.04, -0.02, 0.05, 0);
    const primB = makeBoxMesh(0.04, 0.1, 0.04, 0.02, 0.05, 0);
    scene.add(primA, primB);

    const meshToNodeName = new WeakMap<THREE.Mesh, string>();
    meshToNodeName.set(primA, "BaseMulti");
    meshToNodeName.set(primB, "BaseMulti");

    const pecas = new Map<string, PecaResponse>([
      ["BaseMulti", makePeca("p-multi", "BaseMulti")],
    ]);

    const visible = computeVisibleBounds(scene, meshToNodeName, pecas, {
      showIgnored: false,
      isolatedPecaId: null,
      hiddenPecaIds: [],
    });
    expect(visible).toEqual({
      width: 80,
      height: 100,
      depth: 40,
      visibleCount: 1,
    });

    const allHidden = computeVisibleBounds(scene, meshToNodeName, pecas, {
      showIgnored: false,
      isolatedPecaId: null,
      hiddenPecaIds: ["p-multi"],
    });
    expect(allHidden).toBeNull();
  });

  it("computes unit-adaptive camera and grid scaling proportional to model Box3", () => {
    const mmScene = new THREE.Group();
    const mmMesh = makeBoxMesh(1600, 750, 800, 0, 375, 0);
    mmScene.add(mmMesh);
    const mmMap = new WeakMap<THREE.Mesh, string>([[mmMesh, "Tampo"]]);

    const mmBounds = computeModelSceneBounds(mmScene, mmMap)!;
    expect(mmBounds.maxDim).toBeCloseTo(1600);
    expect(mmBounds.cameraDistance).toBeCloseTo(1600 * 1.85);
    expect(mmBounds.gridSize).toBe(4000);
    expect(mmBounds.minY).toBeCloseTo(0);

    const mScene = new THREE.Group();
    const mMesh = makeBoxMesh(1.6, 0.75, 0.8, 0, 0.375, 0);
    mScene.add(mMesh);
    const mMap = new WeakMap<THREE.Mesh, string>([[mMesh, "Tampo"]]);

    const mBounds = computeModelSceneBounds(mScene, mMap)!;
    expect(mBounds.maxDim).toBeCloseTo(1.6);
    expect(mBounds.cameraDistance).toBeCloseTo(1.6 * 1.85);
    expect(mBounds.gridSize).toBe(4);
  });

  it("converts glTF 2.0 meter scene coordinates (1.9 x 0.75 x 0.804 m) to canonical mm", () => {
    const deskScene = new THREE.Group();
    const deskMesh = makeBoxMesh(1.9, 0.75, 0.804, 0.95, 0.375, -0.402);
    deskScene.add(deskMesh);

    const meshMap = new WeakMap<THREE.Mesh, string>([[deskMesh, "Mesa"]]);
    const pecas = new Map<string, PecaResponse>([
      ["Mesa", makePeca("p-mesa", "Mesa")],
    ]);

    const bounds = computeVisibleBounds(deskScene, meshMap, pecas, {
      showIgnored: false,
      isolatedPecaId: null,
      hiddenPecaIds: [],
    });
    expect(bounds).not.toBeNull();
    expect(bounds!.width).toBeCloseTo(1900, 3);
    expect(bounds!.height).toBeCloseTo(750, 3);
    expect(bounds!.depth).toBeCloseTo(804, 3);
    expect(bounds!.visibleCount).toBe(1);
  });

  it("converts and formats canonical mm dimensions visually to mm, cm, and m without mutation", () => {
    expect(convertFromMm(840, "mm")).toBe(840);
    expect(convertFromMm(840, "cm")).toBe(84);
    expect(convertFromMm(840, "m")).toBe(0.84);

    expect(formatDimension(840, "mm")).toBe("840");
    expect(formatDimension(840.5, "mm")).toBe("840.5");
    expect(formatDimension(840, "cm")).toBe("84");
    expect(formatDimension(845.5, "cm")).toBe("84.55");
    expect(formatDimension(1000, "m")).toBe("1");
    expect(formatDimension(840, "m")).toBe("0.84");
    expect(formatDimension(1255, "m")).toBe("1.255");
  });
});
