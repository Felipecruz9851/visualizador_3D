"""OpenUSD (.usdz) PBR material and texture extractor using pxr.Usd and Pillow."""

import io
import math
import tempfile
import xml.etree.ElementTree as ET
from pathlib import Path, PurePosixPath
from typing import Any

from app.modules.usdz_inspector.schemas import (
    ExtractedPbrScalars,
    ExtractedTextureAsset,
    TextureColorSpace,
    TextureWrapMode,
    UsdzInspectionResult,
    UsdzInspectorError,
)
from app.modules.usdz_inspector.validator import (
    DEFAULT_MAX_USDZ_SIZE_BYTES,
    DEFAULT_MAX_USDZ_UNCOMPRESSED_BYTES,
    validate_usdz_bytes,
)
from PIL import Image
from pxr import Usd, UsdGeom, UsdShade

DEFAULT_MAX_TEXTURE_DIM = 2048
_PREVIEW_SIZE = 256

_CHANNEL_FILE_STEMS: dict[str, str] = {
    "map": "map",
    "normalMap": "normal",
    "roughnessMap": "roughness",
    "metalnessMap": "metalness",
    "aoMap": "ao",
    "clearcoatMap": "clearcoat",
    "clearcoatRoughnessMap": "clearcoat_roughness",
    "emissiveMap": "emissive",
    "alphaMap": "alpha",
    "ormMap": "orm",
}

_PREVIEW_SURFACE_INPUTS: dict[str, tuple[str, TextureColorSpace]] = {
    "diffuseColor": ("map", "srgb"),
    "normal": ("normalMap", "linear"),
    "roughness": ("roughnessMap", "linear"),
    "metallic": ("metalnessMap", "linear"),
    "occlusion": ("aoMap", "linear"),
    "clearcoat": ("clearcoatMap", "linear"),
    "clearcoatRoughness": ("clearcoatRoughnessMap", "linear"),
    "emissiveColor": ("emissiveMap", "srgb"),
    "opacity": ("alphaMap", "linear"),
}

_MATERIALX_INPUTS: dict[str, tuple[str, TextureColorSpace]] = {
    "base_color": ("map", "srgb"),
    "baseColor": ("map", "srgb"),
    "diffuseColor": ("map", "srgb"),
    "normal": ("normalMap", "linear"),
    "specular_roughness": ("roughnessMap", "linear"),
    "roughness": ("roughnessMap", "linear"),
    "metalness": ("metalnessMap", "linear"),
    "metallic": ("metalnessMap", "linear"),
    "occlusion": ("aoMap", "linear"),
    "coat": ("clearcoatMap", "linear"),
    "clearcoat": ("clearcoatMap", "linear"),
    "coat_roughness": ("clearcoatRoughnessMap", "linear"),
    "clearcoatRoughness": ("clearcoatRoughnessMap", "linear"),
    "emission_color": ("emissiveMap", "srgb"),
    "emissiveColor": ("emissiveMap", "srgb"),
    "opacity": ("alphaMap", "linear"),
}


def _linear_to_srgb_channel(val: float) -> int:
    clamped = max(0.0, min(1.0, float(val)))
    srgb = clamped * 12.92 if clamped <= 0.0031308 else 1.055 * (clamped ** (1.0 / 2.4)) - 0.055
    return int(round(max(0.0, min(1.0, srgb)) * 255))


def _rgb_to_hex(rgb: Any) -> str | None:
    if rgb is None:
        return None
    try:
        r, g, b = float(rgb[0]), float(rgb[1]), float(rgb[2])
    except (TypeError, ValueError, IndexError):
        return None
    if not (math.isfinite(r) and math.isfinite(g) and math.isfinite(b)):
        return None
    return f"#{_linear_to_srgb_channel(r):02X}{_linear_to_srgb_channel(g):02X}{_linear_to_srgb_channel(b):02X}"


def _clamp_float(value: Any, low: float, high: float) -> float | None:
    if value is None:
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    return max(low, min(high, num))


def _normalize_wrap_mode(raw: Any) -> TextureWrapMode:
    if raw is None:
        return "repeat"
    text = str(raw).strip().strip('"').strip("'").lower()
    if text in ("clamp", "clamptoedge", "black"):
        return "clamp"
    if text in ("mirror", "mirroredrepeat"):
        return "mirror"
    return "repeat"


def _normalize_asset_ref(raw_path: Any) -> str | None:
    if raw_path is None:
        return None
    text = getattr(raw_path, "path", None) or str(raw_path)
    cleaned = text.strip().strip("@").strip().replace("\\", "/")
    if not cleaned:
        return None
    while cleaned.startswith("./"):
        cleaned = cleaned[2:]
    return cleaned or None


def _resolve_zip_entry(asset_ref: str, entries: dict[str, bytes]) -> str | None:
    cleaned = asset_ref.replace("\\", "/").lstrip("/")
    while cleaned.startswith("./"):
        cleaned = cleaned[2:]
    if cleaned in entries:
        return cleaned

    lower_map = {key.lower(): key for key in entries}
    if cleaned.lower() in lower_map:
        return lower_map[cleaned.lower()]

    target_name = PurePosixPath(cleaned).name.lower()
    matches = [key for key in entries if PurePosixPath(key).name.lower() == target_name]
    if len(matches) == 1:
        return matches[0]
    return None


def _read_shader_id(shader: UsdShade.Shader) -> str:
    id_attr = shader.GetIdAttr()
    if id_attr and id_attr.HasValue():
        val = id_attr.Get()
        if val:
            return str(val)
    return ""


def _unwrap_connectable(source: UsdShade.ConnectableAPI) -> UsdShade.Shader | None:
    prim = source.GetPrim()
    if not prim or not prim.IsValid():
        return None
    if prim.IsA(UsdShade.Shader):
        return UsdShade.Shader(prim)
    return None


def _extract_transform2d_params(shader: UsdShade.Shader) -> tuple[float, float, float]:
    """Extract (scale_u, scale_v, rotation_deg) from UsdTransform2d or ND_place2d."""
    scale_u, scale_v, rot_deg = 1.0, 1.0, 0.0
    scale_inp = shader.GetInput("scale")
    if scale_inp and scale_inp.Get() is not None:
        val = scale_inp.Get()
        try:
            su = float(val[0])
            sv = float(val[1])
            if math.isfinite(su) and su > 0:
                scale_u = su
            if math.isfinite(sv) and sv > 0:
                scale_v = sv
        except (TypeError, ValueError, IndexError):
            pass

    rot_inp = shader.GetInput("rotation") or shader.GetInput("rotate")
    if rot_inp and rot_inp.Get() is not None:
        r = _clamp_float(rot_inp.Get(), -360.0, 360.0)
        if r is not None:
            # Normalize to [-180, 180]
            while r > 180.0:
                r -= 360.0
            while r < -180.0:
                r += 360.0
            rot_deg = r

    return scale_u, scale_v, rot_deg


def _find_connected_texture_node(
    shader: UsdShade.Shader,
    visited: set[str] | None = None,
) -> tuple[str | None, TextureWrapMode, TextureWrapMode, TextureColorSpace | None, tuple[float, float, float] | None]:
    """Trace upstream from a texture/math/converter shader to locate a file texture + transform."""
    if visited is None:
        visited = set()
    prim_path = str(shader.GetPrim().GetPath())
    if prim_path in visited:
        return None, "repeat", "repeat", None, None
    visited.add(prim_path)

    file_inp = shader.GetInput("file")
    if file_inp and file_inp.Get() is not None:
        asset_ref = _normalize_asset_ref(file_inp.Get())
        wrap_s = _normalize_wrap_mode(shader.GetInput("wrapS").Get() if shader.GetInput("wrapS") else None)
        wrap_t = _normalize_wrap_mode(shader.GetInput("wrapT").Get() if shader.GetInput("wrapT") else None)
        cs_inp = shader.GetInput("sourceColorSpace")
        cs: TextureColorSpace | None = None
        if cs_inp and cs_inp.Get() is not None:
            cs_val = str(cs_inp.Get()).strip().lower()
            if cs_val == "srgb":
                cs = "srgb"
            elif cs_val in ("raw", "linear"):
                cs = "linear"

        transform: tuple[float, float, float] | None = None
        for st_name in ("st", "texcoord"):
            st_inp = shader.GetInput(st_name)
            if st_inp and st_inp.HasConnectedSource():
                sources = st_inp.GetConnectedSources()
                for src_info in sources[0]:
                    src_shader = _unwrap_connectable(src_info.source)
                    if src_shader is not None:
                        src_id = _read_shader_id(src_shader)
                        if "Transform2d" in src_id or "place2d" in src_id.lower():
                            transform = _extract_transform2d_params(src_shader)
                            break
            if transform is not None:
                break

        return asset_ref, wrap_s, wrap_t, cs, transform

    # Traverse passthrough / converter nodes (e.g. normal map unpack or color convert)
    for inp in shader.GetInputs():
        if inp.HasConnectedSource():
            sources = inp.GetConnectedSources()
            for src_info in sources[0]:
                upstream = _unwrap_connectable(src_info.source)
                if upstream is not None:
                    res = _find_connected_texture_node(upstream, visited)
                    if res[0] is not None:
                        return res

    return None, "repeat", "repeat", None, None


def _find_primary_surface_shader(stage: Usd.Stage) -> tuple[str, str, UsdShade.Shader | None]:
    """Locate the primary UsdShade.Material surface shader (or fallback standalone Shader)."""
    materials: list[UsdShade.Material] = []
    shaders: list[UsdShade.Shader] = []

    for prim in stage.Traverse():
        if prim.IsA(UsdShade.Material):
            materials.append(UsdShade.Material(prim))
        elif prim.IsA(UsdShade.Shader):
            shaders.append(UsdShade.Shader(prim))

    for mat in materials:
        mat_name = mat.GetPrim().GetName() or "Material"
        for render_ctx in ("", "mtlx", UsdShade.Tokens.universalRenderContext):
            surf_out = (
                mat.GetSurfaceOutput(render_ctx)
                if render_ctx
                else mat.GetSurfaceOutput()
            )
            if not surf_out or not surf_out.HasConnectedSource():
                continue
            sources = surf_out.GetConnectedSources()
            for src_info in sources[0]:
                shader = _unwrap_connectable(src_info.source)
                if shader is not None:
                    shader_id = _read_shader_id(shader) or "UsdPreviewSurface"
                    return mat_name, shader_id, shader

        # Fallback: first shader child inside Material prim
        for child in mat.GetPrim().GetChildren():
            if child.IsA(UsdShade.Shader):
                shader = UsdShade.Shader(child)
                shader_id = _read_shader_id(shader)
                if any(
                    token in shader_id
                    for token in ("PreviewSurface", "standard_surface", "open_pbr")
                ):
                    return mat_name, shader_id or "UsdPreviewSurface", shader

    for shader in shaders:
        shader_id = _read_shader_id(shader)
        if any(
            token in shader_id
            for token in ("PreviewSurface", "standard_surface", "open_pbr")
        ):
            parent = shader.GetPrim().GetParent()
            mat_name = parent.GetName() if parent and parent.IsValid() else shader.GetPrim().GetName()
            return mat_name or "Material", shader_id, shader

    if materials:
        return materials[0].GetPrim().GetName() or "Material", "UsdMaterial", None
    return "Material", "Unknown", None


def _encode_png_texture(
    raw_bytes: bytes,
    *,
    channel: str,
    color_space: TextureColorSpace,
    wrap_s: TextureWrapMode,
    wrap_t: TextureWrapMode,
    max_texture_dim: int,
    warnings: list[str],
) -> tuple[ExtractedTextureAsset, str | None]:
    """Decode image bytes via Pillow, resize if oversized, normalize to PNG, and return optional avg hex."""
    stem = _CHANNEL_FILE_STEMS.get(channel, channel.lower())
    filename = f"{stem}.png"

    try:
        with Image.open(io.BytesIO(raw_bytes)) as img:
            orig_w, orig_h = img.size
            if orig_w <= 0 or orig_h <= 0:
                raise ValueError("Dimensões de textura inválidas.")

            if channel in ("map", "emissiveMap"):
                has_alpha = img.mode in ("RGBA", "LA") or (
                    img.mode == "P" and "transparency" in img.info
                )
                normalized = img.convert("RGBA" if has_alpha else "RGB")
            elif channel == "normalMap":
                normalized = img.convert("RGB")
            else:
                normalized = img.convert("L")

            if max(orig_w, orig_h) > max_texture_dim:
                scale = max_texture_dim / float(max(orig_w, orig_h))
                new_w = max(1, int(round(orig_w * scale)))
                new_h = max(1, int(round(orig_h * scale)))
                normalized = normalized.resize((new_w, new_h), Image.Resampling.LANCZOS)
                warnings.append(
                    f"Textura '{channel}' redimensionada de {orig_w}x{orig_h} para {new_w}x{new_h}."
                )

            avg_hex: str | None = None
            if channel == "map":
                tiny = normalized.convert("RGB").resize((1, 1), Image.Resampling.BOX)
                r, g, b = tiny.getpixel((0, 0))
                avg_hex = f"#{r:02X}{g:02X}{b:02X}"

            out_buf = io.BytesIO()
            normalized.save(out_buf, format="PNG", optimize=True)
            out_bytes = out_buf.getvalue()
            final_w, final_h = normalized.size
    except Exception as exc:
        raise UsdzInspectorError(
            status_code=400,
            error_code="INVALID_USDZ",
            message=f"Falha ao processar textura '{channel}' no pacote .usdz: {exc}",
        ) from exc

    return (
        ExtractedTextureAsset(
            channel=channel,
            filename=filename,
            content_bytes=out_bytes,
            mime_type="image/png",
            width=final_w,
            height=final_h,
            color_space=color_space,
            wrap_s=wrap_s,
            wrap_t=wrap_t,
        ),
        avg_hex,
    )


def _pack_orm_texture(
    textures: dict[str, ExtractedTextureAsset],
    max_texture_dim: int = DEFAULT_MAX_TEXTURE_DIM,
) -> ExtractedTextureAsset | None:
    """Pack AO (R), Roughness (G), Metalness (B) into a linear orm.png; None if no source map."""
    sources = [textures.get(k) for k in ("aoMap", "roughnessMap", "metalnessMap")]
    present = [s for s in sources if s is not None]
    if not present:
        return None
    size_w = min(max_texture_dim, max(s.width for s in present))
    size_h = min(max_texture_dim, max(s.height for s in present))
    defaults = (255, 255, 0)
    bands: list[Image.Image] = []
    for src, default in zip(sources, defaults, strict=True):
        if src is None:
            bands.append(Image.new("L", (size_w, size_h), default))
            continue
        with Image.open(io.BytesIO(src.content_bytes)) as img:
            band = img.convert("L")
            if band.size != (size_w, size_h):
                band = band.resize((size_w, size_h), Image.Resampling.LANCZOS)
            bands.append(band.copy())
    merged = Image.merge("RGB", bands)
    buf = io.BytesIO()
    merged.save(buf, format="PNG", optimize=True)
    first = present[0]
    return ExtractedTextureAsset(
        channel="ormMap",
        filename="orm.png",
        content_bytes=buf.getvalue(),
        mime_type="image/png",
        width=size_w,
        height=size_h,
        color_space="linear",
        wrap_s=first.wrap_s,
        wrap_t=first.wrap_t,
    )


def _create_preview_asset(
    textures: dict[str, ExtractedTextureAsset],
    diffuse_hex: str | None,
) -> ExtractedTextureAsset:
    """Create a 256x256 PNG thumbnail from the albedo map or fallback diffuse hex color."""
    albedo = textures.get("map")
    if albedo is not None:
        with Image.open(io.BytesIO(albedo.content_bytes)) as img:
            rgb = img.convert("RGB")
            min_side = min(rgb.size)
            left = (rgb.width - min_side) // 2
            top = (rgb.height - min_side) // 2
            cropped = rgb.crop((left, top, left + min_side, top + min_side))
            resized = cropped.resize((_PREVIEW_SIZE, _PREVIEW_SIZE), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            resized.save(buf, format="PNG", optimize=True)
            return ExtractedTextureAsset(
                channel="preview",
                filename="preview.png",
                content_bytes=buf.getvalue(),
                mime_type="image/png",
                width=_PREVIEW_SIZE,
                height=_PREVIEW_SIZE,
                color_space="srgb",
            )

    hex_val = diffuse_hex or "#9CA3AF"
    r = int(hex_val[1:3], 16)
    g = int(hex_val[3:5], 16)
    b = int(hex_val[5:7], 16)
    solid = Image.new("RGB", (_PREVIEW_SIZE, _PREVIEW_SIZE), (r, g, b))
    buf = io.BytesIO()
    solid.save(buf, format="PNG", optimize=True)
    return ExtractedTextureAsset(
        channel="preview",
        filename="preview.png",
        content_bytes=buf.getvalue(),
        mime_type="image/png",
        width=_PREVIEW_SIZE,
        height=_PREVIEW_SIZE,
        color_space="srgb",
    )


def _extract_from_mtlx_xml(
    entries: dict[str, bytes],
    *,
    max_texture_dim: int,
    warnings: list[str],
) -> tuple[str, str, ExtractedPbrScalars, dict[str, ExtractedTextureAsset], tuple[float, float, float]]:
    """Fallback parser for standalone .mtlx XML files packaged inside a .usdz."""
    mtlx_keys = sorted(k for k in entries if k.lower().endswith(".mtlx"))
    if not mtlx_keys:
        return "Material", "Unknown", ExtractedPbrScalars(), {}, (1.0, 1.0, 0.0)

    root = ET.fromstring(entries[mtlx_keys[0]])
    material_name = "Material"
    shader_type = "MaterialX"
    scalars = ExtractedPbrScalars()
    textures: dict[str, ExtractedTextureAsset] = {}
    uv_transform = (1.0, 1.0, 0.0)

    nodegraphs: dict[str, ET.Element] = {}
    images_by_name: dict[str, ET.Element] = {}
    for elem in root.iter():
        tag = elem.tag.split("}")[-1]
        if tag == "nodegraph" and elem.attrib.get("name"):
            nodegraphs[elem.attrib["name"]] = elem
        if tag in ("image", "tiledimage") and elem.attrib.get("name"):
            images_by_name[elem.attrib["name"]] = elem

    surface_elem: ET.Element | None = None
    for tag_name in ("standard_surface", "open_pbr_surface", "UsdPreviewSurface"):
        found = next((el for el in root.iter() if el.tag.split("}")[-1] == tag_name), None)
        if found is not None:
            surface_elem = found
            shader_type = f"MaterialX:{tag_name}"
            material_name = found.attrib.get("name") or material_name
            break

    if surface_elem is not None:
        for inp in surface_elem:
            if inp.tag.split("}")[-1] != "input":
                continue
            name = inp.attrib.get("name", "")
            val = inp.attrib.get("value")
            nodename = inp.attrib.get("nodename")
            ng_name = inp.attrib.get("nodegraph")
            out_name = inp.attrib.get("output")

            if name in ("base_color", "baseColor", "diffuseColor") and val:
                parts = [float(x) for x in val.split(",") if x.strip()]
                if len(parts) >= 3:
                    scalars.diffuse_hex = _rgb_to_hex(parts[:3])
            elif name in ("specular_roughness", "roughness") and val:
                scalars.roughness = _clamp_float(val, 0.0, 1.0)
            elif name in ("metalness", "metallic") and val:
                scalars.metalness = _clamp_float(val, 0.0, 1.0)
            elif name in ("coat", "clearcoat") and val:
                scalars.clearcoat = _clamp_float(val, 0.0, 1.0)
            elif name in ("coat_roughness", "clearcoatRoughness") and val:
                scalars.clearcoat_roughness = _clamp_float(val, 0.0, 1.0)
            elif name == "ior" and val:
                scalars.ior = _clamp_float(val, 1.0, 3.0)

            mapped = _MATERIALX_INPUTS.get(name)
            if mapped and (nodename or ng_name):
                channel, default_cs = mapped
                target_img = images_by_name.get(nodename or "")
                if target_img is None and ng_name and ng_name in nodegraphs:
                    ng = nodegraphs[ng_name]
                    out_el = next(
                        (c for c in ng if c.tag.split("}")[-1] == "output" and c.attrib.get("name") == out_name),
                        None,
                    )
                    if out_el is not None:
                        img_name = out_el.attrib.get("nodename", "")
                        target_img = next(
                            (c for c in ng if c.tag.split("}")[-1] in ("image", "tiledimage") and c.attrib.get("name") == img_name),
                            None,
                        )
                if target_img is not None:
                    file_inp = next(
                        (c for c in target_img if c.tag.split("}")[-1] == "input" and c.attrib.get("name") == "file"),
                        None,
                    )
                    if file_inp is not None and file_inp.attrib.get("value"):
                        ref = _normalize_asset_ref(file_inp.attrib["value"])
                        zip_key = _resolve_zip_entry(ref, entries) if ref else None
                        if zip_key:
                            asset, avg_hex = _encode_png_texture(
                                entries[zip_key],
                                channel=channel,
                                color_space=default_cs,
                                wrap_s="repeat",
                                wrap_t="repeat",
                                max_texture_dim=max_texture_dim,
                                warnings=warnings,
                            )
                            textures[channel] = asset
                            if channel == "map" and scalars.diffuse_hex is None and avg_hex:
                                scalars.diffuse_hex = avg_hex

    return material_name, shader_type, scalars, textures, uv_transform


def inspect_usdz_bytes(
    data: bytes,
    *,
    max_size_bytes: int = DEFAULT_MAX_USDZ_SIZE_BYTES,
    max_uncompressed_bytes: int = DEFAULT_MAX_USDZ_UNCOMPRESSED_BYTES,
    max_texture_dim: int = DEFAULT_MAX_TEXTURE_DIM,
) -> UsdzInspectionResult:
    """Validate and extract PBR material properties and textures from a .usdz package."""
    sha256, size_bytes, entries = validate_usdz_bytes(
        data,
        max_size_bytes=max_size_bytes,
        max_uncompressed_bytes=max_uncompressed_bytes,
    )

    warnings: list[str] = []
    scalars = ExtractedPbrScalars()
    textures: dict[str, ExtractedTextureAsset] = {}
    material_name = "Material"
    shader_type = "UsdPreviewSurface"
    default_scale_u = 1.0
    default_scale_v = 1.0
    default_rotation_graus = 0.0
    meters_per_unit = 1.0
    found_uv_transform = False

    has_usd_layer = any(
        k.lower().endswith((".usd", ".usda", ".usdc")) for k in entries
    )
    has_mtlx_layer = any(k.lower().endswith(".mtlx") for k in entries)

    if has_usd_layer:
        with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp_dir_str:
            tmp_usdz = Path(tmp_dir_str) / "package.usdz"
            tmp_usdz.write_bytes(data)

            stage = None
            try:
                stage = Usd.Stage.Open(str(tmp_usdz))
                if stage is None:
                    raise UsdzInspectorError(
                        status_code=400,
                        error_code="INVALID_USDZ",
                        message="Não foi possível abrir o stage OpenUSD do arquivo .usdz.",
                    )

                mpu = UsdGeom.GetStageMetersPerUnit(stage)
                if isinstance(mpu, (int, float)) and math.isfinite(mpu) and mpu > 0:
                    meters_per_unit = float(mpu)

                material_name, shader_type, surface_shader = _find_primary_surface_shader(stage)

                # Warn about unsupported procedural MaterialX nodes in the stage
                for prim in stage.Traverse():
                    if prim.IsA(UsdShade.Shader):
                        sid = _read_shader_id(UsdShade.Shader(prim))
                        if any(token in sid.lower() for token in ("noise", "fractal", "voronoi", "cellular")):
                            warnings.append(
                                f"Nó procedural '{sid}' detectado; shaders procedurais sem bake de textura não são reproduzidos integralmente em WebGL."
                            )
                            break

                if surface_shader is not None:
                    is_mtlx = any(
                        tok in shader_type.lower() for tok in ("standard_surface", "open_pbr", "nd_")
                    )
                    input_map = _MATERIALX_INPUTS if is_mtlx else _PREVIEW_SURFACE_INPUTS

                    # Read scalar values
                    diffuse_inp = (
                        surface_shader.GetInput("diffuseColor")
                        or surface_shader.GetInput("base_color")
                        or surface_shader.GetInput("baseColor")
                    )
                    if diffuse_inp and not diffuse_inp.HasConnectedSource() and diffuse_inp.Get() is not None:
                        scalars.diffuse_hex = _rgb_to_hex(diffuse_inp.Get())

                    emissive_inp = (
                        surface_shader.GetInput("emissiveColor")
                        or surface_shader.GetInput("emission_color")
                    )
                    if emissive_inp and not emissive_inp.HasConnectedSource() and emissive_inp.Get() is not None:
                        scalars.emissive_hex = _rgb_to_hex(emissive_inp.Get())

                    rough_inp = (
                        surface_shader.GetInput("roughness")
                        or surface_shader.GetInput("specular_roughness")
                    )
                    if rough_inp and not rough_inp.HasConnectedSource() and rough_inp.Get() is not None:
                        scalars.roughness = _clamp_float(rough_inp.Get(), 0.0, 1.0)

                    metal_inp = (
                        surface_shader.GetInput("metallic")
                        or surface_shader.GetInput("metalness")
                    )
                    if metal_inp and not metal_inp.HasConnectedSource() and metal_inp.Get() is not None:
                        scalars.metalness = _clamp_float(metal_inp.Get(), 0.0, 1.0)

                    coat_inp = (
                        surface_shader.GetInput("clearcoat")
                        or surface_shader.GetInput("coat")
                    )
                    if coat_inp and not coat_inp.HasConnectedSource() and coat_inp.Get() is not None:
                        scalars.clearcoat = _clamp_float(coat_inp.Get(), 0.0, 1.0)

                    coat_rough_inp = (
                        surface_shader.GetInput("clearcoatRoughness")
                        or surface_shader.GetInput("coat_roughness")
                    )
                    if coat_rough_inp and not coat_rough_inp.HasConnectedSource() and coat_rough_inp.Get() is not None:
                        scalars.clearcoat_roughness = _clamp_float(coat_rough_inp.Get(), 0.0, 1.0)

                    ior_inp = surface_shader.GetInput("ior")
                    if ior_inp and not ior_inp.HasConnectedSource() and ior_inp.Get() is not None:
                        scalars.ior = _clamp_float(ior_inp.Get(), 1.0, 3.0)

                    opacity_inp = surface_shader.GetInput("opacity")
                    if opacity_inp and not opacity_inp.HasConnectedSource() and opacity_inp.Get() is not None:
                        scalars.opacity = _clamp_float(opacity_inp.Get(), 0.0, 1.0)

                    # Resolve connected texture maps
                    for input_name, (channel, default_cs) in input_map.items():
                        if channel in textures:
                            continue
                        inp = surface_shader.GetInput(input_name)
                        if not inp or not inp.HasConnectedSource():
                            continue
                        sources = inp.GetConnectedSources()
                        for src_info in sources[0]:
                            tex_shader = _unwrap_connectable(src_info.source)
                            if tex_shader is None:
                                continue
                            asset_ref, wrap_s, wrap_t, explicit_cs, transform = _find_connected_texture_node(
                                tex_shader
                            )
                            if not asset_ref:
                                continue
                            zip_key = _resolve_zip_entry(asset_ref, entries)
                            if zip_key is None:
                                warnings.append(
                                    f"Textura referenciada '{asset_ref}' para o canal '{channel}' não foi encontrada no .usdz."
                                )
                                continue
                            color_space = explicit_cs or default_cs
                            asset, avg_hex = _encode_png_texture(
                                entries[zip_key],
                                channel=channel,
                                color_space=color_space,
                                wrap_s=wrap_s,
                                wrap_t=wrap_t,
                                max_texture_dim=max_texture_dim,
                                warnings=warnings,
                            )
                            textures[channel] = asset
                            if channel == "map" and avg_hex and (
                                scalars.diffuse_hex is None or scalars.diffuse_hex == "#FFFFFF"
                            ):
                                scalars.diffuse_hex = avg_hex
                            if transform is not None and not found_uv_transform:
                                default_scale_u, default_scale_v, default_rotation_graus = transform
                                found_uv_transform = True
                            break
            except UsdzInspectorError:
                if not has_mtlx_layer:
                    raise
            except Exception as exc:
                if not has_mtlx_layer:
                    raise UsdzInspectorError(
                        status_code=400,
                        error_code="INVALID_USDZ",
                        message=f"Erro ao interpretar material OpenUSD no arquivo .usdz: {exc}",
                    ) from exc
            finally:
                if stage is not None:
                    del stage

    if not textures and all(
        getattr(scalars, field_name) is None
        for field_name in (
            "diffuse_hex",
            "roughness",
            "metalness",
            "clearcoat",
            "clearcoat_roughness",
            "ior",
            "opacity",
            "emissive_hex",
        )
    ):
        # Try standalone .mtlx XML inside the .usdz if USD stage had no connected shaders
        mtlx_name, mtlx_shader, mtlx_scalars, mtlx_textures, mtlx_xform = _extract_from_mtlx_xml(
            entries,
            max_texture_dim=max_texture_dim,
            warnings=warnings,
        )
        if mtlx_textures or mtlx_scalars.diffuse_hex is not None or mtlx_scalars.roughness is not None:
            material_name = mtlx_name
            shader_type = mtlx_shader
            scalars = mtlx_scalars
            textures = mtlx_textures
            default_scale_u, default_scale_v, default_rotation_graus = mtlx_xform

    has_any_scalar = any(
        getattr(scalars, field_name) is not None
        for field_name in (
            "diffuse_hex",
            "roughness",
            "metalness",
            "clearcoat",
            "clearcoat_roughness",
            "ior",
            "opacity",
            "emissive_hex",
        )
    )
    if not textures and not has_any_scalar:
        raise UsdzInspectorError(
            status_code=400,
            error_code="INVALID_USDZ",
            message=(
                "Nenhum material PBR válido (UsdPreviewSurface ou MaterialX com parâmetros/texturas) "
                "foi encontrado no arquivo .usdz."
            ),
        )

    orm_asset = _pack_orm_texture(textures)
    if orm_asset is not None:
        textures["ormMap"] = orm_asset

    preview_asset = _create_preview_asset(textures, scalars.diffuse_hex)

    # Physical tile size in mm (default 1000mm = 1m tile when metersPerUnit is 1.0, or scaled gently)
    tile_mm = 1000.0 if meters_per_unit >= 0.5 else 500.0

    return UsdzInspectionResult(
        sha256=sha256,
        tamanho_bytes=size_bytes,
        shader_type=shader_type,
        material_name=material_name,
        tile_width_mm=tile_mm,
        tile_height_mm=tile_mm,
        default_scale_u=default_scale_u,
        default_scale_v=default_scale_v,
        default_rotation_graus=default_rotation_graus,
        scalars=scalars,
        textures=textures,
        preview_asset=preview_asset,
        warnings=warnings,
    )
