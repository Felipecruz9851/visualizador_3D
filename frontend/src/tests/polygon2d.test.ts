import { describe, expect, it } from "vitest";
import {
  computeConvexHull2D,
  computePolygonMetrics,
  ensureCanonicalWinding,
  polygonsOverlapSAT,
  rectFootprintFromSize,
  signedArea2D,
  simplifyClosedPolygon,
  triangulateEarClip,
  validatePolygon2D,
  type Point2D,
} from "../three/configurator/polygon2d";

describe("polygon2d", () => {
  it("normalizes negative winding to positive signed area and remaps disabled edge indices", () => {
    const ccw: Point2D[] = [
      { x: -1, z: -0.5 },
      { x: -1, z: 0.5 },
      { x: 1, z: 0.5 },
      { x: 1, z: -0.5 },
    ];
    expect(signedArea2D(ccw)).toBeLessThan(0);

    // Edge 0 in ccw is (-1,-0.5) -> (-1,0.5)
    const { vertices, disabledEdges } = ensureCanonicalWinding(ccw, [0]);
    expect(signedArea2D(vertices)).toBeGreaterThan(0);
    expect(disabledEdges).toEqual([2]);

    const a = vertices[disabledEdges[0]];
    const b = vertices[(disabledEdges[0] + 1) % vertices.length];
    expect([
      [a.x, a.z],
      [b.x, b.z],
    ]).toEqual([
      [-1, 0.5],
      [-1, -0.5],
    ]);
  });

  it("rejects self-intersecting bowtie polygons and degenerate areas", () => {
    const bowtie: Point2D[] = [
      { x: -1, z: -1 },
      { x: 1, z: 1 },
      { x: 1, z: -1 },
      { x: -1, z: 1 },
    ];
    const bowtieRes = validatePolygon2D(bowtie);
    expect(bowtieRes.valid).toBe(false);
    expect(bowtieRes.conflictingEdges.length).toBeGreaterThan(0);

    const tiny: Point2D[] = [
      { x: 0, z: 0 },
      { x: 0.006, z: 0 },
      { x: 0, z: 0.006 },
    ];
    const tinyRes = validatePolygon2D(tiny);
    expect(tinyRes.valid).toBe(false);
  });

  it("computes Convex Hull 2D and simplifies closed polygons", () => {
    const cloud: Point2D[] = [
      { x: -1, z: -1 },
      { x: 0, z: -1.005 }, // nearly collinear noise
      { x: 1, z: -1 },
      { x: 0.2, z: 0.1 }, // interior point
      { x: 1, z: 1 },
      { x: -1, z: 1 },
    ];
    const hull = computeConvexHull2D(cloud);
    expect(hull.length).toBe(5);
    expect(signedArea2D(hull)).toBeGreaterThan(0);

    const simplified = simplifyClosedPolygon(hull, 0.02);
    expect(simplified.length).toBe(4);
    expect(validatePolygon2D(simplified).valid).toBe(true);
  });

  it("triangulates concave L-shaped polygon via ear-clipping preserving exact area", () => {
    const lShape: Point2D[] = [
      { x: -1, z: -1 },
      { x: 1, z: -1 },
      { x: 1, z: 0 },
      { x: 0, z: 0 },
      { x: 0, z: 1 },
      { x: -1, z: 1 },
    ];
    const metrics = computePolygonMetrics(lShape);
    expect(metrics.areaSqM).toBeCloseTo(3.0, 5);

    const tris = triangulateEarClip(lShape);
    expect(tris.length).toBe(4);
    const totalTriArea = tris.reduce(
      (acc, [a, b, c]) => acc + Math.abs(signedArea2D([a, b, c])),
      0,
    );
    expect(totalTriArea).toBeCloseTo(3.0, 5);
  });

  it("checks SAT 2D overlap allowing flush contact within 2mm and detecting concave notch intrusion", () => {
    const lShape: Point2D[] = [
      { x: -1, z: -1 },
      { x: 1, z: -1 },
      { x: 1, z: 0 },
      { x: 0, z: 0 },
      { x: 0, z: 1 },
      { x: -1, z: 1 },
    ];

    // Square tucked cleanly inside the concave notch [0..1, 0..1] flush with faces (0mm overlap)
    const puffFlush = rectFootprintFromSize(1.0, 1.0).map((p) => ({
      x: p.x + 0.5,
      z: p.z + 0.5,
    }));
    expect(polygonsOverlapSAT(lShape, puffFlush, 0.002)).toBe(false);

    // 1mm micro-contact tolerance also allowed
    const puff1mm = rectFootprintFromSize(1.0, 1.0).map((p) => ({
      x: p.x + 0.499,
      z: p.z + 0.5,
    }));
    expect(polygonsOverlapSAT(lShape, puff1mm, 0.002)).toBe(false);

    // 20mm real penetration detected
    const puffOverlap = rectFootprintFromSize(1.0, 1.0).map((p) => ({
      x: p.x + 0.48,
      z: p.z + 0.48,
    }));
    expect(polygonsOverlapSAT(lShape, puffOverlap, 0.002)).toBe(true);
  });
});
