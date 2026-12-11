"""Deterministic DFS scene extraction and world Box3 computation for .glb files."""

import base64
import binascii
import math
import re
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

import numpy as np
import trimesh
from app.modules.glb_inspector.schemas import (
    ExtractedNode,
    GlbInspectionResult,
    GlbInspectorError,
)
from app.modules.glb_inspector.validator import (
    DEFAULT_MAX_GLB_SIZE_BYTES,
    validate_glb_bytes,
)
from pygltflib import GLTF2, Node

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")
_MAX_NODE_NAME_LEN = 255
_MAX_NODE_PATH_LEN = 512
GLTF_METERS_TO_MM: float = 1000.0
_DIM_QUANTUM = Decimal("0.0001")
_MAX_DIM_DECIMAL = Decimal("99999999.9999")
_MAX_DIM_FLOAT = 99999999.99995

_COMPONENT_DTYPES: dict[int, np.dtype] = {
    5120: np.dtype("<i1"),
    5121: np.dtype("<u1"),
    5122: np.dtype("<i2"),
    5123: np.dtype("<u2"),
    5125: np.dtype("<u4"),
    5126: np.dtype("<f4"),
}

_TYPE_SHAPES: dict[str, tuple[int, ...]] = {
    "SCALAR": (),
    "VEC2": (2,),
    "VEC3": (3,),
    "VEC4": (4,),
    "MAT2": (2, 2),
    "MAT3": (3, 3),
    "MAT4": (4, 4),
}

_NORMALIZED_DIVISORS: dict[int, float] = {
    5120: 127.0,
    5121: 255.0,
    5122: 32767.0,
    5123: 65535.0,
}


def _invalid_glb(message: str) -> GlbInspectorError:
    return GlbInspectorError(status_code=400, error_code="INVALID_GLB", message=message)


def _sanitize_node_label(name: str | None) -> str:
    """Remove ASCII control characters and trim surrounding whitespace."""
    if not name:
        return ""
    return _CONTROL_CHARS_RE.sub("", name).strip()


def _allocate_node_name(raw_name: str, node_index: int, used_names: set[str]) -> str:
    """Assign deterministic, collision-free node_name_3d capped at 255 characters."""
    truncated = raw_name[:_MAX_NODE_NAME_LEN]
    candidate = truncated if truncated else f"mesh_{node_index}"
    if candidate not in used_names:
        used_names.add(candidate)
        return candidate

    suffix_index = 2
    while True:
        suffix = f"__{suffix_index}"
        max_prefix_len = _MAX_NODE_NAME_LEN - len(suffix)
        final_name = f"{candidate[:max_prefix_len]}{suffix}"
        if final_name not in used_names:
            used_names.add(final_name)
            return final_name
        suffix_index += 1


def _compute_local_matrix(node: Node) -> np.ndarray:
    """Compute column-major glTF matrix or T * R * S as float64 4x4 row-major matrix."""
    if node.matrix is not None:
        if len(node.matrix) != 16:
            raise _invalid_glb("Matriz de transformação glTF inválida (esperados 16 valores).")
        mat = np.asarray(node.matrix, dtype=np.float64)
        if not np.all(np.isfinite(mat)):
            raise _invalid_glb("Matriz de transformação glTF contém valores não finitos.")
        return mat.reshape((4, 4)).T

    local = np.eye(4, dtype=np.float64)

    if node.translation is not None:
        if len(node.translation) != 3:
            raise _invalid_glb("Vetor translation glTF inválido.")
        t_vec = np.asarray(node.translation, dtype=np.float64)
        if not np.all(np.isfinite(t_vec)):
            raise _invalid_glb("Vetor translation glTF contém valores não finitos.")
        t_mat = np.eye(4, dtype=np.float64)
        t_mat[:3, 3] = t_vec
        local = local @ t_mat

    if node.rotation is not None:
        if len(node.rotation) != 4:
            raise _invalid_glb("Quatérnio rotation glTF inválido.")
        q = np.asarray(node.rotation, dtype=np.float64)
        if not np.all(np.isfinite(q)):
            raise _invalid_glb("Quatérnio rotation glTF contém valores não finitos.")
        norm = float(np.linalg.norm(q))
        if norm == 0.0:
            raise _invalid_glb("Quatérnio rotation glTF possui norma zero.")
        x, y, z, w = q / norm
        r_mat = np.array(
            [
                [1.0 - 2.0 * (y * y + z * z), 2.0 * (x * y - z * w), 2.0 * (x * z + y * w), 0.0],
                [2.0 * (x * y + z * w), 1.0 - 2.0 * (x * x + z * z), 2.0 * (y * z - x * w), 0.0],
                [2.0 * (x * z - y * w), 2.0 * (y * z + x * w), 1.0 - 2.0 * (x * x + y * y), 0.0],
                [0.0, 0.0, 0.0, 1.0],
            ],
            dtype=np.float64,
        )
        local = local @ r_mat

    if node.scale is not None:
        if len(node.scale) != 3:
            raise _invalid_glb("Vetor scale glTF inválido.")
        s_vec = np.asarray(node.scale, dtype=np.float64)
        if not np.all(np.isfinite(s_vec)):
            raise _invalid_glb("Vetor scale glTF contém valores não finitos.")
        s_mat = np.diag([s_vec[0], s_vec[1], s_vec[2], 1.0])
        local = local @ s_mat

    return local


def _decode_data_uri(uri: str) -> bytes:
    """Decode an embedded RFC 2397 base64 data URI buffer."""
    if not uri.startswith("data:") or ";base64," not in uri:
        raise _invalid_glb("URI externa de buffer não é suportada em arquivos .glb autônomos.")
    _, encoded = uri.split(";base64,", 1)
    try:
        return base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise _invalid_glb("Buffer embutido em data URI no arquivo .glb está corrompido.") from exc


def _resolve_buffers(gltf: GLTF2) -> list[bytes]:
    """Resolve binary chunk and embedded data-URI buffers, enforcing byteLength bounds."""
    binary_blob = gltf.binary_blob()
    resolved: list[bytes] = []
    for buf_def in gltf.buffers or ():
        if buf_def.byteLength is None or buf_def.byteLength < 0:
            raise _invalid_glb("Buffer glTF com byteLength inválido.")
        if buf_def.uri is None:
            if binary_blob is None:
                raise _invalid_glb("Chunk BIN ausente para buffer referenciado pelo arquivo .glb.")
            raw = binary_blob
        else:
            raw = _decode_data_uri(buf_def.uri)

        if len(raw) < buf_def.byteLength:
            raise _invalid_glb("Buffer binário do arquivo .glb está truncado em relação a byteLength.")
        resolved.append(raw[: buf_def.byteLength])
    return resolved


def _read_buffer_view_slice(
    gltf: GLTF2,
    buffers: list[bytes],
    buffer_view_idx: int,
    byte_offset: int,
    count: int,
    dtype: np.dtype,
    item_shape: tuple[int, ...],
    *,
    allow_stride: bool,
) -> np.ndarray:
    """Read raw typed items from a glTF bufferView respecting byteOffset and byteStride."""
    buffer_views = gltf.bufferViews or ()
    if buffer_view_idx < 0 or buffer_view_idx >= len(buffer_views):
        raise _invalid_glb(f"Índice de bufferView inválido: {buffer_view_idx}.")

    bv = buffer_views[buffer_view_idx]
    if bv.buffer is None or bv.buffer < 0 or bv.buffer >= len(buffers):
        raise _invalid_glb("bufferView referencia buffer inexistente no .glb.")

    buf = buffers[bv.buffer]
    bv_offset = bv.byteOffset or 0
    bv_length = bv.byteLength
    if bv_offset < 0 or bv_length is None or bv_length < 0 or bv_offset + bv_length > len(buf):
        raise _invalid_glb("Limites de bufferView excedem o tamanho do buffer .glb.")

    if byte_offset < 0:
        raise _invalid_glb("byteOffset negativo em accessor glTF.")

    out_shape = (count, *item_shape)
    if count == 0:
        if byte_offset > bv_length:
            raise _invalid_glb("byteOffset excede tamanho do bufferView.")
        return np.empty(out_shape, dtype=dtype)

    num_components = int(np.prod(item_shape)) if item_shape else 1
    elem_size = dtype.itemsize * num_components
    stride = bv.byteStride if (allow_stride and bv.byteStride is not None) else elem_size

    if stride < elem_size or stride <= 0:
        raise _invalid_glb("byteStride inválido em bufferView glTF.")

    required_end = byte_offset + (count - 1) * stride + elem_size
    if required_end > bv_length:
        raise _invalid_glb("Dados do accessor excedem os limites do bufferView glTF.")

    view_bytes = memoryview(buf)[bv_offset : bv_offset + bv_length]
    if stride == elem_size:
        return np.frombuffer(
            view_bytes,
            dtype=dtype,
            count=count * num_components,
            offset=byte_offset,
        ).reshape(out_shape).copy()

    raw_bytes = np.frombuffer(
        view_bytes,
        dtype=np.uint8,
        count=(count - 1) * stride + elem_size,
        offset=byte_offset,
    )
    strided = np.lib.stride_tricks.as_strided(
        raw_bytes,
        shape=(count, elem_size),
        strides=(stride, 1),
    )
    return np.ascontiguousarray(strided).view(dtype).reshape(out_shape)


def _read_accessor(
    gltf: GLTF2,
    buffers: list[bytes],
    accessor_idx: int,
    *,
    expected_types: tuple[str, ...] | None = None,
    allowed_component_types: set[int] | None = None,
    as_float64: bool = False,
) -> np.ndarray:
    """Decode a glTF accessor (contiguous, strided, sparse, and/or normalized)."""
    accessors = gltf.accessors or ()
    if accessor_idx < 0 or accessor_idx >= len(accessors):
        raise _invalid_glb(f"Índice de accessor inválido: {accessor_idx}.")

    acc = accessors[accessor_idx]
    if acc.count is None or acc.count < 0:
        raise _invalid_glb("Accessor glTF possui count inválido.")

    if acc.componentType not in _COMPONENT_DTYPES:
        raise _invalid_glb(f"componentType glTF não suportado: {acc.componentType}.")
    if allowed_component_types is not None and acc.componentType not in allowed_component_types:
        raise _invalid_glb(f"componentType inesperado para accessor glTF: {acc.componentType}.")

    if acc.type not in _TYPE_SHAPES:
        raise _invalid_glb(f"Tipo de accessor glTF não suportado: {acc.type}.")
    if expected_types is not None and acc.type not in expected_types:
        raise _invalid_glb(f"Tipo de accessor glTF inesperado: {acc.type}.")

    dtype = _COMPONENT_DTYPES[acc.componentType]
    item_shape = _TYPE_SHAPES[acc.type]
    out_shape = (acc.count, *item_shape)

    if acc.bufferView is not None:
        arr = _read_buffer_view_slice(
            gltf,
            buffers,
            acc.bufferView,
            acc.byteOffset or 0,
            acc.count,
            dtype,
            item_shape,
            allow_stride=True,
        )
    else:
        arr = np.zeros(out_shape, dtype=dtype)

    if acc.sparse is not None:
        sparse = acc.sparse
        if sparse.count is None or sparse.count < 0 or sparse.count > acc.count:
            raise _invalid_glb("Accessor sparse glTF possui contagem inválida.")
        if sparse.count > 0:
            if sparse.indices is None or sparse.values is None:
                raise _invalid_glb("Accessor sparse glTF incompleto (indices/values ausentes).")
            idx_comp = sparse.indices.componentType
            if idx_comp not in {5121, 5123, 5125}:
                raise _invalid_glb("componentType inválido em sparse.indices glTF.")
            sparse_indices = _read_buffer_view_slice(
                gltf,
                buffers,
                sparse.indices.bufferView,
                sparse.indices.byteOffset or 0,
                sparse.count,
                _COMPONENT_DTYPES[idx_comp],
                (),
                allow_stride=False,
            )
            if np.any(sparse_indices >= acc.count):
                raise _invalid_glb("Índice fora dos limites em accessor sparse glTF.")
            sparse_values = _read_buffer_view_slice(
                gltf,
                buffers,
                sparse.values.bufferView,
                sparse.values.byteOffset or 0,
                sparse.count,
                dtype,
                item_shape,
                allow_stride=False,
            )
            arr = arr.copy()
            arr[sparse_indices] = sparse_values

    if not as_float64:
        return arr

    if acc.normalized and acc.componentType in _NORMALIZED_DIVISORS:
        divisor = _NORMALIZED_DIVISORS[acc.componentType]
        normalized = arr.astype(np.float64) / divisor
        if acc.componentType in (5120, 5122):
            normalized = np.maximum(normalized, -1.0)
        return normalized

    return arr.astype(np.float64)


def _extract_position_accessor_idx(primitive: object) -> int | None:
    """Safely extract POSITION accessor index from pygltflib Attributes or dict."""
    attrs = getattr(primitive, "attributes", None)
    if attrs is None:
        return None
    if isinstance(attrs, dict):
        return attrs.get("POSITION")
    return getattr(attrs, "POSITION", None)


def _decode_primitive_positions(
    gltf: GLTF2,
    buffers: list[bytes],
    mesh_idx: int,
    prim_idx: int,
    cache: dict[tuple[int, int], np.ndarray],
) -> np.ndarray:
    """Decode and validate local Nx3 float64 POSITION coordinates for a primitive."""
    key = (mesh_idx, prim_idx)
    if key in cache:
        return cache[key]

    primitive = gltf.meshes[mesh_idx].primitives[prim_idx]
    pos_idx = _extract_position_accessor_idx(primitive)
    if pos_idx is None:
        empty = np.empty((0, 3), dtype=np.float64)
        cache[key] = empty
        return empty

    positions = _read_accessor(
        gltf,
        buffers,
        pos_idx,
        expected_types=("VEC3",),
        as_float64=True,
    )
    if not np.all(np.isfinite(positions)):
        raise _invalid_glb("Coordenadas POSITION do arquivo .glb contêm NaN ou infinito.")

    if primitive.indices is not None:
        indices = _read_accessor(
            gltf,
            buffers,
            primitive.indices,
            expected_types=("SCALAR",),
            allowed_component_types={5121, 5123, 5125},
            as_float64=False,
        )
        if len(indices) == 0:
            empty = np.empty((0, 3), dtype=np.float64)
            cache[key] = empty
            return empty
        if np.any(indices >= len(positions)):
            raise _invalid_glb("Accessor indices referencia vértices fora dos limites em POSITION.")

    cache[key] = positions
    return positions


def _quantize_dimension(value: float, axis_name: str) -> Decimal:
    """Validate finiteness and Numeric(12, 4) upper bound before quantizing."""
    if not math.isfinite(value) or value < 0.0 or value > _MAX_DIM_FLOAT:
        raise _invalid_glb(
            f"Dimensão extraída ({axis_name}={value}) é não finita ou excede o limite 99999999.9999."
        )

    normalized = 0.0 if value == 0.0 else value
    try:
        quantized = Decimal(str(normalized)).quantize(_DIM_QUANTUM, rounding=ROUND_HALF_UP)
    except InvalidOperation as exc:
        raise _invalid_glb(
            f"Dimensão extraída ({axis_name}) inválida para precisão Numeric(12, 4)."
        ) from exc

    if quantized < Decimal("0.0000") or quantized > _MAX_DIM_DECIMAL:
        raise _invalid_glb(
            f"Dimensão extraída ({axis_name}={quantized}) excede o intervalo permitido [0, 99999999.9999]."
        )
    return quantized


def _resolve_root_nodes(gltf: GLTF2) -> list[int]:
    """Return active scene root node indices, or orphan roots if scenes is empty."""
    scenes = gltf.scenes or []
    nodes = gltf.nodes or []
    if scenes:
        scene_idx = 0 if gltf.scene is None else gltf.scene
        if scene_idx < 0 or scene_idx >= len(scenes):
            raise _invalid_glb(f"Índice de cena ativa inválido no arquivo .glb: {scene_idx}.")
        return list(scenes[scene_idx].nodes or ())

    child_indices: set[int] = set()
    for node in nodes:
        for child_idx in node.children or ():
            child_indices.add(child_idx)
    return [idx for idx in range(len(nodes)) if idx not in child_indices]


def _primitive_triangle_count(gltf: GLTF2, prim: object) -> int:
    """Count triangles from accessor counts (no buffer decode)."""
    mode = getattr(prim, "mode", None)
    mode = 4 if mode is None else mode
    if mode not in (4, 5, 6):
        return 0
    accessors = gltf.accessors or []
    idx = getattr(prim, "indices", None)
    if idx is None:
        idx = _extract_position_accessor_idx(prim)
    if idx is None or idx < 0 or idx >= len(accessors):
        return 0
    count = int(accessors[idx].count or 0)
    return count // 3 if mode == 4 else max(0, count - 2)


def inspect_glb_bytes(
    data: bytes,
    max_size_bytes: int = DEFAULT_MAX_GLB_SIZE_BYTES,
    *,
    unit_scale_to_mm: float = GLTF_METERS_TO_MM,
) -> GlbInspectionResult:
    """Validate .glb bytes, traverse scene graph in DFS pre-order, and extract node Box3 dimensions in mm."""
    sha256, size_bytes, gltf = validate_glb_bytes(data, max_size_bytes=max_size_bytes)
    buffers = _resolve_buffers(gltf)

    nodes = gltf.nodes or []
    meshes = gltf.meshes or []
    materials_count = len(gltf.materials or ())
    root_nodes = _resolve_root_nodes(gltf)

    used_names: set[str] = set()
    visited_nodes: set[int] = set()
    primitive_cache: dict[tuple[int, int], np.ndarray] = {}
    extracted_nodes: list[ExtractedNode] = []
    metrics = {"triangles": 0, "primitives": 0, "meshes": 0, "max_mesh": 0}
    def _visit(node_idx: int, parent_world: np.ndarray, path_segments: list[str]) -> None:
        if node_idx < 0 or node_idx >= len(nodes):
            raise _invalid_glb(f"Índice de nó glTF inválido na hierarquia: {node_idx}.")
        if node_idx in visited_nodes:
            raise _invalid_glb("Hierarquia de nós do arquivo .glb contém ciclo ou referência duplicada.")
        visited_nodes.add(node_idx)

        node = nodes[node_idx]
        local_matrix = _compute_local_matrix(node)
        world_matrix = parent_world @ local_matrix
        if not np.all(np.isfinite(world_matrix)):
            raise _invalid_glb("Transformação acumulada de nó contém valores não finitos.")

        clean_label = _sanitize_node_label(node.name)
        segment_label = clean_label if clean_label else f"node_{node_idx}"
        current_path = [*path_segments, segment_label]

        if node.mesh is not None:
            if node.mesh < 0 or node.mesh >= len(meshes):
                raise _invalid_glb(f"Nó {node_idx} referencia malha inexistente ({node.mesh}).")

            mesh_def = meshes[node.mesh]
            mesh_tris = sum(
                _primitive_triangle_count(gltf, p) for p in (mesh_def.primitives or ())
            )
            metrics["triangles"] += mesh_tris
            metrics["primitives"] += len(mesh_def.primitives or ())
            metrics["meshes"] += 1
            metrics["max_mesh"] = max(metrics["max_mesh"], mesh_tris)
            world_verts_chunks: list[np.ndarray] = []
            valid_primitives = []

            for prim_idx, prim in enumerate(mesh_def.primitives or ()):
                local_positions = _decode_primitive_positions(
                    gltf, buffers, node.mesh, prim_idx, primitive_cache
                )
                if len(local_positions) == 0:
                    continue
                valid_primitives.append(prim)
                world_positions = (world_matrix[:3, :3] @ local_positions.T).T + world_matrix[:3, 3]
                if not np.all(np.isfinite(world_positions)):
                    raise _invalid_glb(
                        "Vértices transformados no espaço global contêm NaN ou infinito."
                    )
                world_verts_chunks.append(world_positions)

            if world_verts_chunks:
                combined_world_verts = (
                    world_verts_chunks[0]
                    if len(world_verts_chunks) == 1
                    else np.vstack(world_verts_chunks)
                )
                bounds = trimesh.PointCloud(vertices=combined_world_verts, process=False).bounds
                extents_mm = (bounds[1] - bounds[0]) * unit_scale_to_mm

                dim_x = _quantize_dimension(float(extents_mm[0]), "dim_x")
                dim_y = _quantize_dimension(float(extents_mm[1]), "dim_y")
                dim_z = _quantize_dimension(float(extents_mm[2]), "dim_z")

                tem_material_glb = any(
                    prim.material is not None and 0 <= prim.material < materials_count
                    for prim in valid_primitives
                )
                node_name_3d = _allocate_node_name(clean_label, node_idx, used_names)
                node_path_3d = "/".join(current_path)[:_MAX_NODE_PATH_LEN]

                extracted_nodes.append(
                    ExtractedNode(
                        node_name_3d=node_name_3d,
                        node_path_3d=node_path_3d,
                        dim_x=dim_x,
                        dim_y=dim_y,
                        dim_z=dim_z,
                        tem_material_glb=tem_material_glb,
                        ordem_exibicao=len(extracted_nodes),
                    )
                )

        for child_idx in node.children or ():
            _visit(child_idx, world_matrix, current_path)

    identity = np.eye(4, dtype=np.float64)
    for root_idx in root_nodes:
        _visit(root_idx, identity, [])

    if not extracted_nodes:
        raise GlbInspectorError(
            status_code=400,
            error_code="GLB_NO_GEOMETRY",
            message="O arquivo .glb não possui nenhum nó geométrico válido com vértices mensuráveis.",
        )

    return GlbInspectionResult(
        sha256=sha256,
        tamanho_bytes=size_bytes,
        nodes=extracted_nodes,
        total_triangulos=metrics["triangles"],
        total_primitives=metrics["primitives"],
        total_meshes=metrics["meshes"],
        max_triangulos_mesh=metrics["max_mesh"],
    )
