import { describe, expect, it } from "vitest";
import {
  extractWorldEdges,
  rectFootprintFromSize,
  rotateNormalY,
  type Point2D,
} from "../three/configurator/polygon2d";
import {
  buildPresetWalls,
  DEFAULT_SNAP_CONFIG,
} from "../three/configurator/roomPresets";
import {
  computeSnapTransform,
  type SnapEntityInput,
} from "../three/configurator/snapEngine";

function dot2(a: Point2D, b: Point2D): number {
  return a.x * b.x + a.z * b.z;
}

describe("snapEngine", () => {
  it("snaps two rectangular products flush with corner alignment", () => {
    const boxA = rectFootprintFromSize(1.2, 0.8);
    const boxB = rectFootprintFromSize(0.8, 0.8);

    const targetA: SnapEntityInput = {
      id: "inst-a",
      posX: 0,
      posZ: 0,
      rotYRad: 0,
      localPolygon: boxA,
    };
    const movingB: SnapEntityInput = {
      id: "inst-b",
      posX: 1.12,
      posZ: 0.04,
      rotYRad: 0,
      localPolygon: boxB,
    };

    const res = computeSnapTransform({
      moving: movingB,
      candidatePosX: 1.12,
      candidatePosZ: 0.04,
      candidateRotYRad: 0,
      others: [targetA],
      walls: [],
      salaModo: "livre",
      mostrarParedes: false,
      snapConfig: DEFAULT_SNAP_CONFIG,
    });

    expect(res.snapped).toBe(true);
    expect(res.posX).toBeCloseTo(1.0, 4); // 0.6 + 0.4 = 1.0m flush
    expect(res.posZ).toBeCloseTo(0.0, 4); // secondary center/corner alignment
    expect(res.collidingIds).toEqual([]);
  });

  it.each([30, 45, 60, 135])(
    "detects %i° angled plane and automatically adjusts yaw rotation for anti-parallel coplanar coupling",
    (angleDeg) => {
      const targetRotRad = (angleDeg * Math.PI) / 180;
      const polyA = rectFootprintFromSize(1.6, 0.8);
      const polyB = rectFootprintFromSize(1.0, 0.6);

      const targetA: SnapEntityInput = {
        id: "inst-angled",
        posX: 0,
        posZ: 0,
        rotYRad: targetRotRad,
        localPolygon: polyA,
      };

      // Pick edge 1 of A (local normal (1, 0)) rotated into world
      const worldEdgesA = extractWorldEdges(polyA, 0, 0, targetRotRad);
      const targetEdge = worldEdgesA[1];

      // Place moving B 0.14m outside targetEdge.midpoint along targetEdge.normal,
      // slightly misaligned in rotation by +18°
      const offsetDist = 0.3 + 0.14; // half-depth/width + gap
      const candidatePosX = targetEdge.midpoint.x + targetEdge.normal.x * offsetDist;
      const candidatePosZ = targetEdge.midpoint.z + targetEdge.normal.z * offsetDist;
      const initialGuessRotRad = targetRotRad + (18 * Math.PI) / 180;

      const res = computeSnapTransform({
        moving: {
          id: "inst-b",
          posX: candidatePosX,
          posZ: candidatePosZ,
          rotYRad: initialGuessRotRad,
          localPolygon: polyB,
        },
        candidatePosX,
        candidatePosZ,
        candidateRotYRad: initialGuessRotRad,
        others: [targetA],
        walls: [],
        salaModo: "livre",
        mostrarParedes: false,
        snapConfig: DEFAULT_SNAP_CONFIG,
      });

      expect(res.snapped).toBe(true);
      expect(res.rotationAdjusted).toBe(true);
      expect(res.collidingIds).toEqual([]);

      // Verify moving edge world normal is anti-parallel to targetEdge.normal (dot === -1)
      const movingEdgesWorld = extractWorldEdges(
        polyB,
        res.posX,
        res.posZ,
        res.rotYRad,
      );
      const snappedMovingEdge = movingEdgesWorld[res.movingEdgeIndex!];
      expect(dot2(snappedMovingEdge.normal, targetEdge.normal)).toBeCloseTo(
        -1,
        4,
      );

      // Verify perpendicular distance from snapped moving edge midpoint to target plane is 0
      const dPerp =
        (snappedMovingEdge.midpoint.x - targetEdge.start.x) * targetEdge.normal.x +
        (snappedMovingEdge.midpoint.z - targetEdge.start.z) * targetEdge.normal.z;
      expect(dPerp).toBeCloseTo(0, 4);
    },
  );

  it("snaps and rotates product flush against 45° chamfered room wall", () => {
    const walls = buildPresetWalls("chanfrada", 6, 5, 2.8);
    const chamferWall = walls.find((w) => w.id === "parede-chanfro-45")!;
    expect(chamferWall).toBeDefined();

    const midX = (chamferWall.x1 + chamferWall.x2) * 0.5;
    const midZ = (chamferWall.z1 + chamferWall.z2) * 0.5;
    const dx = chamferWall.x2 - chamferWall.x1;
    const dz = chamferWall.z2 - chamferWall.z1;
    const len = Math.hypot(dx, dz);
    const inNormal = { x: -dz / len, z: dx / len };

    const box = rectFootprintFromSize(1.0, 0.6);
    // Approach wall from inside the room with misaligned angle
    const candX = midX + inNormal.x * 0.42;
    const candZ = midZ + inNormal.z * 0.42;

    const res = computeSnapTransform({
      moving: {
        id: "sofa",
        posX: candX,
        posZ: candZ,
        rotYRad: 0.25,
        localPolygon: box,
      },
      candidatePosX: candX,
      candidatePosZ: candZ,
      candidateRotYRad: 0.25,
      others: [],
      walls,
      salaModo: "chanfrada",
      mostrarParedes: true,
      snapConfig: DEFAULT_SNAP_CONFIG,
    });

    expect(res.snapped).toBe(true);
    expect(res.targetType).toBe("wall");
    expect(res.targetId).toBe("parede-chanfro-45");
    expect(res.rotationAdjusted).toBe(true);
    expect(res.collidingIds).toEqual([]);

    const movingEdges = extractWorldEdges(box, res.posX, res.posZ, res.rotYRad);
    const chosenNormal = rotateNormalY(
      extractWorldEdges(box, 0, 0, 0)[res.movingEdgeIndex!].normal,
      res.rotYRad,
    );
    expect(dot2(movingEdges[res.movingEdgeIndex!].normal, inNormal)).toBeCloseTo(
      -1,
      4,
    );
    expect(dot2(chosenNormal, inNormal)).toBeCloseTo(-1, 4);
  });

  it("snaps puff inside concave notch of an L-shaped polygon", () => {
    const lShape: Point2D[] = [
      { x: -1, z: -1 },
      { x: 1, z: -1 },
      { x: 1, z: 0 },
      { x: 0, z: 0 },
      { x: 0, z: 1 },
      { x: -1, z: 1 },
    ];
    const puff = rectFootprintFromSize(0.8, 0.8);

    const res = computeSnapTransform({
      moving: {
        id: "puff",
        posX: 0.52,
        posZ: 0.55,
        rotYRad: 0,
        localPolygon: puff,
      },
      candidatePosX: 0.52,
      candidatePosZ: 0.55,
      candidateRotYRad: 0,
      others: [
        {
          id: "sofa-l",
          posX: 0,
          posZ: 0,
          rotYRad: 0,
          localPolygon: lShape,
        },
      ],
      walls: [],
      salaModo: "livre",
      mostrarParedes: false,
      snapConfig: DEFAULT_SNAP_CONFIG,
    });

    expect(res.snapped).toBe(true);
    expect(res.collidingIds).toEqual([]);
    // Must touch either x = 0.4 (against x=0 notch face) or z = 0.4 (against z=0 notch face)
    expect(Math.abs(res.posX - 0.4) < 0.01 || Math.abs(res.posZ - 0.4) < 0.01).toBe(
      true,
    );
  });

  it("respects disabledEdges, bypassSnap (Alt), and collision rejection", () => {
    const boxA = rectFootprintFromSize(1.0, 1.0);
    const boxB = rectFootprintFromSize(1.0, 1.0);

    // Edge 1 (+X outward normal) is disabled on boxA
    const resDisabled = computeSnapTransform({
      moving: {
        id: "b",
        posX: 1.08,
        posZ: 0,
        rotYRad: 0,
        localPolygon: boxB,
      },
      candidatePosX: 1.08,
      candidatePosZ: 0,
      candidateRotYRad: 0,
      others: [
        {
          id: "a",
          posX: 0,
          posZ: 0,
          rotYRad: 0,
          localPolygon: boxA,
          disabledEdges: [1],
        },
      ],
      walls: [],
      salaModo: "livre",
      mostrarParedes: false,
      snapConfig: DEFAULT_SNAP_CONFIG,
    });
    expect(resDisabled.snapped).toBe(false);

    // Bypass snap with Alt
    const resBypass = computeSnapTransform({
      moving: {
        id: "b",
        posX: 1.08,
        posZ: 0,
        rotYRad: 0,
        localPolygon: boxB,
      },
      candidatePosX: 1.08,
      candidatePosZ: 0,
      candidateRotYRad: 0,
      others: [
        { id: "a", posX: 0, posZ: 0, rotYRad: 0, localPolygon: boxA },
      ],
      walls: [],
      salaModo: "livre",
      mostrarParedes: false,
      snapConfig: DEFAULT_SNAP_CONFIG,
      bypassSnap: true,
    });
    expect(resBypass.snapped).toBe(false);
    expect(resBypass.posX).toBe(1.08);

    // Third blocker occupying the exact snap slot prevents snap when evitar_colisao is true
    const resBlocked = computeSnapTransform({
      moving: {
        id: "b",
        posX: 1.12,
        posZ: 0,
        rotYRad: 0,
        localPolygon: boxB,
      },
      candidatePosX: 1.12,
      candidatePosZ: 0,
      candidateRotYRad: 0,
      others: [
        { id: "a", posX: 0, posZ: 0, rotYRad: 0, localPolygon: boxA },
        { id: "blocker", posX: 1.0, posZ: 0, rotYRad: 0, localPolygon: boxB },
      ],
      walls: [],
      salaModo: "livre",
      mostrarParedes: false,
      snapConfig: DEFAULT_SNAP_CONFIG,
    });
    expect(resBlocked.targetId).not.toBe("a");
  });
});
