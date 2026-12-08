import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { PecaResponse } from "../api/types";
import { computeVisibleBoundsFromRestBoxes } from "../three/boundsCalculator";
import {
  applyExplodeToScene,
  captureRestSnapshot,
  computeEffectiveOffsets,
  computeExplodedSceneBounds,
  computeExplodePlan,
  fillExplodeGuidePositions,
  hasExplodableSubconjuntos,
  restoreRestPositions,
} from "../three/explodeEngine";
import { matchSceneMeshes } from "../three/meshMatcher";

function makePeca(
  id: string,
  nodeName: string | null,
  overrides: Partial<PecaResponse> = {},
): PecaResponse {
  return {
    id,
    modelo_id: "mod-1",
    subconjunto_id: null,
    subconjunto_nome: null,
    node_name_3d: nodeName,
    node_path_3d: nodeName ? `Cena/${nodeName}` : null,
    rotulo_exibicao: nodeName ?? "Peça Lógica",
    codigo_peca_externo: null,
    dim_x: 100,
    dim_y: 100,
    dim_z: 100,
    tem_material_glb: true,
    usa_cor_padrao_cinza: false,
    cor_padrao_hex: "#9CA3AF",
    visivel_padrao: true,
    status_conciliacao: "ativa",
    observacoes: null,
    ordem_exibicao: 0,
    atributos: null,
    created_at: "2026-11-30T00:00:00Z",
    updated_at: "2026-11-30T00:00:00Z",
    ...overrides,
  };
}

function makeNamedBox(
  name: string,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshStandardMaterial(),
  );
  mesh.name = name;
  mesh.position.set(x, y, z);
  return mesh;
}

describe("explodeEngine", () => {
  it("captures rest snapshot and restores exact t=0 positions even on a previously displaced cached scene", () => {
    const scene = new THREE.Group();
    const top = makeNamedBox("Tampo", 1.2, 0.04, 0.8, 0, 0.75, 0);
    const legL = makeNamedBox("Perna_Esq", 0.06, 0.73, 0.06, -0.5, 0.365, 0);
    const legR = makeNamedBox("Perna_Dir", 0.06, 0.73, 0.06, 0.5, 0.365, 0);
    scene.add(top, legL, legR);

    const matched = matchSceneMeshes({ scene });
    const pecas = [
      makePeca("p1", "Tampo"),
      makePeca("p2", "Perna_Esq"),
      makePeca("p3", "Perna_Dir"),
    ];

    const snap1 = captureRestSnapshot(scene, matched);
    const plan = computeExplodePlan(snap1, pecas, "radial");

    applyExplodeToScene(scene, plan, 0.8);
    expect(top.position.y).not.toBeCloseTo(0.75, 3);

    // Simulates route re-entry with cached useGLTF scene still displaced:
    const snap2 = captureRestSnapshot(scene, matched);
    expect(top.position.y).toBeCloseTo(0.75, 6);
    expect(snap2.restBoxByNodeName.get("Tampo")!.min.y).toBeCloseTo(0.73, 6);

    applyExplodeToScene(scene, plan, 0);
    expect(top.position.toArray()).toEqual([0, 0.75, 0]);
    expect(legL.position.toArray()).toEqual([-0.5, 0.365, 0]);
    expect(legR.position.toArray()).toEqual([0.5, 0.365, 0]);

    restoreRestPositions(scene, matched.meshToNodeName);
    expect(top.position.y).toBe(0.75);
  });

  it("preserves radial homothety and deterministically breaks ties for concentric parts", () => {
    const scene = new THREE.Group();
    const outerCore = makeNamedBox("Nucleo", 0.8, 0.8, 0.8, 0, 0.4, 0);
    const innerBolt = makeNamedBox("Parafuso", 0.1, 0.1, 0.1, 0, 0.4, 0);
    const wingL = makeNamedBox("Aba_Esq", 0.2, 0.2, 0.2, -0.6, 0.4, 0);
    const wingR = makeNamedBox("Aba_Dir", 0.2, 0.2, 0.2, 0.6, 0.4, 0);
    scene.add(outerCore, innerBolt, wingL, wingR);

    const matched = matchSceneMeshes({ scene });
    const pecas = [
      makePeca("p1", "Nucleo"),
      makePeca("p2", "Parafuso"),
      makePeca("p3", "Aba_Esq"),
      makePeca("p4", "Aba_Dir"),
    ];

    const snap = captureRestSnapshot(scene, matched);
    const plan = computeExplodePlan(snap, pecas, "radial");

    // Largest concentric part stays anchored while concentric small part separates
    const dispCore = plan.rawDisplacementByNode.get("Nucleo")!;
    const dispBolt = plan.rawDisplacementByNode.get("Parafuso")!;
    const dispWing = plan.rawDisplacementByNode.get("Aba_Dir")!;

    expect(dispCore.length()).toBe(0);
    expect(dispBolt.length()).toBeGreaterThan(0.05);
    expect(dispWing.x).toBeGreaterThan(0);

    // Distance between Nucleo and Aba_Dir grows monotonically from t=0 to t=1
    applyExplodeToScene(scene, plan, 0.5);
    const distHalf = new THREE.Vector3()
      .copy(wingR.position)
      .distanceTo(outerCore.position);
    applyExplodeToScene(scene, plan, 1.0);
    const distFull = new THREE.Vector3()
      .copy(wingR.position)
      .distanceTo(outerCore.position);

    expect(distFull).toBeGreaterThan(distHalf);
    expect(distHalf).toBeGreaterThan(0.6);
  });

  it("moves subconjunto members together as a cohesive block and detects explodable subconjuntos", () => {
    const scene = new THREE.Group();
    const tampoA = makeNamedBox("Tampo_A", 0.5, 0.03, 0.8, -0.25, 0.75, 0);
    const tampoB = makeNamedBox("Tampo_B", 0.5, 0.03, 0.8, 0.25, 0.75, 0);
    const baseA = makeNamedBox("Base_A", 0.4, 0.7, 0.4, -0.25, 0.35, 0);
    const baseB = makeNamedBox("Base_B", 0.4, 0.7, 0.4, 0.25, 0.35, 0);
    scene.add(tampoA, tampoB, baseA, baseB);

    const matched = matchSceneMeshes({ scene });
    const pecas = [
      makePeca("p1", "Tampo_A", { subconjunto_id: "sub-tampo", subconjunto_nome: "Tampo" }),
      makePeca("p2", "Tampo_B", { subconjunto_id: "sub-tampo", subconjunto_nome: "Tampo" }),
      makePeca("p3", "Base_A", { subconjunto_id: "sub-base", subconjunto_nome: "Base" }),
      makePeca("p4", "Base_B", { subconjunto_id: "sub-base", subconjunto_nome: "Base" }),
    ];

    expect(hasExplodableSubconjuntos(pecas)).toBe(true);
    expect(
      hasExplodableSubconjuntos([
        makePeca("only1", "A", { subconjunto_id: "sub-1" }),
        makePeca("only2", "B", { subconjunto_id: "sub-1" }),
      ]),
    ).toBe(false);

    const snap = captureRestSnapshot(scene, matched);
    const plan = computeExplodePlan(snap, pecas, "subconjunto");
    const effective = applyExplodeToScene(scene, plan, 1.0);

    const offTampoA = effective.offsetsByNode.get("Tampo_A")!;
    const offTampoB = effective.offsetsByNode.get("Tampo_B")!;
    const offBaseA = effective.offsetsByNode.get("Base_A")!;
    const offBaseB = effective.offsetsByNode.get("Base_B")!;

    expect(offTampoA.distanceTo(offTampoB)).toBeLessThan(1e-6);
    expect(offBaseA.distanceTo(offBaseB)).toBeLessThan(1e-6);
    expect(offTampoA.y).toBeGreaterThan(offBaseA.y);
  });

  it("supports vertical (Y-only with coplanar fallback) and horizontal (XZ-only) modes", () => {
    const scene = new THREE.Group();
    const p1 = makeNamedBox("P1", 0.2, 0.1, 0.2, -0.4, 0.5, -0.2);
    const p2 = makeNamedBox("P2", 0.2, 0.1, 0.2, 0.4, 0.5, 0.2);
    scene.add(p1, p2);

    const matched = matchSceneMeshes({ scene });
    const pecas = [makePeca("p1", "P1"), makePeca("p2", "P2")];
    const snap = captureRestSnapshot(scene, matched);

    const verticalPlan = computeExplodePlan(snap, pecas, "vertical");
    const v1 = verticalPlan.rawDisplacementByNode.get("P1")!;
    const v2 = verticalPlan.rawDisplacementByNode.get("P2")!;
    expect(v1.x).toBe(0);
    expect(v1.z).toBe(0);
    expect(Math.abs(v1.y - v2.y)).toBeGreaterThan(0.05);

    const horizontalPlan = computeExplodePlan(snap, pecas, "horizontal");
    const h1 = horizontalPlan.rawDisplacementByNode.get("P1")!;
    const h2 = horizontalPlan.rawDisplacementByNode.get("P2")!;
    expect(h1.y).toBe(0);
    expect(h2.y).toBe(0);
    expect(h1.x).toBeLessThan(0);
    expect(h2.x).toBeGreaterThan(0);
  });

  it("prevents parts from sinking below original floor restMinY via uniform liftY", () => {
    const scene = new THREE.Group();
    const bottom = makeNamedBox("Base", 1.0, 0.2, 1.0, 0, 0.1, 0);
    const top = makeNamedBox("Tampo", 1.0, 0.2, 1.0, 0, 1.1, 0);
    scene.add(bottom, top);

    const matched = matchSceneMeshes({ scene });
    const pecas = [makePeca("p1", "Base"), makePeca("p2", "Tampo")];
    const snap = captureRestSnapshot(scene, matched);
    const plan = computeExplodePlan(snap, pecas, "vertical");

    const effective = applyExplodeToScene(scene, plan, 1.0);
    expect(effective.liftY).toBeGreaterThan(0);

    const sceneBounds = computeExplodedSceneBounds(plan, 1.0)!;
    expect(sceneBounds.minY).toBeGreaterThanOrEqual(plan.restMinY - 1e-6);
  });

  it("handles nested parent-child hierarchies with rotated/scaled ancestors and multi-primitive groups", () => {
    const scene = new THREE.Group();
    const rotatedGroup = new THREE.Group();
    rotatedGroup.rotation.y = Math.PI / 2;
    rotatedGroup.scale.set(2, 2, 2);

    const parentPart = makeNamedBox("Armacao", 0.2, 0.2, 0.2, 0, 0.2, 0);
    const childPart = makeNamedBox("Gaveta", 0.1, 0.1, 0.1, 0.5, 0, 0);
    parentPart.add(childPart);
    rotatedGroup.add(parentPart);

    const multiGroup = new THREE.Group();
    multiGroup.name = "MultiPeca";
    const prim1 = makeNamedBox("", 0.1, 0.1, 0.1, -0.4, 0.1, 0);
    const prim2 = makeNamedBox("", 0.1, 0.1, 0.1, -0.4, 0.3, 0);
    multiGroup.add(prim1, prim2);

    scene.add(rotatedGroup, multiGroup);

    const associations = new WeakMap<THREE.Object3D, { nodes?: number; meshes?: number; primitives?: number }>();
    associations.set(parentPart, { nodes: 0, meshes: 0, primitives: 0 });
    associations.set(childPart, { nodes: 1, meshes: 1, primitives: 0 });
    associations.set(multiGroup, { nodes: 2, meshes: 2 });

    const matched = matchSceneMeshes({
      scene,
      parser: {
        associations,
        json: {
          nodes: [
            { name: "Armacao", mesh: 0, children: [1] },
            { name: "Gaveta", mesh: 1 },
            { name: "MultiPeca", mesh: 2 },
          ],
        },
      },
    });
    const pecas = [
      makePeca("p1", "Armacao"),
      makePeca("p2", "Gaveta"),
      makePeca("p3", "MultiPeca"),
    ];
    const snap = captureRestSnapshot(scene, matched);
    const plan = computeExplodePlan(snap, pecas, "radial");
    const effective = computeEffectiveOffsets(plan, 1.0);

    applyExplodeToScene(scene, plan, 1.0);

    const parentWorldAfter = new THREE.Vector3();
    const childWorldAfter = new THREE.Vector3();
    const prim1WorldAfter = new THREE.Vector3();
    const prim2WorldAfter = new THREE.Vector3();
    parentPart.getWorldPosition(parentWorldAfter);
    childPart.getWorldPosition(childWorldAfter);
    prim1.getWorldPosition(prim1WorldAfter);
    prim2.getWorldPosition(prim2WorldAfter);

    const expectedParentWorld = snap.orderedMeshes
      .find((m) => m.nodeName === "Armacao")!
      .restWorldPosition.clone()
      .add(effective.offsetsByNode.get("Armacao")!);
    const expectedChildWorld = snap.orderedMeshes
      .find((m) => m.nodeName === "Gaveta")!
      .restWorldPosition.clone()
      .add(effective.offsetsByNode.get("Gaveta")!);

    expect(parentWorldAfter.distanceTo(expectedParentWorld)).toBeLessThan(1e-5);
    expect(childWorldAfter.distanceTo(expectedChildWorld)).toBeLessThan(1e-5);
    // Multi-primitive members keep constant relative separation
    expect(prim2WorldAfter.y - prim1WorldAfter.y).toBeCloseTo(0.2, 5);
  });

  it("keeps visible bounds at rest dimensions while exploded and builds guide lines only for visible moving parts", () => {
    const scene = new THREE.Group();
    const m1 = makeNamedBox("P1", 0.2, 0.1, 0.1, -0.4, 0.05, 0);
    const m2 = makeNamedBox("P2", 0.2, 0.1, 0.1, 0.4, 0.05, 0);
    scene.add(m1, m2);

    const matched = matchSceneMeshes({ scene });
    const pecas = [makePeca("p1", "P1"), makePeca("p2", "P2")];
    const pecasMap = new Map(pecas.map((p) => [p.node_name_3d!, p]));
    const snap = captureRestSnapshot(scene, matched);
    const plan = computeExplodePlan(snap, pecas, "horizontal");
    const effective = applyExplodeToScene(scene, plan, 1.0);

    // Even with scene meshes displaced far apart, rest bounds remain 1000 x 100 x 100 mm
    const visibleBounds = computeVisibleBoundsFromRestBoxes(
      snap.restBoxByNodeName,
      pecasMap,
      { showIgnored: false, isolatedPecaId: null, hiddenPecaIds: [] },
    );
    expect(visibleBounds).toEqual({
      width: 1000,
      height: 100,
      depth: 100,
      visibleCount: 2,
    });

    const guidesAll = fillExplodeGuidePositions(plan, effective, pecasMap, {
      showIgnored: false,
      isolatedPecaId: null,
      hiddenPecaIds: [],
    });
    expect(guidesAll).toHaveLength(12); // 2 parts * 2 endpoints * 3 coords

    const guidesOneHidden = fillExplodeGuidePositions(plan, effective, pecasMap, {
      showIgnored: false,
      isolatedPecaId: null,
      hiddenPecaIds: ["p1"],
    });
    expect(guidesOneHidden).toHaveLength(6);
  });
});
