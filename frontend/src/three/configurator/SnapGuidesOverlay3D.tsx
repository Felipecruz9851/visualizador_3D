import { useEffect, useMemo } from "react";
import * as THREE from "three";
import type { SnapResult } from "./snapEngine";

export interface SnapGuidesOverlay3DProps {
  snapResult: SnapResult | null;
  showSnapGuides: boolean;
  planeHeightM?: number;
}

export function SnapGuidesOverlay3D({
  snapResult,
  showSnapGuides,
  planeHeightM = 1.0,
}: SnapGuidesOverlay3DProps) {
  const guideData = useMemo(() => {
    if (!showSnapGuides || !snapResult?.snapped || !snapResult.contactSegment) {
      return null;
    }

    const [a, b] = snapResult.contactSegment;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) return null;

    const mid = { x: (a.x + b.x) * 0.5, z: (a.z + b.z) * 0.5 };
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(a.x, 0.015, a.z),
      new THREE.Vector3(b.x, 0.015, b.z),
    ]);

    const normalEnd = snapResult.planeNormal
      ? new THREE.Vector3(
          mid.x + snapResult.planeNormal.x * 0.3,
          0.02,
          mid.z + snapResult.planeNormal.z * 0.3,
        )
      : null;

    const normalGeo = normalEnd
      ? new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(mid.x, 0.02, mid.z),
          normalEnd,
        ])
      : null;

    const planeRotY = Math.atan2(-dz, dx);
    const lateralMarker =
      snapResult.lateralSnapType === "start"
        ? a
        : snapResult.lateralSnapType === "end"
          ? b
          : snapResult.lateralSnapType === "center"
            ? mid
            : null;

    return {
      lineGeo,
      normalGeo,
      mid,
      len,
      planeRotY,
      lateralMarker,
    };
  }, [snapResult, showSnapGuides]);

  useEffect(() => {
    return () => {
      guideData?.lineGeo.dispose();
      guideData?.normalGeo?.dispose();
    };
  }, [guideData]);

  if (!guideData) {
    return null;
  }

  return (
    <group userData={{ isHelper: true }}>
      <lineSegments geometry={guideData.lineGeo} raycast={() => null}>
        <lineBasicMaterial color="#13354F" />
      </lineSegments>

      {guideData.normalGeo && (
        <lineSegments geometry={guideData.normalGeo} raycast={() => null}>
          <lineBasicMaterial color="#13354F" />
        </lineSegments>
      )}

      {/* Translucent contact plane showing the aligned vertical face */}
      <mesh
        position={[guideData.mid.x, planeHeightM * 0.5, guideData.mid.z]}
        rotation={[0, guideData.planeRotY, 0]}
        raycast={() => null}
      >
        <planeGeometry args={[guideData.len, planeHeightM]} />
        <meshBasicMaterial
          color="#13354F"
          transparent
          opacity={0.14}
          side={THREE.DoubleSide}
          depthWrite={false}
        />
      </mesh>

      {guideData.lateralMarker && (
        <mesh
          position={[guideData.lateralMarker.x, 0.03, guideData.lateralMarker.z]}
          raycast={() => null}
        >
          <sphereGeometry args={[0.045, 16, 16]} />
          <meshBasicMaterial color="#13354F" />
        </mesh>
      )}
    </group>
  );
}
