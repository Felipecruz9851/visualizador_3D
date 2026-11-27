import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { matchSceneMeshes, type GltfAssociation } from "../three/meshMatcher";

function makeMesh(name = ""): THREE.Mesh {
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(10, 10, 10),
    new THREE.MeshStandardMaterial(),
  );
  mesh.name = name;
  return mesh;
}

describe("matchSceneMeshes", () => {
  it("reads raw names from gltf.parser.json.nodes and never falls back to object.name when nodes array exists", () => {
    const scene = new THREE.Group();
    const unnamedWithMeshName = makeMesh("MeshDefName_ShouldBeIgnored");
    const dottedNode = makeMesh("Tampo001_Frontal");
    scene.add(unnamedWithMeshName, dottedNode);

    const associations = new WeakMap<THREE.Object3D, GltfAssociation>();
    associations.set(unnamedWithMeshName, { nodes: 0, meshes: 0, primitives: 0 });
    associations.set(dottedNode, { nodes: 1, meshes: 1, primitives: 0 });

    const result = matchSceneMeshes({
      scene,
      parser: {
        associations,
        json: {
          nodes: [
            { mesh: 0 }, // name intentionally omitted -> must become mesh_0
            { name: "Tampo.001 Frontal", mesh: 1 }, // preserves raw name before PropertyBinding.sanitizeNodeName
          ],
        },
      },
    });

    expect(result.orderedNodeNames).toEqual(["mesh_0", "Tampo.001 Frontal"]);
    expect(result.meshToNodeName.get(unnamedWithMeshName)).toBe("mesh_0");
    expect(result.meshToNodeName.get(dottedNode)).toBe("Tampo.001 Frontal");
    expect(result.nodeNameToMeshes.get("mesh_0")).toEqual([unnamedWithMeshName]);
  });

  it("disambiguates duplicates, literal mesh_<idx> collisions, and __2 collisions in DFS order", () => {
    const scene = new THREE.Group();
    const m0 = makeMesh();
    const m1 = makeMesh();
    const m2 = makeMesh();
    const m3 = makeMesh();
    const m4 = makeMesh();
    const m5 = makeMesh();
    scene.add(m0, m1, m2, m3, m4, m5);

    const associations = new WeakMap<THREE.Object3D, GltfAssociation>();
    [m0, m1, m2, m3, m4, m5].forEach((m, idx) => {
      associations.set(m, { nodes: idx, meshes: idx, primitives: 0 });
    });

    const result = matchSceneMeshes({
      scene,
      parser: {
        associations,
        json: {
          nodes: [
            { name: "", mesh: 0 }, // -> mesh_0
            { name: "mesh_0", mesh: 1 }, // collides -> mesh_0__2
            { name: "Perna", mesh: 2 }, // -> Perna
            { name: "Perna__2", mesh: 3 }, // -> Perna__2
            { name: "Perna", mesh: 4 }, // collides Perna & Perna__2 -> Perna__3
            { name: "Pe\u0000ca\nLimpa", mesh: 5 }, // control chars removed -> PecaLimpa
          ],
        },
      },
    });

    expect(result.orderedNodeNames).toEqual([
      "mesh_0",
      "mesh_0__2",
      "Perna",
      "Perna__2",
      "Perna__3",
      "PecaLimpa",
    ]);
  });

  it("does not truncate unique 255-char names and truncates only on collision to fit __k in 255 chars", () => {
    const scene = new THREE.Group();
    const m0 = makeMesh();
    const m1 = makeMesh();
    const m2 = makeMesh();
    scene.add(m0, m1, m2);

    const exact255 = "A".repeat(255);
    const over255 = "B".repeat(270);

    const associations = new WeakMap<THREE.Object3D, GltfAssociation>();
    associations.set(m0, { nodes: 0, meshes: 0, primitives: 0 });
    associations.set(m1, { nodes: 1, meshes: 1, primitives: 0 });
    associations.set(m2, { nodes: 2, meshes: 2, primitives: 0 });

    const result = matchSceneMeshes({
      scene,
      parser: {
        associations,
        json: {
          nodes: [
            { name: exact255, mesh: 0 },
            { name: exact255, mesh: 1 },
            { name: over255, mesh: 2 },
          ],
        },
      },
    });

    expect(result.orderedNodeNames[0]).toBe(exact255);
    expect(result.orderedNodeNames[0].length).toBe(255);
    expect(result.orderedNodeNames[1]).toBe("A".repeat(252) + "__2");
    expect(result.orderedNodeNames[1].length).toBe(255);
    expect(result.orderedNodeNames[2]).toBe("B".repeat(255));
    expect(result.orderedNodeNames[2].length).toBe(255);
  });

  it("propagates node_name_3d to all meshes in multi-primitive Group and skips non-mesh parent groups", () => {
    const scene = new THREE.Group();
    const containerGroup = new THREE.Group(); // node 0 (transform-only)
    const multiPrimGroup = new THREE.Group(); // node 1 (multi-primitive mesh)
    const prim0 = makeMesh("Tampo_0");
    const prim1 = makeMesh("Tampo_1");
    const childNodeMesh = makeMesh("Parafuso"); // node 2 (nested child glTF node)

    multiPrimGroup.add(prim0, prim1, childNodeMesh);
    containerGroup.add(multiPrimGroup);
    scene.add(containerGroup);

    const associations = new WeakMap<THREE.Object3D, GltfAssociation>();
    associations.set(containerGroup, { nodes: 0 });
    associations.set(multiPrimGroup, { nodes: 1, meshes: 0 });
    associations.set(prim0, { meshes: 0, primitives: 0 });
    associations.set(prim1, { meshes: 0, primitives: 1 });
    associations.set(childNodeMesh, { nodes: 2, meshes: 1, primitives: 0 });

    const result = matchSceneMeshes({
      scene,
      parser: {
        associations,
        json: {
          nodes: [
            { name: "Estrutura", children: [1] },
            { name: "TampoMulti", mesh: 0, children: [2] },
            { name: "Parafuso", mesh: 1 },
          ],
        },
      },
    });

    expect(result.orderedNodeNames).toEqual(["TampoMulti", "Parafuso"]);
    expect(result.nodeNameToMeshes.get("TampoMulti")).toEqual([prim0, prim1]);
    expect(result.meshToNodeName.get(prim0)).toBe("TampoMulti");
    expect(result.meshToNodeName.get(prim1)).toBe("TampoMulti");
    expect(result.meshToNodeName.get(childNodeMesh)).toBe("Parafuso");
  });

  it("uses object.name fallback only when parser.json.nodes is not an array", () => {
    const scene = new THREE.Group();
    const m0 = makeMesh("Lateral_Esq");
    const m1 = makeMesh("");
    scene.add(m0, m1);

    const result = matchSceneMeshes({ scene });

    expect(result.orderedNodeNames).toEqual(["Lateral_Esq", "mesh_1"]);
    expect(result.meshToNodeName.get(m0)).toBe("Lateral_Esq");
    expect(result.meshToNodeName.get(m1)).toBe("mesh_1");
  });
});
