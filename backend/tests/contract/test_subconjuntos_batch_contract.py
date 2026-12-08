"""Contract and integration tests for subconjuntos_3d and batch finish endpoints."""

import uuid
from pathlib import Path
from typing import Any

from fastapi.testclient import TestClient


def _create_modelo(
    client: TestClient,
    glb_factory: Any,
    *,
    cod_modelo: str = "MOD-SUB-01",
    meshes: list[dict[str, Any]] | None = None,
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    if meshes is None:
        meshes = [
            {"name": "Tampo_Centro", "size": (1.0, 0.04, 0.7), "with_material": False},
            {"name": "Tampo_Aba_Esq", "size": (0.3, 0.04, 0.7), "with_material": False},
            {"name": "Tampo_Aba_Dir", "size": (0.3, 0.04, 0.7), "with_material": False},
            {"name": "Base_Metal", "size": (0.8, 0.72, 0.5), "with_material": False},
        ]
    glb_bytes = glb_factory(meshes)
    resp = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": cod_modelo, "unidade_medida": "mm"},
        files={"arquivo_glb": ("mesa.glb", glb_bytes, "model/gltf-binary")},
    )
    assert resp.status_code == 201, resp.text
    payload = resp.json()
    return payload["modelo"], payload["pecas"]


def _create_finishes(client: TestClient) -> dict[str, dict[str, Any]]:
    madeira = client.post(
        "/api/v1/acabamentos",
        json={
            "codigo_acabamento": "MAD-FREIJO-LOTE",
            "categoria": "madeira",
            "descricao": "Freijó Natural",
            "cor_hex": "#A67B5B",
            "codigo_lamina": "LAM-FRJ-01",
        },
    ).json()
    laca = client.post(
        "/api/v1/acabamentos",
        json={
            "codigo_acabamento": "LAC-FENDI-LOTE",
            "categoria": "laca",
            "descricao": "Laca Fendi",
            "cor_hex": "#C5BEB3",
            "cor_codigo": "FENDI-04",
            "brilho": "acetinado",
        },
    ).json()
    return {"madeira": madeira, "laca": laca}


def test_subconjunto_crud_and_glb_reconciliation_preservation(
    client: TestClient,
    glb_factory: Any,
    tmp_path: Path,
) -> None:
    """Create 'Tampo' with 3 parts, enforce case-insensitive uniqueness, swap members, reconcile, and delete."""
    del tmp_path
    modelo, pecas = _create_modelo(client, glb_factory, cod_modelo="MOD-SUB-CRUD")
    modelo2, pecas2 = _create_modelo(
        client,
        glb_factory,
        cod_modelo="MOD-SUB-OUTRO",
        meshes=[{"name": "Peca_Externa", "size": (0.5, 0.5, 0.5), "with_material": False}],
    )
    assert modelo["id"] != modelo2["id"]

    tampo_ids = [p["id"] for p in pecas[:3]]
    base_id = pecas[3]["id"]

    # 1. Create subconjunto 'Tampo' composed of 3 parts
    create_resp = client.post(
        f"/api/v1/modelos/{modelo['id']}/subconjuntos",
        json={
            "nome": "  Tampo  ",
            "descricao": "Conjunto de 3 lâminas do tampo",
            "peca_ids": tampo_ids,
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    tampo = create_resp.json()
    assert tampo["nome"] == "Tampo"
    assert tampo["total_pecas"] == 3
    assert set(tampo["peca_ids"]) == set(tampo_ids)

    # 2. Case-insensitive duplicate name returns 409 DUPLICATE_SUBCONJUNTO_NOME
    dup_resp = client.post(
        f"/api/v1/modelos/{modelo['id']}/subconjuntos",
        json={"nome": "tampo", "peca_ids": []},
    )
    assert dup_resp.status_code == 409
    assert dup_resp.json()["error_code"] == "DUPLICATE_SUBCONJUNTO_NOME"

    # 3. Cross-model peca_id rejected with 404
    cross_resp = client.post(
        f"/api/v1/modelos/{modelo['id']}/subconjuntos",
        json={"nome": "Invalido", "peca_ids": [pecas2[0]["id"]]},
    )
    assert cross_resp.status_code == 404

    # 4. List subconjuntos and filter parts by subconjunto_id
    list_subs = client.get(f"/api/v1/modelos/{modelo['id']}/subconjuntos")
    assert list_subs.status_code == 200
    assert list_subs.json()["total"] == 1
    assert list_subs.json()["items"][0]["id"] == tampo["id"]

    filtered_pecas = client.get(
        f"/api/v1/modelos/{modelo['id']}/pecas?subconjunto_id={tampo['id']}"
    )
    assert filtered_pecas.status_code == 200
    assert filtered_pecas.json()["total"] == 3
    for item in filtered_pecas.json()["items"]:
        assert item["subconjunto_id"] == tampo["id"]
        assert item["subconjunto_nome"] == "Tampo"

    # 5. Update subconjunto (rename + replace members)
    upd_resp = client.patch(
        f"/api/v1/subconjuntos/{tampo['id']}",
        json={"nome": "Tampo Principal", "peca_ids": [tampo_ids[0], base_id]},
    )
    assert upd_resp.status_code == 200, upd_resp.text
    assert upd_resp.json()["nome"] == "Tampo Principal"
    assert set(upd_resp.json()["peca_ids"]) == {tampo_ids[0], base_id}
    assert client.get(f"/api/v1/pecas/{tampo_ids[1]}").json()["subconjunto_id"] is None

    # 6. GLB replacement preserves subconjunto_id membership
    v2_glb = glb_factory(
        [
            {"name": "Tampo_Centro", "size": (1.1, 0.04, 0.7), "with_material": False},
            {"name": "Tampo_Aba_Esq", "size": (0.3, 0.04, 0.7), "with_material": False},
            {"name": "Tampo_Aba_Dir", "size": (0.3, 0.04, 0.7), "with_material": False},
            {"name": "Base_Metal", "size": (0.8, 0.72, 0.5), "with_material": False},
        ]
    )
    reconcile_resp = client.put(
        f"/api/v1/modelos/{modelo['id']}/glb",
        files={"arquivo_glb": ("mesa_v2.glb", v2_glb, "model/gltf-binary")},
    )
    assert reconcile_resp.status_code == 200
    reconciled_by_id = {p["id"]: p for p in reconcile_resp.json()["pecas"]}
    assert reconciled_by_id[tampo_ids[0]]["subconjunto_id"] == tampo["id"]
    assert reconciled_by_id[tampo_ids[0]]["subconjunto_nome"] == "Tampo Principal"
    assert reconciled_by_id[base_id]["subconjunto_id"] == tampo["id"]

    # 7. Deleting subconjunto preserves all parts ungrouped
    del_resp = client.delete(f"/api/v1/subconjuntos/{tampo['id']}")
    assert del_resp.status_code == 204
    assert client.get(f"/api/v1/pecas/{tampo_ids[0]}").json()["subconjunto_id"] is None
    assert client.get(f"/api/v1/modelos/{modelo['id']}/pecas").json()["total"] == 4


def test_batch_upsert_and_delete_acabamentos_on_parts_and_subconjuntos(
    client: TestClient,
    glb_factory: Any,
) -> None:
    """Apply and remove finishes in batch using peca_ids and subconjunto_ids with atomic validation."""
    modelo, pecas = _create_modelo(client, glb_factory, cod_modelo="MOD-BATCH-01")
    finishes = _create_finishes(client)

    tampo_pecas = pecas[:3]
    base_peca = pecas[3]

    sub_resp = client.post(
        f"/api/v1/modelos/{modelo['id']}/subconjuntos",
        json={"nome": "Tampo", "peca_ids": [p["id"] for p in tampo_pecas]},
    )
    assert sub_resp.status_code == 201
    tampo_sub = sub_resp.json()

    # Empty targets -> 422 VALIDATION_ERROR
    empty_req = client.put(
        f"/api/v1/modelos/{modelo['id']}/pecas/atributos/lote",
        json={
            "peca_ids": [],
            "subconjunto_ids": [],
            "acabamento_id": finishes["laca"]["id"],
        },
    )
    assert empty_req.status_code == 422

    # Invalid category attributes -> 422 INVALID_CATEGORY_ATTRIBUTES without mutating any part
    bad_cat = client.put(
        f"/api/v1/modelos/{modelo['id']}/pecas/atributos/lote",
        json={
            "subconjunto_ids": [tampo_sub["id"]],
            "acabamento_id": finishes["madeira"]["id"],
            "sentido_veio": None,
        },
    )
    assert bad_cat.status_code == 422
    assert bad_cat.json()["error_code"] == "INVALID_CATEGORY_ATTRIBUTES"
    assert client.get(f"/api/v1/pecas/{tampo_pecas[0]['id']}").json()["atributos"] is None

    # Unknown part ID -> 404 without mutating valid parts
    missing_part = client.put(
        f"/api/v1/modelos/{modelo['id']}/pecas/atributos/lote",
        json={
            "peca_ids": [base_peca["id"], str(uuid.uuid4())],
            "acabamento_id": finishes["laca"]["id"],
        },
    )
    assert missing_part.status_code == 404
    assert client.get(f"/api/v1/pecas/{base_peca['id']}").json()["atributos"] is None

    # Apply madeira to subconjunto 'Tampo' (3 parts) + duplicate direct peca_id -> deduplicated 3 parts + Q4 promotion
    batch_wood = client.put(
        f"/api/v1/modelos/{modelo['id']}/pecas/atributos/lote",
        json={
            "peca_ids": [tampo_pecas[0]["id"]],
            "subconjunto_ids": [tampo_sub["id"]],
            "acabamento_id": finishes["madeira"]["id"],
            "sentido_veio": "comprimento",
            "angulo_veio_graus": 0,
            "observacao_visual": "Lâmina contínua no tampo",
        },
    )
    assert batch_wood.status_code == 200, batch_wood.text
    wood_data = batch_wood.json()
    assert wood_data["total_atualizadas"] == 3
    for p in wood_data["pecas"]:
        assert p["status_conciliacao"] == "ativa"
        assert p["usa_cor_padrao_cinza"] is False
        assert p["atributos"]["acabamento_id"] == finishes["madeira"]["id"]
        assert p["atributos"]["sentido_veio"] == "comprimento"
        assert p["atributos"]["observacao_visual"] == "Lâmina contínua no tampo"

    # Base remains untouched
    base_state = client.get(f"/api/v1/pecas/{base_peca['id']}").json()
    assert base_state["atributos"] is None
    assert base_state["status_conciliacao"] == "pendente_revisao"

    # Apply laca in batch across 2 explicitly checked parts (1 from Tampo + Base)
    batch_laca = client.put(
        f"/api/v1/modelos/{modelo['id']}/pecas/atributos/lote",
        json={
            "peca_ids": [tampo_pecas[0]["id"], base_peca["id"]],
            "acabamento_id": finishes["laca"]["id"],
        },
    )
    assert batch_laca.status_code == 200
    assert batch_laca.json()["total_atualizadas"] == 2
    for p in batch_laca.json()["pecas"]:
        assert p["status_conciliacao"] == "ativa"
        assert p["atributos"]["acabamento_id"] == finishes["laca"]["id"]
        assert p["atributos"]["sentido_veio"] is None

    # Batch remove from subconjunto 'Tampo' (3 parts)
    batch_del = client.post(
        f"/api/v1/modelos/{modelo['id']}/pecas/atributos/lote/remover",
        json={"subconjunto_ids": [tampo_sub["id"]]},
    )
    assert batch_del.status_code == 200
    assert batch_del.json()["total_atualizadas"] == 3
    for p in batch_del.json()["pecas"]:
        assert p["atributos"] is None
        assert p["usa_cor_padrao_cinza"] is True

    # Base still keeps its laca finish
    assert client.get(f"/api/v1/pecas/{base_peca['id']}").json()["atributos"]["acabamento_id"] == finishes["laca"]["id"]


def test_regras_acabamento_on_modelo_and_subconjunto(
    client: TestClient,
    glb_factory: Any,
) -> None:
    """Persist, deduplicate, clear, and validate regras_acabamento on Modelo3D and Subconjunto3D."""
    modelo, pecas = _create_modelo(client, glb_factory, cod_modelo="MOD-REGRAS-01")
    finishes = _create_finishes(client)
    madeira_id = finishes["madeira"]["id"]
    laca_id = finishes["laca"]["id"]

    # Default regras_acabamento is None (all allowed)
    assert modelo["regras_acabamento"] is None

    # Save rules on Modelo3D (dedupes categories and IDs)
    patch_mod = client.patch(
        f"/api/v1/modelos/{modelo['id']}",
        json={
            "regras_acabamento": {
                "categorias_permitidas": ["madeira", "madeira"],
                "acabamentos_permitidos_ids": [laca_id, laca_id],
                "categorias_banidas": ["tecido"],
                "acabamentos_banidos_ids": [madeira_id],
            }
        },
    )
    assert patch_mod.status_code == 200, patch_mod.text
    mod_rules = patch_mod.json()["regras_acabamento"]
    assert mod_rules == {
        "categorias_permitidas": ["madeira"],
        "acabamentos_permitidos_ids": [laca_id],
        "categorias_banidas": ["tecido"],
        "acabamentos_banidos_ids": [madeira_id],
    }

    # Empty rules normalize back to None
    clear_mod = client.patch(
        f"/api/v1/modelos/{modelo['id']}",
        json={
            "regras_acabamento": {
                "categorias_permitidas": [],
                "acabamentos_permitidos_ids": [],
                "categorias_banidas": [],
                "acabamentos_banidos_ids": [],
            }
        },
    )
    assert clear_mod.status_code == 200
    assert clear_mod.json()["regras_acabamento"] is None

    # Create Subconjunto3D with explicit finish rules
    sub_resp = client.post(
        f"/api/v1/modelos/{modelo['id']}/subconjuntos",
        json={
            "nome": "Tampo",
            "peca_ids": [pecas[0]["id"]],
            "regras_acabamento": {
                "categorias_permitidas": ["madeira"],
                "acabamentos_permitidos_ids": [],
                "categorias_banidas": [],
                "acabamentos_banidos_ids": [madeira_id],
            },
        },
    )
    assert sub_resp.status_code == 201, sub_resp.text
    sub = sub_resp.json()
    assert sub["regras_acabamento"] == {
        "categorias_permitidas": ["madeira"],
        "acabamentos_permitidos_ids": [],
        "categorias_banidas": [],
        "acabamentos_banidos_ids": [madeira_id],
    }

    # Update Subconjunto3D rules to null (inherits modelo/all)
    sub_clear = client.patch(
        f"/api/v1/subconjuntos/{sub['id']}",
        json={"regras_acabamento": None},
    )
    assert sub_clear.status_code == 200
    assert sub_clear.json()["regras_acabamento"] is None

    # Invalid category returns 422
    bad_cat = client.patch(
        f"/api/v1/modelos/{modelo['id']}",
        json={"regras_acabamento": {"categorias_permitidas": ["vidro"]}},
    )
    assert bad_cat.status_code == 422
