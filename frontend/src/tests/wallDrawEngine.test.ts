import { describe, expect, it } from "vitest";
import type { ParedeSegmento } from "../api/types";
import {
  collectWallSnapPoints,
  computeWallPolygonOutline,
  createWallSegmentBetweenPoints,
  DEFAULT_WALL_DRAW_SETTINGS,
  formatMetersForInput,
  parseAngleDeg,
  parseMeasurementToMeters,
  resolveWallDrawPoint,
  updateWallByLengthAndAngle,
} from "../three/configurator/wallDrawEngine";

function makeWall(
  id: string,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
): ParedeSegmento {
  return {
    id,
    x1,
    z1,
    x2,
    z2,
    altura_m: 2.8,
    espessura_m: 0.15,
    snap_habilitado: true,
  };
}

describe("wallDrawEngine", () => {
  it("deduplicates endpoints and marks close-loop only when chainPointCount >= 3", () => {
    const walls = [makeWall("w1", 0, 0, 3, 0), makeWall("w2", 3, 0, 3, 2)];

    const twoPoints = collectWallSnapPoints(walls, { x: 0, z: 0 }, 2, { x: 3, z: 2 });
    expect(twoPoints.some((c) => c.kind === "close-loop")).toBe(false);
    // Endpoints (0,0) and (3,0) are deduplicated (1 each), (3,2) is excluded
    const endpointsTwo = twoPoints.filter((c) => c.kind === "endpoint");
    expect(endpointsTwo).toHaveLength(2);

    const threePoints = collectWallSnapPoints(walls, { x: 0, z: 0 }, 3, { x: 3, z: 2 });
    expect(threePoints.some((c) => c.kind === "close-loop")).toBe(true);
  });

  it("snaps point-to-point to endpoints and gives priority to endpoints over midpoints", () => {
    const wall = makeWall("w1", 0, 0, 2, 0);

    // Near endpoint (2, 0) starting a fresh line
    const startSnap = resolveWallDrawPoint({
      rawPoint: { x: 2.08, z: 0.05 },
      anchor: null,
      walls: [wall],
      pixelsPerMeter: 80,
      settings: DEFAULT_WALL_DRAW_SETTINGS,
    });
    expect(startSnap.snapKind).toBe("endpoint");
    expect(startSnap.point).toEqual({ x: 2, z: 0 });

    // Near midpoint (1, 0) while drawing from (1, 2)
    const midSnap = resolveWallDrawPoint({
      rawPoint: { x: 1.03, z: 0.02 },
      anchor: { x: 1, z: 2 },
      walls: [wall],
      pixelsPerMeter: 100,
      settings: DEFAULT_WALL_DRAW_SETTINGS,
    });
    expect(midSnap.snapKind).toBe("midpoint");
    expect(midSnap.point).toEqual({ x: 1, z: 0 });
  });

  it("snaps to close-loop when pointer approaches chain start with >= 3 points", () => {
    const walls = [makeWall("w1", 0, 0, 3, 0), makeWall("w2", 3, 0, 3, 2)];
    const res = resolveWallDrawPoint({
      rawPoint: { x: 0.05, z: 0.04 },
      anchor: { x: 3, z: 2 },
      walls,
      chainStart: { x: 0, z: 0 },
      chainPointCount: 3,
      pixelsPerMeter: 80,
      settings: DEFAULT_WALL_DRAW_SETTINGS,
    });
    expect(res.snapKind).toBe("close-loop");
    expect(res.isClosingLoop).toBe(true);
    expect(res.point).toEqual({ x: 0, z: 0 });
  });

  it("applies angle snap across 90/45/15/5 increments, Shift 45°, relative 90°, and Alt bypass", () => {
    const anchor = { x: 0, z: 0 };

    // ~17° with step 15° -> snaps to 15°
    const res15 = resolveWallDrawPoint({
      rawPoint: { x: 2 * Math.cos((17 * Math.PI) / 180), z: 2 * Math.sin((17 * Math.PI) / 180) },
      anchor,
      walls: [],
      pixelsPerMeter: 80,
      settings: { ...DEFAULT_WALL_DRAW_SETTINGS, angleStepDeg: 15 },
    });
    expect(res15.isAngleSnapped).toBe(true);
    expect(res15.angleDeg).toBeCloseTo(15, 0);

    // ~38° with step 90° -> snaps to 0°
    const res90 = resolveWallDrawPoint({
      rawPoint: { x: 2 * Math.cos((38 * Math.PI) / 180), z: 2 * Math.sin((38 * Math.PI) / 180) },
      anchor,
      walls: [],
      pixelsPerMeter: 80,
      settings: { ...DEFAULT_WALL_DRAW_SETTINGS, angleStepDeg: 90 },
    });
    expect(res90.angleDeg).toBeCloseTo(0, 0);

    // Shift forces 45° even when angleSnap is off
    const resShift = resolveWallDrawPoint({
      rawPoint: { x: 2 * Math.cos((42 * Math.PI) / 180), z: 2 * Math.sin((42 * Math.PI) / 180) },
      anchor,
      walls: [],
      pixelsPerMeter: 80,
      settings: { ...DEFAULT_WALL_DRAW_SETTINGS, angleSnap: false, angleStepDeg: 5 },
      forceOrthoShift: true,
    });
    expect(resShift.isAngleSnapped).toBe(true);
    expect(resShift.angleDeg).toBeCloseTo(45, 0);

    // Relative 90° snap to previous segment at 22° -> 112° even if global step is 90°
    const resRelative = resolveWallDrawPoint({
      rawPoint: { x: 2 * Math.cos((113 * Math.PI) / 180), z: 2 * Math.sin((113 * Math.PI) / 180) },
      anchor,
      prevSegmentAngleDeg: 22,
      walls: [],
      pixelsPerMeter: 80,
      settings: { ...DEFAULT_WALL_DRAW_SETTINGS, angleStepDeg: 90 },
    });
    expect(resRelative.angleDeg).toBeCloseTo(112, 0);

    // Alt bypasses snaps completely
    const resAlt = resolveWallDrawPoint({
      rawPoint: { x: 1.73, z: 0.61 },
      anchor,
      walls: [],
      pixelsPerMeter: 80,
      settings: DEFAULT_WALL_DRAW_SETTINGS,
      bypassSnap: true,
    });
    expect(resAlt.snapKind).toBe("none");
    expect(resAlt.isAngleSnapped).toBe(false);
    expect(resAlt.point.x).toBeCloseTo(1.73, 2);
    expect(resAlt.point.z).toBeCloseTo(0.61, 2);
  });

  it("applies axis alignment tracking (OTRACK) along snapped ray", () => {
    const walls = [makeWall("w1", 0, 0, 3, 0)];
    // Drawing from (0, 2) toward +X near x = 3.04 should align with x = 3
    const res = resolveWallDrawPoint({
      rawPoint: { x: 3.04, z: 2.02 },
      anchor: { x: 0, z: 2 },
      walls,
      pixelsPerMeter: 80,
      settings: DEFAULT_WALL_DRAW_SETTINGS,
    });
    expect(res.snapKind).toBe("axis-align");
    expect(res.point).toEqual({ x: 3, z: 2 });
    expect(res.alignGuideFrom).toEqual({ x: 3, z: 0 });
  });

  it("supports locked length, locked angle, and both locked simultaneously", () => {
    const anchor = { x: 1, z: 1 };

    const both = resolveWallDrawPoint({
      rawPoint: { x: 0, z: 0 },
      anchor,
      walls: [],
      pixelsPerMeter: 80,
      settings: DEFAULT_WALL_DRAW_SETTINGS,
      lockedLengthM: 2.5,
      lockedAngleDeg: 90,
    });
    expect(both.point.x).toBeCloseTo(1, 3);
    expect(both.point.z).toBeCloseTo(3.5, 3);
    expect(both.lengthM).toBeCloseTo(2.5, 3);
    expect(both.angleDeg).toBeCloseTo(90, 1);

    const lenOnly = resolveWallDrawPoint({
      rawPoint: { x: 2, z: 1.05 }, // near 0°
      anchor,
      walls: [],
      pixelsPerMeter: 80,
      settings: DEFAULT_WALL_DRAW_SETTINGS,
      lockedLengthM: 3,
    });
    expect(lenOnly.lengthM).toBeCloseTo(3, 3);
    expect(lenOnly.angleDeg).toBeCloseTo(0, 1);

    const angOnly = resolveWallDrawPoint({
      rawPoint: { x: 3, z: 3 },
      anchor,
      walls: [],
      pixelsPerMeter: 80,
      settings: DEFAULT_WALL_DRAW_SETTINGS,
      lockedAngleDeg: 45,
    });
    expect(angOnly.angleDeg).toBeCloseTo(45, 1);
    expect(angOnly.lengthM).toBeCloseTo(Math.hypot(2, 2), 2);
  });

  it("parses and formats measurements in mm, cm, and m with dot or comma", () => {
    expect(parseMeasurementToMeters("250", "cm")).toBeCloseTo(2.5, 4);
    expect(parseMeasurementToMeters("250,5", "cm")).toBeCloseTo(2.505, 4);
    expect(parseMeasurementToMeters("1200", "mm")).toBeCloseTo(1.2, 4);
    expect(parseMeasurementToMeters("3,25", "m")).toBeCloseTo(3.25, 4);
    expect(parseMeasurementToMeters("0", "cm")).toBeNull();
    expect(parseMeasurementToMeters("-10", "cm")).toBeNull();
    expect(parseMeasurementToMeters("abc", "m")).toBeNull();

    expect(formatMetersForInput(2.5, "cm")).toBe("250");
    expect(formatMetersForInput(1.2, "mm")).toBe("1200");
    expect(formatMetersForInput(3.25, "m")).toBe("3.25");

    expect(parseAngleDeg("-90")).toBe(270);
    expect(parseAngleDeg("405,5")).toBe(45.5);
  });

  it("validates minimum length, clamps bounds, updates length/angle, and builds wall outline", () => {
    expect(
      createWallSegmentBetweenPoints({ x: 0, z: 0 }, { x: 0.05, z: 0 }, 2.8, 0.15),
    ).toBeNull();

    const created = createWallSegmentBetweenPoints(
      { x: 0, z: 0 },
      { x: 200, z: 0 },
      2.8,
      0.15,
    );
    expect(created).not.toBeNull();
    expect(created!.x2).toBe(100);

    const updated = updateWallByLengthAndAngle(makeWall("w1", 1, 1, 2, 1), 3, 90);
    expect(updated).not.toBeNull();
    expect(updated!.x2).toBeCloseTo(1, 3);
    expect(updated!.z2).toBeCloseTo(4, 3);

    const outline = computeWallPolygonOutline(makeWall("w1", 0, 0, 2, 0));
    expect(outline).toHaveLength(4);
  });
});
