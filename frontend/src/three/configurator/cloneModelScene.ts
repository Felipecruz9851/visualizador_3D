import * as THREE from "three";
import type { PecaResponse } from "../../api/types";
import { computeModelSceneBounds } from "../boundsCalculator";
import { defaultMaterialResolver } from "../materialResolver";
import { matchSceneMeshes, type GltfLike } from "../meshMatcher";
import { safeReadNodeExtras } from "../safeExtras";

export interface PreparedClonedModel {
  sceneRoot: THREE.Object3D;
  meshToNodeName: WeakMap<THREE.Mesh, string>;
  nodeNameToMeshes: Map<string, THREE.Mesh[]>;
  pivotOffset: { x: number; y: number; z: number };
  widthM: number;
  heightM: number;
  depthM: number;
}

/**
 * Clones a cached `useGLTF` scene safely for independent multi-instance rendering,
 * preserving deterministic `node_name_3d` mapping via lockstep DFS traversal
 * and computing the canonical base-centered pivot offset in meters.
 */
export function prepareNormalizedClonedModel(gltf: GltfLike): PreparedClonedModel {
  const origMatched = matchSceneMeshes(gltf);
  const clonedScene = gltf.scene.clone(true);

  const meshToNodeName = new WeakMap<THREE.Mesh, string>();
  const nodeNameToMeshes = new Map<string, THREE.Mesh[]>();

  const walkLockstep = (origObj: THREE.Object3D, cloneObj: THREE.Object3D) => {
    safeReadNodeExtras(cloneObj);
    if ((origObj as THREE.Mesh).isMesh === true && (cloneObj as THREE.Mesh).isMesh === true) {
      const origMesh = origObj as THREE.Mesh;
      const cloneMesh = cloneObj as THREE.Mesh;
      cloneMesh.castShadow = true;
      cloneMesh.receiveShadow = true;

      const nodeName = origMatched.meshToNodeName.get(origMesh);
      if (nodeName) {
        meshToNodeName.set(cloneMesh, nodeName);
        const bucket = nodeNameToMeshes.get(nodeName);
        if (bucket) {
          bucket.push(cloneMesh);
        } else {
          nodeNameToMeshes.set(nodeName, [cloneMesh]);
        }
      }
    }

    const childCount = Math.min(origObj.children.length, cloneObj.children.length);
    for (let i = 0; i < childCount; i += 1) {
      walkLockstep(origObj.children[i], cloneObj.children[i]);
    }
  };

  walkLockstep(gltf.scene, clonedScene);

  defaultMaterialResolver.captureOriginals(clonedScene);

  const bounds = computeModelSceneBounds(clonedScene, meshToNodeName);
  if (!bounds) {
    return {
      sceneRoot: clonedScene,
      meshToNodeName,
      nodeNameToMeshes,
      pivotOffset: { x: 0, y: 0, z: 0 },
      widthM: 1,
      heightM: 1,
      depthM: 1,
    };
  }

  return {
    sceneRoot: clonedScene,
    meshToNodeName,
    nodeNameToMeshes,
    pivotOffset: {
      x: -bounds.center.x,
      y: -bounds.minY,
      z: -bounds.center.z,
    },
    widthM: Math.max(bounds.size.x, 0.02),
    heightM: Math.max(bounds.size.y, 0.02),
    depthM: Math.max(bounds.size.z, 0.02),
  };
}

export function applyModeloPecasToClonedScene(
  prepared: PreparedClonedModel,
  pecas: ReadonlyArray<PecaResponse>,
): void {
  const pecasByNodeName = new Map<string, PecaResponse>();
  for (const peca of pecas) {
    if (peca.node_name_3d !== null) {
      pecasByNodeName.set(peca.node_name_3d, peca);
    }
  }

  for (const [nodeName, meshes] of prepared.nodeNameToMeshes.entries()) {
    const peca = pecasByNodeName.get(nodeName);
    const visible = peca
      ? peca.visivel_padrao && peca.status_conciliacao !== "ignorada"
      : true;
    for (const mesh of meshes) {
      mesh.visible = visible;
    }
  }

  defaultMaterialResolver.applyMaterialsToScene(
    prepared.sceneRoot,
    prepared.meshToNodeName,
    pecasByNodeName,
  );
}
