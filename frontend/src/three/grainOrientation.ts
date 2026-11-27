import * as THREE from "three";
import type { SentidoTrama, SentidoVeio } from "../api/types";

export type LocalAxis = "x" | "y" | "z";

export interface GrainOrientationOptions {
  sentido_veio?: SentidoVeio | null;
  angulo_veio_graus?: number | null;
  sentido_trama?: SentidoTrama | null;
}

export interface GrainOrientationResult {
  localSize: THREE.Vector3;
  longestAxis: LocalAxis;
  secondLongestAxis: LocalAxis;
  shortestAxis: LocalAxis;
  longestExtent: number;
  secondLongestExtent: number;
  shortestExtent: number;
  isDirectional: boolean;
  baseAngleRad: number;
  userAngleRad: number;
  totalAngleRad: number;
  targetAxisVector: THREE.Vector3;
  rotationMatrix: THREE.Matrix4;
}

function axisToVector(axis: LocalAxis): THREE.Vector3 {
  switch (axis) {
    case "x":
      return new THREE.Vector3(1, 0, 0);
    case "y":
      return new THREE.Vector3(0, 1, 0);
    case "z":
      return new THREE.Vector3(0, 0, 1);
  }
}

/**
 * Computes physical grain/weave orientation strictly from the mesh's **local** geometry `Box3`
 * (`geometry.computeBoundingBox()`, never global scene axes) so rotated or inclined parts
 * keep realistic wood-grain alignment (`FR-008`, Principle IV).
 */
export function computeGrainOrientation(
  geometry: THREE.BufferGeometry,
  options?: GrainOrientationOptions,
): GrainOrientationResult {
  if (!geometry.boundingBox) {
    geometry.computeBoundingBox();
  }

  const localSize = new THREE.Vector3(1, 1, 1);
  if (geometry.boundingBox && !geometry.boundingBox.isEmpty()) {
    geometry.boundingBox.getSize(localSize);
    if (
      !Number.isFinite(localSize.x) ||
      !Number.isFinite(localSize.y) ||
      !Number.isFinite(localSize.z)
    ) {
      localSize.set(1, 1, 1);
    }
  }

  const rankedAxes = (
    [
      { axis: "x", extent: Math.max(0, localSize.x), order: 0 },
      { axis: "y", extent: Math.max(0, localSize.y), order: 1 },
      { axis: "z", extent: Math.max(0, localSize.z), order: 2 },
    ] as Array<{ axis: LocalAxis; extent: number; order: number }>
  ).sort((a, b) => {
    if (b.extent !== a.extent) {
      return b.extent - a.extent;
    }
    return a.order - b.order;
  });

  const longest = rankedAxes[0];
  const secondLongest = rankedAxes[1];
  const shortest = rankedAxes[2];

  const uVec = axisToVector(longest.axis);
  const vVec = axisToVector(secondLongest.axis);
  const nVec = new THREE.Vector3().crossVectors(uVec, vVec);
  if (nVec.lengthSq() === 0) {
    nVec.copy(axisToVector(shortest.axis));
  } else {
    nVec.normalize();
  }

  const sentidoVeio = options?.sentido_veio ?? null;
  const sentidoTrama = options?.sentido_trama ?? null;
  const isDirectional = sentidoVeio !== "nao_aplica";

  let baseAngleRad = 0;
  const targetAxisVector = uVec.clone();

  if (!isDirectional) {
    baseAngleRad = 0;
  } else if (
    sentidoVeio === "largura" ||
    sentidoTrama === "rotacionado_90"
  ) {
    baseAngleRad = Math.PI / 2;
    targetAxisVector.copy(vVec);
  }

  const rawDegrees = isDirectional ? (options?.angulo_veio_graus ?? 0) : 0;
  const safeDegrees = Number.isFinite(rawDegrees) ? rawDegrees : 0;
  const userAngleRad = THREE.MathUtils.degToRad(safeDegrees);
  const totalAngleRad = isDirectional ? baseAngleRad + userAngleRad : 0;

  const basisMatrix = new THREE.Matrix4().makeBasis(uVec, vVec, nVec);
  const localRotation = new THREE.Matrix4().makeRotationZ(totalAngleRad);
  const rotationMatrix = new THREE.Matrix4().multiplyMatrices(
    basisMatrix,
    localRotation,
  );

  return {
    localSize,
    longestAxis: longest.axis,
    secondLongestAxis: secondLongest.axis,
    shortestAxis: shortest.axis,
    longestExtent: longest.extent,
    secondLongestExtent: secondLongest.extent,
    shortestExtent: shortest.extent,
    isDirectional,
    baseAngleRad,
    userAngleRad,
    totalAngleRad,
    targetAxisVector,
    rotationMatrix,
  };
}
