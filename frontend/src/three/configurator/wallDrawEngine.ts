import type { ParedeSegmento, UnidadeMedida } from "../../api/types";
import { normalizeDeg360, roundCoord, type Point2D } from "./polygon2d";

export const MIN_WALL_LENGTH_M = 0.1;
export const MAX_WALL_COORD_M = 100;
export const MAX_WALL_SEGMENTS = 64;

export type WallAngleStepDeg = 5 | 15 | 45 | 90;

export type WallSnapKind =
  | "close-loop"
  | "endpoint"
  | "midpoint"
  | "axis-align"
  | "angle"
  | "none";

export interface WallDrawSettings {
  pointSnap: boolean;
  midpointSnap: boolean;
  angleSnap: boolean;
  angleStepDeg: WallAngleStepDeg;
  axisAlignSnap: boolean;
  wallThicknessM: number;
}

export const DEFAULT_WALL_DRAW_SETTINGS: WallDrawSettings = {
  pointSnap: true,
  midpointSnap: true,
  angleSnap: true,
  angleStepDeg: 15,
  axisAlignSnap: true,
  wallThicknessM: 0.15,
};

export interface WallPointSnapCandidate {
  point: Point2D;
  kind: "close-loop" | "endpoint" | "midpoint";
  sourceWallId?: string;
}

export interface WallDrawPreviewResult {
  point: Point2D;
  snapKind: WallSnapKind;
  snapLabel: string | null;
  snappedTargetPoint: Point2D | null;
  alignGuideFrom: Point2D | null;
  lengthM: number;
  angleDeg: number;
  relativeAngleDeg: number | null;
  isAngleSnapped: boolean;
  isClosingLoop: boolean;
  isValidLength: boolean;
}

export interface ResolveWallDrawInput {
  rawPoint: Point2D;
  anchor: Point2D | null;
  prevSegmentAngleDeg?: number | null;
  walls: ReadonlyArray<ParedeSegmento>;
  chainStart?: Point2D | null;
  chainPointCount?: number;
  pixelsPerMeter: number;
  settings: WallDrawSettings;
  bypassSnap?: boolean;
  forceOrthoShift?: boolean;
  lockedLengthM?: number | null;
  lockedAngleDeg?: number | null;
}

const DEDUP_EPS_M = 1e-4;

export function clampWallCoord(v: number): number {
  if (!Number.isFinite(v)) return 0;
  const clamped = Math.min(MAX_WALL_COORD_M, Math.max(-MAX_WALL_COORD_M, v));
  return roundCoord(clamped, 4);
}

function pointsClose(a: Point2D, b: Point2D, eps = DEDUP_EPS_M): boolean {
  return Math.hypot(a.x - b.x, a.z - b.z) <= eps;
}

function angularDiffDeg(a: number, b: number): number {
  const diff = Math.abs(normalizeDeg360(a) - normalizeDeg360(b));
  return diff > 180 ? 360 - diff : diff;
}

/**
 * Collects deduplicated endpoint, loop-close, and midpoint snap candidates from walls.
 */
export function collectWallSnapPoints(
  walls: ReadonlyArray<ParedeSegmento>,
  chainStart: Point2D | null,
  chainPointCount: number,
  excludePoint?: Point2D | null,
): WallPointSnapCandidate[] {
  const candidates: WallPointSnapCandidate[] = [];
  const endpoints: Point2D[] = [];

  const isExcluded = (pt: Point2D) =>
    Boolean(excludePoint && pointsClose(pt, excludePoint, DEDUP_EPS_M));

  if (chainStart && chainPointCount >= 3 && !isExcluded(chainStart)) {
    const pt = { x: clampWallCoord(chainStart.x), z: clampWallCoord(chainStart.z) };
    candidates.push({ point: pt, kind: "close-loop" });
    endpoints.push(pt);
  }

  const addEndpoint = (pt: Point2D, wallId: string) => {
    const clean = { x: clampWallCoord(pt.x), z: clampWallCoord(pt.z) };
    if (isExcluded(clean)) return;
    if (endpoints.some((existing) => pointsClose(existing, clean))) return;
    endpoints.push(clean);
    candidates.push({ point: clean, kind: "endpoint", sourceWallId: wallId });
  };

  for (const w of walls) {
    addEndpoint({ x: w.x1, z: w.z1 }, w.id);
    addEndpoint({ x: w.x2, z: w.z2 }, w.id);
  }

  for (const w of walls) {
    const mid: Point2D = {
      x: clampWallCoord((w.x1 + w.x2) * 0.5),
      z: clampWallCoord((w.z1 + w.z2) * 0.5),
    };
    if (isExcluded(mid)) continue;
    if (endpoints.some((existing) => pointsClose(existing, mid))) continue;
    if (candidates.some((c) => c.kind === "midpoint" && pointsClose(c.point, mid))) {
      continue;
    }
    candidates.push({ point: mid, kind: "midpoint", sourceWallId: w.id });
  }

  return candidates;
}

function findNearestCandidate(
  point: Point2D,
  candidates: ReadonlyArray<WallPointSnapCandidate>,
  kinds: ReadonlyArray<WallPointSnapCandidate["kind"]>,
  maxRadiusM: number,
  minDistanceFromAnchor?: { anchor: Point2D; minDist: number },
): WallPointSnapCandidate | null {
  let best: WallPointSnapCandidate | null = null;
  let bestScore = maxRadiusM;

  for (const c of candidates) {
    if (!kinds.includes(c.kind)) continue;
    if (
      minDistanceFromAnchor &&
      Math.hypot(
        c.point.x - minDistanceFromAnchor.anchor.x,
        c.point.z - minDistanceFromAnchor.anchor.z,
      ) < minDistanceFromAnchor.minDist
    ) {
      continue;
    }
    const dist = Math.hypot(c.point.x - point.x, c.point.z - point.z);
    if (dist > maxRadiusM) continue;
    // Slight tie preference for close-loop over generic endpoint when points overlap or are near-equal
    const score = c.kind === "close-loop" ? dist - 0.005 : dist;
    if (!best || score < bestScore) {
      best = c;
      bestScore = score;
    }
  }

  return best;
}

function computeSnappedAngle(
  rawAngleDeg: number,
  stepDeg: WallAngleStepDeg,
  prevSegmentAngleDeg?: number | null,
): number {
  const globalSnapped = normalizeDeg360(Math.round(rawAngleDeg / stepDeg) * stepDeg);
  let bestAngle = globalSnapped;
  let bestDiff = angularDiffDeg(rawAngleDeg, globalSnapped);

  if (prevSegmentAngleDeg != null && Number.isFinite(prevSegmentAngleDeg)) {
    const relativeCandidates = [0, 90, 180, 270].map((offset) =>
      normalizeDeg360(prevSegmentAngleDeg + offset),
    );
    for (const cand of relativeCandidates) {
      const diff = angularDiffDeg(rawAngleDeg, cand);
      if (diff <= 4) {
        const isGlobalOrtho = Math.abs(cand % 90) < 1e-4;
        const bestIsGlobalOrtho = Math.abs(bestAngle % 90) < 1e-4;
        if (diff + 1e-4 < bestDiff || (Math.abs(diff - bestDiff) <= 1e-4 && isGlobalOrtho && !bestIsGlobalOrtho)) {
          bestAngle = cand;
          bestDiff = diff;
        }
      }
    }
  }

  return bestAngle;
}

function findAxisAlignmentOnRay(
  anchor: Point2D,
  dir: Point2D,
  currentLen: number,
  candidates: ReadonlyArray<WallPointSnapCandidate>,
  alignRadiusM: number,
): { length: number; guideFrom: Point2D; point: Point2D } | null {
  let bestDist = alignRadiusM;
  let bestResult: { length: number; guideFrom: Point2D; point: Point2D } | null = null;

  const endpoints = candidates.filter(
    (c) => c.kind === "endpoint" || c.kind === "close-loop",
  );

  for (const c of endpoints) {
    const v = c.point;
    // Vertical alignment line x = v.x
    if (Math.abs(dir.x) > 0.15) {
      const t = (v.x - anchor.x) / dir.x;
      if (t >= MIN_WALL_LENGTH_M) {
        const dist = Math.abs(t - currentLen);
        if (dist <= bestDist) {
          bestDist = dist;
          bestResult = {
            length: t,
            guideFrom: v,
            point: {
              x: clampWallCoord(anchor.x + dir.x * t),
              z: clampWallCoord(anchor.z + dir.z * t),
            },
          };
        }
      }
    }
    // Horizontal alignment line z = v.z
    if (Math.abs(dir.z) > 0.15) {
      const t = (v.z - anchor.z) / dir.z;
      if (t >= MIN_WALL_LENGTH_M) {
        const dist = Math.abs(t - currentLen);
        if (dist <= bestDist) {
          bestDist = dist;
          bestResult = {
            length: t,
            guideFrom: v,
            point: {
              x: clampWallCoord(anchor.x + dir.x * t),
              z: clampWallCoord(anchor.z + dir.z * t),
            },
          };
        }
      }
    }
  }

  return bestResult;
}

/**
 * Resolves the target 2D floor point in top-view wall drawing mode, applying
 * point-to-point snap, loop closing, midpoint snap, angle snap, axis-alignment tracking,
 * and optional locked measurement overrides.
 */
export function resolveWallDrawPoint(input: ResolveWallDrawInput): WallDrawPreviewResult {
  const {
    rawPoint,
    anchor,
    prevSegmentAngleDeg = null,
    walls,
    chainStart = null,
    chainPointCount = 0,
    pixelsPerMeter,
    settings,
    bypassSnap = false,
    forceOrthoShift = false,
    lockedLengthM = null,
    lockedAngleDeg = null,
  } = input;

  const ppm = Math.max(10, pixelsPerMeter);
  const endpointRadiusM = Math.min(0.6, Math.max(0.08, 16 / ppm));
  const midpointRadiusM = Math.min(0.4, Math.max(0.05, 11 / ppm));
  const alignRadiusM = Math.min(0.45, Math.max(0.06, 12 / ppm));

  const candidates = collectWallSnapPoints(walls, chainStart, chainPointCount, anchor);

  if (!anchor) {
    if (!bypassSnap && settings.pointSnap) {
      const ep = findNearestCandidate(rawPoint, candidates, ["endpoint"], endpointRadiusM);
      if (ep) {
        return {
          point: ep.point,
          snapKind: "endpoint",
          snapLabel: "Ponto",
          snappedTargetPoint: ep.point,
          alignGuideFrom: null,
          lengthM: 0,
          angleDeg: 0,
          relativeAngleDeg: null,
          isAngleSnapped: false,
          isClosingLoop: false,
          isValidLength: false,
        };
      }
    }
    if (!bypassSnap && settings.midpointSnap) {
      const mid = findNearestCandidate(rawPoint, candidates, ["midpoint"], midpointRadiusM);
      if (mid) {
        return {
          point: mid.point,
          snapKind: "midpoint",
          snapLabel: "Meio",
          snappedTargetPoint: mid.point,
          alignGuideFrom: null,
          lengthM: 0,
          angleDeg: 0,
          relativeAngleDeg: null,
          isAngleSnapped: false,
          isClosingLoop: false,
          isValidLength: false,
        };
      }
    }
    const freePoint: Point2D = {
      x: clampWallCoord(roundCoord(rawPoint.x, 3)),
      z: clampWallCoord(roundCoord(rawPoint.z, 3)),
    };
    return {
      point: freePoint,
      snapKind: "none",
      snapLabel: null,
      snappedTargetPoint: null,
      alignGuideFrom: null,
      lengthM: 0,
      angleDeg: 0,
      relativeAngleDeg: null,
      isAngleSnapped: false,
      isClosingLoop: false,
      isValidLength: false,
    };
  }

  const dxRaw = rawPoint.x - anchor.x;
  const dzRaw = rawPoint.z - anchor.z;
  const lenRaw = Math.hypot(dxRaw, dzRaw);
  const rawAngleDeg =
    lenRaw > 1e-6 ? normalizeDeg360((Math.atan2(dzRaw, dxRaw) * 180) / Math.PI) : 0;

  let finalPoint: Point2D;
  let snapKind: WallSnapKind = "none";
  let snapLabel: string | null = null;
  let snappedTargetPoint: Point2D | null = null;
  let alignGuideFrom: Point2D | null = null;
  let isAngleSnapped = false;
  let isClosingLoop = false;

  const hasLockedLength = lockedLengthM !== null && Number.isFinite(lockedLengthM) && lockedLengthM > 0;
  const hasLockedAngle = lockedAngleDeg !== null && Number.isFinite(lockedAngleDeg);

  if (hasLockedLength && hasLockedAngle) {
    const normAng = normalizeDeg360(lockedAngleDeg);
    const rad = (normAng * Math.PI) / 180;
    finalPoint = {
      x: clampWallCoord(anchor.x + Math.cos(rad) * lockedLengthM),
      z: clampWallCoord(anchor.z + Math.sin(rad) * lockedLengthM),
    };
    snapKind = "angle";
    snapLabel = "Medida fixa";
    isAngleSnapped = true;
  } else if (hasLockedLength) {
    const shouldAngleSnap = !bypassSnap && (settings.angleSnap || forceOrthoShift);
    const step: WallAngleStepDeg = forceOrthoShift ? 45 : settings.angleStepDeg;
    const chosenAngle = shouldAngleSnap
      ? computeSnappedAngle(rawAngleDeg, step, prevSegmentAngleDeg)
      : rawAngleDeg;
    const rad = (chosenAngle * Math.PI) / 180;
    finalPoint = {
      x: clampWallCoord(anchor.x + Math.cos(rad) * lockedLengthM),
      z: clampWallCoord(anchor.z + Math.sin(rad) * lockedLengthM),
    };
    snapKind = "angle";
    snapLabel = shouldAngleSnap ? `${Math.round(chosenAngle)}°` : "Comprimento fixo";
    isAngleSnapped = shouldAngleSnap;
  } else if (hasLockedAngle) {
    const normAng = normalizeDeg360(lockedAngleDeg);
    const rad = (normAng * Math.PI) / 180;
    const dir = { x: Math.cos(rad), z: Math.sin(rad) };
    const projLen = Math.max(0, dxRaw * dir.x + dzRaw * dir.z);
    finalPoint = {
      x: clampWallCoord(anchor.x + dir.x * projLen),
      z: clampWallCoord(anchor.z + dir.z * projLen),
    };
    snapKind = "angle";
    snapLabel = `${Math.round(normAng)}°`;
    isAngleSnapped = true;

    if (!bypassSnap && settings.axisAlignSnap && projLen >= MIN_WALL_LENGTH_M) {
      const aligned = findAxisAlignmentOnRay(anchor, dir, projLen, candidates, alignRadiusM);
      if (aligned) {
        finalPoint = aligned.point;
        alignGuideFrom = aligned.guideFrom;
        snapKind = "axis-align";
        snapLabel = "Alinhamento";
      }
    }
  } else {
    const epSnap =
      !bypassSnap && settings.pointSnap
        ? findNearestCandidate(
            rawPoint,
            candidates,
            ["close-loop", "endpoint"],
            endpointRadiusM,
            { anchor, minDist: MIN_WALL_LENGTH_M },
          )
        : null;

    if (epSnap) {
      finalPoint = epSnap.point;
      snapKind = epSnap.kind;
      isClosingLoop = epSnap.kind === "close-loop";
      snapLabel = isClosingLoop ? "Fechar contorno" : "Ponto";
      snappedTargetPoint = epSnap.point;
    } else {
      const midSnap =
        !bypassSnap && settings.midpointSnap
          ? findNearestCandidate(rawPoint, candidates, ["midpoint"], midpointRadiusM, {
              anchor,
              minDist: MIN_WALL_LENGTH_M,
            })
          : null;

      if (midSnap) {
        finalPoint = midSnap.point;
        snapKind = "midpoint";
        snapLabel = "Meio";
        snappedTargetPoint = midSnap.point;
      } else {
        const shouldAngleSnap =
          !bypassSnap && (settings.angleSnap || forceOrthoShift) && lenRaw > 1e-4;
        const step: WallAngleStepDeg = forceOrthoShift ? 45 : settings.angleStepDeg;
        const chosenAngle = shouldAngleSnap
          ? computeSnappedAngle(rawAngleDeg, step, prevSegmentAngleDeg)
          : rawAngleDeg;
        const rad = (chosenAngle * Math.PI) / 180;
        const dir = { x: Math.cos(rad), z: Math.sin(rad) };
        const projLen = shouldAngleSnap
          ? Math.max(0, dxRaw * dir.x + dzRaw * dir.z)
          : lenRaw;

        finalPoint = {
          x: clampWallCoord(roundCoord(anchor.x + dir.x * projLen, 3)),
          z: clampWallCoord(roundCoord(anchor.z + dir.z * projLen, 3)),
        };

        if (shouldAngleSnap) {
          isAngleSnapped = true;
          snapKind = "angle";
          snapLabel = `${Math.round(chosenAngle)}°`;
        }

        if (!bypassSnap && settings.axisAlignSnap && projLen >= MIN_WALL_LENGTH_M) {
          const aligned = findAxisAlignmentOnRay(
            anchor,
            dir,
            projLen,
            candidates,
            alignRadiusM,
          );
          if (aligned) {
            finalPoint = aligned.point;
            alignGuideFrom = aligned.guideFrom;
            snapKind = "axis-align";
            snapLabel = "Alinhamento";
          }
        }
      }
    }
  }

  if (chainStart && chainPointCount >= 3 && pointsClose(finalPoint, chainStart, 1e-3)) {
    isClosingLoop = true;
  }

  const fdx = finalPoint.x - anchor.x;
  const fdz = finalPoint.z - anchor.z;
  const lengthM = roundCoord(Math.hypot(fdx, fdz), 4);
  const angleDeg =
    lengthM > 1e-6
      ? roundCoord(normalizeDeg360((Math.atan2(fdz, fdx) * 180) / Math.PI), 2)
      : hasLockedAngle
        ? normalizeDeg360(lockedAngleDeg)
        : 0;

  const relativeAngleDeg =
    prevSegmentAngleDeg != null && Number.isFinite(prevSegmentAngleDeg) && lengthM > 1e-6
      ? roundCoord(normalizeDeg360(angleDeg - prevSegmentAngleDeg), 2)
      : null;

  return {
    point: finalPoint,
    snapKind,
    snapLabel,
    snappedTargetPoint,
    alignGuideFrom,
    lengthM,
    angleDeg,
    relativeAngleDeg,
    isAngleSnapped,
    isClosingLoop,
    isValidLength: lengthM >= MIN_WALL_LENGTH_M,
  };
}

export function parseMeasurementToMeters(
  rawText: string,
  unit: UnidadeMedida,
): number | null {
  const normalized = rawText.trim().replace(",", ".");
  if (!normalized) return null;
  const val = Number(normalized);
  if (!Number.isFinite(val) || val <= 0) return null;
  if (unit === "mm") return val / 1000;
  if (unit === "cm") return val / 100;
  return val;
}

export function formatMetersForInput(meters: number, unit: UnidadeMedida): string {
  if (!Number.isFinite(meters)) return "0";
  if (unit === "mm") {
    const mm = meters * 1000;
    const rounded = Number(mm.toFixed(1));
    return rounded.toString();
  }
  if (unit === "cm") {
    const cm = meters * 100;
    const rounded = Number(cm.toFixed(1));
    return rounded.toString();
  }
  const rounded = Number(meters.toFixed(3));
  return rounded.toString();
}

export function parseAngleDeg(rawText: string): number | null {
  const normalized = rawText.trim().replace(",", ".");
  if (!normalized) return null;
  const val = Number(normalized);
  if (!Number.isFinite(val)) return null;
  return roundCoord(normalizeDeg360(val), 2);
}

export function createWallSegmentBetweenPoints(
  p1: Point2D,
  p2: Point2D,
  alturaM: number,
  espessuraM: number,
): ParedeSegmento | null {
  const x1 = clampWallCoord(p1.x);
  const z1 = clampWallCoord(p1.z);
  const x2 = clampWallCoord(p2.x);
  const z2 = clampWallCoord(p2.z);
  const length = Math.hypot(x2 - x1, z2 - z1);
  if (length < MIN_WALL_LENGTH_M) {
    return null;
  }
  const safeHeight = roundCoord(Math.min(12, Math.max(0.5, alturaM || 2.8)), 3);
  const safeThick = roundCoord(Math.min(1, Math.max(0.05, espessuraM || 0.15)), 3);
  const id = `parede-linha-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return {
    id: id.slice(0, 64),
    x1,
    z1,
    x2,
    z2,
    altura_m: safeHeight,
    espessura_m: safeThick,
    snap_habilitado: true,
  };
}

export function updateWallByLengthAndAngle(
  wall: ParedeSegmento,
  lengthM: number,
  angleDeg: number,
): ParedeSegmento | null {
  if (!Number.isFinite(lengthM) || lengthM < MIN_WALL_LENGTH_M || !Number.isFinite(angleDeg)) {
    return null;
  }
  const rad = (normalizeDeg360(angleDeg) * Math.PI) / 180;
  const x2 = clampWallCoord(wall.x1 + Math.cos(rad) * lengthM);
  const z2 = clampWallCoord(wall.z1 + Math.sin(rad) * lengthM);
  if (Math.hypot(x2 - wall.x1, z2 - wall.z1) < MIN_WALL_LENGTH_M) {
    return null;
  }
  return {
    ...wall,
    x2,
    z2,
  };
}

/**
 * Computes the 4 world XZ corners of a wall's physical thickness footprint
 * matching `RoomEnvironmentMesh.tsx` (outward normal = (dz/L, -dx/L)).
 */
export function computeWallPolygonOutline(
  wall: Pick<ParedeSegmento, "x1" | "z1" | "x2" | "z2" | "espessura_m">,
): [Point2D, Point2D, Point2D, Point2D] | null {
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return null;

  const outX = dz / len;
  const outZ = -dx / len;
  const thick = Math.max(0.05, wall.espessura_m);

  const p1 = { x: wall.x1, z: wall.z1 };
  const p2 = { x: wall.x2, z: wall.z2 };
  const p3 = { x: wall.x2 + outX * thick, z: wall.z2 + outZ * thick };
  const p4 = { x: wall.x1 + outX * thick, z: wall.z1 + outZ * thick };
  return [p1, p2, p3, p4];
}
