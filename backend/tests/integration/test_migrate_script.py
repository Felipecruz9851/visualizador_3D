"""T065 — Integration tests for SQLite <-> PostgreSQL topological migration script."""

import json
import os
import uuid
from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any

from alembic import command
from app.db.session import create_db_engine, create_session_factory
from app.modules.acabamentos.models import Acabamento
from app.modules.modelos.models import Modelo3D
from app.modules.pecas.models import Peca3D, PecaAtributo3D, Subconjunto3D
from app.storage.glb_store import GlbStorage
from scripts.migrate_sqlite_to_postgres import main as cli_main
from scripts.migrate_sqlite_to_postgres import run_migration
from sqlalchemy import delete, func, select
from tests.conftest import make_alembic_config


def _seed_source_database(
    source_url: str,
    storage_dir: Path,
    glb_bytes: bytes,
) -> dict[str, Any]:
    """Create schema and seed representative data across all 4 tables + .glb file."""
    cfg = make_alembic_config(source_url)
    command.upgrade(cfg, "head")

    engine = create_db_engine(source_url)
    factory = create_session_factory(engine)
    store = GlbStorage(storage_dir)

    modelo_id = uuid.uuid4()
    import hashlib

    sha256 = hashlib.sha256(glb_bytes).hexdigest()
    storage_key = store.save_glb(modelo_id, 2, sha256, glb_bytes)
    custom_ts = datetime(2026, 11, 26, 14, 0, 0, tzinfo=timezone(timedelta(hours=-3)))

    with factory() as session:
        acab_wood = Acabamento(
            id=uuid.uuid4(),
            codigo_acabamento="MAD-MIG-01",
            categoria="madeira",
            descricao="Freijó Natural",
            cor_hex="#A87C4F",
            codigo_lamina="LAM-FREIJO",
            parametros_visuais={"roughness": 0.65, "metalness": 0.0, "grain_contrast": 0.8},
            rotacao_padrao_graus=Decimal("90.00"),
            created_at=custom_ts,
            updated_at=custom_ts,
        )
        acab_paint = Acabamento(
            id=uuid.uuid4(),
            codigo_acabamento="PIN-MIG-01",
            categoria="pintura_eletrostatica",
            descricao="Preto Microtexturizado",
            cor_hex="#1F2937",
            cor_codigo="RAL-9005",
            textura="microtexturizada",
            parametros_visuais={"roughness": 0.5, "metalness": 0.35},
        )
        modelo = Modelo3D(
            id=modelo_id,
            cod_modelo="MOD-MIG-001",
            nome="Mesa Migração",
            descricao="Teste de cutover",
            codigo_produto_externo="ERP-MIG-1",
            unidade_medida="mm",
            glb_storage_key=storage_key,
            glb_nome_original="mesa_mig.glb",
            glb_tamanho_bytes=len(glb_bytes),
            glb_sha256=sha256,
            glb_versao=2,
            created_at=custom_ts,
            updated_at=custom_ts,
        )
        subconjunto = Subconjunto3D(
            id=uuid.uuid4(),
            modelo_id=modelo.id,
            nome="Tampo",
            descricao="Conjunto do tampo",
            ordem_exibicao=0,
            created_at=custom_ts,
            updated_at=custom_ts,
        )
        session.add_all([acab_wood, acab_paint, modelo, subconjunto])
        session.flush()

        peca_geom = Peca3D(
            id=uuid.uuid4(),
            modelo_id=modelo.id,
            subconjunto_id=subconjunto.id,
            node_name_3d="Tampo",
            node_path_3d="Cena/Tampo",
            rotulo_exibicao="Tampo Principal",
            dim_x=Decimal("1200.1234"),
            dim_y=Decimal("40.0000"),
            dim_z=Decimal("700.5678"),
            tem_material_glb=True,
            visivel_padrao=True,
            status_conciliacao="ativa",
            ordem_exibicao=0,
        )
        peca_logical_1 = Peca3D(
            id=uuid.uuid4(),
            modelo_id=modelo.id,
            node_name_3d=None,
            rotulo_exibicao="Kit Parafusos",
            dim_x=Decimal("10.0000"),
            dim_y=Decimal("10.0000"),
            dim_z=Decimal("10.0000"),
            status_conciliacao="ativa",
            ordem_exibicao=1,
        )
        peca_logical_2 = Peca3D(
            id=uuid.uuid4(),
            modelo_id=modelo.id,
            node_name_3d=None,
            rotulo_exibicao="Manual Montagem",
            dim_x=Decimal("0.0000"),
            dim_y=Decimal("0.0000"),
            dim_z=Decimal("0.0000"),
            status_conciliacao="ativa",
            ordem_exibicao=2,
        )
        session.add_all([peca_geom, peca_logical_1, peca_logical_2])
        session.flush()

        attr = PecaAtributo3D(
            id=uuid.uuid4(),
            peca_id=peca_geom.id,
            acabamento_id=acab_wood.id,
            sentido_veio="comprimento",
            angulo_veio_graus=Decimal("-30.25"),
            observacao_visual="Veio no comprimento",
        )
        session.add(attr)
        session.commit()

        ids = {
            "modelo_id": modelo.id,
            "acab_wood_id": acab_wood.id,
            "subconjunto_id": subconjunto.id,
            "peca_geom_id": peca_geom.id,
            "attr_id": attr.id,
            "sha256": sha256,
            "storage_key": storage_key,
            "custom_ts": custom_ts.astimezone(UTC),
        }

    engine.dispose()
    return ids


def _prepare_target_database(tmp_path: Path) -> str:
    """Use TEST_DATABASE_URL if PostgreSQL is configured, otherwise an isolated target SQLite DB."""
    configured = os.environ.get("TEST_DATABASE_URL")
    if configured and configured.startswith("postgresql"):
        target_url = configured
    else:
        target_db = tmp_path / "target_pg_sim.db"
        target_url = f"sqlite:///{target_db.as_posix()}"

    cfg = make_alembic_config(target_url)
    command.upgrade(cfg, "head")

    engine = create_db_engine(target_url)
    with engine.begin() as conn:
        conn.execute(delete(PecaAtributo3D))
        conn.execute(delete(Peca3D))
        conn.execute(delete(Subconjunto3D))
        conn.execute(delete(Modelo3D))
        conn.execute(delete(Acabamento))
    engine.dispose()
    return target_url


def test_migrate_dry_run_execute_and_idempotency(
    tmp_path: Path,
    glb_factory: Any,
    capsys: Any,
) -> None:
    """Verify dry-run makes 0 writes, execute copies in FK order with parity, and re-run is idempotent."""
    source_db = tmp_path / "source.db"
    source_url = f"sqlite:///{source_db.as_posix()}"
    storage_dir = tmp_path / "storage"
    storage_dir.mkdir(parents=True, exist_ok=True)
    glb_bytes = glb_factory([{"name": "Tampo", "size": (1200.0, 40.0, 700.0)}])

    seeded = _seed_source_database(source_url, storage_dir, glb_bytes)
    target_url = _prepare_target_database(tmp_path)

    # 1) Dry-run should report planned inserts without touching target.
    dry_report = run_migration(
        source_url=source_url,
        target_url=target_url,
        storage_dir=storage_dir,
        batch_size=2,
        dry_run=True,
    )
    assert dry_report.preflight_ok is True
    assert dry_report.verification_ok is True
    assert dry_report.tables["modelos_3d"].inserted == 1
    assert dry_report.tables["acabamentos"].inserted == 2
    assert dry_report.tables["subconjuntos_3d"].inserted == 1
    assert dry_report.tables["pecas_3d"].inserted == 3
    assert dry_report.tables["peca_atributos_3d"].inserted == 1
    assert dry_report.tables["modelos_3d"].target_rows == 0

    # 2) Execute migration with small batch_size to exercise chunking.
    exec_report = run_migration(
        source_url=source_url,
        target_url=target_url,
        storage_dir=storage_dir,
        batch_size=2,
        dry_run=False,
    )
    assert exec_report.preflight_ok is True
    assert exec_report.verification_ok is True
    assert exec_report.errors == []
    assert exec_report.tables["modelos_3d"].target_rows == 1
    assert exec_report.tables["acabamentos"].target_rows == 2
    assert exec_report.tables["subconjuntos_3d"].target_rows == 1
    assert exec_report.tables["pecas_3d"].target_rows == 3
    assert exec_report.tables["peca_atributos_3d"].target_rows == 1

    # Verify typed round-trip on target.
    dst_engine = create_db_engine(target_url)
    dst_factory = create_session_factory(dst_engine)
    with dst_factory() as dst_session:
        loaded_modelo = dst_session.get(Modelo3D, seeded["modelo_id"])
        assert loaded_modelo is not None
        assert loaded_modelo.glb_versao == 2
        assert loaded_modelo.glb_sha256 == seeded["sha256"]
        assert loaded_modelo.glb_storage_key == seeded["storage_key"]
        assert loaded_modelo.created_at == seeded["custom_ts"]
        assert loaded_modelo.created_at.tzinfo == UTC

        loaded_peca = dst_session.get(Peca3D, seeded["peca_geom_id"])
        assert loaded_peca is not None
        assert loaded_peca.subconjunto_id == seeded["subconjunto_id"]
        assert abs(loaded_peca.dim_x - Decimal("1200.1234")) <= Decimal("0.0001")
        assert abs(loaded_peca.dim_z - Decimal("700.5678")) <= Decimal("0.0001")

        loaded_attr = dst_session.get(PecaAtributo3D, seeded["attr_id"])
        assert loaded_attr is not None
        assert loaded_attr.angulo_veio_graus == Decimal("-30.25")

        loaded_acab = dst_session.get(Acabamento, seeded["acab_wood_id"])
        assert loaded_acab is not None
        assert loaded_acab.rotacao_padrao_graus == Decimal("90.00")
        assert loaded_acab.parametros_visuais == {
            "roughness": 0.65,
            "metalness": 0.0,
            "grain_contrast": 0.8,
        }
    dst_engine.dispose()

    # 3) Idempotent second run via CLI with --json output.
    exit_code = cli_main(
        [
            "--source",
            source_url,
            "--target",
            target_url,
            "--storage-dir",
            str(storage_dir),
            "--batch-size",
            "2",
            "--json",
        ]
    )
    assert exit_code == 0
    cli_out = json.loads(capsys.readouterr().out)
    assert cli_out["verification_ok"] is True
    assert cli_out["tables"]["modelos_3d"]["inserted"] == 0
    assert cli_out["tables"]["modelos_3d"]["updated"] == 1
    assert cli_out["tables"]["pecas_3d"]["inserted"] == 0
    assert cli_out["tables"]["pecas_3d"]["updated"] == 3


def test_migrate_preflight_detects_missing_glb_file(
    tmp_path: Path,
    glb_factory: Any,
) -> None:
    """Preflight check fails cleanly when referenced .glb file is missing from storage_dir."""
    source_db = tmp_path / "source_missing.db"
    source_url = f"sqlite:///{source_db.as_posix()}"
    storage_dir = tmp_path / "storage"
    storage_dir.mkdir(parents=True, exist_ok=True)
    glb_bytes = glb_factory()

    seeded = _seed_source_database(source_url, storage_dir, glb_bytes)
    target_url = _prepare_target_database(tmp_path)

    GlbStorage(storage_dir).delete_file(seeded["storage_key"])

    report = run_migration(
        source_url=source_url,
        target_url=target_url,
        storage_dir=storage_dir,
    )
    assert report.preflight_ok is False
    assert report.verification_ok is False
    assert any("Missing .glb file" in err for err in report.errors)

    dst_engine = create_db_engine(target_url)
    with dst_engine.connect() as conn:
        assert conn.execute(select(func.count(Modelo3D.id))).scalar_one() == 0
    dst_engine.dispose()
