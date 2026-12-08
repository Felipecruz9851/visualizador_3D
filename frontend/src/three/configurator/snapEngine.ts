import type { ParedeSegmento, SalaModo, SnapConfig } from "../../api/types";
import {
  extractWorldEdges,
  normalizeDeg360,
  polygonsOverlapSAT,
  rotatePointY,
  transformPolygonToWorld,
  wrapAnglePi,
  type Point2D,
  type WorldEdge2D,
} from "./polygon2d";
import { wallSegmentToSnapEdges, wallToCollisionPolygon } from "./roomPresets";

export interface SnapEntityInput {
  id: string;
  posX: number;
  posZ: number;
  rotYRad: number;
  localPolygon: Point2D[];
  disabledEdges?: number[];
}

export interface SnapQueryInput {
  moving: SnapEntityInput;
  candidatePosX: number;
  candidatePosZ: number;
  candidateRotYRad: number;
  others: ReadonlyArray<SnapEntityInput>;
  walls: ReadonlyArray<ParedeSegmento>;
  salaModo: SalaModo;
  mostrarParedes: boolean;
  snapConfig: SnapConfig;
  bypassSnap?: boolean;
}

export interface SnapResult {
  posX: number;
  posZ: number;
  rotYRad: number;
  snapped: boolean;
  rotationAdjusted: boolean;
  targetType: "instance" | "wall" | null;
  targetId: string | null;
  movingEdgeIndex: number | null;
  targetEdgeIndex: number | null;
  contactSegment: [Point2D, Point2D] | null;
  planeNormal: Point2D | null;
  planeAngleDeg: number | null;
  lateralSnapType: "start" | "end" | "center" | null;
  collidingIds: string[];
}

const CONTACT_TOLERANCE_M = 0.002;
const LATERAL_SNAP_THRESHOLD_M = 0.12;
const MAX_AUTO_ROTATE_RAD = (58 * Math.PI) / 180;
const MAX_AUTO_ROTATE_TRIANGLE_RAD = (95 * Math.PI) / 180;
const MAX_NO_AUTO_ROTATE_RAD = (2 * Math.PI) / 180;

function computeIntervalGap(aMin: number, aMax: number, bMin: number, bMax: number): number {
  if (aMax < bMin) return bMin - aMax;
  if (bMax < aMin) return aMin - bMax;
  return 0;
}

function getOverlapSegment(
  edgeAStart: Point2D,
  edgeAEnd: Point2D,
  edgeB: WorldEdge2D,
): [Point2D, Point2D] {
  const origin = edgeB.start;
  const t = edgeB.tangent;
  const a1 = (edgeAStart.x - origin.x) * t.x + (edgeAStart.z - origin.z) * t.z;
  const a2 = (edgeAEnd.x - origin.x) * t.x + (edgeAEnd.z - origin.z) * t.z;
  const b1 = 0;
  const b2 = edgeB.length;

  const sMin = Math.max(Math.min(a1, a2), Math.min(b1, b2));
  const sMax = Math.min(Math.max(a1, a2), Math.max(b1, b2));

  if (sMax > sMin + 1e-4) {
    return [
      { x: origin.x + t.x * sMin, z: origin.z + t.z * sMin },
      { x: origin.x + t.x * sMax, z: origin.z + t.z * sMax },
    ];
  }
  return [edgeB.start, edgeB.end];
}

export function detectAllSceneCollisions(
  entities: ReadonlyArray<SnapEntityInput>,
  walls: ReadonlyArray<ParedeSegmento>,
  mostrarParedes: boolean,
): string[] {
  const colliding = new Set<string>();
  const worldPolys = entities.map((e) => ({
    id: e.id,
    poly: transformPolygonToWorld(e.localPolygon, e.posX, e.posZ, e.rotYRad),
  }));

  for (let i = 0; i < worldPolys.length; i += 1) {
    for (let j = i + 1; j < worldPolys.length; j += 1) {
      if (
        polygonsOverlapSAT(
          worldPolys[i].poly,
          worldPolys[j].poly,
          CONTACT_TOLERANCE_M,
        )
      ) {
        colliding.add(worldPolys[i].id);
        colliding.add(worldPolys[j].id);
      }
    }
  }

  if (mostrarParedes && walls.length > 0) {
    const wallPolys = walls.map((w) => wallToCollisionPolygon(w)).filter((p) => p.length >= 3);
    for (const item of worldPolys) {
      for (const wp of wallPolys) {
        if (polygonsOverlapSAT(item.poly, wp, CONTACT_TOLERANCE_M)) {
          colliding.add(item.id);
          break;
        }
      }
    }
  }

  return Array.from(colliding);
}

/**
 * Evaluates flush face-to-face snap against other products and room walls,
 * automatically adjusting horizontal yaw rotation to match angled planes (30°, 45°, 60°, etc.)
 * while preventing penetration via ear-clipped SAT 2D collision checks.
 */
export function computeSnapTransform(input: SnapQueryInput): SnapResult {
  const {
    moving,
    candidatePosX,
    candidatePosZ,
    candidateRotYRad,
    others,
    walls,
    salaModo,
    mostrarParedes,
    snapConfig,
    bypassSnap = false,
  } = input;

  const activeWalls = mostrarParedes ? walls : [];
  const wallCollisionPolys = activeWalls
    .map((w) => wallToCollisionPolygon(w))
    .filter((p) => p.length >= 3);

  const otherPolys = others.map((o) => ({
    id: o.id,
    poly: transformPolygonToWorld(o.localPolygon, o.posX, o.posZ, o.rotYRad),
  }));

  const hasCollisionAt = (posX: number, posZ: number, rotYRad: number): boolean => {
    const poly = transformPolygonToWorld(moving.localPolygon, posX, posZ, rotYRad);
    for (const other of otherPolys) {
      if (polygonsOverlapSAT(poly, other.poly, CONTACT_TOLERANCE_M)) {
        return true;
      }
    }
    for (const wp of wallCollisionPolys) {
      if (polygonsOverlapSAT(poly, wp, CONTACT_TOLERANCE_M)) {
        return true;
      }
    }
    return false;
  };

  const computeCollidingForFinal = (posX: number, posZ: number, rotYRad: number): string[] => {
    const all: SnapEntityInput[] = [
      ...others,
      {
        ...moving,
        posX,
        posZ,
        rotYRad,
      },
    ];
    return detectAllSceneCollisions(all, activeWalls, mostrarParedes);
  };

  if (bypassSnap || !snapConfig.habilitado || moving.localPolygon.length < 3) {
    return {
      posX: candidatePosX,
      posZ: candidatePosZ,
      rotYRad: candidateRotYRad,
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
      collidingIds: computeCollidingForFinal(
        candidatePosX,
        candidatePosZ,
        candidateRotYRad,
      ),
    };
  }

  // Local moving edges (rotY = 0, pos = 0)
  const localMovingEdges = extractWorldEdges(
    moving.localPolygon,
    0,
    0,
    0,
    moving.disabledEdges ?? [],
  ).filter((e) => e.snapEnabled);

  interface TargetEntry {
    targetType: "instance" | "wall";
    targetId: string;
    edge: WorldEdge2D;
  }

  const targetEdges: TargetEntry[] = [];
  for (const other of others) {
    const edges = extractWorldEdges(
      other.localPolygon,
      other.posX,
      other.posZ,
      other.rotYRad,
      other.disabledEdges ?? [],
    );
    for (const edge of edges) {
      if (edge.snapEnabled) {
        targetEdges.push({
          targetType: "instance",
          targetId: other.id,
          edge,
        });
      }
    }
  }

  const allowBothWallSides = salaModo === "personalizada";
  for (const wall of activeWalls) {
    const wEdges = wallSegmentToSnapEdges(wall, allowBothWallSides);
    for (const edge of wEdges) {
      targetEdges.push({
        targetType: "wall",
        targetId: wall.id,
        edge,
      });
    }
  }

  const maxAngleThreshold = !snapConfig.auto_alinhar_rotacao
    ? MAX_NO_AUTO_ROTATE_RAD
    : moving.localPolygon.length <= 3
      ? MAX_AUTO_ROTATE_TRIANGLE_RAD
      : MAX_AUTO_ROTATE_RAD;

  interface CandidateSnap {
    score: number;
    result: Omit<SnapResult, "collidingIds">;
  }

  let best: CandidateSnap | null = null;
  const distLimit = Math.max(0.02, snapConfig.distancia_m);

  for (const mEdge of localMovingEdges) {
    const localAngle = Math.atan2(-mEdge.normal.z, mEdge.normal.x);

    for (const target of targetEdges) {
      const tEdge = target.edge;
      // We want rotated(mEdge.normal) === -tEdge.normal
      const desiredAngle = Math.atan2(tEdge.normal.z, -tEdge.normal.x);
      const snapRotY = snapConfig.auto_alinhar_rotacao
        ? wrapAnglePi(desiredAngle - localAngle)
        : candidateRotYRad;

      const angleDelta = Math.abs(wrapAnglePi(snapRotY - candidateRotYRad));
      if (angleDelta > maxAngleThreshold) {
        continue;
      }

      // Compute moving edge endpoints in world space at candidate position + snapRotY
      const rStart = rotatePointY(mEdge.start, snapRotY);
      const rEnd = rotatePointY(mEdge.end, snapRotY);
      const wStart = { x: candidatePosX + rStart.x, z: candidatePosZ + rStart.z };
      const wEnd = { x: candidatePosX + rEnd.x, z: candidatePosZ + rEnd.z };
      const wMid = {
        x: (wStart.x + wEnd.x) * 0.5,
        z: (wStart.z + wEnd.z) * 0.5,
      };

      const nT = tEdge.normal;
      const tT = tEdge.tangent;

      // Signed perpendicular distance from moving edge to target plane
      const dPerp =
        (wMid.x - tEdge.start.x) * nT.x + (wMid.z - tEdge.start.z) * nT.z;
      if (Math.abs(dPerp) > distLimit) {
        continue;
      }

      // Project moving edge onto target tangent axis
      const mProjStart =
        (wStart.x - tEdge.start.x) * tT.x + (wStart.z - tEdge.start.z) * tT.z;
      const mProjEnd =
        (wEnd.x - tEdge.start.x) * tT.x + (wEnd.z - tEdge.start.z) * tT.z;
      const mMin = Math.min(mProjStart, mProjEnd);
      const mMax = Math.max(mProjStart, mProjEnd);
      const lateralGap = computeIntervalGap(mMin, mMax, 0, tEdge.length);

      if (lateralGap > distLimit) {
        continue;
      }

      // Shift perpendicular so moving face lies coplanar with target face
      let finalPosX = candidatePosX - dPerp * nT.x;
      let finalPosZ = candidatePosZ - dPerp * nT.z;

      // Secondary lateral snap (corner-to-corner or center-to-center along tangent)
      const mCenter = (mProjStart + mProjEnd) * 0.5;
      const tCenter = tEdge.length * 0.5;
      const lateralCandidates: Array<{
        shift: number;
        type: "start" | "end" | "center";
      }> = [
        { shift: 0 - mMin, type: "start" },
        { shift: tEdge.length - mMax, type: "end" },
        { shift: tCenter - mCenter, type: "center" },
      ];

      let bestLateral: { shift: number; type: "start" | "end" | "center" } | null = null;
      let bestLateralAbs = LATERAL_SNAP_THRESHOLD_M;
      for (const lat of lateralCandidates) {
        const absShift = Math.abs(lat.shift);
        if (absShift <= bestLateralAbs) {
          bestLateralAbs = absShift;
          bestLateral = lat;
        }
      }

      if (bestLateral !== null) {
        const shiftedX = finalPosX + bestLateral.shift * tT.x;
        const shiftedZ = finalPosZ + bestLateral.shift * tT.z;
        if (!snapConfig.evitar_colisao || !hasCollisionAt(shiftedX, shiftedZ, snapRotY)) {
          finalPosX = shiftedX;
          finalPosZ = shiftedZ;
        } else {
          bestLateral = null;
        }
      }

      if (snapConfig.evitar_colisao && hasCollisionAt(finalPosX, finalPosZ, snapRotY)) {
        continue;
      }

      const finalWStart = { x: finalPosX + rStart.x, z: finalPosZ + rStart.z };
      const finalWEnd = { x: finalPosX + rEnd.x, z: finalPosZ + rEnd.z };
      const contactSegment = getOverlapSegment(finalWStart, finalWEnd, tEdge);

      const anglePenalty = (angleDelta / Math.PI) * distLimit * 0.18;
      const lateralBonus = bestLateral ? -0.025 : 0;
      const score = Math.abs(dPerp) + lateralGap * 0.4 + anglePenalty + lateralBonus;

      const planeAngleDeg = normalizeDeg360(
        (Math.atan2(tT.z, tT.x) * 180) / Math.PI,
      );

      if (!best || score < best.score) {
        best = {
          score,
          result: {
            posX: finalPosX,
            posZ: finalPosZ,
            rotYRad: snapRotY,
            snapped: true,
            rotationAdjusted:
              snapConfig.auto_alinhar_rotacao &&
              Math.abs(wrapAnglePi(snapRotY - candidateRotYRad)) > 1e-4,
            targetType: target.targetType,
            targetId: target.targetId,
            movingEdgeIndex: mEdge.index,
            targetEdgeIndex: tEdge.index,
            contactSegment,
            planeNormal: tEdge.normal,
            planeAngleDeg,
            lateralSnapType: bestLateral?.type ?? null,
          },
        };
      }
    }
  }

  if (best) {
    return {
      ...best.result,
      collidingIds: computeCollidingForFinal(
        best.result.posX,
        best.result.posZ,
        best.result.rotYRad,
      ),
    };
  }

  return {
    posX: candidatePosX,
    posZ: candidatePosZ,
    rotYRad: candidateRotYRad,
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
    collidingIds: computeCollidingForFinal(
      candidatePosX,
      candidatePosZ,
      candidateRotYRad,
    ),
  };
}
