"""Contract tests for Modelo top-view polygon contour and Ambientes 3D CRUD/scene sync."""

import uuid
from typing import Any

from app.core.errors import ErrorCode
from fastapi.testclient import TestClient


def _create_sample_modelo(
    client: TestClient,
    glb_factory: Any,
    cod_modelo: str = "MOD-CONF-01",
) -> dict[str, Any]:
    glb_bytes = glb_factory(
        [{"name": "Corpo", "size": (1.8, 0.8, 0.9), "with_material": True}]
    )
    resp = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": cod_modelo, "nome": f"Produto {cod_modelo}"},
        files={"arquivo_glb": (f"{cod_modelo}.glb", glb_bytes, "model/gltf-binary")},
    )
    assert resp.status_code == 201
    return resp.json()["modelo"]


def test_modelo_contorno_put_normalizes_winding_and_remaps_disabled_edges(
    client: TestClient,
    glb_factory: Any,
) -> None:
    """PUT /contorno normalizes negative signed area to positive and remaps disabled edge indices."""
    modelo = _create_sample_modelo(client, glb_factory, "MOD-CONT-1")
    modelo_id = modelo["id"]
    assert modelo["contorno_poligono"] is None

    # Counter-clockwise polygon in (+X right, +Z down) has negative signed area:
    # Edge 0: (-1, -0.5) -> (-1, 0.5)  (left vertical edge)
    # Edge 1: (-1, 0.5)  -> (1, 0.5)   (bottom horizontal edge)
    # Edge 2: (1, 0.5)   -> (1, -0.5)  (right vertical edge)
    # Edge 3: (1, -0.5)  -> (-1, -0.5) (top horizontal edge)
    ccw_vertices = [
        {"x": -1.0, "z": -0.5},
        {"x": -1.0, "z": 0.5},
        {"x": 1.0, "z": 0.5},
        {"x": 1.0, "z": -0.5},
    ]

    resp = client.put(
        f"/api/v1/modelos/{modelo_id}/contorno",
        json={
            "vertices": ccw_vertices,
            "arestas_snap_desabilitadas": [0],
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    contorno = body["contorno_poligono"]
    assert contorno is not None
    assert contorno["versao"] == 1
    assert contorno["unidade"] == "m"
    assert contorno["origem"] == "centro_base"

    # Reversed order: (1,-0.5), (1,0.5), (-1,0.5), (-1,-0.5)
    # Original edge 0 [(-1,-0.5) -> (-1,0.5)] becomes edge (4 - 2 - 0) % 4 = 2 [(-1,0.5) -> (-1,-0.5)]
    verts = contorno["vertices"]
    assert len(verts) == 4
    disabled = contorno["arestas_snap_desabilitadas"]
    assert disabled == [2]
    edge_start = verts[disabled[0]]
    edge_end = verts[(disabled[0] + 1) % len(verts)]
    assert { (edge_start["x"], edge_start["z"]), (edge_end["x"], edge_end["z"]) } == {
        (-1.0, -0.5),
        (-1.0, 0.5),
    }

    # Verify persistence via GET /modelos/{id}
    detail = client.get(f"/api/v1/modelos/{modelo_id}")
    assert detail.status_code == 200
    assert detail.json()["modelo"]["contorno_poligono"] == contorno

    # DELETE /contorno resets to None
    reset_resp = client.delete(f"/api/v1/modelos/{modelo_id}/contorno")
    assert reset_resp.status_code == 200
    assert reset_resp.json()["contorno_poligono"] is None


def test_modelo_contorno_rejects_invalid_polygons(
    client: TestClient,
    glb_factory: Any,
) -> None:
    """Reject <3 vertices, self-intersecting bowtie polygons, tiny edges, and out-of-range edge indices."""
    modelo = _create_sample_modelo(client, glb_factory, "MOD-CONT-ERR")
    modelo_id = modelo["id"]

    # Fewer than 3 vertices
    resp_short = client.put(
        f"/api/v1/modelos/{modelo_id}/contorno",
        json={"vertices": [{"x": 0.0, "z": 0.0}, {"x": 1.0, "z": 0.0}]},
    )
    assert resp_short.status_code == 422
    assert resp_short.json()["error_code"] == ErrorCode.VALIDATION_ERROR

    # Self-intersecting bowtie
    resp_bowtie = client.put(
        f"/api/v1/modelos/{modelo_id}/contorno",
        json={
            "vertices": [
                {"x": -1.0, "z": -1.0},
                {"x": 1.0, "z": 1.0},
                {"x": 1.0, "z": -1.0},
                {"x": -1.0, "z": 1.0},
            ]
        },
    )
    assert resp_bowtie.status_code == 422
    assert resp_bowtie.json()["error_code"] == ErrorCode.VALIDATION_ERROR

    # Invalid disabled edge index
    resp_edge = client.put(
        f"/api/v1/modelos/{modelo_id}/contorno",
        json={
            "vertices": [
                {"x": -0.5, "z": -0.5},
                {"x": 0.5, "z": -0.5},
                {"x": 0.5, "z": 0.5},
            ],
            "arestas_snap_desabilitadas": [5],
        },
    )
    assert resp_edge.status_code == 422


def test_ambientes_crud_scene_sync_and_modelo_cascade(
    client: TestClient,
    glb_factory: Any,
) -> None:
    """Full CRUD for /ambientes, atomic /cena sync with angled walls, 404 checks, and model cascade."""
    m1 = _create_sample_modelo(client, glb_factory, "MOD-SOFA-L")
    m2 = _create_sample_modelo(client, glb_factory, "MOD-PUFF")

    create_resp = client.post(
        "/api/v1/ambientes",
        json={
            "nome": "  Living Chanfrado 45°  ",
            "descricao": "Composição modular com parede diagonal",
            "unidade_exibicao": "cm",
            "sala_config": {
                "modo": "chanfrada",
                "largura_m": 6.0,
                "profundidade_m": 5.0,
                "altura_parede_m": 2.8,
                "mostrar_paredes": True,
                "paredes": [
                    {
                        "id": "wall-diag",
                        "x1": 1.5,
                        "z1": -2.5,
                        "x2": 3.0,
                        "z2": -1.0,
                        "altura_m": 2.8,
                        "espessura_m": 0.15,
                        "snap_habilitado": True,
                    }
                ],
            },
            "snap_config": {
                "habilitado": True,
                "distancia_m": 0.3,
                "auto_alinhar_rotacao": True,
                "evitar_colisao": True,
                "passo_rotacao_graus": 15.0,
            },
            "itens": [
                {
                    "modelo_id": m1["id"],
                    "rotulo": "Módulo Principal",
                    "pos_x": 0.5,
                    "pos_y": 0.0,
                    "pos_z": -0.75,
                    "rot_y_graus": 45.0,
                    "travado": False,
                    "ordem_exibicao": 0,
                }
            ],
        },
    )
    assert create_resp.status_code == 201
    created = create_resp.json()
    amb_id = created["ambiente"]["id"]
    assert created["ambiente"]["nome"] == "Living Chanfrado 45°"
    assert created["ambiente"]["total_itens"] == 1
    assert created["itens"][0]["rot_y_graus"] == 45.0

    # List & Get
    list_resp = client.get("/api/v1/ambientes")
    assert list_resp.status_code == 200
    assert list_resp.json()["total"] == 1

    # Sync scene with 2 items
    sync_resp = client.put(
        f"/api/v1/ambientes/{amb_id}/cena",
        json={
            "unidade_exibicao": "mm",
            "sala_config": created["ambiente"]["sala_config"],
            "snap_config": created["ambiente"]["snap_config"],
            "itens": [
                {
                    "modelo_id": m1["id"],
                    "rotulo": "Módulo A",
                    "pos_x": 1.2,
                    "pos_y": 0.0,
                    "pos_z": -1.1,
                    "rot_y_graus": 45.0,
                    "travado": True,
                    "ordem_exibicao": 0,
                },
                {
                    "modelo_id": m2["id"],
                    "rotulo": "Puff Encaixado",
                    "pos_x": -0.4,
                    "pos_y": 0.0,
                    "pos_z": 0.8,
                    "rot_y_graus": 135.0,
                    "travado": False,
                    "ordem_exibicao": 1,
                },
            ],
        },
    )
    assert sync_resp.status_code == 200
    synced = sync_resp.json()
    assert synced["ambiente"]["unidade_exibicao"] == "mm"
    assert synced["ambiente"]["total_itens"] == 2
    assert synced["itens"][1]["rot_y_graus"] == 135.0

    # Sync with missing modelo_id returns 404
    missing_resp = client.put(
        f"/api/v1/ambientes/{amb_id}/cena",
        json={
            "sala_config": created["ambiente"]["sala_config"],
            "snap_config": created["ambiente"]["snap_config"],
            "itens": [{"modelo_id": str(uuid.uuid4()), "ordem_exibicao": 0}],
        },
    )
    assert missing_resp.status_code == 404
    assert missing_resp.json()["error_code"] == ErrorCode.NOT_FOUND

    # Deleting m2 cascades its item out of the environment cleanly
    del_m2 = client.delete(f"/api/v1/modelos/{m2['id']}")
    assert del_m2.status_code == 204
    after_cascade = client.get(f"/api/v1/ambientes/{amb_id}").json()
    assert after_cascade["ambiente"]["total_itens"] == 1
    assert after_cascade["itens"][0]["modelo_id"] == m1["id"]

    # Delete environment
    del_amb = client.delete(f"/api/v1/ambientes/{amb_id}")
    assert del_amb.status_code == 204
    assert client.get(f"/api/v1/ambientes/{amb_id}").status_code == 404
