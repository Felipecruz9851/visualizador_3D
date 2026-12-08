import * as THREE from "three";

export interface Point2D {
  x: number;
  z: number;
}

export interface WorldEdge2D {
  index: number;
  start: Point2D;
  end: Point2D;
  midpoint: Point2D;
  length: number;
  tangent: Point2D;
  normal: Point2D;
  snapEnabled: boolean;
}

export interface PolygonEdgeMetric {
  index: number;
  start: Point2D;
  end: Point2D;
  midpoint: Point2D;
  lengthM: number;
  normal: Point2D;
  /** Orientation of the edge vector in degrees [0, 360). */
  edgeAngleDeg: number;
  /** Orientation of the outward normal in degrees [0, 360). */
  normalAngleDeg: number;
  snapEnabled: boolean;
}

export interface PolygonMetrics {
  vertexCount: number;
  areaSqM: number;
  perimeterM: number;
  edges: PolygonEdgeMetric[];
}

export interface PolygonValidationResult {
  valid: boolean;
  errors: string[];
  conflictingEdges: number[];
  normalizedVertices: Point2D[];
  normalizedDisabledEdges: number[];
}

const EPS = 1e-9;
export const MIN_POLYGON_EDGE_LENGTH_M = 0.005;
export const MIN_POLYGON_AREA_SQM = 1e-4;

export function roundCoord(value: number, decimals = 6): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function wrapAnglePi(rad: number): number {
  let a = (rad + Math.PI) % (2 * Math.PI);
  if (a < 0) {
    a += 2 * Math.PI;
  }
  return a - Math.PI;
}

export function normalizeDeg360(deg: number): number {
  const mod = ((deg % 360) + 360) % 360;
  return Object.is(mod, -0) ? 0 : mod;
}

export function rotatePointY(p: Point2D, rotYRad: number): Point2D {
  const c = Math.cos(rotYRad);
  const s = Math.sin(rotYRad);
  return {
    x: p.x * c + p.z * s,
    z: -p.x * s + p.z * c,
  };
}

export function rotateNormalY(n: Point2D, rotYRad: number): Point2D {
  const r = rotatePointY(n, rotYRad);
  const len = Math.hypot(r.x, r.z) || 1;
  return { x: r.x / len, z: r.z / len };
}

/**
 * Signed area in XZ plane (+X right, +Z down):
 * positive when vertices follow canonical clockwise order on screen.
 */
export function signedArea2D(vertices: ReadonlyArray<Point2D>): number {
  const n = vertices.length;
  if (n < 3) {
    return 0;
  }
  let sum = 0;
  for (let i = 0; i < n; i += 1) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    sum += a.x * b.z - b.x * a.z;
  }
  return 0.5 * sum;
}

/**
 * Ensures canonical positive signed area (A > 0) and remaps disabled edge indices if reversed.
 */
export function ensureCanonicalWinding(
  vertices: ReadonlyArray<Point2D>,
  disabledEdges: ReadonlyArray<number> = [],
): { vertices: Point2D[]; disabledEdges: number[] } {
  const n = vertices.length;
  const cleaned = vertices.map((v) => ({
    x: roundCoord(v.x),
    z: roundCoord(v.z),
  }));
  const validDisabled = Array.from(
    new Set(disabledEdges.filter((idx) => Number.isInteger(idx) && idx >= 0 && idx < n)),
  ).sort((a, b) => a - b);

  if (n < 3) {
    return { vertices: cleaned, disabledEdges: validDisabled };
  }

  const area = signedArea2D(cleaned);
  if (area < 0) {
    const reversed = [...cleaned].reverse();
    const remapped = Array.from(
      new Set(validDisabled.map((idx) => (n - 2 - idx + n) % n)),
    ).sort((a, b) => a - b);
    return { vertices: reversed, disabledEdges: remapped };
  }

  return { vertices: cleaned, disabledEdges: validDisabled };
}

function orient2D(a: Point2D, b: Point2D, c: Point2D): number {
  return (b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x);
}

function onSegment(a: Point2D, b: Point2D, p: Point2D): boolean {
  return (
    p.x >= Math.min(a.x, b.x) - EPS &&
    p.x <= Math.max(a.x, b.x) + EPS &&
    p.z >= Math.min(a.z, b.z) - EPS &&
    p.z <= Math.max(a.z, b.z) + EPS
  );
}

export function segmentsIntersect(
  a1: Point2D,
  a2: Point2D,
  b1: Point2D,
  b2: Point2D,
): boolean {
  if (
    Math.max(a1.x, a2.x) + EPS < Math.min(b1.x, b2.x) ||
    Math.max(b1.x, b2.x) + EPS < Math.min(a1.x, a2.x) ||
    Math.max(a1.z, a2.z) + EPS < Math.min(b1.z, b2.z) ||
    Math.max(b1.z, b2.z) + EPS < Math.min(a1.z, a2.z)
  ) {
    return false;
  }

  const o1 = orient2D(a1, a2, b1);
  const o2 = orient2D(a1, a2, b2);
  const o3 = orient2D(b1, b2, a1);
  const o4 = orient2D(b1, b2, a2);

  if (((o1 > EPS && o2 < -EPS) || (o1 < -EPS && o2 > EPS)) &&
      ((o3 > EPS && o4 < -EPS) || (o3 < -EPS && o4 > EPS))) {
    return true;
  }

  if (Math.abs(o1) <= EPS && onSegment(a1, a2, b1)) return true;
  if (Math.abs(o2) <= EPS && onSegment(a1, a2, b2)) return true;
  if (Math.abs(o3) <= EPS && onSegment(b1, b2, a1)) return true;
  if (Math.abs(o4) <= EPS && onSegment(b1, b2, a2)) return true;
  return false;
}

export function validatePolygon2D(
  vertices: ReadonlyArray<Point2D>,
  disabledEdges: ReadonlyArray<number> = [],
): PolygonValidationResult {
  const errors: string[] = [];
  const conflictingSet = new Set<number>();
  const n = vertices.length;

  if (n < 3) {
    errors.push("O polígono precisa ter pelo menos 3 vértices.");
  } else if (n > 64) {
    errors.push("O polígono pode ter no máximo 64 vértices.");
  }

  for (let i = 0; i < n; i += 1) {
    const v = vertices[i];
    if (!Number.isFinite(v.x) || !Number.isFinite(v.z)) {
      errors.push(`Vértice ${i + 1} possui coordenada inválida.`);
      break;
    }
  }

  if (n >= 3 && errors.length === 0) {
    for (let i = 0; i < n; i += 1) {
      const a = vertices[i];
      const b = vertices[(i + 1) % n];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < MIN_POLYGON_EDGE_LENGTH_M) {
        errors.push(`Aresta ${i + 1} é menor que o mínimo de 5 mm.`);
        conflictingSet.add(i);
      }
    }

    for (let i = 0; i < n; i += 1) {
      const prev = vertices[(i - 1 + n) % n];
      const curr = vertices[i];
      const next = vertices[(i + 1) % n];
      if (Math.abs(orient2D(prev, curr, next)) <= EPS) {
        const dot =
          (curr.x - prev.x) * (next.x - curr.x) +
          (curr.z - prev.z) * (next.z - curr.z);
        if (dot < -EPS) {
          errors.push(`Dobra colinear sobreposta no vértice ${i + 1}.`);
          conflictingSet.add((i - 1 + n) % n);
          conflictingSet.add(i);
        }
      }
    }

    for (let i = 0; i < n; i += 1) {
      const a1 = vertices[i];
      const a2 = vertices[(i + 1) % n];
      for (let j = i + 2; j < n; j += 1) {
        if (i === 0 && j === n - 1) {
          continue;
        }
        const b1 = vertices[j];
        const b2 = vertices[(j + 1) % n];
        if (segmentsIntersect(a1, a2, b1, b2)) {
          errors.push(`Auto-interseção entre as arestas ${i + 1} e ${j + 1}.`);
          conflictingSet.add(i);
          conflictingSet.add(j);
        }
      }
    }

    const absArea = Math.abs(signedArea2D(vertices));
    if (absArea < MIN_POLYGON_AREA_SQM) {
      errors.push("A área do polígono é muito pequena ou degenerada.");
    }
  }

  const normalized = ensureCanonicalWinding(vertices, disabledEdges);
  return {
    valid: errors.length === 0,
    errors,
    conflictingEdges: Array.from(conflictingSet).sort((a, b) => a - b),
    normalizedVertices: normalized.vertices,
    normalizedDisabledEdges: normalized.disabledEdges,
  };
}

export function isSimplePolygon(vertices: ReadonlyArray<Point2D>): boolean {
  return validatePolygon2D(vertices).valid;
}

/**
 * Generates canonical rectangular footprint centered at (0, 0) in meters.
 */
export function rectFootprintFromSize(widthM: number, depthM: number): Point2D[] {
  const hw = Math.max(widthM, 0.02) * 0.5;
  const hd = Math.max(depthM, 0.02) * 0.5;
  return [
    { x: roundCoord(-hw), z: roundCoord(-hd) },
    { x: roundCoord(hw), z: roundCoord(-hd) },
    { x: roundCoord(hw), z: roundCoord(hd) },
    { x: roundCoord(-hw), z: roundCoord(hd) },
  ];
}

export function transformPolygonToWorld(
  localVertices: ReadonlyArray<Point2D>,
  posX: number,
  posZ: number,
  rotYRad: number,
): Point2D[] {
  const c = Math.cos(rotYRad);
  const s = Math.sin(rotYRad);
  return localVertices.map((v) => ({
    x: posX + v.x * c + v.z * s,
    z: posZ - v.x * s + v.z * c,
  }));
}

export function extractWorldEdges(
  localVertices: ReadonlyArray<Point2D>,
  posX: number,
  posZ: number,
  rotYRad: number,
  disabledEdges: ReadonlyArray<number> = [],
): WorldEdge2D[] {
  const worldVerts = transformPolygonToWorld(localVertices, posX, posZ, rotYRad);
  const disabledSet = new Set(disabledEdges);
  const n = worldVerts.length;
  const edges: WorldEdge2D[] = [];

  for (let i = 0; i < n; i += 1) {
    const start = worldVerts[i];
    const end = worldVerts[(i + 1) % n];
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const length = Math.hypot(dx, dz);
    if (length < 1e-6) {
      continue;
    }
    const tangent = { x: dx / length, z: dz / length };
    const normal = { x: dz / length, z: -dx / length };
    edges.push({
      index: i,
      start,
      end,
      midpoint: {
        x: (start.x + end.x) * 0.5,
        z: (start.z + end.z) * 0.5,
      },
      length,
      tangent,
      normal,
      snapEnabled: !disabledSet.has(i),
    });
  }

  return edges;
}

export function computePolygonMetrics(
  vertices: ReadonlyArray<Point2D>,
  disabledEdges: ReadonlyArray<number> = [],
): PolygonMetrics {
  const { vertices: canonical, disabledEdges: normDisabled } = ensureCanonicalWinding(
    vertices,
    disabledEdges,
  );
  const disabledSet = new Set(normDisabled);
  const n = canonical.length;
  let perimeterM = 0;
  const edges: PolygonEdgeMetric[] = [];

  for (let i = 0; i < n; i += 1) {
    const start = canonical[i];
    const end = canonical[(i + 1) % n];
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const lengthM = Math.hypot(dx, dz);
    perimeterM += lengthM;
    const normal =
      lengthM > 1e-6
        ? { x: dz / lengthM, z: -dx / lengthM }
        : { x: 0, z: -1 };
    const edgeAngleDeg = normalizeDeg360((Math.atan2(dz, dx) * 180) / Math.PI);
    const normalAngleDeg = normalizeDeg360(
      (Math.atan2(normal.z, normal.x) * 180) / Math.PI,
    );
    edges.push({
      index: i,
      start,
      end,
      midpoint: { x: (start.x + end.x) * 0.5, z: (start.z + end.z) * 0.5 },
      lengthM,
      normal,
      edgeAngleDeg,
      normalAngleDeg,
      snapEnabled: !disabledSet.has(i),
    });
  }

  return {
    vertexCount: n,
    areaSqM: Math.abs(signedArea2D(canonical)),
    perimeterM,
    edges,
  };
}

/**
 * Andrew's monotone chain 2D Convex Hull returning vertices in canonical A > 0 winding.
 */
export function computeConvexHull2D(points: ReadonlyArray<Point2D>): Point2D[] {
  if (points.length <= 2) {
    return points.map((p) => ({ x: roundCoord(p.x), z: roundCoord(p.z) }));
  }

  const sorted = [...points]
    .map((p) => ({ x: p.x, z: p.z }))
    .sort((a, b) => (a.x !== b.x ? a.x - b.x : a.z - b.z));

  const deduped: Point2D[] = [];
  for (const pt of sorted) {
    const prev = deduped[deduped.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.z - prev.z) > 1e-5) {
      deduped.push(pt);
    }
  }
  if (deduped.length < 3) {
    return deduped;
  }

  const lower: Point2D[] = [];
  for (const p of deduped) {
    while (
      lower.length >= 2 &&
      orient2D(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-9
    ) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Point2D[] = [];
  for (let i = deduped.length - 1; i >= 0; i -= 1) {
    const p = deduped[i];
    while (
      upper.length >= 2 &&
      orient2D(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-9
    ) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  const hull = [...lower, ...upper];
  return ensureCanonicalWinding(hull).vertices;
}

function perpendicularDistance(pt: Point2D, lineStart: Point2D, lineEnd: Point2D): number {
  const dx = lineEnd.x - lineStart.x;
  const dz = lineEnd.z - lineStart.z;
  const len = Math.hypot(dx, dz);
  if (len <= 1e-9) {
    return Math.hypot(pt.x - lineStart.x, pt.z - lineStart.z);
  }
  return Math.abs(dx * (lineStart.z - pt.z) - (lineStart.x - pt.x) * dz) / len;
}

function douglasPeuckerChain(
  pts: ReadonlyArray<Point2D>,
  toleranceM: number,
): Point2D[] {
  if (pts.length <= 2) {
    return [...pts];
  }
  let maxDist = -1;
  let splitIdx = 0;
  const first = pts[0];
  const last = pts[pts.length - 1];

  for (let i = 1; i < pts.length - 1; i += 1) {
    const d = perpendicularDistance(pts[i], first, last);
    if (d > maxDist) {
      maxDist = d;
      splitIdx = i;
    }
  }

  if (maxDist > toleranceM) {
    const left = douglasPeuckerChain(pts.slice(0, splitIdx + 1), toleranceM);
    const right = douglasPeuckerChain(pts.slice(splitIdx), toleranceM);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

/**
 * Simplifies a closed polygon while guaranteeing >= 3 vertices and canonical winding.
 */
export function simplifyClosedPolygon(
  vertices: ReadonlyArray<Point2D>,
  toleranceM: number,
): Point2D[] {
  if (vertices.length <= 3 || toleranceM <= 0) {
    return ensureCanonicalWinding(vertices).vertices;
  }

  const n = vertices.length;
  let idxA = 0;
  let idxB = Math.floor(n / 2);
  let bestDistSq = -1;

  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const dx = vertices[j].x - vertices[i].x;
      const dz = vertices[j].z - vertices[i].z;
      const dSq = dx * dx + dz * dz;
      if (dSq > bestDistSq) {
        bestDistSq = dSq;
        idxA = i;
        idxB = j;
      }
    }
  }

  const chain1: Point2D[] = [];
  for (let i = idxA; ; i = (i + 1) % n) {
    chain1.push(vertices[i]);
    if (i === idxB) break;
  }

  const chain2: Point2D[] = [];
  for (let i = idxB; ; i = (i + 1) % n) {
    chain2.push(vertices[i]);
    if (i === idxA) break;
  }

  const s1 = douglasPeuckerChain(chain1, toleranceM);
  const s2 = douglasPeuckerChain(chain2, toleranceM);
  const merged = [...s1.slice(0, -1), ...s2.slice(0, -1)];

  if (merged.length < 3) {
    return ensureCanonicalWinding(vertices).vertices;
  }
  const normalized = ensureCanonicalWinding(merged).vertices;
  if (!isSimplePolygon(normalized)) {
    return ensureCanonicalWinding(vertices).vertices;
  }
  return normalized;
}

/**
 * Extracts a simplified 2D Convex Hull footprint in XZ (meters, centered on base pivot)
 * directly from all mesh vertices inside an Object3D.
 */
export function extractAutoContourFromObject3D(
  object3D: THREE.Object3D,
  pivotOffset: { x: number; y: number; z: number },
  toleranceM = 0.02,
  fallbackSize?: { widthM: number; depthM: number },
): Point2D[] {
  object3D.updateMatrixWorld(true);
  const points: Point2D[] = [];
  const temp = new THREE.Vector3();

  object3D.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh !== true) {
      return;
    }
    const mesh = obj as THREE.Mesh;
    if (mesh.userData?.isHelper === true) {
      return;
    }
    const posAttr = mesh.geometry?.attributes?.position;
    if (!posAttr || posAttr.count === 0) {
      return;
    }

    const stride = posAttr.count > 12000 ? Math.ceil(posAttr.count / 6000) : 1;
    for (let i = 0; i < posAttr.count; i += stride) {
      temp.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
      const x = temp.x + pivotOffset.x;
      const z = temp.z + pivotOffset.z;
      if (Number.isFinite(x) && Number.isFinite(z)) {
        points.push({ x, z });
      }
    }
  });

  if (points.length < 3) {
    return rectFootprintFromSize(
      fallbackSize?.widthM ?? 1,
      fallbackSize?.depthM ?? 1,
    );
  }

  const hull = computeConvexHull2D(points);
  if (hull.length < 3) {
    return rectFootprintFromSize(
      fallbackSize?.widthM ?? 1,
      fallbackSize?.depthM ?? 1,
    );
  }

  const simplified = simplifyClosedPolygon(hull, toleranceM);
  return simplified.length >= 3 ? simplified : hull;
}

function pointInTriangleCanonical(
  p: Point2D,
  a: Point2D,
  b: Point2D,
  c: Point2D,
): boolean {
  const o1 = orient2D(a, b, p);
  const o2 = orient2D(b, c, p);
  const o3 = orient2D(c, a, p);
  return o1 >= -1e-9 && o2 >= -1e-9 && o3 >= -1e-9;
}

/**
 * Ear-clipping triangulation supporting both convex and concave simple polygons.
 */
export function triangulateEarClip(
  vertices: ReadonlyArray<Point2D>,
): Array<[Point2D, Point2D, Point2D]> {
  const { vertices: poly } = ensureCanonicalWinding(vertices);
  const n = poly.length;
  if (n < 3) {
    return [];
  }
  if (n === 3) {
    return [[poly[0], poly[1], poly[2]]];
  }

  const indices = poly.map((_, idx) => idx);
  const triangles: Array<[Point2D, Point2D, Point2D]> = [];
  let guard = 0;
  const maxIterations = n * n * 2;

  while (indices.length > 3 && guard < maxIterations) {
    guard += 1;
    let earFound = false;
    const m = indices.length;

    for (let i = 0; i < m; i += 1) {
      const prevIdx = indices[(i - 1 + m) % m];
      const currIdx = indices[i];
      const nextIdx = indices[(i + 1) % m];

      const a = poly[prevIdx];
      const b = poly[currIdx];
      const c = poly[nextIdx];

      // In canonical A > 0 winding, convex corners satisfy orient2D(a, b, c) > 0
      if (orient2D(a, b, c) <= 1e-9) {
        continue;
      }

      let containsOther = false;
      for (let j = 0; j < m; j += 1) {
        const testIdx = indices[j];
        if (testIdx === prevIdx || testIdx === currIdx || testIdx === nextIdx) {
          continue;
        }
        if (pointInTriangleCanonical(poly[testIdx], a, b, c)) {
          containsOther = true;
          break;
        }
      }

      if (!containsOther) {
        triangles.push([a, b, c]);
        indices.splice(i, 1);
        earFound = true;
        break;
      }
    }

    if (!earFound) {
      break;
    }
  }

  if (indices.length === 3) {
    triangles.push([poly[indices[0]], poly[indices[1]], poly[indices[2]]]);
  }

  return triangles;
}

function getPolygonAabb(poly: ReadonlyArray<Point2D>): {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
} {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of poly) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
}

function trianglesOverlapSAT(
  t1: [Point2D, Point2D, Point2D],
  t2: [Point2D, Point2D, Point2D],
  contactToleranceM: number,
): boolean {
  const polys: Array<[Point2D, Point2D, Point2D]> = [t1, t2];

  for (const tri of polys) {
    for (let i = 0; i < 3; i += 1) {
      const a = tri[i];
      const b = tri[(i + 1) % 3];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-9) continue;
      const axisX = dz / len;
      const axisZ = -dx / len;

      let min1 = Infinity;
      let max1 = -Infinity;
      for (const p of t1) {
        const proj = p.x * axisX + p.z * axisZ;
        if (proj < min1) min1 = proj;
        if (proj > max1) max1 = proj;
      }

      let min2 = Infinity;
      let max2 = -Infinity;
      for (const p of t2) {
        const proj = p.x * axisX + p.z * axisZ;
        if (proj < min2) min2 = proj;
        if (proj > max2) max2 = proj;
      }

      const overlap = Math.min(max1, max2) - Math.max(min1, min2);
      if (overlap <= contactToleranceM) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Exact 2D overlap check for arbitrary simple (convex or concave) polygons using
 * ear-clipping + SAT, allowing flush face contact within `contactToleranceM`.
 */
export function polygonsOverlapSAT(
  worldPolyA: ReadonlyArray<Point2D>,
  worldPolyB: ReadonlyArray<Point2D>,
  contactToleranceM = 0.002,
): boolean {
  if (worldPolyA.length < 3 || worldPolyB.length < 3) {
    return false;
  }

  const boxA = getPolygonAabb(worldPolyA);
  const boxB = getPolygonAabb(worldPolyB);
  if (
    boxA.maxX - contactToleranceM <= boxB.minX ||
    boxB.maxX - contactToleranceM <= boxA.minX ||
    boxA.maxZ - contactToleranceM <= boxB.minZ ||
    boxB.maxZ - contactToleranceM <= boxA.minZ
  ) {
    return false;
  }

  const trisA = triangulateEarClip(worldPolyA);
  const trisB = triangulateEarClip(worldPolyB);

  for (const ta of trisA) {
    for (const tb of trisB) {
      if (trianglesOverlapSAT(ta, tb, contactToleranceM)) {
        return true;
      }
    }
  }

  return false;
}
