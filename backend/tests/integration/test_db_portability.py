"""Dual-database portability tests (SQLite WAL & PostgreSQL via TEST_DATABASE_URL)."""

import os
import shutil
import stat
import uuid
from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from app.core.config import Settings
from app.core.errors import ErrorCode
from app.db.base import Base
from app.db.session import create_db_engine
from app.modules.acabamentos.models import Acabamento
from app.modules.ambientes.models import Ambiente3D, AmbienteItem3D
from app.modules.modelos.models import Modelo3D
from app.modules.pecas.models import Peca3D, PecaAtributo3D, Subconjunto3D
from app.storage.glb_store import GlbStorage
from fastapi.testclient import TestClient
from main import create_app
from sqlalchemy import delete, inspect, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from tests.conftest import make_alembic_config

EXPECTED_TABLES = {
    "modelos_3d",
    "acabamentos",
    "subconjuntos_3d",
    "pecas_3d",
    "peca_atributos_3d",
    "ambientes_3d",
    "ambiente_itens_3d",
}


def _make_modelo(
    cod_modelo: str = "MOD-001",
    **overrides: object,
) -> Modelo3D:
    defaults: dict[str, object] = {
        "id": uuid.uuid4(),
        "cod_modelo": cod_modelo,
        "nome": "Mesa Studio",
        "descricao": "Modelo de teste",
        "codigo_produto_externo": "ERP-001",
        "unidade_medida": "mm",
        "glb_storage_key": "modelos/test/v1_abcdef01.glb",
        "glb_nome_original": "mesa.glb",
        "glb_tamanho_bytes": 1024,
        "glb_sha256": "a" * 64,
        "glb_versao": 1,
    }
    defaults.update(overrides)
    return Modelo3D(**defaults)


def _make_acabamento(
    codigo_acabamento: str = "MAD-001",
    categoria: str = "madeira",
    **overrides: object,
) -> Acabamento:
    base: dict[str, object] = {
        "id": uuid.uuid4(),
        "codigo_acabamento": codigo_acabamento,
        "categoria": categoria,
        "descricao": "Acabamento Teste",
        "cor_hex": "#B68D5E",
    }
    if categoria == "madeira":
        base["codigo_lamina"] = "LAM-01"
    elif categoria == "laca":
        base["cor_codigo"] = "RAL-9001"
        base["brilho"] = "acetinado"
    elif categoria == "pintura_eletrostatica":
        base["cor_codigo"] = "RAL-9005"
        base["textura"] = "microtexturizada"
    elif categoria == "tecido":
        base["codigo_tecido"] = "TEC-01"
    base.update(overrides)
    return Acabamento(**base)


def _make_peca(
    modelo_id: uuid.UUID,
    rotulo: str = "Tampo",
    node_name_3d: str | None = "Tampo",
    **overrides: object,
) -> Peca3D:
    defaults: dict[str, object] = {
        "id": uuid.uuid4(),
        "modelo_id": modelo_id,
        "node_name_3d": node_name_3d,
        "node_path_3d": f"Cena/{node_name_3d}" if node_name_3d else None,
        "rotulo_exibicao": rotulo,
        "dim_x": Decimal("1200.1234"),
        "dim_y": Decimal("40.0000"),
        "dim_z": Decimal("700.5000"),
        "ordem_exibicao": 0,
    }
    defaults.update(overrides)
    return Peca3D(**defaults)


def _assert_integrity_error(db_session: Session, fn: object) -> None:
    """Execute fn inside a SAVEPOINT and assert IntegrityError without poisoning session."""
    nested = db_session.begin_nested()
    with pytest.raises(IntegrityError):
        fn()  # type: ignore[operator]
        db_session.flush()
    nested.rollback()


def test_alembic_upgrade_downgrade_upgrade_cycle(tmp_path: Path) -> None:
    """Alembic upgrade -> downgrade base -> upgrade head must succeed cleanly with zero schema drift."""
    configured_pg = os.environ.get("TEST_DATABASE_URL")
    if configured_pg:
        target_url = configured_pg
    else:
        cycle_db = tmp_path / "alembic_cycle.db"
        target_url = f"sqlite:///{cycle_db.as_posix()}"

    cfg = make_alembic_config(target_url)
    cycle_engine = create_db_engine(target_url)
    try:
        command.upgrade(cfg, "head")
        inspector = inspect(cycle_engine)
        assert EXPECTED_TABLES.issubset(set(inspector.get_table_names()))

        command.downgrade(cfg, "base")
        inspector = inspect(cycle_engine)
        assert EXPECTED_TABLES.isdisjoint(set(inspector.get_table_names()))

        command.upgrade(cfg, "head")
        inspector = inspect(cycle_engine)
        assert EXPECTED_TABLES.issubset(set(inspector.get_table_names()))

        with cycle_engine.connect() as conn:
            mig_ctx = MigrationContext.configure(
                conn,
                opts={"compare_type": True, "compare_server_default": True},
            )
            diffs = compare_metadata(mig_ctx, Base.metadata)
            assert diffs == []
    finally:
        if configured_pg:
            command.upgrade(cfg, "head")
        cycle_engine.dispose()


def test_sqlite_pragmas_enabled_when_sqlite(db_session: Session) -> None:
    """Verify SQLite connections enforce foreign_keys=ON and WAL mode."""
    dialect_name = db_session.bind.dialect.name  # type: ignore[union-attr]
    if dialect_name != "sqlite":
        pytest.skip("SQLite-specific PRAGMA check")

    fk_enabled = db_session.execute(text("PRAGMA foreign_keys;")).scalar_one()
    journal_mode = db_session.execute(text("PRAGMA journal_mode;")).scalar_one()
    assert fk_enabled == 1
    assert str(journal_mode).lower() == "wal"


def test_modelos_named_check_constraints(db_session: Session) -> None:
    """All named CHECK constraints on modelos_3d must enforce domain invariants."""
    invalid_cases = [
        {"cod_modelo": "   "},
        {"unidade_medida": "km"},
        {"glb_storage_key": "   "},
        {"glb_nome_original": ""},
        {"glb_tamanho_bytes": 0},
        {"glb_tamanho_bytes": -10},
        {"glb_sha256": "abc"},
        {"glb_sha256": "a" * 65},
        {"glb_versao": 0},
    ]
    for idx, overrides in enumerate(invalid_cases):
        cod = overrides.pop("cod_modelo", f"MOD-INVALID-{idx}")  # type: ignore[arg-type]
        modelo = _make_modelo(cod_modelo=str(cod), **overrides)
        _assert_integrity_error(db_session, lambda m=modelo: db_session.add(m))


def test_acabamentos_named_check_constraints(db_session: Session) -> None:
    """All named CHECK and category-integrity constraints on acabamentos must reject invalid rows."""
    invalid_rows = [
        _make_acabamento(codigo_acabamento="   ", categoria="madeira"),
        _make_acabamento(codigo_acabamento="INV-CAT", categoria="metal", codigo_lamina=None),
        _make_acabamento(codigo_acabamento="INV-DESC", categoria="madeira", descricao="  "),
        _make_acabamento(codigo_acabamento="INV-HEX1", categoria="madeira", cor_hex="#12345"),
        _make_acabamento(codigo_acabamento="INV-HEX2", categoria="madeira", cor_hex="1234567"),
        _make_acabamento(codigo_acabamento="INV-BRILHO", categoria="laca", brilho="ultra"),
        _make_acabamento(
            codigo_acabamento="INV-TEXT",
            categoria="pintura_eletrostatica",
            textura="rugosa",
        ),
        # madeira missing codigo_lamina or leaking laca field
        _make_acabamento(codigo_acabamento="MAD-NO-LAM", categoria="madeira", codigo_lamina="  "),
        _make_acabamento(codigo_acabamento="MAD-BRILHO", categoria="madeira", brilho="fosco"),
        # laca missing brilho or leaking textura
        _make_acabamento(codigo_acabamento="LAC-NO-BRI", categoria="laca", brilho=None),
        _make_acabamento(codigo_acabamento="LAC-TEXT", categoria="laca", textura="lisa"),
        # pintura missing textura or leaking brilho
        _make_acabamento(
            codigo_acabamento="PIN-NO-TEX",
            categoria="pintura_eletrostatica",
            textura=None,
        ),
        _make_acabamento(
            codigo_acabamento="PIN-BRILHO",
            categoria="pintura_eletrostatica",
            brilho="fosco",
        ),
        # tecido missing codigo_tecido or leaking cor_codigo
        _make_acabamento(codigo_acabamento="TEC-NO-COD", categoria="tecido", codigo_tecido="  "),
        _make_acabamento(codigo_acabamento="TEC-COR", categoria="tecido", cor_codigo="RAL-9001"),
    ]
    for row in invalid_rows:
        _assert_integrity_error(db_session, lambda r=row: db_session.add(r))


def test_pecas_and_atributos_named_check_constraints(db_session: Session) -> None:
    """CHECK constraints on pecas_3d and peca_atributos_3d must reject invalid values."""
    modelo = _make_modelo("MOD-CHECKS")
    acabamento = _make_acabamento("MAD-CHECKS", "madeira")
    db_session.add_all([modelo, acabamento])
    db_session.flush()

    invalid_pecas = [
        _make_peca(modelo.id, rotulo="BlankNode", node_name_3d="   "),
        _make_peca(modelo.id, rotulo="   ", node_name_3d="ValidNode"),
        _make_peca(modelo.id, rotulo="NegX", node_name_3d="NegX", dim_x=Decimal("-0.0001")),
        _make_peca(modelo.id, rotulo="BigX", node_name_3d="BigX", dim_x=Decimal("100000000.0000")),
        _make_peca(modelo.id, rotulo="NegY", node_name_3d="NegY", dim_y=Decimal("-1")),
        _make_peca(modelo.id, rotulo="BigY", node_name_3d="BigY", dim_y=Decimal("100000000.0000")),
        _make_peca(modelo.id, rotulo="NegZ", node_name_3d="NegZ", dim_z=Decimal("-1")),
        _make_peca(modelo.id, rotulo="BigZ", node_name_3d="BigZ", dim_z=Decimal("100000000.0000")),
        _make_peca(modelo.id, rotulo="BadStatus", node_name_3d="BadStatus", status_conciliacao="x"),
        _make_peca(modelo.id, rotulo="NegOrder", node_name_3d="NegOrder", ordem_exibicao=-1),
    ]
    for peca in invalid_pecas:
        _assert_integrity_error(db_session, lambda p=peca: db_session.add(p))

    valid_peca = _make_peca(modelo.id, rotulo="Valida", node_name_3d="Valida")
    db_session.add(valid_peca)
    db_session.flush()

    invalid_attrs = [
        PecaAtributo3D(
            peca_id=valid_peca.id,
            acabamento_id=acabamento.id,
            sentido_veio="diagonal",
        ),
        PecaAtributo3D(
            peca_id=valid_peca.id,
            acabamento_id=acabamento.id,
            sentido_veio="comprimento",
            angulo_veio_graus=Decimal("-180.01"),
        ),
        PecaAtributo3D(
            peca_id=valid_peca.id,
            acabamento_id=acabamento.id,
            sentido_veio="comprimento",
            angulo_veio_graus=Decimal("180.01"),
        ),
        PecaAtributo3D(
            peca_id=valid_peca.id,
            acabamento_id=acabamento.id,
            sentido_trama="diagonal",
        ),
    ]
    for attr in invalid_attrs:
        _assert_integrity_error(db_session, lambda a=attr: db_session.add(a))


def test_partial_unique_index_uq_pecas_3d_modelo_node(db_session: Session) -> None:
    """uq_pecas_3d_modelo_node permits multiple NULLs, blocks same-model duplicates, allows cross-model."""
    m1 = _make_modelo("MOD-PARTIAL-1")
    m2 = _make_modelo("MOD-PARTIAL-2")
    db_session.add_all([m1, m2])
    db_session.flush()

    # Multiple logical parts (node_name_3d IS NULL) in the same model are allowed.
    logical_1 = _make_peca(m1.id, rotulo="Kit 1", node_name_3d=None, ordem_exibicao=0)
    logical_2 = _make_peca(m1.id, rotulo="Kit 2", node_name_3d=None, ordem_exibicao=1)
    geom_m1 = _make_peca(m1.id, rotulo="Tampo M1", node_name_3d="Tampo", ordem_exibicao=2)
    geom_m2 = _make_peca(m2.id, rotulo="Tampo M2", node_name_3d="Tampo", ordem_exibicao=0)
    db_session.add_all([logical_1, logical_2, geom_m1, geom_m2])
    db_session.commit()

    # Same non-null node_name_3d in the same modelo_id must fail with IntegrityError.
    dup = _make_peca(m1.id, rotulo="Tampo Dup", node_name_3d="Tampo", ordem_exibicao=3)
    _assert_integrity_error(db_session, lambda: db_session.add(dup))


def test_fk_cascade_and_restrict_parity(db_session: Session) -> None:
    """CASCADE deletes dependent pecas/atributos; RESTRICT blocks deleting referenced acabamento."""
    acab = _make_acabamento("MAD-RESTRICT", "madeira")
    modelo1 = _make_modelo("MOD-CASCADE-1")
    modelo2 = _make_modelo("MOD-CASCADE-2")
    db_session.add_all([acab, modelo1, modelo2])
    db_session.flush()

    peca1 = _make_peca(modelo1.id, rotulo="Peca 1", node_name_3d="P1")
    peca2 = _make_peca(modelo2.id, rotulo="Peca 2", node_name_3d="P2")
    db_session.add_all([peca1, peca2])
    db_session.flush()

    attr1 = PecaAtributo3D(
        peca_id=peca1.id,
        acabamento_id=acab.id,
        sentido_veio="comprimento",
        angulo_veio_graus=Decimal("15.50"),
    )
    attr2 = PecaAtributo3D(
        peca_id=peca2.id,
        acabamento_id=acab.id,
        sentido_veio="largura",
    )
    db_session.add_all([attr1, attr2])
    db_session.commit()
    # Capture scalar ids up-front: bulk deletes below leave ORM instances stale.
    ids = {
        "acab": acab.id,
        "modelo2": modelo2.id,
        "peca1": peca1.id,
        "peca2": peca2.id,
        "attr1": attr1.id,
        "attr2": attr2.id,
    }

    # RESTRICT: deleting acabamento while referenced by peca_atributos_3d fails at DB level.
    _assert_integrity_error(db_session, lambda: db_session.delete(db_session.get(Acabamento, ids["acab"])))
    db_session.expire_all()

    # CASCADE from pecas_3d -> peca_atributos_3d (acabamento stays intact).
    db_session.execute(delete(Peca3D).where(Peca3D.id == ids["peca1"]))
    db_session.commit()
    db_session.expire_all()
    assert db_session.get(PecaAtributo3D, ids["attr1"]) is None
    assert db_session.get(Acabamento, ids["acab"]) is not None

    # CASCADE from modelos_3d -> pecas_3d -> peca_atributos_3d.
    db_session.execute(delete(Modelo3D).where(Modelo3D.id == ids["modelo2"]))
    db_session.commit()
    db_session.expire_all()
    assert db_session.get(Peca3D, ids["peca2"]) is None
    assert db_session.get(PecaAtributo3D, ids["attr2"]) is None
    assert db_session.get(Acabamento, ids["acab"]) is not None


def test_portable_types_round_trip_and_spec_defaults(db_session: Session) -> None:
    """Verify Uuid, UTCDateTime, Numeric, JSON/JSONB, Boolean, and Q3/Q4 defaults."""
    local_tz = timezone(timedelta(hours=-3))
    custom_ts = datetime(2026, 11, 26, 12, 30, 0, tzinfo=local_tz)
    visual_hints = {"roughness": 0.45, "metalness": 0.1, "grain_contrast": 0.7}

    modelo = Modelo3D(
        cod_modelo="MOD-ROUNDTRIP",
        glb_storage_key="modelos/rt/v1_12345678.glb",
        glb_nome_original="rt.glb",
        glb_tamanho_bytes=2048,
        glb_sha256="b" * 64,
        created_at=custom_ts,
        updated_at=custom_ts,
    )
    acab = _make_acabamento(
        "PIN-ROUNDTRIP",
        "pintura_eletrostatica",
        parametros_visuais=visual_hints,
    )
    db_session.add_all([modelo, acab])
    db_session.flush()

    peca = Peca3D(
        modelo_id=modelo.id,
        node_name_3d="Base",
        rotulo_exibicao="Base",
        dim_x=Decimal("1234.5678"),
        dim_y=Decimal("99.9000"),
        dim_z=Decimal("45.0001"),
    )
    db_session.add(peca)
    db_session.flush()

    attr = PecaAtributo3D(
        peca_id=peca.id,
        acabamento_id=acab.id,
        angulo_veio_graus=Decimal("-45.25"),
    )
    db_session.add(attr)
    db_session.commit()
    db_session.expire_all()

    loaded_modelo = db_session.execute(
        select(Modelo3D).where(Modelo3D.id == modelo.id)
    ).scalar_one()
    loaded_acab = db_session.execute(
        select(Acabamento).where(Acabamento.id == acab.id)
    ).scalar_one()
    loaded_peca = db_session.execute(
        select(Peca3D).where(Peca3D.id == peca.id)
    ).scalar_one()
    loaded_attr = db_session.execute(
        select(PecaAtributo3D).where(PecaAtributo3D.id == attr.id)
    ).scalar_one()

    # Spec Q3 & Q4 canonical defaults
    assert loaded_modelo.unidade_medida == "mm"
    assert loaded_peca.status_conciliacao == "pendente_revisao"
    assert loaded_peca.tem_material_glb is False
    assert loaded_peca.visivel_padrao is True

    # Uuid
    assert isinstance(loaded_modelo.id, uuid.UUID)
    assert loaded_modelo.id == modelo.id

    # UTCDateTime
    assert loaded_modelo.created_at.tzinfo == UTC
    assert loaded_modelo.created_at == custom_ts.astimezone(UTC)
    assert loaded_peca.created_at.tzinfo == UTC

    # Numeric precision parity
    assert abs(loaded_peca.dim_x - Decimal("1234.5678")) <= Decimal("0.0001")
    assert abs(loaded_peca.dim_y - Decimal("99.9000")) <= Decimal("0.0001")
    assert abs(loaded_peca.dim_z - Decimal("45.0001")) <= Decimal("0.0001")
    assert loaded_attr.angulo_veio_graus is not None
    assert abs(loaded_attr.angulo_veio_graus - Decimal("-45.25")) <= Decimal("0.01")

    # JSON / JSONB
    assert loaded_acab.parametros_visuais == visual_hints


def test_health_endpoint_request_id_and_error_envelopes(
    client: TestClient,
    test_settings: Settings,
) -> None:
    """Verify /api/v1/health, X-Request-ID header, 404 ErrorResponse, and 413 Content-Length guard."""
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    assert resp.json() == {
        "status": "ok",
        "database": "ok",
        "version": test_settings.APP_VERSION,
    }
    assert "x-request-id" in resp.headers

    not_found = client.get("/api/v1/does-not-exist", headers={"X-Request-ID": "req-test-123"})
    assert not_found.status_code == 404
    assert not_found.headers["x-request-id"] == "req-test-123"
    body = not_found.json()
    assert body["error_code"] == ErrorCode.NOT_FOUND
    assert "timestamp" in body

    # ContentLengthGuardMiddleware should reject oversized uploads early with 413 PAYLOAD_TOO_LARGE
    small_limit_settings = Settings(
        DATABASE_URL=test_settings.DATABASE_URL,
        STORAGE_DIR=test_settings.STORAGE_DIR,
        MAX_GLB_SIZE_BYTES=10,
        LOG_LEVEL="WARNING",
    )
    limited_app = create_app(settings_override=small_limit_settings)
    with TestClient(limited_app) as limited_client:
        oversized_resp = limited_client.post(
            "/api/v1/modelos",
            content=b"01234567890",
            headers={"Content-Type": "application/octet-stream"},
        )
        assert oversized_resp.status_code == 413
        err_json = oversized_resp.json()
        assert err_json["error_code"] == ErrorCode.PAYLOAD_TOO_LARGE
        assert "x-request-id" in oversized_resp.headers


def test_glb_storage_atomic_write_traversal_and_cleanup(tmp_path: Path, glb_factory: object) -> None:
    """Verify GlbStorage atomic save, streaming, traversal rejection, single delete, and dir delete."""
    store = GlbStorage(tmp_path / "storage")
    modelo_id = uuid.uuid4()
    glb_bytes: bytes = glb_factory()  # type: ignore[operator]
    sha_v1 = "a" * 64
    sha_v2 = "b" * 64

    key_v1 = store.save_glb(modelo_id, 1, sha_v1, glb_bytes)
    assert key_v1 == f"modelos/{modelo_id}/v1_{sha_v1[:8]}.glb"
    assert store.exists(key_v1)
    assert b"".join(store.iter_file(key_v1)) == glb_bytes

    key_v2 = store.save_glb(modelo_id, 2, sha_v2, glb_bytes)
    assert store.exists(key_v2)

    store.delete_file(key_v1)
    assert not store.exists(key_v1)
    assert store.exists(key_v2)

    with pytest.raises(ValueError):
        store.resolve_path("../escape.glb")
    with pytest.raises(ValueError):
        store.resolve_path("/abs/path.glb")
    with pytest.raises(ValueError):
        store.resolve_path("modelos\\win\\path.glb")

    store.delete_model_dir(modelo_id)
    assert not store.exists(key_v2)


def test_settings_resolves_relative_paths_independently_of_cwd(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Relative SQLite DATABASE_URL and STORAGE_DIR must anchor to BACKEND_DIR regardless of CWD."""
    from app.core.config import BACKEND_DIR

    monkeypatch.chdir(tmp_path)
    cfg = Settings(DATABASE_URL="sqlite:///./visualizador3d.db", STORAGE_DIR=Path("./storage"))
    expected_url = f"sqlite:///{(BACKEND_DIR / 'visualizador3d.db').resolve().as_posix()}"
    expected_storage = (BACKEND_DIR / "storage").resolve()
    assert expected_url == cfg.DATABASE_URL
    assert expected_storage == cfg.STORAGE_DIR


def test_app_startup_auto_migrates_fresh_sqlite_and_creates_modelo(
    tmp_path: Path,
    glb_factory: object,
) -> None:
    """Starting the FastAPI app against a brand-new SQLite DB must run Alembic migrations automatically."""
    fresh_db = tmp_path / "fresh_runtime" / "visualizador3d.db"
    fresh_storage = tmp_path / "fresh_storage"
    fresh_settings = Settings(
        DATABASE_URL=f"sqlite:///{fresh_db.as_posix()}",
        STORAGE_DIR=fresh_storage,
        LOG_LEVEL="WARNING",
    )
    application = create_app(settings_override=fresh_settings)
    glb_bytes: bytes = glb_factory()  # type: ignore[operator]

    with TestClient(application) as fresh_client:
        resp = fresh_client.post(
            "/api/v1/modelos",
            data={"cod_modelo": "AUTO-001", "unidade_medida": "mm"},
            files={"arquivo_glb": ("mesa.glb", glb_bytes, "model/gltf-binary")},
        )
        assert resp.status_code == 201
        payload = resp.json()
        assert payload["modelo"]["cod_modelo"] == "AUTO-001"
        assert payload["modelo"]["total_pecas"] > 0
        assert len(payload["pecas"]) == payload["modelo"]["total_pecas"]


def test_glb_storage_deletes_readonly_file_and_directory(
    tmp_path: Path,
    glb_factory: object,
) -> None:
    """GlbStorage must clear read-only attributes on files and dirs during deletion."""
    store = GlbStorage(tmp_path / "storage")
    glb_bytes: bytes = glb_factory()  # type: ignore[operator]

    file_model_id = uuid.uuid4()
    key = store.save_glb(file_model_id, 1, "c" * 64, glb_bytes)
    file_path = store.resolve_path(key)
    os.chmod(file_path, stat.S_IREAD)
    store.delete_file(key)
    assert not store.exists(key)

    dir_model_id = uuid.uuid4()
    dir_key = store.save_glb(dir_model_id, 1, "d" * 64, glb_bytes)
    dir_file_path = store.resolve_path(dir_key)
    dir_path = dir_file_path.parent
    os.chmod(dir_file_path, stat.S_IREAD)
    os.chmod(dir_path, stat.S_IREAD | stat.S_IEXEC)

    store.delete_model_dir(dir_model_id)
    assert not dir_path.exists()


def test_glb_storage_retries_transient_permission_error(
    tmp_path: Path,
    glb_factory: object,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """GlbStorage retries transient PermissionError during rmtree and succeeds."""
    store = GlbStorage(tmp_path / "storage")
    modelo_id = uuid.uuid4()
    glb_bytes: bytes = glb_factory()  # type: ignore[operator]
    store.save_glb(modelo_id, 1, "e" * 64, glb_bytes)
    model_dir = store.resolve_path(f"modelos/{modelo_id}")

    real_rmtree = shutil.rmtree
    attempts = 0

    def flaky_rmtree(path: Path, *args: object, **kwargs: object) -> None:
        nonlocal attempts
        attempts += 1
        if attempts == 1:
            raise PermissionError("transient lock")
        real_rmtree(path, *args, **kwargs)  # type: ignore[arg-type]

    monkeypatch.setattr("app.storage.glb_store.shutil.rmtree", flaky_rmtree)

    store.delete_model_dir(modelo_id)
    assert attempts == 2
    assert not model_dir.exists()


def test_subconjuntos_constraints_and_set_null_cascade(db_session: Session) -> None:
    """subconjuntos_3d enforces nome/ordem/unique constraints and SET NULL on pecas_3d."""
    modelo = _make_modelo("MOD-SUB-DB")
    db_session.add(modelo)
    db_session.flush()

    invalid_subs = [
        Subconjunto3D(modelo_id=modelo.id, nome="   "),
        Subconjunto3D(modelo_id=modelo.id, nome="Neg", ordem_exibicao=-1),
    ]
    for sub in invalid_subs:
        _assert_integrity_error(db_session, lambda s=sub: db_session.add(s))

    tampo = Subconjunto3D(modelo_id=modelo.id, nome="Tampo", ordem_exibicao=0)
    db_session.add(tampo)
    db_session.flush()

    dup = Subconjunto3D(modelo_id=modelo.id, nome="Tampo", ordem_exibicao=1)
    _assert_integrity_error(db_session, lambda: db_session.add(dup))

    peca = _make_peca(modelo.id, rotulo="Folha 1", node_name_3d="Folha_1", subconjunto_id=tampo.id)
    db_session.add(peca)
    db_session.commit()

    peca_id = peca.id
    tampo_id = tampo.id

    # Deleting Subconjunto3D must preserve Peca3D and set subconjunto_id = NULL.
    db_session.execute(delete(Subconjunto3D).where(Subconjunto3D.id == tampo_id))
    db_session.commit()
    db_session.expire_all()

    reloaded = db_session.get(Peca3D, peca_id)
    assert reloaded is not None
    assert reloaded.subconjunto_id is None


def test_alembic_upgrade_0002_to_0003_preserves_linked_acabamentos_on_sqlite(tmp_path: Path) -> None:
    """Upgrading 0002 -> 0003 on SQLite must succeed even with existing peca_atributos_3d rows."""
    db_file = tmp_path / "upgrade_0003.db"
    target_url = f"sqlite:///{db_file.as_posix()}"
    cfg = make_alembic_config(target_url)
    eng = create_db_engine(target_url)
    try:
        command.upgrade(cfg, "0002_subconjuntos_3d")
        modelo_id = uuid.uuid4().hex
        acab_id = uuid.uuid4().hex
        peca_id = uuid.uuid4().hex
        atr_id = uuid.uuid4().hex
        with eng.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO modelos_3d (id, cod_modelo, unidade_medida, glb_storage_key, "
                    "glb_nome_original, glb_tamanho_bytes, glb_sha256, glb_versao) "
                    "VALUES (:id, 'M1', 'mm', 'modelos/m1/v1_aaaa1111.glb', 'm1.glb', 100, :sha, 1)"
                ),
                {"id": modelo_id, "sha": "a" * 64},
            )
            conn.execute(
                text(
                    "INSERT INTO acabamentos (id, codigo_acabamento, categoria, descricao, cor_hex, codigo_lamina) "
                    "VALUES (:id, 'AC-1', 'madeira', 'Carvalho', '#8C6239', 'LAM-1')"
                ),
                {"id": acab_id},
            )
            conn.execute(
                text(
                    "INSERT INTO pecas_3d (id, modelo_id, rotulo_exibicao, dim_x, dim_y, dim_z, "
                    "tem_material_glb, visivel_padrao, status_conciliacao, ordem_exibicao) "
                    "VALUES (:id, :mid, 'Tampo', 1000, 30, 600, 1, 1, 'ativa', 0)"
                ),
                {"id": peca_id, "mid": modelo_id},
            )
            conn.execute(
                text(
                    "INSERT INTO peca_atributos_3d (id, peca_id, acabamento_id, sentido_veio) "
                    "VALUES (:id, :pid, :aid, 'comprimento')"
                ),
                {"id": atr_id, "pid": peca_id, "aid": acab_id},
            )

        command.upgrade(cfg, "head")

        with eng.connect() as conn:
            row = conn.execute(
                text(
                    "SELECT escala_textura_u, escala_textura_v, rotacao_textura_graus, usar_projecao_planar "
                    "FROM peca_atributos_3d WHERE id = :id"
                ),
                {"id": atr_id},
            ).one()
            assert float(row[0]) == 1.0
            assert float(row[1]) == 1.0
            assert float(row[2]) == 0.0
            assert bool(row[3]) is False
    finally:
        eng.dispose()

