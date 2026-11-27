import type * as THREE from "three";

const MAX_NODE_NAME_LENGTH = 255;

export interface GltfAssociation {
  nodes?: number;
  meshes?: number;
  primitives?: number;
}

export interface GltfJsonNodeLike {
  name?: string | null;
  mesh?: number;
  children?: number[];
}

export interface GltfParserLike {
  associations?: {
    get(object: THREE.Object3D): GltfAssociation | undefined;
  };
  json?: {
    nodes?: GltfJsonNodeLike[];
  };
}

export interface GltfLike {
  scene: THREE.Object3D;
  parser?: GltfParserLike;
}

export interface MeshMatchResult {
  nodeNameToMeshes: Map<string, THREE.Mesh[]>;
  meshToNodeName: WeakMap<THREE.Mesh, string>;
  orderedNodeNames: string[];
}

/**
 * Removes ASCII control characters matching backend `sanitize_control_chars` behavior.
 */
export function sanitizeControlChars(value: string): string {
  return value.replace(/[\u0000-\u001f\u007f]/g, "");
}

function isMeshObject(obj: THREE.Object3D): obj is THREE.Mesh {
  return (obj as THREE.Mesh).isMesh === true;
}

function collectPrimitiveMeshes(
  nodeObj: THREE.Object3D,
  associations: GltfParserLike["associations"] | undefined,
): THREE.Mesh[] {
  if (isMeshObject(nodeObj)) {
    return [nodeObj];
  }

  const meshes: THREE.Mesh[] = [];
  const collect = (current: THREE.Object3D) => {
    for (const child of current.children) {
      const childAssoc = associations?.get(child);
      if (typeof childAssoc?.nodes === "number") {
        // Child glTF node belongs to its own node entry in the DFS traversal.
        continue;
      }
      if (isMeshObject(child)) {
        meshes.push(child);
      }
      collect(child);
    }
  };

  collect(nodeObj);
  return meshes;
}

function disambiguateNodeName(
  candidate: string,
  usedNames: Set<string>,
): string {
  if (!usedNames.has(candidate)) {
    usedNames.add(candidate);
    return candidate;
  }

  let k = 2;
  while (true) {
    const suffix = `__${k}`;
    const finalName =
      candidate.slice(0, MAX_NODE_NAME_LENGTH - suffix.length) + suffix;
    if (!usedNames.has(finalName)) {
      usedNames.add(finalName);
      return finalName;
    }
    k += 1;
  }
}

/**
 * Deterministically maps an unmodified `.glb` scene graph (`GLTFLoader` output)
 * to the exact `node_name_3d` identifiers persisted by `glb_inspector/extractor.py`.
 */
export function matchSceneMeshes(gltf: GltfLike): MeshMatchResult {
  const nodeNameToMeshes = new Map<string, THREE.Mesh[]>();
  const meshToNodeName = new WeakMap<THREE.Mesh, string>();
  const orderedNodeNames: string[] = [];
  const usedNames = new Set<string>();

  const associations = gltf.parser?.associations;
  const gltfNodes = gltf.parser?.json?.nodes;
  const hasGltfNodes = Array.isArray(gltfNodes);

  let fallbackCounter = 0;

  const assignNodeName = (
    nodeObj: THREE.Object3D,
    meshes: THREE.Mesh[],
    nodeIndex: number | undefined,
  ) => {
    if (meshes.length === 0) {
      return;
    }

    let raw: string;
    if (hasGltfNodes) {
      const jsonNodeName =
        typeof nodeIndex === "number"
          ? (gltfNodes[nodeIndex]?.name ?? "")
          : "";
      raw = sanitizeControlChars(
        typeof jsonNodeName === "string" ? jsonNodeName.trim() : "",
      ).slice(0, MAX_NODE_NAME_LENGTH);
    } else {
      raw = sanitizeControlChars((nodeObj.name ?? "").trim()).slice(
        0,
        MAX_NODE_NAME_LENGTH,
      );
    }

    const indexForFallback =
      typeof nodeIndex === "number" ? nodeIndex : fallbackCounter;
    fallbackCounter += 1;

    const candidate = raw === "" ? `mesh_${indexForFallback}` : raw;
    const finalName = disambiguateNodeName(candidate, usedNames);

    orderedNodeNames.push(finalName);
    nodeNameToMeshes.set(finalName, meshes);
    for (const mesh of meshes) {
      meshToNodeName.set(mesh, finalName);
    }
  };

  const traverseDfs = (obj: THREE.Object3D, isRoot: boolean) => {
    if (!isRoot) {
      const assoc = associations?.get(obj);
      const hasNodeAssoc = typeof assoc?.nodes === "number";

      if (hasGltfNodes || associations) {
        if (hasNodeAssoc) {
          const nodeIndex = assoc!.nodes!;
          const jsonHasMesh = hasGltfNodes
            ? typeof gltfNodes[nodeIndex]?.mesh === "number"
            : false;
          const nodeHasMesh =
            typeof assoc?.meshes === "number" ||
            jsonHasMesh ||
            isMeshObject(obj);

          if (nodeHasMesh) {
            const primMeshes = collectPrimitiveMeshes(obj, associations);
            assignNodeName(obj, primMeshes, nodeIndex);
          } else {
            // Non-mesh node (empty/camera/light/group), check if synthetic fixture nested meshes directly without nodes assoc.
            const strayMeshes = collectPrimitiveMeshes(obj, associations);
            if (strayMeshes.length > 0 && !hasGltfNodes) {
              assignNodeName(obj, strayMeshes, nodeIndex);
            }
          }
        } else if (isMeshObject(obj) && !meshToNodeName.has(obj)) {
          // Orphan mesh not under any glTF node association
          assignNodeName(obj, [obj], undefined);
        }
      } else if (isMeshObject(obj)) {
        // Pure Three.js synthetic fixture without gltf.parser
        assignNodeName(obj, [obj], undefined);
      }
    }

    for (const child of obj.children) {
      traverseDfs(child, false);
    }
  };

  if (gltf?.scene) {
    traverseDfs(gltf.scene, true);
  }

  return {
    nodeNameToMeshes,
    meshToNodeName,
    orderedNodeNames,
  };
}
