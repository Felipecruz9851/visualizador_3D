"""Pydantic v2 schemas for the standardized finishes catalog (acabamentos)."""

from datetime import datetime
from enum import StrEnum
from typing import Annotated, Literal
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

    @model_validator(mode="after")
    def _reject_null_required_scalars(self) -> "AcabamentoUpdateRequest":
        """Reject explicit null on non-nullable update fields per OpenAPI contract."""
        for field_name in ("codigo_acabamento", "descricao", "cor_hex"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"O campo '{field_name}' não pode ser nulo.")
        return self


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
