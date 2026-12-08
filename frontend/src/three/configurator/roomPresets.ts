import type { ParedeSegmento, SalaConfig, SalaModo, SnapConfig } from "../../api/types";
import { ensureCanonicalWinding, type Point2D, type WorldEdge2D } from "./polygon2d";

export const DEFAULT_SNAP_CONFIG: SnapConfig = {
  habilitado: true,
  distancia_m: 0.28,
  auto_alinhar_rotacao: true,
  evitar_colisao: true,
  passo_rotacao_graus: 15,
};

export const DEFAULT_SALA_CONFIG: SalaConfig = {
  modo: "livre",
  largura_m: 6.0,
  profundidade_m: 5.0,
  altura_parede_m: 2.8,
  mostrar_paredes: false,
  paredes: [],
};

function makeWall(
  id: string,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  altura_m: number,
  espessura_m = 0.15,
): ParedeSegmento {
  return {
    id,
    x1: Number(x1.toFixed(4)),
    z1: Number(z1.toFixed(4)),
    x2: Number(x2.toFixed(4)),
    z2: Number(z2.toFixed(4)),
    altura_m,
    espessura_m,
    snap_habilitado: true,
  };
}

/**
 * Builds closed-loop architectural walls in canonical clockwise winding (+X right, +Z down)
 * so every segment's inner face normal is (-dz/L, dx/L) pointing cleanly into the room.
 */
export function buildPresetWalls(
  modo: SalaModo,
  larguraM: number,
  profundidadeM: number,
  alturaParedeM: number,
): ParedeSegmento[] {
  const w = Math.max(1.5, larguraM);
  const d = Math.max(1.5, profundidadeM);
  const h = Math.max(0.5, alturaParedeM);
  const hw = w * 0.5;
  const hd = d * 0.5;

  switch (modo) {
    case "livre":
      return [];

    case "retangular":
      return [
        makeWall("parede-norte", -hw, -hd, hw, -hd, h),
        makeWall("parede-leste", hw, -hd, hw, hd, h),
        makeWall("parede-sul", hw, hd, -hw, hd, h),
        makeWall("parede-oeste", -hw, hd, -hw, -hd, h),
      ];

    case "em_l": {
      const cutX = w * 0.42;
      const cutZ = d * 0.42;
      return [
        makeWall("parede-norte", -hw, -hd, hw - cutX, -hd, h),
        makeWall("parede-recorte-vert", hw - cutX, -hd, hw - cutX, -hd + cutZ, h),
        makeWall("parede-recorte-horiz", hw - cutX, -hd + cutZ, hw, -hd + cutZ, h),
        makeWall("parede-leste", hw, -hd + cutZ, hw, hd, h),
        makeWall("parede-sul", hw, hd, -hw, hd, h),
        makeWall("parede-oeste", -hw, hd, -hw, -hd, h),
      ];
    }

    case "chanfrada": {
      const chamfer = Math.min(w, d) * 0.34;
      return [
        makeWall("parede-norte", -hw, -hd, hw - chamfer, -hd, h),
        makeWall("parede-chanfro-45", hw - chamfer, -hd, hw, -hd + chamfer, h),
        makeWall("parede-leste", hw, -hd + chamfer, hw, hd, h),
        makeWall("parede-sul", hw, hd, -hw, hd, h),
        makeWall("parede-oeste", -hw, hd, -hw, -hd, h),
      ];
    }

    case "personalizada":
      return [];
  }
}

export function createCustomWallFromAngle(
  startX: number,
  startZ: number,
  lengthM: number,
  angleDeg: number,
  alturaM = 2.8,
): ParedeSegmento {
  const rad = (angleDeg * Math.PI) / 180;
  const safeLen = Math.max(0.2, lengthM);
  const x2 = startX + Math.cos(rad) * safeLen;
  const z2 = startZ + Math.sin(rad) * safeLen;
  const id = `parede-custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  return makeWall(id, startX, startZ, x2, z2, alturaM);
}

/**
 * Converts a wall segment into its physical footprint rectangle (offset outward from the inner snap plane
 * so the inner face sits exactly on the segment line [x1,z1]->[x2,z2]).
 */
export function wallToCollisionPolygon(wall: ParedeSegmento): Point2D[] {
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) {
    return [];
  }
  // Outward vector pointing outside the room (for clockwise room perimeter)
  const outX = dz / len;
  const outZ = -dx / len;
  const thick = Math.max(0.05, wall.espessura_m);

  const p1 = { x: wall.x1, z: wall.z1 };
  const p2 = { x: wall.x2, z: wall.z2 };
  const p3 = { x: wall.x2 + outX * thick, z: wall.z2 + outZ * thick };
  const p4 = { x: wall.x1 + outX * thick, z: wall.z1 + outZ * thick };

  return ensureCanonicalWinding([p1, p2, p3, p4]).vertices;
}

/**
 * Generates snap target edges for a wall.
 * For closed room presets, the inner face normal (-dz/L, dx/L) faces the usable floor.
 * For custom standalone walls, both sides are exposed so snapping works from either side.
 */
export function wallSegmentToSnapEdges(
  wall: ParedeSegmento,
  allowBothSides = false,
): WorldEdge2D[] {
  if (!wall.snap_habilitado) {
    return [];
  }
  const dx = wall.x2 - wall.x1;
  const dz = wall.z2 - wall.z1;
  const len = Math.hypot(dx, dz);
  if (len < 0.05) {
    return [];
  }
  const tx = dx / len;
  const tz = dz / len;
  // Inner normal (into room when walls follow clockwise winding)
  const inNormal = { x: -tz, z: tx };

  const innerEdge: WorldEdge2D = {
    index: 0,
    start: { x: wall.x1, z: wall.z1 },
    end: { x: wall.x2, z: wall.z2 },
    midpoint: { x: (wall.x1 + wall.x2) * 0.5, z: (wall.z1 + wall.z2) * 0.5 },
    length: len,
    tangent: { x: tx, z: tz },
    normal: inNormal,
    snapEnabled: true,
  };

  if (!allowBothSides) {
    return [innerEdge];
  }

  const thick = Math.max(0.05, wall.espessura_m);
  const outX = tz;
  const outZ = -tx;
  const outerEdge: WorldEdge2D = {
    index: 1,
    start: { x: wall.x2 + outX * thick, z: wall.z2 + outZ * thick },
    end: { x: wall.x1 + outX * thick, z: wall.z1 + outZ * thick },
    midpoint: {
      x: (wall.x1 + wall.x2) * 0.5 + outX * thick,
      z: (wall.z1 + wall.z2) * 0.5 + outZ * thick,
    },
    length: len,
    tangent: { x: -tx, z: -tz },
    normal: { x: outX, z: outZ },
    snapEnabled: true,
  };

  return [innerEdge, outerEdge];
}
