"""Shared pytest fixtures, TEST_DATABASE_URL parameterization, and synthetic .glb builders."""

import os
import struct
from collections.abc import Generator
from pathlib import Path
from typing import Any

import numpy as np
import pygltflib
import pytest
from alembic import command
from alembic.config import Config
from app.core.config import Settings, get_settings
from app.db.session import create_db_engine, create_session_factory, get_db
from app.modules.acabamentos.models import Acabamento
from app.modules.ambientes.models import Ambiente3D, AmbienteItem3D
from app.modules.modelos.models import Modelo3D
from app.modules.pecas.models import Peca3D, PecaAtributo3D
from fastapi.testclient import TestClient
from main import create_app
from sqlalchemy import Engine, delete
from sqlalchemy.orm import Session, sessionmaker

BACKEND_ROOT = Path(__file__).resolve().parents[1]
ALEMBIC_INI_PATH = BACKEND_ROOT / "alembic.ini"

# Unit cube corner coordinates (-0.5..+0.5) and 12 triangle indices (36 vertices).
_CUBE_VERTICES = np.array(
    [
        [-0.5, -0.5, -0.5],
        [0.5, -0.5, -0.5],
        [0.5, 0.5, -0.5],
        [-0.5, 0.5, -0.5],
        [-0.5, -0.5, 0.5],
        [0.5, -0.5, 0.5],
        [0.5, 0.5, 0.5],
        [-0.5, 0.5, 0.5],
    ],
    dtype=np.float32,
)
_CUBE_INDICES = np.array(
    [
        0, 2, 1, 0, 3, 2,  # back
        4, 5, 6, 4, 6, 7,  # front
        0, 1, 5, 0, 5, 4,  # bottom
        2, 3, 7, 2, 7, 6,  # top
        1, 2, 6, 1, 6, 5,  # right
        3, 0, 4, 3, 4, 7,  # left
    ],
    dtype=np.uint16,
)


def make_alembic_config(database_url: str) -> Config:
    """Create an Alembic Config bound to BACKEND_ROOT/alembic and target database_url."""
    cfg = Config(str(ALEMBIC_INI_PATH))
    cfg.set_main_option("script_location", str(BACKEND_ROOT / "alembic"))
    cfg.set_main_option("sqlalchemy.url", database_url)
    return cfg


def _pad4(buf: bytearray) -> None:
    """Pad bytearray in-place to a 4-byte boundary."""
    remainder = len(buf) % 4
    if remainder:
        buf.extend(b"\x00" * (4 - remainder))


def make_minimal_glb(
    meshes: list[dict[str, Any]] | None = None,
    *,
    draco: bool = False,
    empty_geometry: bool = False,
) -> bytes:
    """Build a valid glTF 2.0 binary (.glb) payload for unit, integration, and contract tests.

    Each entry in `meshes` supports:
    - `name`: str | None (node name; None or "" simulates unnamed glTF nodes)
    - `size`: tuple[float, float, float] (box extents, default (100.0, 50.0, 20.0))
    - `translation`: tuple[float, float, float] | None
    - `rotation`: tuple[float, float, float, float] | None (quaternion xyzw)
    - `scale`: tuple[float, float, float] | None
    - `with_material`: bool (default True)
    - `primitives`: int | list[dict[str, Any]] (multi-primitive support)
    - `extras`: Any (attached to node.extras)
    - `parent`: dict[str, Any] | None (optional non-mesh parent transform node)
    """
    if empty_geometry:
        gltf = pygltflib.GLTF2(
            scene=0,
            scenes=[pygltflib.Scene(nodes=[0])],
            nodes=[pygltflib.Node(name="EmptyContainer")],
            buffers=[pygltflib.Buffer(byteLength=0)],
        )
        gltf.set_binary_blob(b"")
        return b"".join(gltf.save_to_bytes())

    if meshes is None:
        meshes = [
            {"name": "Tampo", "size": (1.2, 0.04, 0.7), "with_material": True},
            {
                "name": "Travessa_Sem_Material",
                "size": (1.0, 0.06, 0.03),
                "with_material": False,
            },
        ]

    binary_blob = bytearray()
    buffer_views: list[pygltflib.BufferView] = []
    accessors: list[pygltflib.Accessor] = []
    gltf_meshes: list[pygltflib.Mesh] = []
    gltf_nodes: list[pygltflib.Node] = []
    root_node_indices: list[int] = []
    uses_material = False

    def _append_primitive_box(
        extents: tuple[float, float, float],
        offset: tuple[float, float, float],
        has_material: bool,
    ) -> pygltflib.Primitive:
        nonlocal uses_material
        scaled = _CUBE_VERTICES * np.array(extents, dtype=np.float32)
        shifted = scaled + np.array(offset, dtype=np.float32)

        _pad4(binary_blob)
        pos_offset = len(binary_blob)
        pos_bytes = shifted.astype(np.float32).tobytes()
        binary_blob.extend(pos_bytes)
        pos_bv_idx = len(buffer_views)
        buffer_views.append(
            pygltflib.BufferView(
                buffer=0,
                byteOffset=pos_offset,
                byteLength=len(pos_bytes),
                target=pygltflib.ARRAY_BUFFER,
            )
        )
        pos_acc_idx = len(accessors)
        accessors.append(
            pygltflib.Accessor(
                bufferView=pos_bv_idx,
                componentType=pygltflib.FLOAT,
                count=len(shifted),
                type=pygltflib.VEC3,
                min=shifted.min(axis=0).tolist(),
                max=shifted.max(axis=0).tolist(),
            )
        )

        _pad4(binary_blob)
        idx_offset = len(binary_blob)
        idx_bytes = _CUBE_INDICES.tobytes()
        binary_blob.extend(idx_bytes)
        _pad4(binary_blob)
        idx_bv_idx = len(buffer_views)
        buffer_views.append(
            pygltflib.BufferView(
                buffer=0,
                byteOffset=idx_offset,
                byteLength=len(idx_bytes),
                target=pygltflib.ELEMENT_ARRAY_BUFFER,
            )
        )
        idx_acc_idx = len(accessors)
        accessors.append(
            pygltflib.Accessor(
                bufferView=idx_bv_idx,
                componentType=pygltflib.UNSIGNED_SHORT,
                count=len(_CUBE_INDICES),
                type=pygltflib.SCALAR,
                min=[int(_CUBE_INDICES.min())],
                max=[int(_CUBE_INDICES.max())],
            )
        )

        mat_index: int | None = None
        if has_material:
            uses_material = True
            mat_index = 0

        prim_extensions: dict[str, Any] = {}
        if draco:
            prim_extensions["KHR_draco_mesh_compression"] = {
                "bufferView": pos_bv_idx,
                "attributes": {"POSITION": 0},
            }

        return pygltflib.Primitive(
            attributes=pygltflib.Attributes(POSITION=pos_acc_idx),
            indices=idx_acc_idx,
            material=mat_index,
            extensions=prim_extensions,
        )

    for idx, spec in enumerate(meshes):
        base_size = tuple(float(v) for v in spec.get("size", (0.1, 0.05, 0.02)))
        default_mat = bool(spec.get("with_material", True))
        prim_spec = spec.get("primitives", 1)

        primitives: list[pygltflib.Primitive] = []
        if isinstance(prim_spec, int):
            for p_idx in range(max(1, prim_spec)):
                offset = (float(p_idx) * base_size[0], 0.0, 0.0) if p_idx > 0 else (0.0, 0.0, 0.0)
                primitives.append(
                    _append_primitive_box(
                        (base_size[0], base_size[1], base_size[2]),
                        offset,
                        default_mat,
                    )
                )
        else:
            for item in prim_spec:
                p_size = tuple(float(v) for v in item.get("size", base_size))
                p_offset = tuple(float(v) for v in item.get("offset", (0.0, 0.0, 0.0)))
                p_mat = bool(item.get("with_material", default_mat))
                primitives.append(
                    _append_primitive_box(
                        (p_size[0], p_size[1], p_size[2]),
                        (p_offset[0], p_offset[1], p_offset[2]),
                        p_mat,
                    )
                )

        mesh_idx = len(gltf_meshes)
        gltf_meshes.append(pygltflib.Mesh(primitives=primitives))

        node_name = spec.get("name", f"Part_{idx}")
        mesh_node = pygltflib.Node(
            name=node_name,
            mesh=mesh_idx,
            translation=list(spec["translation"]) if spec.get("translation") is not None else None,
            rotation=list(spec["rotation"]) if spec.get("rotation") is not None else None,
            scale=list(spec["scale"]) if spec.get("scale") is not None else None,
            extras=spec.get("extras"),
        )
        mesh_node_idx = len(gltf_nodes)
        gltf_nodes.append(mesh_node)

        parent_spec = spec.get("parent")
        if parent_spec is not None:
            parent_node = pygltflib.Node(
                name=parent_spec.get("name", f"Group_{idx}"),
                children=[mesh_node_idx],
                translation=(
                    list(parent_spec["translation"])
                    if parent_spec.get("translation") is not None
                    else None
                ),
                rotation=(
                    list(parent_spec["rotation"])
                    if parent_spec.get("rotation") is not None
                    else None
                ),
                scale=(
                    list(parent_spec["scale"])
                    if parent_spec.get("scale") is not None
                    else None
                ),
            )
            parent_idx = len(gltf_nodes)
            gltf_nodes.append(parent_node)
            root_node_indices.append(parent_idx)
        else:
            root_node_indices.append(mesh_node_idx)

    materials = (
        [
            pygltflib.Material(
                name="DefaultMaterial",
                pbrMetallicRoughness=pygltflib.PbrMetallicRoughness(
                    baseColorFactor=[0.75, 0.65, 0.55, 1.0],
                    metallicFactor=0.0,
                    roughnessFactor=0.7,
                ),
            )
        ]
        if uses_material
        else []
    )

    extensions_used = ["KHR_draco_mesh_compression"] if draco else []
    extensions_required = ["KHR_draco_mesh_compression"] if draco else []

    gltf = pygltflib.GLTF2(
        scene=0,
        scenes=[pygltflib.Scene(nodes=root_node_indices)],
        nodes=gltf_nodes,
        meshes=gltf_meshes,
        materials=materials,
        bufferViews=buffer_views,
        accessors=accessors,
        buffers=[pygltflib.Buffer(byteLength=len(binary_blob))],
        extensionsUsed=extensions_used,
        extensionsRequired=extensions_required,
    )
    gltf.set_binary_blob(bytes(binary_blob))
    raw_glb = b"".join(gltf.save_to_bytes())
    # Ensure exact 12-byte header total length consistency.
    assert len(raw_glb) == struct.unpack("<I", raw_glb[8:12])[0]
    return raw_glb


def _clean_all_tables(bind_engine: Engine) -> None:
    """Remove all rows in reverse FK order to keep tests isolated across SQLite and PostgreSQL."""
    with bind_engine.begin() as conn:
        conn.execute(delete(AmbienteItem3D))
        conn.execute(delete(Ambiente3D))
        conn.execute(delete(PecaAtributo3D))
        conn.execute(delete(Peca3D))
        conn.execute(delete(Modelo3D))
        conn.execute(delete(Acabamento))


@pytest.fixture(scope="session")
def test_db_url(tmp_path_factory: pytest.TempPathFactory) -> str:
    """Return TEST_DATABASE_URL when provided, else an isolated session temp SQLite DB URL."""
    configured = os.environ.get("TEST_DATABASE_URL")
    if configured:
        return configured
    db_dir = tmp_path_factory.mktemp("db")
    db_file = db_dir / "test_visualizador3d.db"
    return f"sqlite:///{db_file.as_posix()}"


@pytest.fixture(scope="session")
def db_engine(test_db_url: str) -> Generator[Engine, None, None]:
    """Run Alembic upgrade head once for the session and yield a dialect-guarded Engine."""
    cfg = make_alembic_config(test_db_url)
    command.upgrade(cfg, "head")
    test_engine = create_db_engine(test_db_url)
    try:
        yield test_engine
    finally:
        test_engine.dispose()


@pytest.fixture()
def session_factory(db_engine: Engine) -> sessionmaker[Session]:
    """Return a sessionmaker bound to the test Engine."""
    return create_session_factory(db_engine)


@pytest.fixture()
def db_session(
    db_engine: Engine,
    session_factory: sessionmaker[Session],
) -> Generator[Session, None, None]:
    """Provide an isolated SQLAlchemy Session cleaning all tables before and after each test."""
    _clean_all_tables(db_engine)
    session = session_factory()
    try:
        yield session
    finally:
        session.close()
        _clean_all_tables(db_engine)


@pytest.fixture()
def storage_dir(tmp_path: Path) -> Path:
    """Provide an isolated temporary storage directory per test."""
    target = tmp_path / "storage"
    target.mkdir(parents=True, exist_ok=True)
    return target


@pytest.fixture()
def test_settings(test_db_url: str, storage_dir: Path) -> Settings:
    """Build per-test Settings bound to test_db_url and isolated storage_dir."""
    return Settings(
        DATABASE_URL=test_db_url,
        STORAGE_DIR=storage_dir,
        LOG_LEVEL="WARNING",
    )


@pytest.fixture()
def client(
    test_settings: Settings,
    db_engine: Engine,
    db_session: Session,  # noqa: ARG001
) -> Generator[TestClient, None, None]:
    """Create a FastAPI TestClient wired to the isolated test DB and storage."""
    get_settings.cache_clear()
    application = create_app(settings_override=test_settings)
    factory = create_session_factory(db_engine)

    def _override_get_db() -> Generator[Session, None, None]:
        db = factory()
        try:
            yield db
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    application.dependency_overrides[get_db] = _override_get_db
    with TestClient(application) as test_client:
        yield test_client
    application.dependency_overrides.clear()
    get_settings.cache_clear()


@pytest.fixture()
def glb_factory() -> Any:
    """Expose synthetic .glb builder helper as a fixture."""
    return make_minimal_glb
