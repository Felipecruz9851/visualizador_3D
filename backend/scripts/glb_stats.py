"""Fase 0: estatisticas de orcamento geometrico dos .glb armazenados.

Uso: python backend/scripts/glb_stats.py [diretorio]   (padrao: backend/storage/modelos)
Somente leitura; nao decodifica buffers (usa contagens de accessors).
"""

import sys
from pathlib import Path

from pygltflib import GLTF2

BASE_DIR = Path(__file__).resolve().parent.parent
TRIANGLE_MODES = {None, 4}  # TRIANGLES (default)


def _prim_triangles(gltf: GLTF2, prim) -> int:
    mode = prim.mode if prim.mode is not None else 4
    if mode == 4:
        acc_idx = prim.indices if prim.indices is not None else prim.attributes.POSITION
        if acc_idx is None:
            return 0
        return gltf.accessors[acc_idx].count // 3
    if mode in (5, 6):
        acc_idx = prim.indices if prim.indices is not None else prim.attributes.POSITION
        return max(0, gltf.accessors[acc_idx].count - 2) if acc_idx is not None else 0
    return 0


def inspect(path: Path) -> dict:
    gltf = GLTF2().load(str(path))
    tris_per_mesh = []
    prims = 0
    for mesh in gltf.meshes or []:
        total = 0
        for prim in mesh.primitives or []:
            prims += 1
            total += _prim_triangles(gltf, prim)
        tris_per_mesh.append(total)
    draco = "KHR_draco_mesh_compression" in (gltf.extensionsUsed or [])
    return {
        "arquivo": path.name,
        "bytes_arquivo": path.stat().st_size,
        "bytes_buffers": sum(b.byteLength for b in gltf.buffers or []),
        "nos": len(gltf.nodes or []),
        "meshes": len(gltf.meshes or []),
        "primitives": prims,
        "materiais": len(gltf.materials or []),
        "texturas": len(gltf.textures or []),
        "triangulos": sum(tris_per_mesh),
        "max_tri_mesh": max(tris_per_mesh, default=0),
        "draco": draco,
    }


def main() -> int:
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else BASE_DIR / "storage" / "modelos"
    files = sorted(root.rglob("*.glb"))
    if not files:
        print(f"Nenhum .glb em {root}")
        return 0
    rows = []
    for f in files:
        try:
            rows.append(inspect(f))
        except Exception as exc:  # noqa: BLE001
            print(f"ERRO {f.name}: {exc}")
    print(f"{'arquivo':40} {'tri':>9} {'maxTriMesh':>10} {'meshes':>6} {'prims':>6} {'nos':>5} {'MB':>7}")
    for r in rows:
        print(
            f"{r['arquivo'][:40]:40} {r['triangulos']:>9} {r['max_tri_mesh']:>10} "
            f"{r['meshes']:>6} {r['primitives']:>6} {r['nos']:>5} {r['bytes_arquivo']/1e6:>7.2f}"
        )
    if rows:
        n = len(rows)
        print(
            f"\nN={n} | tri media={sum(r['triangulos'] for r in rows)/n:.0f} "
            f"max={max(r['triangulos'] for r in rows)} | meshes media="
            f"{sum(r['meshes'] for r in rows)/n:.1f} max={max(r['meshes'] for r in rows)} | "
            f"nos max={max(r['nos'] for r in rows)} | draco={sum(r['draco'] for r in rows)}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
