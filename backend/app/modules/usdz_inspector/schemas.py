"""ORM- and HTTP-agnostic DTOs and domain exceptions for .usdz material inspection."""

from dataclasses import dataclass, field
from typing import Any, Literal

TextureColorSpace = Literal["srgb", "linear"]
TextureWrapMode = Literal["repeat", "clamp", "mirror"]


class UsdzInspectorError(Exception):
    """Domain error raised when .usdz validation or PBR material extraction fails."""

    def __init__(
        self,
        status_code: int,
        error_code: str,
        message: str,
        details: list[dict[str, Any]] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.error_code = error_code
        self.message = message
        self.details = details


@dataclass
class ExtractedTextureAsset:
    """Single normalized PBR texture map extracted from a .usdz archive."""

    channel: str
    filename: str
    content_bytes: bytes
    mime_type: str
    width: int
    height: int
    color_space: TextureColorSpace
    wrap_s: TextureWrapMode = "repeat"
    wrap_t: TextureWrapMode = "repeat"


@dataclass
class ExtractedPbrScalars:
    """Scalar PBR material properties extracted from UsdPreviewSurface or MaterialX."""

    diffuse_hex: str | None = None
    roughness: float | None = None
    metalness: float | None = None
    clearcoat: float | None = None
    clearcoat_roughness: float | None = None
    ior: float | None = None
    opacity: float | None = None
    emissive_hex: str | None = None


@dataclass
class UsdzInspectionResult:
    """Complete deterministic PBR extraction result for a .usdz material package."""

    sha256: str
    tamanho_bytes: int
    shader_type: str
    material_name: str
    tile_width_mm: float
    tile_height_mm: float
    default_scale_u: float
    default_scale_v: float
    default_rotation_graus: float
    scalars: ExtractedPbrScalars
    textures: dict[str, ExtractedTextureAsset] = field(default_factory=dict)
    preview_asset: ExtractedTextureAsset | None = None
    warnings: list[str] = field(default_factory=list)
