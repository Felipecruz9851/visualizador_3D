"""T059 — Integration & contract tests for PUT /api/v1/modelos/{modelo_id}/glb reconciliation."""

import hashlib
import uuid
from decimal import Decimal
from typing import Any

from app.core.config import Settings
from app.core.errors import ErrorCode
from app.modules.acabamentos.models import Acabamento
from app.modules.modelos.models import Modelo3D
from app.modules.modelos.service import ModeloService
from app.modules.pecas.models import Peca3D, PecaAtributo3D
from app.storage.glb_store import GlbStorage
from fastapi.testclient import TestClient
from main import create_app
from sqlalchemy import select
from sqlalchemy.orm import Session


def test_replace_glb_idempotent_and_non_destructive_reconciliation(
    client: TestClient,
    glb_factory: Any,
    db_session: Session,
    test_settings: Settings,
) -> None:
    """Verify SHA-256 idempotency, matched/new/missing/reappeared/ignorada/logical transitions, and Q5 retention."""
    glb_v1 = glb_factory(
        [
            {"name": "Tampo", "size": (1.2, 0.04, 0.7), "with_material": True},
            {"name": "Base", "size": (1.0, 0.7, 0.5), "with_material": False},
            {"name": "Auxiliar", "size": (0.05, 0.05, 0.05), "with_material": False},
            {"name": "Perna_Removida", "size": (0.06, 0.72, 0.06), "with_material": True},
            {"name": "Aux_Removida", "size": (0.03, 0.03, 0.03), "with_material": False},
        ]
    )
    created = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-RECON"},
        files={"arquivo_glb": ("mesa_v1.glb", glb_v1, "model/gltf-binary")},
    )
    assert created.status_code == 201
    modelo_id = uuid.UUID(created.json()["modelo"]["id"])
    sha_v1 = created.json()["modelo"]["glb_sha256"]

    # Seed user edits, finish assignment, ignorada states, and a manual logical part.
    acab = Acabamento(
        codigo_acabamento="MAD-RECON-01",
        categoria="madeira",
        descricao="Carvalho Natural",
        cor_hex="#B68D5E",
        codigo_lamina="LAM-CARVALHO",
    )
    db_session.add(acab)
    db_session.flush()

    parts_by_name = {
        p.node_name_3d: p
        for p in db_session.execute(
            select(Peca3D).where(Peca3D.modelo_id == modelo_id)
        ).scalars()
    }

    tampo = parts_by_name["Tampo"]
    tampo.status_conciliacao = "ativa"
    tampo.rotulo_exibicao = "Tampo Principal Editado"
    tampo.codigo_peca_externo = "ERP-TAMPO"
    tampo.visivel_padrao = False
    tampo.observacoes = "Manter chanfro 45 graus"
    db_session.add(
        PecaAtributo3D(
            peca_id=tampo.id,
            acabamento_id=acab.id,
            sentido_veio="comprimento",
            angulo_veio_graus=Decimal("15.00"),
            observacao_visual="Veio longitudinal",
        )
    )

    parts_by_name["Auxiliar"].status_conciliacao = "ignorada"
    parts_by_name["Aux_Removida"].status_conciliacao = "ignorada"

    logical_part = Peca3D(
        modelo_id=modelo_id,
        node_name_3d=None,
        node_path_3d=None,
        rotulo_exibicao="Kit Ferragens Manual",
        codigo_peca_externo="KIT-01",
        dim_x=Decimal("100.0000"),
        dim_y=Decimal("50.0000"),
        dim_z=Decimal("20.0000"),
        tem_material_glb=False,
        visivel_padrao=True,
        status_conciliacao="ativa",
        ordem_exibicao=99,
    )
    db_session.add(logical_part)
    db_session.commit()

    # 1) Idempotent re-upload of exact v1 .glb.
    idem_resp = client.put(
        f"/api/v1/modelos/{modelo_id}/glb",
        files={"arquivo_glb": ("mesa_v1_copy.glb", glb_v1, "model/gltf-binary")},
    )
    assert idem_resp.status_code == 200
    idem_body = idem_resp.json()
    assert idem_body["conciliacao"] == {
        "idempotente": True,
        "versao_anterior": 1,
        "versao_nova": 1,
        "glb_sha256": sha_v1,
        "mantidas": 3,
        "novas_pendente_revisao": 0,
        "ausentes_no_3d": 0,
        "reaparecidas_pendente_revisao": 0,
        "ignoradas_preservadas": 2,
        "logicas_preservadas": 1,
    }
    assert idem_body["modelo"]["glb_versao"] == 1

    store = GlbStorage(test_settings.STORAGE_DIR)
    v1_key = f"modelos/{modelo_id}/v1_{sha_v1[:8]}.glb"
    assert store.exists(v1_key)

    # 2) Revised v2 .glb: Tampo resized, Base & Auxiliar kept, Perna_Removida & Aux_Removida absent, 2 new nodes.
    glb_v2 = glb_factory(
        [
            {"name": "Tampo", "size": (1.4, 0.045, 0.8), "with_material": True},
            {"name": "Base", "size": (1.0, 0.7, 0.5), "with_material": True},
            {"name": "Auxiliar", "size": (0.055, 0.055, 0.055), "with_material": False},
            {"name": "Gaveta_1", "size": (0.4, 0.15, 0.45), "with_material": False},
            {"name": "Gaveta_2", "size": (0.4, 0.15, 0.45), "with_material": True},
        ]
    )
    sha_v2 = hashlib.sha256(glb_v2).hexdigest()
    v2_resp = client.put(
        f"/api/v1/modelos/{modelo_id}/glb",
        files={"arquivo_glb": ("mesa_v2.glb", glb_v2, "model/gltf-binary")},
    )
    assert v2_resp.status_code == 200
    v2_body = v2_resp.json()
    assert v2_body["modelo"]["glb_versao"] == 2
    assert v2_body["modelo"]["glb_sha256"] == sha_v2
    assert v2_body["conciliacao"] == {
        "idempotente": False,
        "versao_anterior": 1,
        "versao_nova": 2,
        "glb_sha256": sha_v2,
        "mantidas": 2,  # Tampo (ativa) + Base (pendente_revisao)
        "novas_pendente_revisao": 2,  # Gaveta_1 + Gaveta_2
        "ausentes_no_3d": 1,  # Perna_Removida
        "reaparecidas_pendente_revisao": 0,
        "ignoradas_preservadas": 2,  # Auxiliar (present) + Aux_Removida (absent)
        "logicas_preservadas": 1,  # Kit Ferragens Manual
    }

    # Verify mutually exclusive sum against total_pecas.
    resumo = v2_body["conciliacao"]
    total_accounted = (
        resumo["mantidas"]
        + resumo["novas_pendente_revisao"]
        + resumo["ausentes_no_3d"]
        + resumo["reaparecidas_pendente_revisao"]
        + resumo["ignoradas_preservadas"]
        + resumo["logicas_preservadas"]
    )
    assert total_accounted == v2_body["modelo"]["total_pecas"] == 8

    # Verify manual edits & finish preserved while dims updated.
    v2_pecas = {p["rotulo_exibicao"]: p for p in v2_body["pecas"]}
    tampo_v2 = v2_pecas["Tampo Principal Editado"]
    assert tampo_v2["status_conciliacao"] == "ativa"
    assert tampo_v2["codigo_peca_externo"] == "ERP-TAMPO"
    assert tampo_v2["visivel_padrao"] is False
    assert tampo_v2["observacoes"] == "Manter chanfro 45 graus"
    assert tampo_v2["dim_x"] == 1400.0
    assert tampo_v2["dim_y"] == 45.0
    assert tampo_v2["dim_z"] == 800.0
    assert tampo_v2["atributos"] is not None
    assert tampo_v2["atributos"]["acabamento"]["codigo_acabamento"] == "MAD-RECON-01"
    assert tampo_v2["atributos"]["angulo_veio_graus"] == 15.0

    assert v2_pecas["Gaveta_1"]["status_conciliacao"] == "pendente_revisao"
    assert v2_pecas["Gaveta_2"]["status_conciliacao"] == "pendente_revisao"
    assert v2_pecas["Perna_Removida"]["status_conciliacao"] == "ausente_no_3d"
    assert v2_pecas["Auxiliar"]["status_conciliacao"] == "ignorada"
    assert v2_pecas["Aux_Removida"]["status_conciliacao"] == "ignorada"
    assert v2_pecas["Kit Ferragens Manual"]["status_conciliacao"] == "ativa"
    assert v2_pecas["Kit Ferragens Manual"]["dim_x"] == 100.0

    # Active-only retention (Q5): v1 deleted, only v2 remains.
    v2_key = f"modelos/{modelo_id}/v2_{sha_v2[:8]}.glb"
    assert not store.exists(v1_key)
    assert store.exists(v2_key)

    # 3) Revised v3 .glb: Perna_Removida reappears -> transitions ausente_no_3d -> pendente_revisao.
    glb_v3 = glb_factory(
        [
            {"name": "Tampo", "size": (1.4, 0.045, 0.8), "with_material": True},
            {"name": "Base", "size": (1.0, 0.7, 0.5), "with_material": True},
            {"name": "Auxiliar", "size": (0.055, 0.055, 0.055), "with_material": False},
            {"name": "Gaveta_1", "size": (0.4, 0.15, 0.45), "with_material": False},
            {"name": "Gaveta_2", "size": (0.4, 0.15, 0.45), "with_material": True},
            {"name": "Perna_Removida", "size": (0.065, 0.725, 0.065), "with_material": True},
        ]
    )
    sha_v3 = hashlib.sha256(glb_v3).hexdigest()
    v3_resp = client.put(
        f"/api/v1/modelos/{modelo_id}/glb",
        files={"arquivo_glb": ("mesa_v3.glb", glb_v3, "model/gltf-binary")},
    )
    assert v3_resp.status_code == 200
    v3_body = v3_resp.json()
    assert v3_body["conciliacao"]["versao_anterior"] == 2
    assert v3_body["conciliacao"]["versao_nova"] == 3
    assert v3_body["conciliacao"]["reaparecidas_pendente_revisao"] == 1
    assert v3_body["conciliacao"]["mantidas"] == 4  # Tampo, Base, Gaveta_1, Gaveta_2
    assert v3_body["conciliacao"]["ausentes_no_3d"] == 0
    assert v3_body["conciliacao"]["ignoradas_preservadas"] == 2
    assert v3_body["conciliacao"]["logicas_preservadas"] == 1

    perna_v3 = next(p for p in v3_body["pecas"] if p["node_name_3d"] == "Perna_Removida")
    assert perna_v3["status_conciliacao"] == "pendente_revisao"
    assert perna_v3["dim_x"] == 65.0

    v3_key = f"modelos/{modelo_id}/v3_{sha_v3[:8]}.glb"
    assert not store.exists(v2_key)
    assert store.exists(v3_key)


def test_replace_glb_errors_and_rollback_preserves_old_file(
    client: TestClient,
    glb_factory: Any,
    db_session: Session,
    test_settings: Settings,
    monkeypatch: Any,
) -> None:
    """Invalid/413/404 and DB commit failures preserve the previous .glb file and version."""
    glb_v1 = glb_factory([{"name": "Tampo", "size": (1.0, 0.04, 0.6)}])
    created = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-RB-RECON"},
        files={"arquivo_glb": ("v1.glb", glb_v1, "model/gltf-binary")},
    )
    assert created.status_code == 201
    modelo_id = uuid.UUID(created.json()["modelo"]["id"])
    sha_v1 = created.json()["modelo"]["glb_sha256"]
    v1_key = f"modelos/{modelo_id}/v1_{sha_v1[:8]}.glb"

    # 404 on missing model.
    missing = client.put(
        f"/api/v1/modelos/{uuid.uuid4()}/glb",
        files={"arquivo_glb": ("v2.glb", glb_v1, "model/gltf-binary")},
    )
    assert missing.status_code == 404
    assert missing.json()["error_code"] == ErrorCode.NOT_FOUND

    # 400 on invalid GLB.
    bad = client.put(
        f"/api/v1/modelos/{modelo_id}/glb",
        files={"arquivo_glb": ("bad.glb", b"corrupt", "model/gltf-binary")},
    )
    assert bad.status_code == 400
    assert bad.json()["error_code"] == ErrorCode.INVALID_GLB

    # 413 on oversized GLB.
    small_settings = Settings(
        DATABASE_URL=test_settings.DATABASE_URL,
        STORAGE_DIR=test_settings.STORAGE_DIR,
        MAX_GLB_SIZE_BYTES=32,
        LOG_LEVEL="WARNING",
    )
    limited_app = create_app(settings_override=small_settings)
    with TestClient(limited_app) as limited_client:
        oversized = limited_client.put(
            f"/api/v1/modelos/{modelo_id}/glb",
            files={"arquivo_glb": ("v2.glb", glb_v1, "model/gltf-binary")},
        )
        assert oversized.status_code == 413
        assert oversized.json()["error_code"] == ErrorCode.PAYLOAD_TOO_LARGE

    # Rollback on DB commit failure deletes v2 file and leaves v1 intact.
    glb_v2 = glb_factory([{"name": "TampoNovo", "size": (1.2, 0.04, 0.6)}])
    sha_v2 = hashlib.sha256(glb_v2).hexdigest()
    v2_key = f"modelos/{modelo_id}/v2_{sha_v2[:8]}.glb"

    service = ModeloService(db_session, test_settings)

    def _boom() -> None:
        raise RuntimeError("Simulated DB commit failure")

    monkeypatch.setattr(db_session, "commit", _boom)
    try:
        service.replace_glb_and_reconcile(modelo_id, filename="v2.glb", glb_bytes=glb_v2)
    except RuntimeError:
        pass
    else:
        raise AssertionError("Expected RuntimeError from mocked commit")

    store = GlbStorage(test_settings.STORAGE_DIR)
    assert store.exists(v1_key)
    assert not store.exists(v2_key)
    db_session.expire_all()
    persisted_modelo = db_session.get(Modelo3D, modelo_id)
    assert persisted_modelo is not None
    assert persisted_modelo.glb_versao == 1
    assert persisted_modelo.glb_sha256 == sha_v1
