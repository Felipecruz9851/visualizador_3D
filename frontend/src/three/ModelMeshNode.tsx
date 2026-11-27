import { useEffect, useMemo } from "react";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { PecaResponse } from "../api/types";
import {
  computeModelSceneBounds,
  computeVisibleBounds,
  type ModelSceneBounds,
} from "./boundsCalculator";
import { computeGrainOrientation } from "./grainOrientation";
import { defaultMaterialResolver } from "./materialResolver";
import { matchSceneMeshes } from "./meshMatcher";
import { safeReadNodeExtras } from "./safeExtras";
import { isPecaVisivelNaCena, useViewerStore } from "../store/useViewerStore";

// Offline local Draco decoder assets in frontend/public/draco/ (no external CDN)
useGLTF.setDecoderPath("/draco/");

export interface ModelMeshNodeProps {
  glbUrl: string;
  pecas: PecaResponse[];
  onModelBoundsChange?: (bounds: ModelSceneBounds | null) => void;
}

interface HighlightBoxItem {
  key: string;
  center: [number, number, number];
  size: [number, number, number];
}

function HighlightBoxEdges({
  center,
  size,
  isSelected,
}: {
  center: [number, number, number];
  size: [number, number, number];
  isSelected: boolean;
}) {
  const [sx, sy, sz] = size;
  const edgesGeometry = useMemo(() => {
    const boxGeo = new THREE.BoxGeometry(sx, sy, sz);
    const edges = new THREE.EdgesGeometry(boxGeo);
    boxGeo.dispose();
    return edges;
  }, [sx, sy, sz]);

  useEffect(() => {
    return () => {
      edgesGeometry.dispose();
    };
  }, [edgesGeometry]);

  return (
    <lineSegments
      position={center}
      geometry={edgesGeometry}
      userData={{ isHelper: true }}
      raycast={() => null}
    >
      <lineBasicMaterial
        color={isSelected ? "#44403B" : "#13354F"}
        transparent
        opacity={isSelected ? 0.95 : 0.65}
      />
    </lineSegments>
  );
}

export function ModelMeshNode({
  glbUrl,
  pecas,
  onModelBoundsChange,
}: ModelMeshNodeProps) {
  const gltf = useGLTF(glbUrl, "/draco/");

  const selectedPecaId = useViewerStore((s) => s.selectedPecaId);
  const hoveredPecaId = useViewerStore((s) => s.hoveredPecaId);
  const hiddenPecaIds = useViewerStore((s) => s.hiddenPecaIds);
  const isolatedPecaId = useViewerStore((s) => s.isolatedPecaId);
  const showIgnored = useViewerStore((s) => s.showIgnored);
  const showAxisIndicator = useViewerStore((s) => s.showAxisIndicator);
  const uvPreviewOverrides = useViewerStore((s) => s.uvPreviewOverrides);
  const selectPeca = useViewerStore((s) => s.selectPeca);
  const hoverPeca = useViewerStore((s) => s.hoverPeca);
  const setVisibleBounds = useViewerStore((s) => s.setVisibleBounds);
  const invalidate = useThree((s) => s.invalidate);

  const pecasByNodeName = useMemo(() => {
    const map = new Map<string, PecaResponse>();
    for (const peca of pecas) {
      if (peca.node_name_3d !== null) {
        const uvOverride = uvPreviewOverrides[peca.id];
        if (uvOverride && peca.atributos) {
          map.set(peca.node_name_3d, {
            ...peca,
            atributos: {
              ...peca.atributos,
              escala_textura_u: uvOverride.escala_textura_u,
              escala_textura_v: uvOverride.escala_textura_v,
              rotacao_textura_graus: uvOverride.rotacao_textura_graus,
              usar_projecao_planar: uvOverride.usar_projecao_planar,
            },
          });
        } else {
          map.set(peca.node_name_3d, peca);
        }
      }
    }
    return map;
  }, [pecas, uvPreviewOverrides]);

  const matchedScene = useMemo(() => {
    defaultMaterialResolver.captureOriginals(gltf.scene);

    // Tolerant read of any embedded node extras (FR-015) and shadow flags
    gltf.scene.traverse((obj) => {
      safeReadNodeExtras(obj);
      if ((obj as THREE.Mesh).isMesh === true) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });

    return matchSceneMeshes(gltf);
  }, [gltf]);

  useEffect(() => {
    const modelBounds = computeModelSceneBounds(
      gltf.scene,
      matchedScene.meshToNodeName,
    );
    onModelBoundsChange?.(modelBounds);
  }, [gltf, matchedScene, onModelBoundsChange]);

  useEffect(() => {
    defaultMaterialResolver.applyMaterialsToScene(
      gltf.scene,
      matchedScene.meshToNodeName,
      pecasByNodeName,
    );
    invalidate();
  }, [gltf, matchedScene, pecasByNodeName, invalidate]);

  useEffect(() => {
    return defaultMaterialResolver.subscribe(() => {
      invalidate();
    });
  }, [invalidate]);

  useEffect(() => {
    const visibilityState = {
      showIgnored,
      isolatedPecaId,
      hiddenPecaIds,
    };

    for (const [nodeName, meshes] of matchedScene.nodeNameToMeshes.entries()) {
      const peca = pecasByNodeName.get(nodeName);
      const visible = peca ? isPecaVisivelNaCena(peca, visibilityState) : true;
      for (const mesh of meshes) {
        mesh.visible = visible;
      }
    }

    const bounds = computeVisibleBounds(
      gltf.scene,
      matchedScene.meshToNodeName,
      pecasByNodeName,
      visibilityState,
    );
    setVisibleBounds(bounds);
  }, [
    gltf,
    matchedScene,
    pecasByNodeName,
    showIgnored,
    isolatedPecaId,
    hiddenPecaIds,
    setVisibleBounds,
  ]);

  useEffect(() => {
    return () => {
      defaultMaterialResolver.dispose();
    };
  }, [glbUrl]);

  const highlightItems = useMemo<HighlightBoxItem[]>(() => {
    const visibilityState = {
      showIgnored,
      isolatedPecaId,
      hiddenPecaIds,
    };
    const targets: Array<{ id: string; prefix: string }> = [];
    if (selectedPecaId) {
      targets.push({ id: selectedPecaId, prefix: "sel" });
    }
    if (hoveredPecaId && hoveredPecaId !== selectedPecaId) {
      targets.push({ id: hoveredPecaId, prefix: "hov" });
    }
    if (targets.length === 0) {
      return [];
    }

    gltf.scene.updateMatrixWorld(true);
    const items: HighlightBoxItem[] = [];

    for (const target of targets) {
      const peca = pecas.find((item) => item.id === target.id);
      if (!peca || peca.node_name_3d === null) {
        continue;
      }
      if (!isPecaVisivelNaCena(peca, visibilityState)) {
        continue;
      }
      const meshes = matchedScene.nodeNameToMeshes.get(peca.node_name_3d);
      if (!meshes || meshes.length === 0) {
        continue;
      }

      const unionBox = new THREE.Box3();
      const meshBox = new THREE.Box3();
      for (const mesh of meshes) {
        meshBox.setFromObject(mesh);
        if (!meshBox.isEmpty()) {
          unionBox.union(meshBox);
        }
      }
      if (unionBox.isEmpty()) {
        continue;
      }

      const center = new THREE.Vector3();
      const size = new THREE.Vector3();
      unionBox.getCenter(center);
      unionBox.getSize(size);
      const maxPartDim = Math.max(size.x, size.y, size.z, 1e-4);
      const pad = maxPartDim * 0.008;

      items.push({
        key: `${target.prefix}-${peca.id}`,
        center: [center.x, center.y, center.z],
        size: [
          Math.max(size.x + pad, 0.001),
          Math.max(size.y + pad, 0.001),
          Math.max(size.z + pad, 0.001),
        ],
      });
    }

    return items;
  }, [
    gltf,
    matchedScene,
    pecas,
    selectedPecaId,
    hoveredPecaId,
    showIgnored,
    isolatedPecaId,
    hiddenPecaIds,
  ]);

  const grainHelperVector = useMemo(() => {
    if (!showAxisIndicator || !selectedPecaId) {
      return null;
    }
    const peca = pecas.find((item) => item.id === selectedPecaId);
    if (!peca || peca.node_name_3d === null) {
      return null;
    }
    const meshes = matchedScene.nodeNameToMeshes.get(peca.node_name_3d);
    if (!meshes || meshes.length === 0) {
      return null;
    }
    const primaryMesh = meshes[0];
    if (!primaryMesh.geometry) {
      return null;
    }

    const orientation = computeGrainOrientation(primaryMesh.geometry, {
      sentido_veio: peca.atributos?.sentido_veio ?? null,
      angulo_veio_graus: peca.atributos?.angulo_veio_graus ?? null,
      sentido_trama: peca.atributos?.sentido_trama ?? null,
    });

    gltf.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(primaryMesh);
    if (box.isEmpty()) {
      return null;
    }
    const center = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(size);

    const worldQuat = new THREE.Quaternion();
    primaryMesh.getWorldQuaternion(worldQuat);
    const dir = orientation.targetAxisVector.clone().applyQuaternion(worldQuat).normalize();
    const maxPartDim = Math.max(size.x, size.y, size.z, 1e-4);
    const length = maxPartDim * 0.45;
    const headRadius = Math.max(maxPartDim * 0.025, 0.003);
    const end = center.clone().addScaledVector(dir, length);
    const start = center.clone().addScaledVector(dir, -length);

    return {
      start: [start.x, start.y, start.z] as [number, number, number],
      end: [end.x, end.y, end.z] as [number, number, number],
      center: [center.x, center.y, center.z] as [number, number, number],
      headRadius,
    };
  }, [showAxisIndicator, selectedPecaId, pecas, matchedScene, gltf]);

  const resolvePecaFromEvent = (
    event: ThreeEvent<MouseEvent | PointerEvent>,
  ): PecaResponse | null => {
    const obj = event.object;
    if (!obj || obj.userData?.isHelper === true) {
      return null;
    }
    if ((obj as THREE.Mesh).isMesh !== true) {
      return null;
    }
    const nodeName = matchedScene.meshToNodeName.get(obj as THREE.Mesh);
    if (!nodeName) {
      return null;
    }
    const peca = pecasByNodeName.get(nodeName);
    if (!peca) {
      return null;
    }
    const visible = isPecaVisivelNaCena(peca, {
      showIgnored,
      isolatedPecaId,
      hiddenPecaIds,
    });
    return visible ? peca : null;
  };

  const handleClick = (event: ThreeEvent<MouseEvent>) => {
    const peca = resolvePecaFromEvent(event);
    if (!peca) {
      return;
    }
    event.stopPropagation();
    selectPeca(peca.id);
  };

  const handlePointerOver = (event: ThreeEvent<PointerEvent>) => {
    const peca = resolvePecaFromEvent(event);
    if (!peca) {
      return;
    }
    event.stopPropagation();
    hoverPeca(peca.id);
    if (typeof document !== "undefined") {
      document.body.style.cursor = "pointer";
    }
  };

  const handlePointerOut = () => {
    hoverPeca(null);
    if (typeof document !== "undefined") {
      document.body.style.cursor = "auto";
    }
  };

  const grainLineObject = useMemo(() => {
    if (!grainHelperVector) {
      return null;
    }
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(...grainHelperVector.start),
      new THREE.Vector3(...grainHelperVector.end),
    ]);
    const mat = new THREE.LineBasicMaterial({ color: "#13354F" });
    const line = new THREE.Line(geo, mat);
    line.userData.isHelper = true;
    return line;
  }, [grainHelperVector]);

  useEffect(() => {
    return () => {
      if (grainLineObject) {
        grainLineObject.geometry.dispose();
        (grainLineObject.material as THREE.Material).dispose();
      }
    };
  }, [grainLineObject]);

  return (
    <group>
      <primitive
        object={gltf.scene}
        onClick={handleClick}
        onPointerOver={handlePointerOver}
        onPointerOut={handlePointerOut}
      />

      {highlightItems.map((item) => (
        <HighlightBoxEdges
          key={item.key}
          center={item.center}
          size={item.size}
          isSelected={item.key.startsWith("sel-")}
        />
      ))}

      {grainHelperVector && grainLineObject && (
        <group userData={{ isHelper: true }}>
          <primitive object={grainLineObject} />
          <mesh position={grainHelperVector.end} userData={{ isHelper: true }}>
            <sphereGeometry args={[grainHelperVector.headRadius, 12, 12]} />
            <meshBasicMaterial color="#13354F" />
          </mesh>
        </group>
      )}
    </group>
  );
}

export default ModelMeshNode;
