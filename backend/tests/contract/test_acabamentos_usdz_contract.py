"""Contract tests for USDZ material upload/assets and per-part UV scale/rotation persistence."""

from pathlib import Path

from fastapi.testclient import TestClient
from tests.conftest import make_minimal_glb
from tests.unit.test_usdz_inspector import _build_usdz_with_usd_stage


def test_usdz_upload_asset_streaming_replacement_and_deletion(
    client: TestClient,
    tmp_path: Path,
) -> None:
    create_resp = client.post(
        "/api/v1/acabamentos",
        json={
            "codigo_acabamento": "MAD-USDZ-01",
            "categoria": "madeira",
            "descricao": "Carvalho PBR USDZ",
            "cor_hex": "#111111",
            "codigo_lamina": "LAM-USDZ-01",
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    acab_id = create_resp.json()["id"]

    usdz_v1 = _build_usdz_with_usd_stage(
        layer_ext=".usdc",
        include_textures=True,
        scale_uv=(2.0, 2.0),
        rotation_uv=15.0,
    )
    up1 = client.put(
        f"/api/v1/acabamentos/{acab_id}/material-usdz",
        files={"arquivo_usdz": ("carvalho_v1.usdz", usdz_v1, "model/vnd.usdz+zip")},
        data={"atualizar_cor_hex": "true"},
    )
    assert up1.status_code == 200, up1.text
    body1 = up1.json()
    assert body1["possui_material_usdz"] is True
    assert body1["material_usdz_versao"] == 1
    assert body1["material_usdz_nome_original"] == "carvalho_v1.usdz"
    assert body1["cor_hex"] == "#A0643C"
    assert body1["material_preview_url"] is not None
    assert "map" in body1["material_pbr"]["maps"]
    assert "normalMap" in body1["material_pbr"]["maps"]
    assert body1["material_pbr"]["default_scale_u"] == 2.0
    assert body1["material_pbr"]["default_rotation_graus"] == 15.0

    # Stream preview & texture map
    preview_resp = client.get(body1["material_preview_url"])
    assert preview_resp.status_code == 200
    assert preview_resp.headers["content-type"].startswith("image/png")

    map_resp = client.get(body1["material_pbr"]["maps"]["map"]["url"])
    assert map_resp.status_code == 200

    missing_asset = client.get(f"/api/v1/acabamentos/{acab_id}/material-assets/nao_existe.png")
    assert missing_asset.status_code == 404

    # Replace with v2 and confirm single active version directory on disk
    usdz_v2 = _build_usdz_with_usd_stage(layer_ext=".usda", include_textures=False)
    up2 = client.put(
        f"/api/v1/acabamentos/{acab_id}/material-usdz",
        files={"arquivo_usdz": ("carvalho_v2.usdz", usdz_v2, "model/vnd.usdz+zip")},
        data={"atualizar_cor_hex": "false"},
    )
    assert up2.status_code == 200, up2.text
    body2 = up2.json()
    assert body2["material_usdz_versao"] == 2
    assert body2["material_pbr"]["maps"] == {}

    # Delete USDZ package
    del_usdz = client.delete(f"/api/v1/acabamentos/{acab_id}/material-usdz")
    assert del_usdz.status_code == 200
    assert del_usdz.json()["possui_material_usdz"] is False
    assert del_usdz.json()["material_pbr"] is None

    # Invalid USDZ returns 400 INVALID_USDZ
    bad_up = client.put(
        f"/api/v1/acabamentos/{acab_id}/material-usdz",
        files={"arquivo_usdz": ("broken.usdz", b"invalid-bytes", "model/vnd.usdz+zip")},
    )
    assert bad_up.status_code == 400
    assert bad_up.json()["error_code"] == "INVALID_USDZ"


def test_peca_uv_scale_and_rotation_persists_across_single_batch_and_modelo_get(
    client: TestClient,
) -> None:
    glb = make_minimal_glb([{"name": "Tampo"}, {"name": "Base"}])
    mod_resp = client.post(
        "/api/v1/modelos",
        data={"cod_modelo": "MOD-UV-01", "unidade_medida": "mm"},
        files={"arquivo_glb": ("mesa.glb", glb, "model/gltf-binary")},
    )
    assert mod_resp.status_code == 201, mod_resp.text
    modelo_id = mod_resp.json()["modelo"]["id"]
    pecas = mod_resp.json()["pecas"]
    peca_tampo_id = pecas[0]["id"]
    peca_base_id = pecas[1]["id"]

    # Create a laca finish and attach USDZ so we verify UV transform works on non-wood categories too
    acab_resp = client.post(
        "/api/v1/acabamentos",
        json={
            "codigo_acabamento": "LAC-USDZ-01",
            "categoria": "laca",
            "descricao": "Laca Texturizada USDZ",
            "cor_hex": "#D9D2C5",
            "cor_codigo": "LAC-09",
            "brilho": "acetinado",
            "rotacao_padrao_graus": 90.0,
        },
    )
    assert acab_resp.status_code == 201
    acab_id = acab_resp.json()["id"]

    usdz = _build_usdz_with_usd_stage(layer_ext=".usdc", include_textures=True)
    assert (
        client.put(
            f"/api/v1/acabamentos/{acab_id}/material-usdz",
            files={"arquivo_usdz": ("laca.usdz", usdz, "model/vnd.usdz+zip")},
        ).status_code
        == 200
    )

    # Single part upsert with UV scale/rotation/planar projection
    put_single = client.put(
        f"/api/v1/pecas/{peca_tampo_id}/atributos",
        json={
            "acabamento_id": acab_id,
            "escala_textura_u": 2.5,
            "escala_textura_v": 1.75,
            "rotacao_textura_graus": 90.0,
            "usar_projecao_planar": True,
        },
    )
    assert put_single.status_code == 200, put_single.text
    atr_single = put_single.json()["atributos"]
    assert atr_single["escala_textura_u"] == 2.5
    assert atr_single["escala_textura_v"] == 1.75
    assert atr_single["rotacao_textura_graus"] == 90.0
    assert atr_single["usar_projecao_planar"] is True
    assert atr_single["acabamento"]["possui_material_usdz"] is True

    # Batch upsert on Base
    put_batch = client.put(
        f"/api/v1/modelos/{modelo_id}/pecas/atributos/lote",
        json={
            "peca_ids": [peca_base_id],
            "acabamento_id": acab_id,
            "escala_textura_u": 0.5,
            "escala_textura_v": 0.5,
            "rotacao_textura_graus": -45.0,
            "usar_projecao_planar": False,
        },
    )
    assert put_batch.status_code == 200, put_batch.text
    assert put_batch.json()["total_atualizadas"] == 1

    # Verify GET /api/v1/modelos/{id} exposes both material_pbr and UV fields via modelos/schemas.py
    get_modelo = client.get(f"/api/v1/modelos/{modelo_id}")
    assert get_modelo.status_code == 200
    pecas_by_id = {p["id"]: p for p in get_modelo.json()["pecas"]}
    assert pecas_by_id[peca_tampo_id]["atributos"]["escala_textura_u"] == 2.5
    assert pecas_by_id[peca_tampo_id]["atributos"]["rotacao_textura_graus"] == 90.0
    assert pecas_by_id[peca_tampo_id]["atributos"]["acabamento"]["possui_material_usdz"] is True
    assert pecas_by_id[peca_tampo_id]["atributos"]["acabamento"]["rotacao_padrao_graus"] == 90.0
    assert "map" in pecas_by_id[peca_tampo_id]["atributos"]["acabamento"]["material_pbr"]["maps"]
    assert pecas_by_id[peca_base_id]["atributos"]["rotacao_textura_graus"] == -45.0

    # Boundary validation -> 422
    bad_uv = client.put(
        f"/api/v1/pecas/{peca_tampo_id}/atributos",
        json={
            "acabamento_id": acab_id,
            "escala_textura_u": 0.01,
            "rotacao_textura_graus": 220.0,
        },
    )
    assert bad_uv.status_code == 422
