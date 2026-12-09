import * as THREE from "three";
import { beforeEach, describe, expect, it } from "vitest";
import type { ModeloResponse } from "../api/types";
import { useConfiguratorStore } from "../store/useConfiguratorStore";
import {
  intersectRayWithFloor,
  projectClientPointToFloor,
} from "../three/configurator/dragPlane";
import { rectFootprintFromSize } from "../three/configurator/polygon2d";
import { DEFAULT_SNAP_CONFIG } from "../three/configurator/roomPresets";
import {
  computeSnapTransform,
  type SnapResult,
} from "../three/configurator/snapEngine";

function makeTestModelo(id = "mod-1"): ModeloResponse {
  return {
    id,
    cod_modelo: "MOD-TEST",
    nome: "Módulo Teste",
    descricao: null,
    codigo_produto_externo: null,
    unidade_medida: "cm",
    glb_nome_original: "test.glb",
    glb_tamanho_bytes: 1024,
    glb_sha256: "a".repeat(64),
    glb_versao: 1,
    glb_download_url: `/api/v1/modelos/${id}/glb`,
    contorno_poligono: null,
    regras_acabamento: null,
    total_pecas: 0,
    pecas_pendentes_revisao: 0,
    pecas_ausentes_no_3d: 0,
    created_at: "2026-12-09T00:00:00Z",
    updated_at: "2026-12-09T00:00:00Z",
  };
}

describe("dragPlane & continuous drag without global grid snapping", () => {
  beforeEach(() => {
    useConfiguratorStore.getState().resetNewScene();
  });

  it("projects elevated perspective ray hits onto y = 0 floor plane without parallax error", () => {
    const cameraPos = new THREE.Vector3(4, 3, 4);
    const meshSurfaceHit = new THREE.Vector3(0.5, 0.85, 0.5);
    const dir = meshSurfaceHit.clone().sub(cameraPos).normalize();
    const ray = new THREE.Ray(cameraPos, dir);

    // At y = 0: t = -3 / (0.85 - 3) = 3 / 2.15; x = 4 + (0.5 - 4)*t, z = 4 + (0.5 - 4)*t
    const t = 3 / 2.15;
    const expectedXZ = 4 + (0.5 - 4) * t;

    const floorHit = intersectRayWithFloor(ray, meshSurfaceHit);
    expect(floorHit.y).toBe(0);
    expect(floorHit.x).toBeCloseTo(expectedXZ, 5);
    expect(floorHit.z).toBeCloseTo(expectedXZ, 5);
    // Must NOT stay at the elevated 0.5m XZ coordinate due to parallax
    expect(Math.abs(floorHit.x - meshSurfaceHit.x)).toBeGreaterThan(0.5);

    // Works in top orthographic view as well
    const orthoRay = new THREE.Ray(
      new THREE.Vector3(1.234, 40, -0.789),
      new THREE.Vector3(0, -1, 0),
    );
    const orthoFloorHit = intersectRayWithFloor(
      orthoRay,
      new THREE.Vector3(1.234, 0.85, -0.789),
    );
    expect(orthoFloorHit.x).toBeCloseTo(1.234, 6);
    expect(orthoFloorHit.y).toBe(0);
    expect(orthoFloorHit.z).toBeCloseTo(-0.789, 6);

    // Fallback when ray is undefined or parallel to floor
    const parallelRay = new THREE.Ray(
      new THREE.Vector3(1, 2, 3),
      new THREE.Vector3(1, 0, 0),
    );
    const fallbackHit = intersectRayWithFloor(
      parallelRay,
      new THREE.Vector3(0.42, 0.85, -0.37),
    );
    expect(fallbackHit.x).toBeCloseTo(0.42, 6);
    expect(fallbackHit.y).toBe(0);
    expect(fallbackHit.z).toBeCloseTo(-0.37, 6);
  });

  it("projects continuous client pointer coordinates to smooth unquantized floor positions in perspective and orthographic cameras", () => {
    const rect = { left: 100, top: 50, width: 1000, height: 800 };

    const perspCam = new THREE.PerspectiveCamera(40, 1000 / 800, 0.1, 100);
    perspCam.position.set(4, 3.5, 4);
    perspCam.lookAt(0, 0, 0);
    perspCam.updateMatrixWorld();

    const samplesX = [511, 512, 513, 514, 515];
    const projectedPersp = samplesX.map((cx) =>
      projectClientPointToFloor(cx, 427, rect, perspCam),
    );
    for (const pt of projectedPersp) {
      expect(pt).not.toBeNull();
      expect(pt!.y).toBe(0);
    }
    // Every 1px step produces a distinct sub-millimeter/sub-centimeter smooth delta (no grid jumps)
    for (let i = 1; i < projectedPersp.length; i += 1) {
      const dist = Math.hypot(
        projectedPersp[i]!.x - projectedPersp[i - 1]!.x,
        projectedPersp[i]!.z - projectedPersp[i - 1]!.z,
      );
      expect(dist).toBeGreaterThan(0);
      expect(dist).toBeLessThan(0.02);
    }

    const orthoCam = new THREE.OrthographicCamera(-5, 5, 4, -4, 0.01, 200);
    orthoCam.position.set(0, 40, 0.001);
    orthoCam.lookAt(0, 0, 0);
    orthoCam.updateMatrixWorld();

    const pOrthoA = projectClientPointToFloor(600, 450, rect, orthoCam);
    const pOrthoB = projectClientPointToFloor(601, 450, rect, orthoCam);
    expect(pOrthoA).not.toBeNull();
    expect(pOrthoB).not.toBeNull();
    // Width = 1000px spans 10m -> 1px = 0.01m exact linear movement
    expect(pOrthoB!.x - pOrthoA!.x).toBeCloseTo(0.01, 5);

    // Invalid rect or ray parallel to floor returns null
    expect(
      projectClientPointToFloor(
        200,
        200,
        { left: 0, top: 0, width: 0, height: 800 },
        perspCam,
      ),
    ).toBeNull();

    const flatCam = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    flatCam.position.set(0, 1, 5);
    flatCam.lookAt(0, 1, 0);
    flatCam.updateMatrixWorld();
    expect(projectClientPointToFloor(600, 450, rect, flatCam)).toBeNull();
  });

  it("preserves arbitrary continuous coordinates in computeSnapTransform during free drag (no global grid snap)", () => {
    const box = rectFootprintFromSize(1.0, 0.8);
    const freeCoords = [
      { x: 0.1372, z: -0.4189 },
      { x: 1.2345, z: 0.7777 },
      { x: -2.0193, z: 0.0041 },
    ];

    for (const coord of freeCoords) {
      const res = computeSnapTransform({
        moving: {
          id: "inst-free",
          posX: coord.x,
          posZ: coord.z,
          rotYRad: 0.37,
          localPolygon: box,
        },
        candidatePosX: coord.x,
        candidatePosZ: coord.z,
        candidateRotYRad: 0.37,
        others: [],
        walls: [],
        salaModo: "livre",
        mostrarParedes: false,
        snapConfig: DEFAULT_SNAP_CONFIG,
      });

      expect(res.snapped).toBe(false);
      expect(res.posX).toBe(coord.x);
      expect(res.posZ).toBe(coord.z);
      expect(res.rotYRad).toBe(0.37);
    }
  });

  it("updates transform, snap state, and collisions atomically via applyDragTransform without pushing undo history", () => {
    const modelo = makeTestModelo("mod-sofa");
    const modelosById = new Map<string, ModeloResponse>([[modelo.id, modelo]]);
    const store = useConfiguratorStore.getState();

    const inst = store.addInstance(modelo, modelosById);
    const pastLengthAfterAdd = useConfiguratorStore.getState().past.length;

    // Simulate single undo checkpoint at drag start, then multiple continuous drag frames
    useConfiguratorStore.getState().pushUndoCheckpoint();
    const pastLengthAtDragStart = useConfiguratorStore.getState().past.length;
    expect(pastLengthAtDragStart).toBe(pastLengthAfterAdd + 1);

    const mockSnap: SnapResult = {
      posX: 0.1372,
      posZ: -0.4189,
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
      collidingIds: [inst.id],
    };

    useConfiguratorStore.getState().applyDragTransform(
      inst.id,
      { posX: 0.1372, posZ: -0.4189, rotYDeg: -15 },
      mockSnap,
    );
    useConfiguratorStore.getState().applyDragTransform(
      inst.id,
      { posX: 0.2468, posZ: -0.3511, rotYDeg: 360 },
      { ...mockSnap, posX: 0.2468, posZ: -0.3511, collidingIds: [] },
    );

    const updated = useConfiguratorStore.getState();
    expect(updated.past.length).toBe(pastLengthAtDragStart);
    expect(updated.instances[0].posX).toBe(0.2468);
    expect(updated.instances[0].posZ).toBe(-0.3511);
    expect(updated.instances[0].rotYDeg).toBe(0);
    expect(updated.activeSnapResult?.posX).toBe(0.2468);
    expect(updated.collidingIds).toEqual([]);
    expect(updated.isDirty).toBe(true);
  });
});
