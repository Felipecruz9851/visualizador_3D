import * as THREE from "three";

export const FLOOR_PLANE = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
export const MAX_FLOOR_DRAG_RADIUS_M = 200;

export interface ClientViewportRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Intersects a 3D pointer ray with the floor plane (y = 0) to eliminate parallax
 * offset jumps when dragging elevated 3D meshes in perspective cameras.
 */
export function intersectRayWithFloor(
  ray: THREE.Ray | undefined,
  fallbackPoint: THREE.Vector3,
): THREE.Vector3 {
  if (ray) {
    const target = new THREE.Vector3();
    const hit = ray.intersectPlane(FLOOR_PLANE, target);
    if (
      hit &&
      Number.isFinite(hit.x) &&
      Number.isFinite(hit.z) &&
      Math.hypot(hit.x, hit.z) <= MAX_FLOOR_DRAG_RADIUS_M
    ) {
      hit.y = 0;
      return hit;
    }
  }
  return new THREE.Vector3(fallbackPoint.x, 0, fallbackPoint.z);
}

/**
 * Projects a client pointer coordinate directly onto the y = 0 floor plane
 * without relying on scene raycast hits (works for both Perspective and Orthographic cameras).
 */
export function projectClientPointToFloor(
  clientX: number,
  clientY: number,
  rect: ClientViewportRect,
  camera: THREE.Camera,
  raycaster?: THREE.Raycaster,
): THREE.Vector3 | null {
  if (rect.width <= 0 || rect.height <= 0) {
    return null;
  }

  const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
  const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;
  if (!Number.isFinite(ndcX) || !Number.isFinite(ndcY)) {
    return null;
  }

  const rc = raycaster ?? new THREE.Raycaster();
  rc.setFromCamera(new THREE.Vector2(ndcX, ndcY), camera);

  const hit = new THREE.Vector3();
  const intersected = rc.ray.intersectPlane(FLOOR_PLANE, hit);
  if (
    !intersected ||
    !Number.isFinite(hit.x) ||
    !Number.isFinite(hit.z) ||
    Math.hypot(hit.x, hit.z) > MAX_FLOOR_DRAG_RADIUS_M
  ) {
    return null;
  }

  hit.y = 0;
  return hit;
}
