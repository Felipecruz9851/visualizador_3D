"""Pydantic v2 schemas for the standardized finishes catalog (acabamentos)."""

from datetime import datetime
from enum import StrEnum
from typing import Annotated, Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class CategoriaAcabamento(StrEnum):
    """Canonical finish categories matching data-model.md §3.2 and openapi.yaml."""

    MADEIRA = "madeira"
    LACA = "laca"
    PINTURA_ELETROSTATICA = "pintura_eletrostatica"
    TECIDO = "tecido"


class BrilhoLaca(StrEnum):
    """Allowed gloss values for laca finishes."""

    FOSCO = "fosco"
    ACETINADO = "acetinado"
    BRILHO = "brilho"


class TexturaPintura(StrEnum):
    """Allowed texture values for pintura_eletrostatica finishes."""

    LISA = "lisa"
    MICROTEXTURIZADA = "microtexturizada"


class ParametrosVisuais(BaseModel):
    """Optional PBR visual hints stored in acabamentos.parametros_visuais."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)

    roughness: float | None = Field(default=None, ge=0.0, le=1.0)
    metalness: float | None = Field(default=None, ge=0.0, le=1.0)
    grain_contrast: float | None = Field(default=None, ge=0.0, le=1.0)


class _AcabamentoCreateBase(BaseModel):
    """Common validated fields shared by all discriminated AcabamentoCreateRequest variants."""

    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        allow_inf_nan=False,
    )

    codigo_acabamento: str = Field(
        min_length=1,
        max_length=64,
        pattern=r"^[A-Za-z0-9._-]+$",
    )
    descricao: str = Field(min_length=1, max_length=255)
    cor_hex: str = Field(pattern=r"^#[0-9A-Fa-f]{6}$")
    parametros_visuais: ParametrosVisuais | None = None
    rotacao_padrao_graus: float = Field(default=0.0, ge=-180.0, le=180.0)


class AcabamentoMadeiraCreate(_AcabamentoCreateBase):
    """Create payload for categoria='madeira' (requires acabamentos.codigo_lamina)."""

    categoria: Literal[CategoriaAcabamento.MADEIRA]
    codigo_lamina: str = Field(min_length=1, max_length=64)


class AcabamentoLacaCreate(_AcabamentoCreateBase):
    """Create payload for categoria='laca' (requires cor_codigo and brilho)."""

    categoria: Literal[CategoriaAcabamento.LACA]
    cor_codigo: str = Field(min_length=1, max_length=64)
    brilho: BrilhoLaca


class AcabamentoPinturaCreate(_AcabamentoCreateBase):
    """Create payload for categoria='pintura_eletrostatica' (requires cor_codigo and textura)."""

    categoria: Literal[CategoriaAcabamento.PINTURA_ELETROSTATICA]
    cor_codigo: str = Field(min_length=1, max_length=64)
    textura: TexturaPintura


class AcabamentoTecidoCreate(_AcabamentoCreateBase):
    """Create payload for categoria='tecido' (requires acabamentos.codigo_tecido)."""

    categoria: Literal[CategoriaAcabamento.TECIDO]
    codigo_tecido: str = Field(min_length=1, max_length=64)


AcabamentoCreateRequest = Annotated[
    AcabamentoMadeiraCreate
    | AcabamentoLacaCreate
    | AcabamentoPinturaCreate
    | AcabamentoTecidoCreate,
    Field(discriminator="categoria"),
]


class AcabamentoUpdateRequest(BaseModel):
    """Partial update payload for acabamentos; categoria is immutable and rejected via extra='forbid'."""

    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        allow_inf_nan=False,
    )

    codigo_acabamento: str | None = Field(
        default=None,
        min_length=1,
        max_length=64,
        pattern=r"^[A-Za-z0-9._-]+$",
    )
    descricao: str | None = Field(default=None, min_length=1, max_length=255)
    cor_hex: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    codigo_lamina: str | None = Field(default=None, min_length=1, max_length=64)
    cor_codigo: str | None = Field(default=None, min_length=1, max_length=64)
    brilho: BrilhoLaca | None = None
    textura: TexturaPintura | None = None
    codigo_tecido: str | None = Field(default=None, min_length=1, max_length=64)
    parametros_visuais: ParametrosVisuais | None = None
    rotacao_padrao_graus: float | None = Field(default=None, ge=-180.0, le=180.0)

    @model_validator(mode="after")
    def _reject_null_required_scalars(self) -> "AcabamentoUpdateRequest":
        """Reject explicit null on non-nullable update fields per OpenAPI contract."""
        for field_name in ("codigo_acabamento", "descricao", "cor_hex", "rotacao_padrao_graus"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"O campo '{field_name}' não pode ser nulo.")
        return self


class MaterialPbrMapAsset(BaseModel):
    """Single extracted PBR texture map served for an Acabamento with USDZ material."""

    model_config = ConfigDict(extra="forbid")

    url: str
    mime_type: str = "image/png"
    width: int = Field(ge=1)
    height: int = Field(ge=1)
    color_space: Literal["srgb", "linear"]
    wrap_s: Literal["repeat", "clamp", "mirror"] = "repeat"
    wrap_t: Literal["repeat", "clamp", "mirror"] = "repeat"


class MaterialPbrScalars(BaseModel):
    """Scalar PBR values extracted from the .usdz material."""

    model_config = ConfigDict(extra="forbid")

    diffuse_hex: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    roughness: float | None = Field(default=None, ge=0.0, le=1.0)
    metalness: float | None = Field(default=None, ge=0.0, le=1.0)
    clearcoat: float | None = Field(default=None, ge=0.0, le=1.0)
    clearcoat_roughness: float | None = Field(default=None, ge=0.0, le=1.0)
    ior: float | None = Field(default=None, ge=1.0, le=3.0)
    opacity: float | None = Field(default=None, ge=0.0, le=1.0)
    emissive_hex: str | None = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")


class MaterialPbrSummary(BaseModel):
    """Normalized PBR material manifest exposed on AcabamentoSummary/Response."""

    model_config = ConfigDict(extra="forbid")

    shader_type: str
    material_name: str
    tile_width_mm: float = Field(gt=0.0)
    tile_height_mm: float = Field(gt=0.0)
    default_scale_u: float = Field(gt=0.0)
    default_scale_v: float = Field(gt=0.0)
    default_rotation_graus: float = Field(ge=-180.0, le=180.0)
    scalars: MaterialPbrScalars = Field(default_factory=MaterialPbrScalars)
    maps: dict[str, MaterialPbrMapAsset] = Field(default_factory=dict)
    warnings: list[str] = Field(default_factory=list)


def build_material_pbr_fields(acabamento: Any) -> dict[str, Any]:
    """Build cache-busted USDZ metadata and MaterialPbrSummary from an ORM Acabamento."""
    manifest = getattr(acabamento, "material_pbr_manifest", None)
    versao = int(getattr(acabamento, "material_usdz_versao", 0) or 0)
    sha256 = getattr(acabamento, "material_usdz_sha256", None) or ""
    storage_key = getattr(acabamento, "material_usdz_storage_key", None)

    if not storage_key or not isinstance(manifest, dict) or versao <= 0:
        return {
            "possui_material_usdz": False,
            "material_usdz_nome_original": None,
            "material_usdz_tamanho_bytes": None,
            "material_usdz_versao": versao,
            "material_preview_url": None,
            "material_pbr": None,
        }

    hash_prefix = sha256[:8]
    query_suffix = f"?v={versao}&h={hash_prefix}" if hash_prefix else f"?v={versao}"
    base_url = f"/api/v1/acabamentos/{acabamento.id}/material-assets"

    preview_filename = manifest.get("preview_filename")
    preview_url = f"{base_url}/{preview_filename}{query_suffix}" if preview_filename else None

    maps_out: dict[str, MaterialPbrMapAsset] = {}
    raw_maps = manifest.get("maps") or {}
    if isinstance(raw_maps, dict):
        for channel, entry in raw_maps.items():
            if not isinstance(entry, dict) or not entry.get("filename"):
                continue
            maps_out[channel] = MaterialPbrMapAsset(
                url=f"{base_url}/{entry['filename']}{query_suffix}",
                mime_type=str(entry.get("mime_type", "image/png")),
                width=int(entry.get("width", 1)),
                height=int(entry.get("height", 1)),
                color_space=entry.get("color_space", "linear"),
                wrap_s=entry.get("wrap_s", "repeat"),
                wrap_t=entry.get("wrap_t", "repeat"),
            )

    scalars_raw = manifest.get("scalars") or {}
    scalars = MaterialPbrScalars.model_validate(scalars_raw) if isinstance(scalars_raw, dict) else MaterialPbrScalars()

    material_pbr = MaterialPbrSummary(
        shader_type=str(manifest.get("shader_type", "UsdPreviewSurface")),
        material_name=str(manifest.get("material_name", "Material")),
        tile_width_mm=float(manifest.get("tile_width_mm", 1000.0)),
        tile_height_mm=float(manifest.get("tile_height_mm", 1000.0)),
        default_scale_u=float(manifest.get("default_scale_u", 1.0)),
        default_scale_v=float(manifest.get("default_scale_v", 1.0)),
        default_rotation_graus=float(manifest.get("default_rotation_graus", 0.0)),
        scalars=scalars,
        maps=maps_out,
        warnings=[str(w) for w in (manifest.get("warnings") or [])],
    )

    return {
        "possui_material_usdz": True,
        "material_usdz_nome_original": getattr(acabamento, "material_usdz_nome_original", None),
        "material_usdz_tamanho_bytes": getattr(acabamento, "material_usdz_tamanho_bytes", None),
        "material_usdz_versao": versao,
        "material_preview_url": preview_url,
        "material_pbr": material_pbr,
    }


class AcabamentoSummary(BaseModel):
    """Embedded finish summary returned inside PecaAtributosResponse."""

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    codigo_acabamento: str
    categoria: CategoriaAcabamento
    descricao: str
    cor_hex: str
    codigo_lamina: str | None = None
    cor_codigo: str | None = None
    brilho: BrilhoLaca | None = None
    textura: TexturaPintura | None = None
    codigo_tecido: str | None = None
    parametros_visuais: ParametrosVisuais | None = None
    rotacao_padrao_graus: float = Field(default=0.0, ge=-180.0, le=180.0)
    possui_material_usdz: bool = False
    material_usdz_nome_original: str | None = None
    material_usdz_tamanho_bytes: int | None = None
    material_usdz_versao: int = Field(default=0, ge=0)
    material_preview_url: str | None = None
    material_pbr: MaterialPbrSummary | None = None

    @classmethod
    def from_orm_model(cls, acabamento: Any) -> "AcabamentoSummary":
        """Build AcabamentoSummary from an ORM Acabamento instance including USDZ PBR manifest."""
        usdz_fields = build_material_pbr_fields(acabamento)
        return cls(
            id=acabamento.id,
            codigo_acabamento=acabamento.codigo_acabamento,
            categoria=CategoriaAcabamento(acabamento.categoria),
            descricao=acabamento.descricao,
            cor_hex=acabamento.cor_hex,
            codigo_lamina=acabamento.codigo_lamina,
            cor_codigo=acabamento.cor_codigo,
            brilho=BrilhoLaca(acabamento.brilho) if acabamento.brilho is not None else None,
            textura=TexturaPintura(acabamento.textura) if acabamento.textura is not None else None,
            codigo_tecido=acabamento.codigo_tecido,
            parametros_visuais=(
                ParametrosVisuais.model_validate(acabamento.parametros_visuais)
                if acabamento.parametros_visuais is not None
                else None
            ),
            rotacao_padrao_graus=float(getattr(acabamento, "rotacao_padrao_graus", 0.0) or 0.0),
            **usdz_fields,
        )


class AcabamentoResponse(AcabamentoSummary):
    """Full finish response including linked parts count and audit timestamps."""

    pecas_vinculadas_count: int = Field(ge=0)
    created_at: datetime
    updated_at: datetime


class AcabamentoListResponse(BaseModel):
    """Paginated finish catalog listing response."""

    model_config = ConfigDict(extra="forbid")

    items: list[AcabamentoResponse]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)
