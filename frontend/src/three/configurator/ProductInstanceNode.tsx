import { useEffect, useMemo, useRef } from "react";
import { useGLTF } from "@react-three/drei";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { useAcabamentosList } from "../../api/acabamentos";
import { buildGlbUrl } from "../../api/client";
import { useModeloDetail } from "../../api/modelos";
import type { ModeloResponse } from "../../api/types";
import {
  resolveModelLocalFootprint,
  useConfiguratorStore,
  type ConfiguratorInstance,
} from "../../store/useConfiguratorStore";
import {
  applyModeloPecasToClonedScene,
  prepareNormalizedClonedModel,
} from "./cloneModelScene";
import { intersectRayWithFloor } from "./dragPlane";
import { buildEffectivePecasWithOverrides } from "./finishFilter";
import { defaultMaterialResolver } from "../materialResolver";
import { mergeInstanceMeshes } from "./performanceMerge";
import { registerInstanceObject } from "./instanceRegistry";
import { usePerformanceSettings } from "../../store/usePerformanceSettings";
import type { Point2D } from "./polygon2d";

export interface ProductInstanceNodeProps {
  instance: ConfiguratorInstance;
  modelo: ModeloResponse;
  isSelected: boolean;
  isHovered: boolean;
  isColliding: boolean;
  isSnappedTarget: boolean;
  showBoundingBox: boolean;
  onStartDrag: (
    instanceId: string,
    hitWorldPoint: THREE.Vector3,
  ) => void;
  onStartRotateGizmo: (
    instanceId: string,
    hitWorldPoint: THREE.Vector3,
  ) => void;
}

function BoundingPrismOverlay({
  vertices,
  disabledEdges,
  heightM,
  isSelected,
  isHovered,
  isColliding,
  isSnapped,
}: {
  vertices: Point2D[];
  disabledEdges: number[];
  heightM: number;
  isSelected: boolean;
  isHovered: boolean;
  isColliding: boolean;
  isSnapped: boolean;
}) {
  const disabledSet = useMemo(() => new Set(disabledEdges), [disabledEdges]);

  const { prismGeom, disabledGeom, normalTicksGeom, floorShapeGeom } = useMemo(() => {
    const enabledPts: THREE.Vector3[] = [];
    const disabledPts: THREE.Vector3[] = [];
    const normalPts: THREE.Vector3[] = [];
    const h = Math.max(heightM, 0.05);
    const n = vertices.length;

    const shape = new THREE.Shape();
    for (let i = 0; i < n; i += 1) {
      const a = vertices[i];
      const b = vertices[(i + 1) % n];
      if (i === 0) {
        shape.moveTo(a.x, -a.z);
      } else {
        shape.lineTo(a.x, -a.z);
      }

      const bucket = disabledSet.has(i) ? disabledPts : enabledPts;
      bucket.push(new THREE.Vector3(a.x, 0.004, a.z), new THREE.Vector3(b.x, 0.004, b.z));
      bucket.push(new THREE.Vector3(a.x, h, a.z), new THREE.Vector3(b.x, h, b.z));
      enabledPts.push(new THREE.Vector3(a.x, 0.004, a.z), new THREE.Vector3(a.x, h, a.z));

      if (!disabledSet.has(i)) {
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const len = Math.hypot(dx, dz);
        if (len > 1e-4) {
          const nx = dz / len;
          const nz = -dx / len;
          const mx = (a.x + b.x) * 0.5;
          const mz = (a.z + b.z) * 0.5;
          normalPts.push(
            new THREE.Vector3(mx, 0.015, mz),
            new THREE.Vector3(mx + nx * 0.14, 0.015, mz + nz * 0.14),
          );
        }
      }
    }
    if (n >= 3) {
      shape.closePath();
    }

    const shapeGeom = new THREE.ShapeGeometry(shape);
    shapeGeom.rotateX(-Math.PI / 2);

    return {
      prismGeom: new THREE.BufferGeometry().setFromPoints(enabledPts),
      disabledGeom: new THREE.BufferGeometry().setFromPoints(disabledPts),
      normalTicksGeom: new THREE.BufferGeometry().setFromPoints(normalPts),
      floorShapeGeom: shapeGeom,
    };
  }, [vertices, disabledSet, heightM]);

  useEffect(() => {
    return () => {
      prismGeom.dispose();
      disabledGeom.dispose();
      normalTicksGeom.dispose();
      floorShapeGeom.dispose();
    };
  }, [prismGeom, disabledGeom, normalTicksGeom, floorShapeGeom]);

  const strokeColor = isColliding
    ? "#B91C1C"
    : isSnapped
      ? "#13354F"
      : isSelected
        ? "#44403B"
        : isHovered
          ? "#13354F"
          : "#78716C";

  const opacity = isColliding || isSelected || isSnapped ? 0.95 : isHovered ? 0.75 : 0.4;

  return (
    <group userData={{ isHelper: true }}>
      <lineSegments geometry={prismGeom} raycast={() => null}>
        <lineBasicMaterial color={strokeColor} transparent opacity={opacity} />
      </lineSegments>
      <lineSegments geometry={disabledGeom} raycast={() => null}>
        <lineBasicMaterial color="#9CA3AF" transparent opacity={0.35} />
      </lineSegments>
      {(isSelected || isHovered) && (
        <lineSegments geometry={normalTicksGeom} raycast={() => null}>
          <lineBasicMaterial color="#13354F" transparent opacity={0.85} />
        </lineSegments>
      )}
      {(isSelected || isColliding || isSnapped) && (
        <mesh
          geometry={floorShapeGeom}
          position={[0, 0.002, 0]}
          raycast={() => null}
        >
          <meshBasicMaterial
            color={isColliding ? "#DC2626" : isSnapped ? "#13354F" : "#44403B"}
            transparent
            opacity={isColliding ? 0.22 : 0.08}
            depthWrite={false}
          />
        </mesh>
      )}
    </group>
  );
}

export function ProductInstanceNode({
  instance,
  modelo,
  isSelected,
  isHovered,
  isColliding,
  isSnappedTarget,
  showBoundingBox,
  onStartDrag,
  onStartRotateGizmo,
}: ProductInstanceNodeProps) {
  const glbUrl = useMemo(
    () =>
      buildGlbUrl(
        modelo.glb_download_url,
        modelo.glb_versao,
        modelo.glb_sha256,
      ),
    [modelo.glb_download_url, modelo.glb_versao, modelo.glb_sha256],
  );

  const gltf = useGLTF(glbUrl, false);
  const invalidate = useThree((s) => s.invalidate);
  const performanceMode = usePerformanceSettings((s) => s.performanceMode);
  const detailQuery = useModeloDetail(modelo.id, false);
  const acabamentosQuery = useAcabamentosList({ limit: 200 });
  const pecas = detailQuery.data?.pecas ?? [];

  const acabamentosById = useMemo(
    () =>
      new Map(
        (acabamentosQuery.data?.items ?? []).map((acab) => [acab.id, acab]),
      ),
    [acabamentosQuery.data?.items],
  );

  const effectivePecas = useMemo(
    () =>
      buildEffectivePecasWithOverrides(
        pecas,
        instance.materialOverrides,
        acabamentosById,
      ),
    [pecas, instance.materialOverrides, acabamentosById],
  );

  const setModelMetrics = useConfiguratorStore((s) => s.setModelMetrics);
  const hoverInstance = useConfiguratorStore((s) => s.hoverInstance);
  const modelMetrics = useConfiguratorStore(
    (s) => s.modelMetricsById[modelo.id],
  );

  const prepared = useMemo(() => prepareNormalizedClonedModel(gltf), [gltf]);

  useEffect(() => {
    setModelMetrics(modelo.id, {
      widthM: prepared.widthM,
      heightM: prepared.heightM,
      depthM: prepared.depthM,
    });
  }, [modelo.id, prepared.widthM, prepared.heightM, prepared.depthM, setModelMetrics]);

  useEffect(() => {
    applyModeloPecasToClonedScene(prepared, effectivePecas);
    const merged = performanceMode
      ? mergeInstanceMeshes(prepared, effectivePecas)
      : null;
    invalidate();
    return () => {
      merged?.dispose();
    };
  }, [prepared, effectivePecas, invalidate, performanceMode]);

  useEffect(() => {
    // Libera refs de geometria derivada ao remover o modulo (dispose so no ultimo usuario).
    return () => {
      defaultMaterialResolver.releaseScene(prepared.sceneRoot);
    };
  }, [prepared]);

  const groupRef = useRef<THREE.Group>(null);
  useEffect(() => {
    if (!groupRef.current) return undefined;
    return registerInstanceObject(instance.id, groupRef.current);
  }, [instance.id]);

  useEffect(() => {
    return defaultMaterialResolver.subscribe(() => {
      invalidate();
    });
  }, [invalidate]);

  const footprint = useMemo(
    () =>
      resolveModelLocalFootprint(
        modelo,
        modelMetrics ?? {
          widthM: prepared.widthM,
          heightM: prepared.heightM,
          depthM: prepared.depthM,
        },
      ),
    [modelo, modelMetrics, prepared.widthM, prepared.heightM, prepared.depthM],
  );

  const ringRadius = useMemo(() => {
    let maxR = 0.5;
    for (const v of footprint.vertices) {
      const r = Math.hypot(v.x, v.z);
      if (r > maxR) maxR = r;
    }
    return maxR + 0.18;
  }, [footprint.vertices]);

  const rotYRad = (instance.rotYDeg * Math.PI) / 180;
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

  const handleModelPointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    pointerDownPosRef.current = { x: event.clientX, y: event.clientY };
    const floorHit = intersectRayWithFloor(event.ray, event.point);
    onStartDrag(instance.id, floorHit);
  };

  const handleGizmoPointerDown = (event: ThreeEvent<PointerEvent>) => {
    if (event.button !== 0 || instance.travado) return;
    event.stopPropagation();
    const floorHit = intersectRayWithFloor(event.ray, event.point);
    onStartRotateGizmo(instance.id, floorHit);
  };

  return (
    <group
      ref={groupRef}
      position={[instance.posX, instance.posY, instance.posZ]}
      rotation={[0, rotYRad, 0]}
    >
      <group
        position={[
          prepared.pivotOffset.x,
          prepared.pivotOffset.y,
          prepared.pivotOffset.z,
        ]}
      >
        <primitive
          object={prepared.sceneRoot}
          onPointerDown={handleModelPointerDown}
          onPointerOver={(e: ThreeEvent<PointerEvent>) => {
            if (useConfiguratorStore.getState().isDraggingInstance) return;
            e.stopPropagation();
            hoverInstance(instance.id);
            if (typeof document !== "undefined") {
              document.body.style.cursor = instance.travado ? "pointer" : "grab";
            }
          }}
          onPointerOut={() => {
            if (useConfiguratorStore.getState().isDraggingInstance) return;
            hoverInstance(null);
            if (typeof document !== "undefined") {
              document.body.style.cursor = "auto";
            }
          }}
        />
      </group>

      {(showBoundingBox || isSelected || isColliding || isSnappedTarget) && (
        <BoundingPrismOverlay
          vertices={footprint.vertices}
          disabledEdges={footprint.disabledEdges}
          heightM={footprint.heightM}
          isSelected={isSelected}
          isHovered={isHovered}
          isColliding={isColliding}
          isSnapped={isSnappedTarget}
        />
      )}

      {/* Interactive Rotation Ring Gizmo on Floor */}
      {isSelected && !instance.travado && (
        <group position={[0, 0.012, 0]} userData={{ isHelper: true }}>
          <mesh
            rotation={[-Math.PI / 2, 0, 0]}
            onPointerDown={handleGizmoPointerDown}
            onPointerOver={(e) => {
              if (useConfiguratorStore.getState().isDraggingInstance) return;
              e.stopPropagation();
              if (typeof document !== "undefined") {
                document.body.style.cursor = "ew-resize";
              }
            }}
            onPointerOut={() => {
              if (useConfiguratorStore.getState().isDraggingInstance) return;
              if (typeof document !== "undefined") {
                document.body.style.cursor = "auto";
              }
            }}
          >
            <ringGeometry args={[ringRadius - 0.035, ringRadius + 0.035, 64]} />
            <meshBasicMaterial
              color="#13354F"
              transparent
              opacity={0.78}
              side={THREE.DoubleSide}
            />
          </mesh>

          {/* Front orientation handle dot */}
          <mesh
            position={[0, 0.01, ringRadius]}
            onPointerDown={handleGizmoPointerDown}
          >
            <sphereGeometry args={[0.05, 16, 16]} />
            <meshBasicMaterial color="#13354F" />
          </mesh>
        </group>
      )}
    </group>
  );
}
