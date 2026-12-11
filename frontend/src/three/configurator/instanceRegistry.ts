import type * as THREE from "three";

/**
 * Registro de grupos 3D por instancia do Configurador. Permite mover/rotacionar
 * durante o drag via ref (sem `set` no Zustand a cada pointermove).
 */
const instanceGroups = new Map<string, THREE.Object3D>();

export function registerInstanceObject(id: string, obj: THREE.Object3D): () => void {
  instanceGroups.set(id, obj);
  return () => {
    if (instanceGroups.get(id) === obj) {
      instanceGroups.delete(id);
    }
  };
}

export function getInstanceObject(id: string): THREE.Object3D | undefined {
  return instanceGroups.get(id);
}

export function setInstanceObjectTransform(
  id: string,
  t: { posX?: number; posZ?: number; rotYRad?: number },
): boolean {
  const obj = instanceGroups.get(id);
  if (!obj) return false;
  if (t.posX !== undefined) obj.position.x = t.posX;
  if (t.posZ !== undefined) obj.position.z = t.posZ;
  if (t.rotYRad !== undefined) obj.rotation.y = t.rotYRad;
  return true;
}
