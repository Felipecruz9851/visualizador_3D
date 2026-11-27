import type * as THREE from "three";

export interface ObjectWithUserData {
  userData?: unknown;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Fault-tolerant reader for `object3d.userData` / `extras` (`FR-015`).
 * Never throws on missing, null, malformed JSON, arrays, primitives, or throwing getters.
 */
export function safeReadNodeExtras(
  object3d: THREE.Object3D | ObjectWithUserData | null | undefined,
): Record<string, unknown> {
  try {
    if (!object3d) {
      return {};
    }

    const userData = object3d.userData;
    if (!isPlainRecord(userData)) {
      return {};
    }

    if ("extras" in userData) {
      const rawExtras = userData.extras;
      if (typeof rawExtras === "string") {
        const trimmed = rawExtras.trim();
        if (!trimmed) {
          return {};
        }
        const parsed: unknown = JSON.parse(trimmed);
        return isPlainRecord(parsed) ? { ...parsed } : {};
      }
      return isPlainRecord(rawExtras) ? { ...rawExtras } : {};
    }

    return { ...userData };
  } catch {
    return {};
  }
}
