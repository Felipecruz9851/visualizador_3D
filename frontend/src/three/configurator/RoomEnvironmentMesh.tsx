import { useMemo } from "react";
import type { ParedeSegmento } from "../../api/types";

export interface RoomEnvironmentMeshProps {
  paredes: ParedeSegmento[];
  mostrarParedes: boolean;
  snappedWallId: string | null;
}

export function RoomEnvironmentMesh({
  paredes,
  mostrarParedes,
  snappedWallId,
}: RoomEnvironmentMeshProps) {
  const wallGeometries = useMemo(() => {
    if (!mostrarParedes) return [];
    return paredes
      .map((wall) => {
        const dx = wall.x2 - wall.x1;
        const dz = wall.z2 - wall.z1;
        const length = Math.hypot(dx, dz);
        if (length < 0.05) return null;

        const tx = dx / length;
        const tz = dz / length;
        // Outward normal (away from room interior) so inner snap surface sits directly on [x1,z1]->[x2,z2]
        const outX = tz;
        const outZ = -tx;
        const thick = Math.max(0.05, wall.espessura_m);
        const cx = (wall.x1 + wall.x2) * 0.5 + outX * (thick * 0.5);
        const cz = (wall.z1 + wall.z2) * 0.5 + outZ * (thick * 0.5);
        const rotY = Math.atan2(-dz, dx);

        return {
          id: wall.id,
          length,
          altura: wall.altura_m,
          thick,
          cx,
          cz,
          rotY,
          snapEnabled: wall.snap_habilitado,
        };
      })
      .filter((w): w is NonNullable<typeof w> => w !== null);
  }, [paredes, mostrarParedes]);

  if (!mostrarParedes || wallGeometries.length === 0) {
    return null;
  }

  return (
    <group userData={{ isHelper: true }}>
      {wallGeometries.map((w) => {
        const isSnapped = snappedWallId === w.id;
        return (
          <group
            key={w.id}
            position={[w.cx, w.altura * 0.5, w.cz]}
            rotation={[0, w.rotY, 0]}
          >
            <mesh castShadow receiveShadow raycast={() => null}>
              <boxGeometry args={[w.length, w.altura, w.thick]} />
              <meshStandardMaterial
                color={isSnapped ? "#DCE7EE" : "#EAE5DC"}
                roughness={0.88}
                metalness={0.02}
              />
            </mesh>
            {/* Inner snap face highlight strip at floor */}
            <mesh
              position={[0, -w.altura * 0.5 + 0.015, w.thick * 0.5 + 0.002]}
              raycast={() => null}
            >
              <boxGeometry args={[w.length, 0.03, 0.004]} />
              <meshBasicMaterial
                color={isSnapped ? "#13354F" : w.snapEnabled ? "#9A9A81" : "#D6D3D1"}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}
