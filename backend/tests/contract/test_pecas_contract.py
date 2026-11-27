"""T045 — Contract and integration tests for /api/v1/modelos/{id}/pecas and /api/v1/pecas*."""

import uuid
from decimal import Decimal
from pathlib import Path

from app.modules.glb_inspector.extractor import inspect_glb_bytes
from app.modules.modelos.models import Modelo3D
from app.modules.pecas.models import Peca3D
from app.storage.glb_store import GlbStorage
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session


def _seed_modelo_with_glb(
    db_session: Session,
    storage_dir: Path,
    glb_factory,
    *,
    cod_modelo: str = "MOD-PECAS-01",
    meshes: list[dict] | None = None,
) -> tuple[Modelo3D, list[Peca3D]]:
    if meshes is None:
        meshes = [
            {"name": "Tampo", "size": (1.2, 0.04, 0.7), "with_material": True},
            {"name": "Travessa", "size": (1.0, 0.06, 0.03), "with_material": False},
            {"name": "Apoio_Auxiliar", "size": (0.1, 0.02, 0.02), "with_material": False},
        ]
    glb_bytes = glb_factory(meshes)
    inspection = inspect_glb_bytes(glb_bytes)

    modelo_id = uuid.uuid4()
    storage = GlbStorage(storage_dir)
    storage_key = storage.save_glb(modelo_id, 1, inspection.sha256, glb_bytes)

    modelo = Modelo3D(
        id=modelo_id,
        cod_modelo=cod_modelo,
        unidade_medida="mm",
        glb_storage_key=storage_key,
        glb_nome_original="mesa.glb",
        glb_tamanho_bytes=inspection.tamanho_bytes,
        glb_sha256=inspection.sha256,
        glb_versao=1,
    )
    db_session.add(modelo)
    db_session.flush()

    pecas: list[Peca3D] = []
    for node in inspection.nodes:
        peca = Peca3D(
            modelo_id=modelo.id,
            node_name_3d=node.node_name_3d,
            node_path_3d=node.node_path_3d,
            rotulo_exibicao=node.node_name_3d,
            dim_x=node.dim_x,
            dim_y=node.dim_y,
            dim_z=node.dim_z,
            tem_material_glb=node.tem_material_glb,
            visivel_padrao=True,
            status_conciliacao="pendente_revisao",
            ordem_exibicao=node.ordem_exibicao,
        )
        db_session.add(peca)
        pecas.append(peca)

    db_session.commit()
    return modelo, pecas


def _create_finishes(client: TestClient) -> dict[str, dict]:
    madeira = client.post(
        "/api/v1/acabamentos",
        json={
            "codigo_acabamento": "MAD-NOG",
            "categoria": "madeira",
            "descricao": "Nogueira",
            "cor_hex": "#6E4730",
            "codigo_lamina": "LAM-NOG",
        },
    ).json()
    tecido = client.post(
        "/api/v1/acabamentos",
        json={
            "codigo_acabamento": "TEC-BOUCLE",
            "categoria": "tecido",
            "descricao": "Bouclé Areia",
            "cor_hex": "#E6DEC8",
            "codigo_tecido": "TEC-BC-01",
        },
    ).json()
    laca = client.post(
        "/api/v1/acabamentos",
        json={
            "codigo_acabamento": "LAC-BRANCO",
            "categoria": "laca",
            "descricao": "Laca Branca",
            "cor_hex": "#FFFFFF",
            "cor_codigo": "L-100",
            "brilho": "fosco",
        },
    ).json()
    return {"madeira": madeira, "tecido": tecido, "laca": laca}


def test_list_modelo_pecas_sorting_filters_and_numeric_types(
    client: TestClient,
    db_session: Session,
    storage_dir: Path,
    glb_factory,
) -> None:
    modelo, pecas = _seed_modelo_with_glb(db_session, storage_dir, glb_factory)
    pecas[2].status_conciliacao = "ignorada"
    pecas[1].codigo_peca_externo = "ERP-TRAV-99"
    db_session.commit()

    # Default (incluir_ignoradas=true per openapi.yaml)
    resp_all = client.get(f"/api/v1/modelos/{modelo.id}/pecas")
    assert resp_all.status_code == 200
    body_all = resp_all.json()
    assert body_all["total"] == 3
    assert [p["node_name_3d"] for p in body_all["items"]] == [
        "Tampo",
        "Travessa",
        "Apoio_Auxiliar",
    ]

    # Numeric -> JSON float and gray fallback flags
    tampo, travessa, _ = body_all["items"]
    assert isinstance(tampo["dim_x"], (int, float))
    assert not isinstance(tampo["dim_x"], str)
    assert tampo["dim_x"] == 1200.0
    assert tampo["usa_cor_padrao_cinza"] is False
    assert travessa["usa_cor_padrao_cinza"] is True
    assert travessa["cor_padrao_hex"] == "#9CA3AF"

    # Exclude ignored when incluir_ignoradas=false
    resp_no_ign = client.get(f"/api/v1/modelos/{modelo.id}/pecas?incluir_ignoradas=false")
    assert resp_no_ign.status_code == 200
    assert [p["node_name_3d"] for p in resp_no_ign.json()["items"]] == ["Tampo", "Travessa"]

    # Explicit status=ignorada takes precedence over incluir_ignoradas=false
    resp_only_ign = client.get(
        f"/api/v1/modelos/{modelo.id}/pecas?status=ignorada&incluir_ignoradas=false"
    )
    assert resp_only_ign.status_code == 200
    assert [p["node_name_3d"] for p in resp_only_ign.json()["items"]] == ["Apoio_Auxiliar"]

    # Case-insensitive search across codigo_peca_externo
    resp_search = client.get(f"/api/v1/modelos/{modelo.id}/pecas?search=erp-trav")
    assert resp_search.status_code == 200
    assert [p["node_name_3d"] for p in resp_search.json()["items"]] == ["Travessa"]

    # Unknown modelo_id -> 404
    assert client.get(f"/api/v1/modelos/{uuid.uuid4()}/pecas").status_code == 404


def test_create_logical_and_linked_modelo_peca(
    client: TestClient,
    db_session: Session,
    storage_dir: Path,
    glb_factory,
) -> None:
    modelo, _ = _seed_modelo_with_glb(
        db_session,
        storage_dir,
        glb_factory,
        meshes=[
            {"name": "Tampo", "size": (1.2, 0.04, 0.7), "with_material": True},
            {"name": "Pe_Avulso", "size": (0.08, 0.72, 0.08), "with_material": False},
        ],
    )
    # Remove Pe_Avulso from DB so it exists in .glb but is not yet registered in pecas_3d
    avulso = db_session.query(Peca3D).filter_by(modelo_id=modelo.id, node_name_3d="Pe_Avulso").one()
    db_session.delete(avulso)
    db_session.commit()

    # Create manual logical part -> status='ativa', blank_to_none applied
    logical = client.post(
        f"/api/v1/modelos/{modelo.id}/pecas",
        json={
            "rotulo_exibicao": "Kit Ferragens",
            "node_name_3d": None,
            "codigo_peca_externo": "   ",
            "dim_x": 150.25,
            "dim_y": 80.0,
            "dim_z": 40.5,
            "observacoes": "  ",
        },
    )
    assert logical.status_code == 201, logical.text
    l_data = logical.json()
    assert l_data["node_name_3d"] is None
    assert l_data["status_conciliacao"] == "ativa"
    assert l_data["codigo_peca_externo"] is None
    assert l_data["observacoes"] is None
    assert l_data["dim_x"] == 150.25
    assert l_data["usa_cor_padrao_cinza"] is True

    # Blank string node_name_3d rejected with 422
    blank_node = client.post(
        f"/api/v1/modelos/{modelo.id}/pecas",
        json={"rotulo_exibicao": "Inválida", "node_name_3d": "   "},
    )
    assert blank_node.status_code == 422

    # Duplicate node_name_3d -> 409 DUPLICATE_NODE_NAME
    dup_node = client.post(
        f"/api/v1/modelos/{modelo.id}/pecas",
        json={"rotulo_exibicao": "Duplicada", "node_name_3d": "Tampo"},
    )
    assert dup_node.status_code == 409
    assert dup_node.json()["error_code"] == "DUPLICATE_NODE_NAME"

    # Absent node_name_3d in active .glb -> 400 LOGICAL_PART_CONVERSION_INVALID
    missing_node = client.post(
        f"/api/v1/modelos/{modelo.id}/pecas",
        json={"rotulo_exibicao": "Fantasma", "node_name_3d": "Nao_Existe"},
    )
    assert missing_node.status_code == 400
    assert missing_node.json()["error_code"] == "LOGICAL_PART_CONVERSION_INVALID"

    # Linking existing unmapped .glb node succeeds
    linked = client.post(
        f"/api/v1/modelos/{modelo.id}/pecas",
        json={"rotulo_exibicao": "Pé Avulso", "node_name_3d": "Pe_Avulso"},
    )
    assert linked.status_code == 201
    assert linked.json()["dim_y"] == 720.0
    assert linked.json()["status_conciliacao"] == "ativa"


def test_update_peca_state_machine_auto_promotion_and_logical_conversion(
    client: TestClient,
    db_session: Session,
    storage_dir: Path,
    glb_factory,
) -> None:
    modelo, pecas = _seed_modelo_with_glb(
        db_session,
        storage_dir,
        glb_factory,
        meshes=[
            {"name": "Tampo", "size": (1.2, 0.04, 0.7), "with_material": True},
            {"name": "Travessa", "size": (1.0, 0.06, 0.03), "with_material": False},
        ],
    )
    tampo, travessa = pecas

    # Create an ignored part whose node is ABSENT from the active .glb, plus an ausente_no_3d part
    ignored_absent = Peca3D(
        modelo_id=modelo.id,
        node_name_3d="No_Removido_Antigo",
        rotulo_exibicao="Nó Antigo",
        dim_x=Decimal("100.0000"),
        dim_y=Decimal("20.0000"),
        dim_z=Decimal("20.0000"),
        status_conciliacao="ignorada",
        ordem_exibicao=10,
    )
    ausente = Peca3D(
        modelo_id=modelo.id,
        node_name_3d="Perna_Removida",
        rotulo_exibicao="Perna Removida",
        dim_x=Decimal("50.0000"),
        dim_y=Decimal("700.0000"),
        dim_z=Decimal("50.0000"),
        status_conciliacao="ausente_no_3d",
        ordem_exibicao=11,
    )
    db_session.add_all([ignored_absent, ausente])
    db_session.commit()

    # 1. Saving metadata edit on pendente_revisao auto-promotes to ativa (Q4)
    auto_prom = client.patch(
        f"/api/v1/pecas/{tampo.id}",
        json={"rotulo_exibicao": "Tampo Principal", "observacoes": "   "},
    )
    assert auto_prom.status_code == 200
    assert auto_prom.json()["status_conciliacao"] == "ativa"
    assert auto_prom.json()["observacoes"] is None

    # 2. Marking pendente_revisao as ignorada does NOT auto-promote to ativa
    mark_ign = client.patch(
        f"/api/v1/pecas/{travessa.id}",
        json={"rotulo_exibicao": "Travessa Aux", "status_conciliacao": "ignorada"},
    )
    assert mark_ign.status_code == 200
    assert mark_ign.json()["status_conciliacao"] == "ignorada"

    # 3. Restoring ignorada -> ativa succeeds when node IS in active .glb
    restore_ok = client.patch(
        f"/api/v1/pecas/{travessa.id}",
        json={"status_conciliacao": "ativa"},
    )
    assert restore_ok.status_code == 200
    assert restore_ok.json()["status_conciliacao"] == "ativa"

    # 4. Restoring ignorada -> ativa fails with 400 INVALID_STATE_TRANSITION when node is absent from .glb
    restore_fail = client.patch(
        f"/api/v1/pecas/{ignored_absent.id}",
        json={"status_conciliacao": "ativa"},
    )
    assert restore_fail.status_code == 400
    assert restore_fail.json()["error_code"] == "INVALID_STATE_TRANSITION"

    # 5. Restoring ignorada with node_name_3d=None converts to logical part -> ativa
    restore_logical = client.patch(
        f"/api/v1/pecas/{ignored_absent.id}",
        json={"node_name_3d": None, "status_conciliacao": "ativa", "dim_x": 222.5},
    )
    assert restore_logical.status_code == 200
    assert restore_logical.json()["node_name_3d"] is None
    assert restore_logical.json()["status_conciliacao"] == "ativa"
    assert restore_logical.json()["dim_x"] == 222.5

    # 6. ausente_no_3d -> ativa without node_name_3d=None -> 400 INVALID_STATE_TRANSITION
    ausente_fail = client.patch(
        f"/api/v1/pecas/{ausente.id}",
        json={"status_conciliacao": "ativa"},
    )
    assert ausente_fail.status_code == 400
    assert ausente_fail.json()["error_code"] == "INVALID_STATE_TRANSITION"

    # 7. Converter em Peça Lógica on ausente_no_3d (node_name_3d=None sets status_conciliacao='ativa')
    ausente_conv = client.patch(
        f"/api/v1/pecas/{ausente.id}",
        json={"node_name_3d": None},
    )
    assert ausente_conv.status_code == 200
    assert ausente_conv.json()["node_name_3d"] is None
    assert ausente_conv.json()["status_conciliacao"] == "ativa"

    # 8. GLB-backed part rejects dim_* edits with 400 LOGICAL_PART_CONVERSION_INVALID
    dim_fail = client.patch(
        f"/api/v1/pecas/{tampo.id}",
        json={"dim_x": 999.0},
    )
    assert dim_fail.status_code == 400
    assert dim_fail.json()["error_code"] == "LOGICAL_PART_CONVERSION_INVALID"

    # 9. Setting non-null node_name_3d on PATCH -> 400 LOGICAL_PART_CONVERSION_INVALID
    node_set_fail = client.patch(
        f"/api/v1/pecas/{ausente.id}",
        json={"node_name_3d": "Tampo"},
    )
    assert node_set_fail.status_code == 400
    assert node_set_fail.json()["error_code"] == "LOGICAL_PART_CONVERSION_INVALID"


def test_upsert_and_delete_peca_atributos_contracts(
    client: TestClient,
    db_session: Session,
    storage_dir: Path,
    glb_factory,
) -> None:
    _, pecas = _seed_modelo_with_glb(db_session, storage_dir, glb_factory)
    tampo, travessa, _ = pecas
    finishes = _create_finishes(client)

    # 1. Madeira on pendente_revisao auto-promotes to ativa and clears gray fallback
    up_madeira = client.put(
        f"/api/v1/pecas/{travessa.id}/atributos",
        json={
            "acabamento_id": finishes["madeira"]["id"],
            "sentido_veio": "comprimento",
            "angulo_veio_graus": 15.5,
            "observacao_visual": "  Veio longitudinal  ",
        },
    )
    assert up_madeira.status_code == 200, up_madeira.text
    m_data = up_madeira.json()
    assert m_data["status_conciliacao"] == "ativa"
    assert m_data["usa_cor_padrao_cinza"] is False
    assert m_data["atributos"]["sentido_veio"] == "comprimento"
    assert m_data["atributos"]["angulo_veio_graus"] == 15.5
    assert isinstance(m_data["atributos"]["angulo_veio_graus"], float)
    assert m_data["atributos"]["observacao_visual"] == "Veio longitudinal"
    assert m_data["atributos"]["acabamento"]["codigo_acabamento"] == "MAD-NOG"

    # 2. Invalid category attributes -> 422 INVALID_CATEGORY_ATTRIBUTES
    # Madeira with nao_aplica + angle
    bad1 = client.put(
        f"/api/v1/pecas/{travessa.id}/atributos",
        json={
            "acabamento_id": finishes["madeira"]["id"],
            "sentido_veio": "nao_aplica",
            "angulo_veio_graus": 10.0,
        },
    )
    assert bad1.status_code == 422
    assert bad1.json()["error_code"] == "INVALID_CATEGORY_ATTRIBUTES"

    # Tecido missing sentido_trama
    bad2 = client.put(
        f"/api/v1/pecas/{travessa.id}/atributos",
        json={"acabamento_id": finishes["tecido"]["id"]},
    )
    assert bad2.status_code == 422
    assert bad2.json()["error_code"] == "INVALID_CATEGORY_ATTRIBUTES"

    # Laca with sentido_veio
    bad3 = client.put(
        f"/api/v1/pecas/{travessa.id}/atributos",
        json={
            "acabamento_id": finishes["laca"]["id"],
            "sentido_veio": "largura",
        },
    )
    assert bad3.status_code == 422
    assert bad3.json()["error_code"] == "INVALID_CATEGORY_ATTRIBUTES"

    # Unknown acabamento_id -> 404
    missing_acab = client.put(
        f"/api/v1/pecas/{travessa.id}/atributos",
        json={"acabamento_id": str(uuid.uuid4())},
    )
    assert missing_acab.status_code == 404

    # 3. Valid tecido update overwrites existing atributos
    up_tecido = client.put(
        f"/api/v1/pecas/{travessa.id}/atributos",
        json={
            "acabamento_id": finishes["tecido"]["id"],
            "sentido_trama": "rotacionado_90",
            "observacao_visual": "   ",
        },
    )
    assert up_tecido.status_code == 200
    assert up_tecido.json()["atributos"]["sentido_trama"] == "rotacionado_90"
    assert up_tecido.json()["atributos"]["sentido_veio"] is None
    assert up_tecido.json()["atributos"]["observacao_visual"] is None

    # 4. Valid laca on part with glb material
    up_laca = client.put(
        f"/api/v1/pecas/{tampo.id}/atributos",
        json={"acabamento_id": finishes["laca"]["id"]},
    )
    assert up_laca.status_code == 200
    assert up_laca.json()["atributos"]["acabamento"]["brilho"] == "fosco"

    # 5. DELETE /atributos reverts travessa (no glb material) to gray fallback and tampo (glb material) to False
    del_trav = client.delete(f"/api/v1/pecas/{travessa.id}/atributos")
    assert del_trav.status_code == 200
    assert del_trav.json()["atributos"] is None
    assert del_trav.json()["usa_cor_padrao_cinza"] is True

    del_tampo = client.delete(f"/api/v1/pecas/{tampo.id}/atributos")
    assert del_tampo.status_code == 200
    assert del_tampo.json()["atributos"] is None
    assert del_tampo.json()["usa_cor_padrao_cinza"] is False

    # 6. GET and DELETE /pecas/{id}
    assert client.get(f"/api/v1/pecas/{travessa.id}").status_code == 200
    assert client.delete(f"/api/v1/pecas/{travessa.id}").status_code == 204
    assert client.get(f"/api/v1/pecas/{travessa.id}").status_code == 404
