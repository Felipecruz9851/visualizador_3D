"""Unit tests for the OpenUSD (.usdz) material inspector and validator."""

import io
import tempfile
import zipfile
from pathlib import Path

import pytest
from app.modules.usdz_inspector import UsdzInspectorError, inspect_usdz_bytes
from PIL import Image
from pxr import Gf, Sdf, Usd, UsdGeom, UsdShade


def _make_png_bytes(rgb: tuple[int, int, int], size: tuple[int, int] = (32, 32)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, rgb).save(buf, format="PNG")
    return buf.getvalue()


def _build_usdz_with_usd_stage(
    *,
    layer_ext: str = ".usdc",
    include_textures: bool = True,
    scale_uv: tuple[float, float] = (2.0, 3.0),
    rotation_uv: float = 45.0,
) -> bytes:
    with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
        root = Path(tmp)
        layer_path = root / f"material{layer_ext}"
        stage = Usd.Stage.CreateNew(str(layer_path))
        UsdGeom.SetStageMetersPerUnit(stage, 1.0)

        mat = UsdShade.Material.Define(stage, "/Looks/CarvalhoMat")
        shader = UsdShade.Shader.Define(stage, "/Looks/CarvalhoMat/PreviewSurface")
        shader.CreateIdAttr("UsdPreviewSurface")
        shader.CreateInput("roughness", Sdf.ValueTypeNames.Float).Set(0.42)
        shader.CreateInput("metallic", Sdf.ValueTypeNames.Float).Set(0.1)
        shader.CreateInput("clearcoat", Sdf.ValueTypeNames.Float).Set(0.25)

        extra_files: dict[str, bytes] = {}
        if include_textures:
            extra_files["textures/albedo.png"] = _make_png_bytes((160, 100, 60))
            extra_files["textures/normal.png"] = _make_png_bytes((128, 128, 255))
            extra_files["textures/roughness.png"] = _make_png_bytes((140, 140, 140))

            xform = UsdShade.Shader.Define(stage, "/Looks/CarvalhoMat/Transform2d")
            xform.CreateIdAttr("UsdTransform2d")
            xform.CreateInput("scale", Sdf.ValueTypeNames.Float2).Set(Gf.Vec2f(*scale_uv))
            xform.CreateInput("rotation", Sdf.ValueTypeNames.Float).Set(rotation_uv)
            xform.CreateOutput("result", Sdf.ValueTypeNames.Float2)

            for idx, (inp_name, rel_path, cs, out_name, out_type) in enumerate(
                [
                    ("diffuseColor", "textures/albedo.png", "sRGB", "rgb", Sdf.ValueTypeNames.Float3),
                    ("normal", "textures/normal.png", "raw", "rgb", Sdf.ValueTypeNames.Float3),
                    ("roughness", "textures/roughness.png", "raw", "r", Sdf.ValueTypeNames.Float),
                ]
            ):
                tex = UsdShade.Shader.Define(stage, f"/Looks/CarvalhoMat/Tex{idx}")
                tex.CreateIdAttr("UsdUVTexture")
                tex.CreateInput("file", Sdf.ValueTypeNames.Asset).Set(Sdf.AssetPath(rel_path))
                tex.CreateInput("wrapS", Sdf.ValueTypeNames.Token).Set("repeat")
                tex.CreateInput("wrapT", Sdf.ValueTypeNames.Token).Set("repeat")
                tex.CreateInput("sourceColorSpace", Sdf.ValueTypeNames.Token).Set(cs)
                tex.CreateInput("st", Sdf.ValueTypeNames.Float2).ConnectToSource(
                    xform.ConnectableAPI(), "result"
                )
                tex_out = tex.CreateOutput(out_name, out_type)
                shader.CreateInput(inp_name, Sdf.ValueTypeNames.Color3f if out_name == "rgb" else Sdf.ValueTypeNames.Float).ConnectToSource(tex_out)
        else:
            shader.CreateInput("diffuseColor", Sdf.ValueTypeNames.Color3f).Set(Gf.Vec3f(0.5, 0.25, 0.1))

        mat.CreateSurfaceOutput().ConnectToSource(shader.ConnectableAPI(), "surface")
        stage.GetRootLayer().Save()
        del stage

        usdz_buf = io.BytesIO()
        with zipfile.ZipFile(usdz_buf, "w", compression=zipfile.ZIP_STORED) as zf:
            zf.write(layer_path, arcname=f"material{layer_ext}")
            for rel, content in extra_files.items():
                zf.writestr(rel, content)
        return usdz_buf.getvalue()


def _build_mtlx_usdz() -> bytes:
    mtlx_xml = """<?xml version="1.0"?>
<materialx version="1.38">
  <nodegraph name="NG_Oak">
    <image name="img_base" type="color3">
      <input name="file" type="filename" value="tex/oak.png" />
    </image>
    <output name="out_color" type="color3" nodename="img_base" />
  </nodegraph>
  <standard_surface name="OakMtlx" type="surfaceshader">
    <input name="base_color" type="color3" nodegraph="NG_Oak" output="out_color" />
    <input name="specular_roughness" type="float" value="0.55" />
    <input name="metalness" type="float" value="0.0" />
  </standard_surface>
</materialx>
"""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_STORED) as zf:
        zf.writestr("material.mtlx", mtlx_xml.encode("utf-8"))
        zf.writestr("tex/oak.png", _make_png_bytes((180, 130, 85)))
    return buf.getvalue()


def test_inspect_usdc_crate_extracts_textures_scalars_and_transform() -> None:
    usdz_bytes = _build_usdz_with_usd_stage(
        layer_ext=".usdc",
        include_textures=True,
        scale_uv=(2.5, 1.5),
        rotation_uv=30.0,
    )
    result = inspect_usdz_bytes(usdz_bytes)

    assert result.material_name == "CarvalhoMat"
    assert result.shader_type == "UsdPreviewSurface"
    assert result.default_scale_u == pytest.approx(2.5)
    assert result.default_scale_v == pytest.approx(1.5)
    assert result.default_rotation_graus == pytest.approx(30.0)
    assert set(result.textures.keys()) == {"map", "normalMap", "roughnessMap"}
    assert result.textures["map"].color_space == "srgb"
    assert result.textures["normalMap"].color_space == "linear"
    assert result.scalars.diffuse_hex == "#A0643C"
    assert result.scalars.clearcoat == pytest.approx(0.25)
    assert result.preview_asset is not None
    assert result.preview_asset.width == 256


def test_inspect_usda_scalar_only_generates_preview() -> None:
    usdz_bytes = _build_usdz_with_usd_stage(layer_ext=".usda", include_textures=False)
    result = inspect_usdz_bytes(usdz_bytes)

    assert result.textures == {}
    assert result.scalars.diffuse_hex is not None
    assert result.scalars.roughness == pytest.approx(0.42)
    assert result.scalars.metalness == pytest.approx(0.1)
    assert result.preview_asset is not None


def test_inspect_materialx_fallback_extracts_textures_and_scalars() -> None:
    usdz_bytes = _build_mtlx_usdz()
    result = inspect_usdz_bytes(usdz_bytes)

    assert result.shader_type == "MaterialX:standard_surface"
    assert "map" in result.textures
    assert result.scalars.roughness == pytest.approx(0.55)
    assert result.scalars.diffuse_hex == "#B48255"


def test_inspect_usdz_rejects_invalid_archives_and_traversal() -> None:
    with pytest.raises(UsdzInspectorError) as exc_non_zip:
        inspect_usdz_bytes(b"NOT A ZIP FILE")
    assert exc_non_zip.value.error_code == "INVALID_USDZ"

    # Path traversal inside zip
    bad_zip = io.BytesIO()
    with zipfile.ZipFile(bad_zip, "w") as zf:
        zf.writestr("../evil.png", b"x")
    with pytest.raises(UsdzInspectorError) as exc_trav:
        inspect_usdz_bytes(bad_zip.getvalue())
    assert exc_trav.value.error_code == "INVALID_USDZ"

    # Oversized payload -> 413 PAYLOAD_TOO_LARGE
    with pytest.raises(UsdzInspectorError) as exc_size:
        inspect_usdz_bytes(b"PK\x03\x04" + b"\x00" * 100, max_size_bytes=20)
    assert exc_size.value.status_code == 413
    assert exc_size.value.error_code == "PAYLOAD_TOO_LARGE"
