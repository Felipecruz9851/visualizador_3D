"""T044 — Contract and integration tests for /api/v1/acabamentos*."""

import uuid

from app.modules.modelos.models import Modelo3D
from app.modules.pecas.models import Peca3D, PecaAtributo3D
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session


def _madeira_payload(codigo: str = "MAD-CARVALHO", **overrides: object) -> dict:
    base = {
        "codigo_acabamento": codigo,
        "categoria": "madeira",
        "descricao": "Carvalho Natural Fosco",
        "cor_hex": "#A67B5B",
        "codigo_lamina": "LAM-CARV-01",
        "parametros_visuais": {
            "roughness": 0.65,
            "metalness": 0.0,
            "grain_contrast": 0.45,
        },
    }
    base.update(overrides)
    return base


def _laca_payload(codigo: str = "LAC-OFFWHITE", **overrides: object) -> dict:
    base = {
        "codigo_acabamento": codigo,
        "categoria": "laca",
        "descricao": "Laca Off-White Acetinada",
        "cor_hex": "#F4F1EA",
        "cor_codigo": "LACA-001",
        "brilho": "acetinado",
    }
    base.update(overrides)
    return base


def _pintura_payload(codigo: str = "PIN-PRETO", **overrides: object) -> dict:
    base = {
        "codigo_acabamento": codigo,
        "categoria": "pintura_eletrostatica",
        "descricao": "Pintura Eletrostática Preto Fosco",
        "cor_hex": "#2E2A26",
        "cor_codigo": "RAL-9005",
        "textura": "microtexturizada",
    }
    base.update(overrides)
    return base


def _tecido_payload(codigo: str = "TEC-LINHO", **overrides: object) -> dict:
    base = {
        "codigo_acabamento": codigo,
        "categoria": "tecido",
        "descricao": "Linho Cru Natural",
        "cor_hex": "#DDD6C7",
        "codigo_tecido": "TEC-LN-04",
    }
    base.update(overrides)
    return base


def test_create_acabamento_discriminated_all_four_categories(client: TestClient) -> None:
    payloads = [
        _madeira_payload(),
        _laca_payload(),
        _pintura_payload(),
        _tecido_payload(),
    ]
    for payload in payloads:
        resp = client.post("/api/v1/acabamentos", json=payload)
        assert resp.status_code == 201, resp.text
        data = resp.json()
        assert data["codigo_acabamento"] == payload["codigo_acabamento"]
        assert data["categoria"] == payload["categoria"]
        assert data["rotacao_padrao_graus"] == 0.0
        assert data["pecas_vinculadas_count"] == 0
        assert "id" in data and "created_at" in data and "updated_at" in data

        if payload["categoria"] == "madeira":
            assert data["codigo_lamina"] == "LAM-CARV-01"
            assert data["cor_codigo"] is None
            assert isinstance(data["parametros_visuais"]["roughness"], float)
        elif payload["categoria"] == "laca":
            assert data["cor_codigo"] == "LACA-001"
            assert data["brilho"] == "acetinado"
            assert data["codigo_lamina"] is None
        elif payload["categoria"] == "pintura_eletrostatica":
            assert data["cor_codigo"] == "RAL-9005"
            assert data["textura"] == "microtexturizada"
        elif payload["categoria"] == "tecido":
            assert data["codigo_tecido"] == "TEC-LN-04"


def test_create_acabamento_validation_errors(client: TestClient) -> None:
    # Unknown category
    r1 = client.post(
        "/api/v1/acabamentos",
        json={
            "codigo_acabamento": "MET-01",
            "categoria": "metal",
            "descricao": "Metal",
            "cor_hex": "#888888",
        },
    )
    assert r1.status_code == 422
    assert r1.json()["error_code"] == "VALIDATION_ERROR"

    # Cross-category field on discriminated variant (extra="forbid")
    r2 = client.post("/api/v1/acabamentos", json=_madeira_payload(brilho="fosco"))
    assert r2.status_code == 422
    assert r2.json()["error_code"] == "VALIDATION_ERROR"

    # Invalid hex color
    r3 = client.post("/api/v1/acabamentos", json=_laca_payload(cor_hex="#123"))
    assert r3.status_code == 422
    assert r3.json()["error_code"] == "VALIDATION_ERROR"

    # Blank codigo_lamina
    r4 = client.post("/api/v1/acabamentos", json=_madeira_payload(codigo_lamina="   "))
    assert r4.status_code == 422
    assert r4.json()["error_code"] == "VALIDATION_ERROR"

    # Out-of-range parametros_visuais
    r5 = client.post(
        "/api/v1/acabamentos",
        json=_madeira_payload(parametros_visuais={"roughness": 1.5}),
    )
    assert r5.status_code == 422
    assert r5.json()["error_code"] == "VALIDATION_ERROR"


    # Out-of-range rotacao_padrao_graus
    r6 = client.post(
        "/api/v1/acabamentos",
        json=_tecido_payload("TEC-ROT-ERR", rotacao_padrao_graus=181.0),
    )
    assert r6.status_code == 422
    assert r6.json()["error_code"] == "VALIDATION_ERROR"

    r7 = client.post(
        "/api/v1/acabamentos",
        json=_tecido_payload("TEC-ROT-ERR2", rotacao_padrao_graus=-181.0),
    )
    assert r7.status_code == 422
    assert r7.json()["error_code"] == "VALIDATION_ERROR"

    # Custom rotacao_padrao_graus on create
    r_ok = client.post(
        "/api/v1/acabamentos",
        json=_tecido_payload("TEC-ROT-OK", rotacao_padrao_graus=90.0),
    )
    assert r_ok.status_code == 201
    assert r_ok.json()["rotacao_padrao_graus"] == 90.0


def test_create_acabamento_duplicate_codigo_returns_409(client: TestClient) -> None:
    assert client.post("/api/v1/acabamentos", json=_madeira_payload()).status_code == 201
    dup = client.post("/api/v1/acabamentos", json=_madeira_payload())
    assert dup.status_code == 409
    assert dup.json()["error_code"] == "DUPLICATE_CODIGO_ACABAMENTO"


def test_list_acabamentos_sorting_filtering_and_pagination(client: TestClient) -> None:
    assert client.post("/api/v1/acabamentos", json=_tecido_payload("TEC-B")).status_code == 201
    assert client.post("/api/v1/acabamentos", json=_madeira_payload("MAD-B")).status_code == 201
    assert client.post("/api/v1/acabamentos", json=_madeira_payload("MAD-A")).status_code == 201
    assert client.post("/api/v1/acabamentos", json=_laca_payload("LAC-A")).status_code == 201

    # Deterministic sort: categoria ASC, codigo_acabamento ASC
    all_resp = client.get("/api/v1/acabamentos")
    assert all_resp.status_code == 200
    body = all_resp.json()
    assert body["total"] == 4
    assert body["limit"] == 100
    assert body["offset"] == 0
    assert [item["codigo_acabamento"] for item in body["items"]] == [
        "LAC-A",
        "MAD-A",
        "MAD-B",
        "TEC-B",
    ]

    # Pagination
    page = client.get("/api/v1/acabamentos?limit=2&offset=1")
    assert page.status_code == 200
    page_body = page.json()
    assert page_body["total"] == 4
    assert page_body["limit"] == 2
    assert page_body["offset"] == 1
    assert [item["codigo_acabamento"] for item in page_body["items"]] == ["MAD-A", "MAD-B"]

    # Category filter
    cat_resp = client.get("/api/v1/acabamentos?categoria=madeira")
    assert cat_resp.status_code == 200
    assert cat_resp.json()["total"] == 2

    # Search by category-specific code (case-insensitive)
    search_resp = client.get("/api/v1/acabamentos?search=tec-ln-04")
    assert search_resp.status_code == 200
    assert [i["codigo_acabamento"] for i in search_resp.json()["items"]] == ["TEC-B"]

    # Invalid pagination bounds -> 422
    assert client.get("/api/v1/acabamentos?limit=0").status_code == 422
    assert client.get("/api/v1/acabamentos?offset=-1").status_code == 422


def test_get_and_update_acabamento_contracts(client: TestClient) -> None:
    created = client.post("/api/v1/acabamentos", json=_madeira_payload("MAD-01")).json()
    other = client.post("/api/v1/acabamentos", json=_laca_payload("LAC-01")).json()
    acab_id = created["id"]

    assert client.get(f"/api/v1/acabamentos/{acab_id}").status_code == 200
    assert client.get(f"/api/v1/acabamentos/{uuid.uuid4()}").status_code == 404

    # Valid partial update including codigo_acabamento and rotacao_padrao_graus
    updated = client.patch(
        f"/api/v1/acabamentos/{acab_id}",
        json={
            "codigo_acabamento": "MAD-01-REV",
            "descricao": "Carvalho Mel",
            "codigo_lamina": "LAM-MEL-02",
            "rotacao_padrao_graus": -90.0,
        },
    )
    assert updated.status_code == 200
    assert updated.json()["codigo_acabamento"] == "MAD-01-REV"
    assert updated.json()["codigo_lamina"] == "LAM-MEL-02"
    assert updated.json()["rotacao_padrao_graus"] == -90.0

    # Nulling rotacao_padrao_graus -> 422 VALIDATION_ERROR
    null_rot = client.patch(
        f"/api/v1/acabamentos/{acab_id}",
        json={"rotacao_padrao_graus": None},
    )
    assert null_rot.status_code == 422
    assert null_rot.json()["error_code"] == "VALIDATION_ERROR"

    # Immutable categoria rejected via extra="forbid"
    cat_change = client.patch(
        f"/api/v1/acabamentos/{acab_id}",
        json={"categoria": "laca"},
    )
    assert cat_change.status_code == 422
    assert cat_change.json()["error_code"] == "VALIDATION_ERROR"

    # Incompatible category field -> 422 INVALID_CATEGORY_ATTRIBUTES
    bad_cat_field = client.patch(
        f"/api/v1/acabamentos/{acab_id}",
        json={"brilho": "fosco"},
    )
    assert bad_cat_field.status_code == 422
    assert bad_cat_field.json()["error_code"] == "INVALID_CATEGORY_ATTRIBUTES"

    # Nulling required category field -> 422 INVALID_CATEGORY_ATTRIBUTES
    null_req = client.patch(
        f"/api/v1/acabamentos/{acab_id}",
        json={"codigo_lamina": None},
    )
    assert null_req.status_code == 422
    assert null_req.json()["error_code"] == "INVALID_CATEGORY_ATTRIBUTES"

    # Blank specific code -> 422 VALIDATION_ERROR
    blank_code = client.patch(
        f"/api/v1/acabamentos/{acab_id}",
        json={"codigo_lamina": "   "},
    )
    assert blank_code.status_code == 422
    assert blank_code.json()["error_code"] == "VALIDATION_ERROR"

    # Duplicate codigo_acabamento on PATCH -> 409 DUPLICATE_CODIGO_ACABAMENTO
    dup_patch = client.patch(
        f"/api/v1/acabamentos/{acab_id}",
        json={"codigo_acabamento": other["codigo_acabamento"]},
    )
    assert dup_patch.status_code == 409
    assert dup_patch.json()["error_code"] == "DUPLICATE_CODIGO_ACABAMENTO"


def test_delete_acabamento_blocks_when_in_use_with_exact_count(
    client: TestClient,
    db_session: Session,
) -> None:
    unused = client.post("/api/v1/acabamentos", json=_laca_payload("LAC-FREE")).json()
    used = client.post("/api/v1/acabamentos", json=_madeira_payload("MAD-USED")).json()

    # Seed Modelo3D and 2 Peca3D rows linked to `used`
    modelo = Modelo3D(
        cod_modelo="MOD-ACAB-TEST",
        unidade_medida="mm",
        glb_storage_key="modelos/test/v1_00000000.glb",
        glb_nome_original="test.glb",
        glb_tamanho_bytes=128,
        glb_sha256="0" * 64,
        glb_versao=1,
    )
    db_session.add(modelo)
    db_session.flush()

    used_uuid = uuid.UUID(used["id"])
    for idx in range(2):
        peca = Peca3D(
            modelo_id=modelo.id,
            rotulo_exibicao=f"Peça {idx}",
            ordem_exibicao=idx,
            status_conciliacao="ativa",
        )
        db_session.add(peca)
        db_session.flush()
        db_session.add(
            PecaAtributo3D(
                peca_id=peca.id,
                acabamento_id=used_uuid,
                sentido_veio="comprimento",
            )
        )
    db_session.commit()

    # In-use finish cannot be deleted
    blocked = client.delete(f"/api/v1/acabamentos/{used['id']}")
    assert blocked.status_code == 409
    err = blocked.json()
    assert err["error_code"] == "ACABAMENTO_IN_USE"
    assert err["details"] == [{"pecas_vinculadas_count": 2}]

    # Count also appears in GET /acabamentos/{id}
    detail = client.get(f"/api/v1/acabamentos/{used['id']}")
    assert detail.status_code == 200
    assert detail.json()["pecas_vinculadas_count"] == 2

    # Unused finish deletes cleanly
    deleted = client.delete(f"/api/v1/acabamentos/{unused['id']}")
    assert deleted.status_code == 204
    assert client.get(f"/api/v1/acabamentos/{unused['id']}").status_code == 404
    assert client.delete(f"/api/v1/acabamentos/{uuid.uuid4()}").status_code == 404
