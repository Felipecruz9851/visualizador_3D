"""T022 — Contract & integration tests for /api/v1/modelos* endpoints."""

import hashlib
import logging
import os
import stat
import uuid
from decimal import Decimal
from pathlib import Path
from typing import Any

import pytest
from app.core.config import Settings
from app.core.errors import ErrorCode
from app.modules.modelos.models import Modelo3D
from app.modules.modelos.service import ModeloService
from app.modules.pecas.models import Peca3D
from app.storage.glb_store import GlbStorage
from fastapi.testclient import TestClient
from main import create_app
from sqlalchemy import select
from sqlalchemy.orm import Session


def test_create_modelo_happy_path_and_q3_q4_defaults(
    client: TestClient,
    glb_factory: Any,
    test_settings: Settings,
) -> None:
    """POST /modelos captures parts in pendente_revisao (Q4), defaults mm (Q3), and flags gray fallback."""
    glb_bytes = glb_factory(
        [
            {"name": "Tampo", "size": (1.2, 0.04, 0.7), "with_material": True},
            {"name": "Travessa_Cru", "size": (0.9, 0.05, 0.03), "with_material": False},
            {"name": "Perna_Esq", "size": (0.06, 0.72, 0.06), "with_material": True},
            {"name": "Perna_Dir", "size": (0.06, 0.72, 0.06), "with_material": True},
            {"name": "Suporte_Cru", "size": (0.2, 0.02, 0.02), "with_material": False},
        ]
    )
    resp = client.post(
        "/api/v1/modelos",
        data={
            "cod_modelo": "MOD-001",
            "nome": "   Mesa Studio   ",
            "descricao": "   ",
            "codigo_produto_externo": "",
        },
        files={"arquivo_glb": ("mesa studio.glb", glb_bytes, "model/gltf-binary")},
    )
    assert resp.status_code == 201
    payload = resp.json()
    modelo = payload["modelo"]
    pecas = payload["pecas"]

    assert modelo["cod_modelo"] == "MOD-001"
    assert modelo["nome"] == "Mesa Studio"
    assert modelo["descricao"] is None
    assert modelo["codigo_produto_externo"] is None
    assert modelo["unidade_medida"] == "mm"
    assert modelo["glb_nome_original"] == "mesa studio.glb"
    assert modelo["glb_tamanho_bytes"] == len(glb_bytes)
    assert modelo["glb_sha256"] == hashlib.sha256(glb_bytes).hexdigest()
    assert modelo["glb_versao"] == 1
    assert modelo["glb_download_url"] == f"/api/v1/modelos/{modelo['id']}/glb"
    assert "?" not in modelo["glb_download_url"]
    assert "glb_storage_key" not in modelo
    assert modelo["total_pecas"] == 5
    assert modelo["pecas_pendentes_revisao"] == 5
    assert modelo["pecas_ausentes_no_3d"] == 0

    assert len(pecas) == 5
    assert [p["ordem_exibicao"] for p in pecas] == [0, 1, 2, 3, 4]
    for p in pecas:
        assert p["status_conciliacao"] == "pendente_revisao"
        assert p["cor_padrao_hex"] == "#9CA3AF"
        assert isinstance(p["dim_x"], float)
        assert isinstance(p["dim_y"], float)
        assert isinstance(p["dim_z"], float)

    by_name = {p["node_name_3d"]: p for p in pecas}
    assert by_name["Tampo"]["dim_x"] == 1200.0
    assert by_name["Tampo"]["dim_y"] == 40.0
    assert by_name["Tampo"]["dim_z"] == 700.0
    assert by_name["Tampo"]["tem_material_glb"] is True
    assert by_name["Tampo"]["usa_cor_padrao_cinza"] is False

    assert by_name["Travessa_Cru"]["tem_material_glb"] is False
    assert by_name["Travessa_Cru"]["usa_cor_padrao_cinza"] is True
    assert by_name["Suporte_Cru"]["usa_cor_padrao_cinza"] is True

    store = GlbStorage(test_settings.STORAGE_DIR)
    assert store.exists(f"modelos/{modelo['id']}/v1_{modelo['glb_sha256'][:8]}.glb")


def test_create_modelo_errors_and_cleanup(
    client: TestClient,
    glb_factory: Any,
    test_settings: Settings,
) -> None:
    """Duplicate cod_modelo (409), invalid/Draco/empty .glb (400), and validation errors (422) leave storage clean."""
    valid_glb = glb_factory()
    first = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-DUP"},
        files={"arquivo_glb": ("a.glb", valid_glb, "model/gltf-binary")},
    )
    assert first.status_code == 201

    dup = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-DUP"},
        files={"arquivo_glb": ("b.glb", valid_glb, "model/gltf-binary")},
    )
    assert dup.status_code == 409
    assert dup.json()["error_code"] == ErrorCode.DUPLICATE_COD_MODELO

    gltf_json = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-JSON"},
        files={"arquivo_glb": ("bad.gltf", b'{"asset": {"version": "2.0"}}', "model/gltf+json")},
    )
    assert gltf_json.status_code == 400
    assert gltf_json.json()["error_code"] == ErrorCode.INVALID_GLB

    no_geom = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-EMPTY"},
        files={"arquivo_glb": ("empty.glb", glb_factory(empty_geometry=True), "model/gltf-binary")},
    )
    assert no_geom.status_code == 400
    assert no_geom.json()["error_code"] == ErrorCode.GLB_NO_GEOMETRY

    draco_resp = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-DRACO"},
        files={"arquivo_glb": ("draco.glb", glb_factory(draco=True), "model/gltf-binary")},
    )
    assert draco_resp.status_code == 400
    assert draco_resp.json()["error_code"] == ErrorCode.GLB_DRACO_UNSUPPORTED

    bad_code = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "INVALID CODE!"},
        files={"arquivo_glb": ("ok.glb", valid_glb, "model/gltf-binary")},
    )
    assert bad_code.status_code == 422
    assert bad_code.json()["error_code"] == ErrorCode.VALIDATION_ERROR

    bad_unit = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-UNIT", "unidade_medida": "km"},
        files={"arquivo_glb": ("ok.glb", valid_glb, "model/gltf-binary")},
    )
    assert bad_unit.status_code == 422
    assert bad_unit.json()["error_code"] == ErrorCode.VALIDATION_ERROR

    # Only the single valid model directory should exist in storage.
    model_dirs = list((test_settings.STORAGE_DIR / "modelos").iterdir())
    assert len(model_dirs) == 1


def test_create_modelo_oversized_streaming_413_and_db_rollback_cleanup(
    test_settings: Settings,
    db_session: Session,
    glb_factory: Any,
    monkeypatch: Any,
) -> None:
    """Oversized upload without Content-Length returns 413; DB failure removes written .glb."""
    small_settings = Settings(
        DATABASE_URL=test_settings.DATABASE_URL,
        STORAGE_DIR=test_settings.STORAGE_DIR,
        MAX_GLB_SIZE_BYTES=64,
        LOG_LEVEL="WARNING",
    )
    valid_glb = glb_factory()
    assert len(valid_glb) > 64

    app = create_app(settings_override=small_settings)
    with TestClient(app) as limited_client:
        resp = limited_client.post(
            "/api/v1/modelos",
            data={"cod_modelo": "MOD-BIG"},
            files={"arquivo_glb": ("big.glb", valid_glb, "model/gltf-binary")},
        )
        assert resp.status_code == 413
        assert resp.json()["error_code"] == ErrorCode.PAYLOAD_TOO_LARGE

    # Compensatory storage cleanup on DB commit failure.
    from app.modules.modelos.schemas import ModeloCreateInput

    service = ModeloService(db_session, test_settings)

    def _boom() -> None:
        raise RuntimeError("Simulated DB commit failure")

    monkeypatch.setattr(db_session, "commit", _boom)
    try:
        service.create_modelo(
            ModeloCreateInput(cod_modelo="MOD-ROLLBACK"),
            filename="rb.glb",
            glb_bytes=valid_glb,
        )
    except RuntimeError:
        pass
    else:
        raise AssertionError("Expected RuntimeError from mocked commit")

    modelos_root = test_settings.STORAGE_DIR / "modelos"
    if modelos_root.exists():
        assert list(modelos_root.iterdir()) == []


def test_list_get_patch_download_and_delete_modelo_lifecycle(
    client: TestClient,
    glb_factory: Any,
    db_session: Session,
    test_settings: Settings,
) -> None:
    """Full lifecycle: list search/pagination, get with incluir_ignoradas, patch Q3, download headers, delete cascade."""
    glb_a = glb_factory([{"name": "Base", "size": (0.8, 0.1, 0.5)}])
    glb_b = glb_factory(
        [
            {"name": "Tampo", "size": (1.0, 0.03, 0.6)},
            {"name": "Aux", "size": (0.01, 0.01, 0.01)},
        ]
    )

    r1 = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-ALPHA", "nome": "Cadeira Alpha", "codigo_produto_externo": "ERP-A"},
        files={"arquivo_glb": ("alpha.glb", glb_a, "model/gltf-binary")},
    )
    r2 = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-BETA", "nome": "Mesa Beta", "codigo_produto_externo": "ERP-B"},
        files={"arquivo_glb": ("beta.glb", glb_b, "model/gltf-binary")},
    )
    assert r1.status_code == 201 and r2.status_code == 201
    beta_id = r2.json()["modelo"]["id"]
    beta_sha = r2.json()["modelo"]["glb_sha256"]

    # List search & pagination.
    listed = client.get("/api/v1/modelos", params={"search": "erp-b", "limit": 10, "offset": 0})
    assert listed.status_code == 200
    assert listed.json()["total"] == 1
    assert listed.json()["items"][0]["cod_modelo"] == "MOD-BETA"

    # Mark Aux as ignorada directly in DB to verify incluir_ignoradas behavior on GET /modelos/{id}.
    aux_row = db_session.execute(
        select(Peca3D).where(
            Peca3D.modelo_id == uuid.UUID(beta_id),
            Peca3D.node_name_3d == "Aux",
        )
    ).scalar_one()
    aux_row.status_conciliacao = "ignorada"
    db_session.commit()

    detail_all = client.get(f"/api/v1/modelos/{beta_id}")
    assert detail_all.status_code == 200
    assert len(detail_all.json()["pecas"]) == 2
    assert detail_all.json()["modelo"]["total_pecas"] == 2
    assert detail_all.json()["modelo"]["pecas_pendentes_revisao"] == 1

    detail_no_ignored = client.get(f"/api/v1/modelos/{beta_id}", params={"incluir_ignoradas": "false"})
    assert detail_no_ignored.status_code == 200
    assert [p["node_name_3d"] for p in detail_no_ignored.json()["pecas"]] == ["Tampo"]
    assert detail_no_ignored.json()["modelo"]["total_pecas"] == 2

    # PATCH /modelos/{id} — Q3: updating unidade_medida to 'cm' must NOT mutate pecas_3d.dim_x/y/z.
    patched = client.patch(
        f"/api/v1/modelos/{beta_id}",
        json={
            "unidade_medida": "cm",
            "nome": "  Mesa Beta Editada  ",
            "descricao": "   ",
        },
    )
    assert patched.status_code == 200
    assert patched.json()["unidade_medida"] == "cm"
    assert patched.json()["nome"] == "Mesa Beta Editada"
    assert patched.json()["descricao"] is None

    db_session.expire_all()
    tampo = db_session.execute(
        select(Peca3D).where(
            Peca3D.modelo_id == uuid.UUID(beta_id),
            Peca3D.node_name_3d == "Tampo",
        )
    ).scalar_one()
    assert tampo.dim_x == Decimal("1000.0000")
    assert tampo.dim_y == Decimal("30.0000")
    assert tampo.dim_z == Decimal("600.0000")

    # Reject unknown fields (extra="forbid"), null cod_modelo, duplicate cod_modelo.
    assert client.patch(f"/api/v1/modelos/{beta_id}", json={"unknown": 1}).status_code == 422
    assert client.patch(f"/api/v1/modelos/{beta_id}", json={"cod_modelo": None}).status_code == 422
    dup_patch = client.patch(f"/api/v1/modelos/{beta_id}", json={"cod_modelo": "MOD-ALPHA"})
    assert dup_patch.status_code == 409
    assert dup_patch.json()["error_code"] == ErrorCode.DUPLICATE_COD_MODELO

    # GET /modelos/{id}/glb without query vs with ?v=&h=.
    dl_plain = client.get(f"/api/v1/modelos/{beta_id}/glb")
    assert dl_plain.status_code == 200
    assert dl_plain.headers["content-type"] == "model/gltf-binary"
    assert dl_plain.headers["etag"] == f'"{beta_sha}"'
    assert dl_plain.headers["cache-control"] == "private, must-revalidate"
    assert "beta.glb" in dl_plain.headers["content-disposition"]
    assert dl_plain.content == glb_b

    dl_versioned = client.get(f"/api/v1/modelos/{beta_id}/glb", params={"v": 1, "h": beta_sha[:8]})
    assert dl_versioned.status_code == 200
    assert dl_versioned.headers["cache-control"] == "private, max-age=31536000, immutable"

    # DELETE /modelos/{id} cascades DB and deletes storage dir.
    deleted = client.delete(f"/api/v1/modelos/{beta_id}")
    assert deleted.status_code == 204
    assert client.get(f"/api/v1/modelos/{beta_id}").status_code == 404
    assert not (Path(test_settings.STORAGE_DIR) / "modelos" / beta_id).exists()
    assert db_session.get(Modelo3D, uuid.UUID(beta_id)) is None
    assert client.delete(f"/api/v1/modelos/{uuid.uuid4()}").status_code == 404


def test_delete_modelo_handles_readonly_dir_and_residual_storage_oserror(
    client: TestClient,
    glb_factory: Any,
    db_session: Session,
    test_settings: Settings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """DELETE /modelos/{id} clears read-only storage dirs and never returns 500 on residual OSError."""
    glb_bytes = glb_factory([{"name": "Base", "size": (0.8, 0.1, 0.5)}])

    resp_ro = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-RO"},
        files={"arquivo_glb": ("ro.glb", glb_bytes, "model/gltf-binary")},
    )
    assert resp_ro.status_code == 201
    ro_id = resp_ro.json()["modelo"]["id"]
    ro_sha = resp_ro.json()["modelo"]["glb_sha256"]
    ro_dir = Path(test_settings.STORAGE_DIR) / "modelos" / ro_id
    ro_file = ro_dir / f"v1_{ro_sha[:8]}.glb"
    os.chmod(ro_file, stat.S_IREAD)
    os.chmod(ro_dir, stat.S_IREAD | stat.S_IEXEC)

    del_ro = client.delete(f"/api/v1/modelos/{ro_id}")
    assert del_ro.status_code == 204
    assert not ro_dir.exists()
    assert db_session.get(Modelo3D, uuid.UUID(ro_id)) is None

    resp_locked = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-LOCKED"},
        files={"arquivo_glb": ("locked.glb", glb_bytes, "model/gltf-binary")},
    )
    assert resp_locked.status_code == 201
    locked_id = resp_locked.json()["modelo"]["id"]

    def raise_locked_dir(_self: GlbStorage, _modelo_id: uuid.UUID) -> None:
        raise PermissionError("locked by external process")

    monkeypatch.setattr(GlbStorage, "delete_model_dir", raise_locked_dir)
    monkeypatch.setattr(logging.getLogger("visualizador3d"), "propagate", True)

    with caplog.at_level(logging.WARNING, logger="visualizador3d.modelos"):
        del_locked = client.delete(f"/api/v1/modelos/{locked_id}")

    assert del_locked.status_code == 204
    db_session.expire_all()
    assert db_session.get(Modelo3D, uuid.UUID(locked_id)) is None
    assert any(
        record.levelno == logging.WARNING and "armazenamento" in record.getMessage()
        for record in caplog.records
    )
