"""Unit tests for the pure glb_inspector module."""

from __future__ import annotations

import base64
import hashlib
import json
import math
import struct
from decimal import Decimal
from typing import Any

import numpy as np
import pygltflib
import pytest
from app.modules.glb_inspector import (
    DEFAULT_MAX_GLB_SIZE_BYTES,
    GlbInspectorError,
    inspect_glb_bytes,
    validate_glb_bytes,
)


def _pad4(raw: bytes, pad_byte: bytes) -> bytes:
    rem = len(raw) % 4
    return raw if rem == 0 else raw + pad_byte * (4 - rem)


def _build_raw_glb(json_dict: dict[str, Any], bin_data: bytes = b"") -> bytes:
    """Build a spec-compliant GLB 2.0 binary with 4-byte aligned JSON and optional BIN chunks."""
    json_bytes = _pad4(json.dumps(json_dict, separators=(",", ":")).encode("utf-8"), b" ")
    chunks = [struct.pack("<II", len(json_bytes), 0x4E4F534A), json_bytes]
    if bin_data:
        padded_bin = _pad4(bin_data, b"\x00")
        chunks.extend([struct.pack("<II", len(padded_bin), 0x004E4942), padded_bin])
    body = b"".join(chunks)
    header = struct.pack("<4sII", b"glTF", 2, 12 + len(body))
    return header + body


def _make_box_vertices(
    min_pt: tuple[float, float, float],
    max_pt: tuple[float, float, float],
) -> np.ndarray:
    x0, y0, z0 = min_pt
    x1, y1, z1 = max_pt
    return np.array(
        [
            [x0, y0, z0],
            [x1, y0, z0],
            [x1, y1, z0],
            [x0, y1, z0],
            [x0, y0, z1],
            [x1, y0, z1],
            [x1, y1, z1],
            [x0, y1, z1],
        ],
        dtype="<f4",
    )


def _build_pygltflib_glb(
    *,
    nodes_spec: list[dict[str, Any]],
    root_nodes: list[int],
    meshes_spec: list[list[dict[str, Any]]],
    materials_count: int = 0,
    extensions_used: list[str] | None = None,
    extensions_required: list[str] | None = None,
    with_camera: bool = False,
) -> bytes:
    """Assemble an in-memory .glb via pygltflib with 4-byte padded BIN payload."""
    bin_chunks = bytearray()
    buffer_views: list[pygltflib.BufferView] = []
    accessors: list[pygltflib.Accessor] = []
    meshes: list[pygltflib.Mesh] = []

    for prims_spec in meshes_spec:
        primitives: list[pygltflib.Primitive] = []
        for prim_spec in prims_spec:
            verts: np.ndarray | None = prim_spec.get("vertices")
            indices: np.ndarray | None = prim_spec.get("indices")
            material: int | None = prim_spec.get("material")
            prim_ext: dict[str, Any] | None = prim_spec.get("extensions")

            attrs = pygltflib.Attributes()
            if verts is not None:
                v_bytes = verts.astype("<f4").tobytes()
                v_offset = len(bin_chunks)
                bin_chunks.extend(_pad4(v_bytes, b"\x00"))
                bv_idx = len(buffer_views)
                buffer_views.append(
                    pygltflib.BufferView(
                        buffer=0,
                        byteOffset=v_offset,
                        byteLength=len(v_bytes),
                        target=pygltflib.ARRAY_BUFFER,
                    )
                )
                pos_acc_idx = len(accessors)
                if len(verts) and np.all(np.isfinite(verts)):
                    min_vals = verts.min(axis=0).tolist()
                    max_vals = verts.max(axis=0).tolist()
                else:
                    min_vals = None
                    max_vals = None
                accessors.append(
                    pygltflib.Accessor(
                        bufferView=bv_idx,
                        byteOffset=0,
                        componentType=pygltflib.FLOAT,
                        count=len(verts),
                        type=pygltflib.VEC3,
                        min=min_vals,
                        max=max_vals,
                    )
                )
                attrs.POSITION = pos_acc_idx

            idx_acc_idx = None
            if indices is not None:
                i_bytes = indices.astype("<u2").tobytes()
                i_offset = len(bin_chunks)
                bin_chunks.extend(_pad4(i_bytes, b"\x00"))
                ibv_idx = len(buffer_views)
                buffer_views.append(
                    pygltflib.BufferView(
                        buffer=0,
                        byteOffset=i_offset,
                        byteLength=len(i_bytes),
                        target=pygltflib.ELEMENT_ARRAY_BUFFER,
                    )
                )
                idx_acc_idx = len(accessors)
                accessors.append(
                    pygltflib.Accessor(
                        bufferView=ibv_idx,
                        byteOffset=0,
                        componentType=pygltflib.UNSIGNED_SHORT,
                        count=len(indices),
                        type=pygltflib.SCALAR,
                    )
                )

            primitives.append(
                pygltflib.Primitive(
                    attributes=attrs,
                    indices=idx_acc_idx,
                    material=material,
                    extensions=prim_ext or {},
                )
            )
        meshes.append(pygltflib.Mesh(primitives=primitives))

    nodes = [pygltflib.Node(**spec) for spec in nodes_spec]
    materials = [pygltflib.Material(name=f"mat_{i}") for i in range(materials_count)]
    cameras = [pygltflib.Camera(type="perspective")] if with_camera else []

    gltf = pygltflib.GLTF2(
        scene=0,
        scenes=[pygltflib.Scene(nodes=root_nodes)],
        nodes=nodes,
        meshes=meshes,
        materials=materials,
        cameras=cameras,
        bufferViews=buffer_views,
        accessors=accessors,
        buffers=[pygltflib.Buffer(byteLength=len(bin_chunks))] if bin_chunks else [],
        extensionsUsed=extensions_used or [],
        extensionsRequired=extensions_required or [],
    )
    if bin_chunks:
        gltf.set_binary_blob(bytes(bin_chunks))
    return b"".join(gltf.save_to_bytes())


def test_module_has_zero_fastapi_or_sqlalchemy_imports() -> None:
    """Ensure glb_inspector stays pure and decoupled from FastAPI and SQLAlchemy."""
    import ast
    from pathlib import Path

    import app.modules.glb_inspector as glb_inspector_pkg

    pkg_dir = Path(glb_inspector_pkg.__file__).parent
    forbidden = ("fastapi", "sqlalchemy", "app.core", "app.db")
    for source in pkg_dir.glob("*.py"):
        tree = ast.parse(source.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            names: list[str] = []
            if isinstance(node, ast.Import):
                names = [alias.name for alias in node.names]
            elif isinstance(node, ast.ImportFrom) and node.module:
                names = [node.module]
            for name in names:
                assert not name.startswith(forbidden), f"{source.name} imports {name}"


def test_valid_multinode_glb_with_nested_transforms_materials_and_camera() -> None:
    """Verify DFS ordering, world transforms, non-geometric ancestors, and material flags."""
    # Local box 0.1 x 0.04 x 0.02 m -> 100 x 40 x 20 mm
    box = _make_box_vertices((0.0, 0.0, 0.0), (0.1, 0.04, 0.02))
    # Tilted triangle (0.01x0x0.005 m) rotated 45 deg around Z to verify vertex transform
    tri = np.array([[0.0, 0.0, 0.0], [0.01, 0.0, 0.0], [0.0, 0.0, 0.005]], dtype="<f4")
    s45 = math.sin(math.pi / 4.0)
    c45 = math.cos(math.pi / 4.0)
    s225 = math.sin(math.pi / 8.0)
    c225 = math.cos(math.pi / 8.0)

    glb = _build_pygltflib_glb(
        root_nodes=[0, 4],
        materials_count=1,
        with_camera=True,
        nodes_spec=[
            # 0: empty parent group with non-uniform scale [2, 1, 1] and 90 deg Z rotation
            {
                "name": "Conjunto",
                "rotation": [0.0, 0.0, s45, c45],
                "scale": [2.0, 1.0, 1.0],
                "children": [1, 2],
            },
            # 1: child mesh with material -> local [100,40,20] mm, scaled X*2 -> [200,40,20], rotZ 90 -> [40,200,20]
            {"name": "Tampo", "mesh": 0},
            # 2: child camera node with child mesh under it (transform preserved)
            {"name": "CamWrapper", "camera": 0, "translation": [0.01, 0.0, 0.0], "children": [3]},
            # 3: grandchild mesh without material, rotated 45 deg around Z inside scaled parent
            {"name": "Suporte", "mesh": 1, "rotation": [0.0, 0.0, s225, c225]},
            # 4: root node using column-major matrix (scale [1, 3, 2], translate [0.05, 0, 0])
            {
                "name": "Base",
                "mesh": 0,
                "matrix": [
                    1.0, 0.0, 0.0, 0.0,
                    0.0, 3.0, 0.0, 0.0,
                    0.0, 0.0, 2.0, 0.0,
                    0.05, 0.0, 0.0, 1.0,
                ],
            },
        ],
        meshes_spec=[
            [{"vertices": box, "material": 0}],
            [{"vertices": tri, "material": None}],
        ],
    )

    result = inspect_glb_bytes(glb)

    assert result.sha256 == hashlib.sha256(glb).hexdigest()
    assert len(result.sha256) == 64
    assert result.tamanho_bytes == len(glb)
    assert len(result.nodes) == 3

    tampo, suporte, base = result.nodes
    assert tampo.node_name_3d == "Tampo"
    assert tampo.node_path_3d == "Conjunto/Tampo"
    assert tampo.dim_x == Decimal("40.0000")
    assert tampo.dim_y == Decimal("200.0000")
    assert tampo.dim_z == Decimal("20.0000")
    assert tampo.tem_material_glb is True
    assert tampo.ordem_exibicao == 0

    # Suporte: tri X=[0,10], Y=[0,0], Z=[0,5]; local rotZ 45 deg -> (7.071068, 7.071068, 5);
    # parent scale [2,1,1] -> (14.142136, 7.071068, 5); parent rotZ 90 -> (-7.071068, 14.142136, 5)
    assert suporte.node_name_3d == "Suporte"
    assert suporte.node_path_3d == "Conjunto/CamWrapper/Suporte"
    assert suporte.dim_x == Decimal("7.0711")
    assert suporte.dim_y == Decimal("14.1421")
    assert suporte.dim_z == Decimal("5.0000")
    assert suporte.tem_material_glb is False
    assert suporte.ordem_exibicao == 1

    assert base.node_name_3d == "Base"
    assert base.node_path_3d == "Base"
    assert base.dim_x == Decimal("100.0000")
    assert base.dim_y == Decimal("120.0000")
    assert base.dim_z == Decimal("40.0000")
    assert base.tem_material_glb is True
    assert base.ordem_exibicao == 2


@pytest.mark.parametrize(
    "bad_payload",
    [
        b"",
        b"glTF\x02\x00\x00\x00",
        b'{"asset": {"version": "2.0"}, "scenes": []}',
        b"NOPE" + struct.pack("<II", 2, 12),
        struct.pack("<4sII", b"glTF", 1, 20) + struct.pack("<II", 0, 0x4E4F534A),
        struct.pack("<4sII", b"glTF", 2, 999) + struct.pack("<II", 0, 0x4E4F534A),
        # First chunk is BIN instead of JSON
        struct.pack("<4sII", b"glTF", 2, 24) + struct.pack("<II", 4, 0x004E4942) + b"\x00\x00\x00\x00",
        # Unaligned JSON chunk (length 2 instead of multiple of 4)
        struct.pack("<4sII", b"glTF", 2, 22) + struct.pack("<II", 2, 0x4E4F534A) + b"{}",
    ],
)
def test_invalid_glb_headers_and_gltf_json_rejected(bad_payload: bytes) -> None:
    """Reject empty, truncated, .gltf JSON, wrong magic/version, and bad chunks with 400 INVALID_GLB."""
    with pytest.raises(GlbInspectorError) as exc_info:
        inspect_glb_bytes(bad_payload)
    assert exc_info.value.status_code == 400
    assert exc_info.value.error_code == "INVALID_GLB"


def test_unaligned_bin_chunk_rejected() -> None:
    """Reject BIN chunks whose byte length is not 4-byte aligned."""
    json_bytes = _pad4(b'{"asset":{"version":"2.0"}}', b" ")
    bin_bytes = b"\x01\x02"  # Not a multiple of 4!
    body = (
        struct.pack("<II", len(json_bytes), 0x4E4F534A)
        + json_bytes
        + struct.pack("<II", len(bin_bytes), 0x004E4942)
        + bin_bytes
    )
    payload = struct.pack("<4sII", b"glTF", 2, 12 + len(body)) + body

    with pytest.raises(GlbInspectorError) as exc_info:
        validate_glb_bytes(payload)
    assert exc_info.value.status_code == 400
    assert exc_info.value.error_code == "INVALID_GLB"


def test_truncated_buffer_rejected_as_invalid_glb() -> None:
    """Reject GLB whose buffer byteLength exceeds BIN chunk size."""
    json_dict = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"mesh": 0}],
        "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
        "accessors": [{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3"}],
        "bufferViews": [{"buffer": 0, "byteLength": 36}],
        "buffers": [{"byteLength": 36}],
    }
    payload = _build_raw_glb(json_dict, bin_data=b"\x00" * 16)
    with pytest.raises(GlbInspectorError) as exc_info:
        inspect_glb_bytes(payload)
    assert exc_info.value.status_code == 400
    assert exc_info.value.error_code == "INVALID_GLB"


def test_empty_scene_and_camera_only_raise_glb_no_geometry() -> None:
    """Reject empty scenes, camera-only scenes, and zero-vertex meshes with 400 GLB_NO_GEOMETRY."""
    empty_glb = _build_raw_glb({"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": []}]})
    with pytest.raises(GlbInspectorError) as exc_empty:
        inspect_glb_bytes(empty_glb)
    assert exc_empty.value.status_code == 400
    assert exc_empty.value.error_code == "GLB_NO_GEOMETRY"

    camera_only = _build_pygltflib_glb(
        root_nodes=[0, 1],
        with_camera=True,
        nodes_spec=[
            {"name": "MainCamera", "camera": 0},
            {"name": "EmptyGroup"},
        ],
        meshes_spec=[],
    )
    with pytest.raises(GlbInspectorError) as exc_cam:
        inspect_glb_bytes(camera_only)
    assert exc_cam.value.status_code == 400
    assert exc_cam.value.error_code == "GLB_NO_GEOMETRY"


@pytest.mark.parametrize("mode", ["extensionsRequired", "extensionsUsed", "primitive"])
def test_draco_extension_rejected_with_400(mode: str) -> None:
    """Reject KHR_draco_mesh_compression across required, used, and primitive declarations."""
    box = _make_box_vertices((0.0, 0.0, 0.0), (10.0, 10.0, 10.0))
    glb = _build_pygltflib_glb(
        root_nodes=[0],
        nodes_spec=[{"name": "DracoNode", "mesh": 0}],
        meshes_spec=[
            [
                {
                    "vertices": box,
                    "extensions": (
                        {"KHR_draco_mesh_compression": {"bufferView": 0, "attributes": {"POSITION": 0}}}
                        if mode == "primitive"
                        else None
                    ),
                }
            ]
        ],
        extensions_required=["KHR_draco_mesh_compression"] if mode == "extensionsRequired" else None,
        extensions_used=["KHR_draco_mesh_compression"] if mode == "extensionsUsed" else None,
    )

    with pytest.raises(GlbInspectorError) as exc_info:
        inspect_glb_bytes(glb)
    assert exc_info.value.status_code == 400
    assert exc_info.value.error_code == "GLB_DRACO_UNSUPPORTED"


def test_oversized_payload_raises_413() -> None:
    """Reject payloads exceeding max_size_bytes with 413 PAYLOAD_TOO_LARGE."""
    assert DEFAULT_MAX_GLB_SIZE_BYTES == 104_857_600
    box = _make_box_vertices((0.0, 0.0, 0.0), (1.0, 1.0, 1.0))
    glb = _build_pygltflib_glb(
        root_nodes=[0],
        nodes_spec=[{"name": "Small", "mesh": 0}],
        meshes_spec=[[{"vertices": box}]],
    )

    with pytest.raises(GlbInspectorError) as exc_info:
        inspect_glb_bytes(glb, max_size_bytes=len(glb) - 1)
    assert exc_info.value.status_code == 413
    assert exc_info.value.error_code == "PAYLOAD_TOO_LARGE"


def test_nan_inf_and_out_of_range_dimensions_rejected() -> None:
    """Reject NaN, Inf, and dimensions > 99999999.9999 with 400 INVALID_GLB, accepting boundary."""
    nan_verts = np.array([[0.0, 0.0, 0.0], [float("nan"), 1.0, 1.0], [1.0, 1.0, 1.0]], dtype="<f4")
    nan_glb = _build_pygltflib_glb(
        root_nodes=[0],
        nodes_spec=[{"name": "BadNaN", "mesh": 0}],
        meshes_spec=[[{"vertices": nan_verts}]],
    )
    with pytest.raises(GlbInspectorError) as exc_nan:
        inspect_glb_bytes(nan_glb)
    assert exc_nan.value.status_code == 400
    assert exc_nan.value.error_code == "INVALID_GLB"

    inf_verts = np.array([[0.0, 0.0, 0.0], [float("inf"), 1.0, 1.0], [1.0, 1.0, 1.0]], dtype="<f4")
    inf_glb = _build_pygltflib_glb(
        root_nodes=[0],
        nodes_spec=[{"name": "BadInf", "mesh": 0}],
        meshes_spec=[[{"vertices": inf_verts}]],
    )
    with pytest.raises(GlbInspectorError) as exc_inf:
        inspect_glb_bytes(inf_glb)
    assert exc_inf.value.status_code == 400
    assert exc_inf.value.error_code == "INVALID_GLB"

    unit_box = _make_box_vertices((0.0, 0.0, 0.0), (1.0, 1.0, 1.0))
    too_big_glb = _build_pygltflib_glb(
        root_nodes=[0],
        nodes_spec=[{"name": "Huge", "mesh": 0, "scale": [100_000.0, 1.0, 1.0]}],
        meshes_spec=[[{"vertices": unit_box}]],
    )
    with pytest.raises(GlbInspectorError) as exc_big:
        inspect_glb_bytes(too_big_glb)
    assert exc_big.value.status_code == 400
    assert exc_big.value.error_code == "INVALID_GLB"

    boundary_glb = _build_pygltflib_glb(
        root_nodes=[0],
        nodes_spec=[{"name": "MaxAllowed", "mesh": 0, "scale": [99_999.9999999, 1.0, 1.0]}],
        meshes_spec=[[{"vertices": unit_box}]],
    )
    res = inspect_glb_bytes(boundary_glb)
    assert res.nodes[0].dim_x == Decimal("99999999.9999")


def test_deterministic_naming_collisions_control_chars_and_truncation() -> None:
    """Verify unnamed mesh_<idx>, duplicates __2/__3, literal collisions, and 255/512 truncation."""
    box = _make_box_vertices((0.0, 0.0, 0.0), (10.0, 10.0, 10.0))
    long_255 = "X" * 255
    long_260 = "X" * 260

    glb = _build_pygltflib_glb(
        root_nodes=[0, 1, 2, 3, 4, 5, 6, 7, 8],
        nodes_spec=[
            {"name": None, "mesh": 0},  # 0 -> "mesh_0"
            {"name": "mesh_0", "mesh": 0},  # 1 -> literal collision -> "mesh_0__2"
            {"name": "Peca", "mesh": 0},  # 2 -> "Peca"
            {"name": " \x00Peca\x1f\t", "mesh": 0},  # 3 -> "Peca__2"
            {"name": "Peca", "mesh": 0},  # 4 -> "Peca__3"
            {"name": "mesh_6", "mesh": 0},  # 5 -> "mesh_6"
            {"name": "   \x07  ", "mesh": 0},  # 6 -> fallback "mesh_6" collides -> "mesh_6__2"
            {"name": long_260, "mesh": 0},  # 7 -> "X" * 255
            {"name": long_255, "mesh": 0},  # 8 -> "X" * 252 + "__2"
        ],
        meshes_spec=[[{"vertices": box}]],
    )

    result = inspect_glb_bytes(glb)
    names = [node.node_name_3d for node in result.nodes]

    assert names == [
        "mesh_0",
        "mesh_0__2",
        "Peca",
        "Peca__2",
        "Peca__3",
        "mesh_6",
        "mesh_6__2",
        "X" * 255,
        f"{'X' * 252}__2",
    ]
    assert all(len(name) <= 255 for name in names)
    assert len(set(names)) == len(names)
    assert result.nodes[0].node_path_3d == "node_0"


def test_node_path_3d_truncates_at_512_characters() -> None:
    """Ensure deeply nested ancestor paths truncate deterministically at 512 chars."""
    box = _make_box_vertices((0.0, 0.0, 0.0), (5.0, 5.0, 5.0))
    nodes_spec = []
    for idx in range(6):
        spec: dict[str, Any] = {"name": f"Grupo_{idx}_" + ("Z" * 100)}
        if idx < 5:
            spec["children"] = [idx + 1]
        else:
            spec["mesh"] = 0
        nodes_spec.append(spec)

    glb = _build_pygltflib_glb(
        root_nodes=[0],
        nodes_spec=nodes_spec,
        meshes_spec=[[{"vertices": box}]],
    )
    result = inspect_glb_bytes(glb)
    assert result.nodes[0].node_path_3d is not None
    assert len(result.nodes[0].node_path_3d) == 512


def test_multiprimitive_mesh_combines_bounds_and_material_flag() -> None:
    """Combine all primitives of a multi-primitive mesh into a single ExtractedNode Box3."""
    prim_a = _make_box_vertices((0.0, 0.0, 0.0), (0.01, 0.02, 0.005))
    prim_b = _make_box_vertices((0.025, -0.005, 0.002), (0.04, 0.015, 0.012))

    glb = _build_pygltflib_glb(
        root_nodes=[0],
        materials_count=1,
        nodes_spec=[{"name": "PortaComVidro", "mesh": 0}],
        meshes_spec=[
            [
                {"vertices": prim_a, "material": None},
                {"vertices": prim_b, "material": 0},
            ]
        ],
    )

    result = inspect_glb_bytes(glb)
    assert len(result.nodes) == 1
    node = result.nodes[0]
    assert node.node_name_3d == "PortaComVidro"
    # Combined X: [0..40]=40, Y: [-5..20]=25, Z: [0..12]=12
    assert node.dim_x == Decimal("40.0000")
    assert node.dim_y == Decimal("25.0000")
    assert node.dim_z == Decimal("12.0000")
    assert node.tem_material_glb is True


def test_strided_byteoffset_normalized_and_sparse_accessors() -> None:
    """Support accessor byteOffset, bufferView byteStride, normalized ints, sparse, and data URI."""
    # 1) Interleaved vertex buffer (stride=20: 8 bytes padding + 12 bytes VEC3 FLOAT, accessor byteOffset=8)
    verts = np.array([[0.0, 0.0, 0.0], [0.012, 0.004, 0.006], [0.003, 0.008, 0.002]], dtype="<f4")
    interleaved = bytearray()
    for v in verts:
        interleaved.extend(b"\xaa" * 8)
        interleaved.extend(v.tobytes())
    # Prepend 4-byte offset at bufferView start too
    bv0_bytes = b"\xbb" * 4 + bytes(interleaved)

    # 2) Sparse VEC3 FLOAT accessor (count=3, base zeros, vertex[1]=[0.002, 0.003, 0.004], vertex[2]=[0.005, 0.001, 0.009])
    sparse_indices = np.array([1, 2], dtype="<u2").tobytes()
    sparse_values = np.array([[0.002, 0.003, 0.004], [0.005, 0.001, 0.009]], dtype="<f4").tobytes()

    # 3) Normalized INT16 VEC3 accessor ([0, 0, 0] and [32767, 16383, -32767])
    norm_verts = np.array([[0, 0, 0], [32767, 16383, -32767]], dtype="<i2").tobytes()

    bin_blob = bytearray()
    bv0_off = len(bin_blob)
    bin_blob.extend(_pad4(bv0_bytes, b"\x00"))
    bv1_off = len(bin_blob)
    bin_blob.extend(_pad4(sparse_indices, b"\x00"))
    bv2_off = len(bin_blob)
    bin_blob.extend(_pad4(sparse_values, b"\x00"))
    bv3_off = len(bin_blob)
    bin_blob.extend(_pad4(norm_verts, b"\x00"))

    data_uri = "data:application/octet-stream;base64," + base64.b64encode(bytes(bin_blob)).decode("ascii")

    json_dict = {
        "asset": {"version": "2.0"},
        "scene": 0,
        "scenes": [{"nodes": [0, 1, 2]}],
        "nodes": [
            {"name": "Strided", "mesh": 0},
            {"name": "Sparse", "mesh": 1},
            {"name": "Normalized", "mesh": 2},
        ],
        "meshes": [
            {"primitives": [{"attributes": {"POSITION": 0}}]},
            {"primitives": [{"attributes": {"POSITION": 1}}]},
            {"primitives": [{"attributes": {"POSITION": 2}}]},
        ],
        "buffers": [{"uri": data_uri, "byteLength": len(bin_blob)}],
        "bufferViews": [
            {"buffer": 0, "byteOffset": bv0_off + 4, "byteLength": len(interleaved), "byteStride": 20},
            {"buffer": 0, "byteOffset": bv1_off, "byteLength": len(sparse_indices)},
            {"buffer": 0, "byteOffset": bv2_off, "byteLength": len(sparse_values)},
            {"buffer": 0, "byteOffset": bv3_off, "byteLength": len(norm_verts)},
        ],
        "accessors": [
            {"bufferView": 0, "byteOffset": 8, "componentType": 5126, "count": 3, "type": "VEC3"},
            {
                "componentType": 5126,
                "count": 3,
                "type": "VEC3",
                "sparse": {
                    "count": 2,
                    "indices": {"bufferView": 1, "byteOffset": 0, "componentType": 5123},
                    "values": {"bufferView": 2, "byteOffset": 0},
                },
            },
            {
                "bufferView": 3,
                "byteOffset": 0,
                "componentType": 5122,
                "normalized": True,
                "count": 2,
                "type": "VEC3",
            },
        ],
    }

    glb = _build_raw_glb(json_dict)
    result = inspect_glb_bytes(glb)

    strided_node, sparse_node, norm_node = result.nodes
    assert (strided_node.dim_x, strided_node.dim_y, strided_node.dim_z) == (
        Decimal("12.0000"),
        Decimal("8.0000"),
        Decimal("6.0000"),
    )
    assert (sparse_node.dim_x, sparse_node.dim_y, sparse_node.dim_z) == (
        Decimal("5.0000"),
        Decimal("3.0000"),
        Decimal("9.0000"),
    )
    assert (norm_node.dim_x, norm_node.dim_y, norm_node.dim_z) == (
        Decimal("1000.0000"),
        Decimal("499.9847"),
        Decimal("1000.0000"),
    )


def test_orphan_roots_when_scenes_empty_and_zero_vertex_mesh_ignored() -> None:
    """Fallback to orphan root nodes when scenes is empty and discard zero-vertex meshes."""
    box = _make_box_vertices((0.0, 0.0, 0.0), (0.01, 0.005, 0.002))
    box_bytes = box.tobytes()
    json_dict = {
        "asset": {"version": "2.0"},
        "scenes": [],
        "nodes": [
            {"name": "ParentGroup", "translation": [1.0, 2.0, 3.0], "children": [1]},
            {"name": "ChildPart", "mesh": 0},
            {"name": "ZeroPrimPart", "mesh": 1},
        ],
        "meshes": [
            {"primitives": [{"attributes": {"POSITION": 0}}]},
            {"primitives": []},
        ],
        "buffers": [{"byteLength": len(box_bytes)}],
        "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": len(box_bytes)}],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": 8, "type": "VEC3"},
        ],
    }

    glb = _build_raw_glb(json_dict, bin_data=box_bytes)
    result = inspect_glb_bytes(glb)

    assert len(result.nodes) == 1
    assert result.nodes[0].node_name_3d == "ChildPart"
    assert result.nodes[0].node_path_3d == "ParentGroup/ChildPart"
    assert result.nodes[0].dim_x == Decimal("10.0000")


def test_node_cycle_and_out_of_range_indices_rejected() -> None:
    """Reject node hierarchy cycles and out-of-range primitive indices with 400 INVALID_GLB."""
    box = _make_box_vertices((0.0, 0.0, 0.0), (10.0, 10.0, 10.0))

    cycle_glb = _build_pygltflib_glb(
        root_nodes=[0],
        nodes_spec=[
            {"name": "A", "children": [1], "mesh": 0},
            {"name": "B", "children": [0]},
        ],
        meshes_spec=[[{"vertices": box}]],
    )
    with pytest.raises(GlbInspectorError) as exc_cycle:
        inspect_glb_bytes(cycle_glb)
    assert exc_cycle.value.status_code == 400
    assert exc_cycle.value.error_code == "INVALID_GLB"

    bad_indices_glb = _build_pygltflib_glb(
        root_nodes=[0],
        nodes_spec=[{"name": "BadIdx", "mesh": 0}],
        meshes_spec=[[{"vertices": box, "indices": np.array([0, 1, 99], dtype="<u2")}]],
    )
    with pytest.raises(GlbInspectorError) as exc_idx:
        inspect_glb_bytes(bad_indices_glb)
    assert exc_idx.value.status_code == 400
    assert exc_idx.value.error_code == "INVALID_GLB"


def test_collision_with_existing_suffix_advances_counter() -> None:
    """Ensure collision resolution skips already-occupied __2 suffix and picks __3."""
    box = _make_box_vertices((0.0, 0.0, 0.0), (2.0, 2.0, 2.0))
    glb = _build_pygltflib_glb(
        root_nodes=[0, 1, 2],
        nodes_spec=[
            {"name": "Peca", "mesh": 0},
            {"name": "Peca__2", "mesh": 0},
            {"name": "Peca", "mesh": 0},
        ],
        meshes_spec=[[{"vertices": box}]],
    )
    result = inspect_glb_bytes(glb)
    assert [n.node_name_3d for n in result.nodes] == ["Peca", "Peca__2", "Peca__3"]


def test_gltf_meter_coordinates_convert_to_canonical_mm() -> None:
    """glTF 2.0 meter coordinates (e.g. furniture boards) must be extracted as canonical mm."""
    tampo = _make_box_vertices((0.0, 0.0, 0.0), (1.9, 0.75, 0.804))
    lateral = _make_box_vertices((0.0, 0.0, 0.0), (0.019, 0.731, 0.4))
    glb = _build_pygltflib_glb(
        root_nodes=[0, 1],
        nodes_spec=[
            {"name": "Tampo_Mesa", "mesh": 0},
            {"name": "Lateral_Esq", "mesh": 1},
        ],
        meshes_spec=[
            [{"vertices": tampo}],
            [{"vertices": lateral}],
        ],
    )
    result = inspect_glb_bytes(glb)
    assert result.nodes[0].dim_x == Decimal("1900.0000")
    assert result.nodes[0].dim_y == Decimal("750.0000")
    assert result.nodes[0].dim_z == Decimal("804.0000")
    assert result.nodes[1].dim_x == Decimal("19.0000")
    assert result.nodes[1].dim_y == Decimal("731.0000")
    assert result.nodes[1].dim_z == Decimal("400.0000")

