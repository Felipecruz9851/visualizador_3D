"""Pydantic v2 request and response schemas for the ambientes configurator domain."""

import math
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from app.modules.modelos.schemas import UnidadeMedida, blank_to_none
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

SalaModo = Literal["livre", "retangular", "em_l", "chanfrada", "personalizada"]


def _decimal_to_float(value: Any) -> float:
    if value is None:
        return 0.0
    if isinstance(value, Decimal):
        return float(value)
    return float(value)


class ParedeSegmentoSchema(BaseModel):
    """Architectural wall segment in XZ plane (meters)."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    id: str = Field(min_length=1, max_length=64)
    x1: float = Field(ge=-100.0, le=100.0)
    z1: float = Field(ge=-100.0, le=100.0)
    x2: float = Field(ge=-100.0, le=100.0)
    z2: float = Field(ge=-100.0, le=100.0)
    altura_m: float = Field(default=2.8, ge=0.5, le=12.0)
    espessura_m: float = Field(default=0.15, ge=0.05, le=1.0)
    snap_habilitado: bool = True

    @model_validator(mode="after")
    def _validate_segment_length(self) -> "ParedeSegmentoSchema":
        length = math.hypot(self.x2 - self.x1, self.z2 - self.z1)
        if length < 0.1:
            raise ValueError("Segmento de parede deve ter comprimento mínimo de 0.1 m.")
        return self


class SalaConfigSchema(BaseModel):
    """Room environment configuration (studio floor + optional walls)."""

    model_config = ConfigDict(extra="forbid")

    modo: SalaModo = "livre"
    largura_m: float = Field(default=6.0, ge=1.0, le=50.0)
    profundidade_m: float = Field(default=5.0, ge=1.0, le=50.0)
    altura_parede_m: float = Field(default=2.8, ge=0.5, le=12.0)
    mostrar_paredes: bool = False
    paredes: list[ParedeSegmentoSchema] = Field(default_factory=list, max_length=64)


class SnapConfigSchema(BaseModel):
    """Snap and collision preferences for a configurator environment."""

    model_config = ConfigDict(extra="forbid")

    habilitado: bool = True
    distancia_m: float = Field(default=0.28, ge=0.02, le=2.0)
    auto_alinhar_rotacao: bool = True
    evitar_colisao: bool = True
    passo_rotacao_graus: float = Field(default=15.0, ge=1.0, le=90.0)


class AmbienteItemUpsertInput(BaseModel):
    """Item placement input for PUT /api/v1/ambientes/{ambiente_id}/cena."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    id: UUID | None = None
    modelo_id: UUID
    rotulo: str | None = Field(default=None, max_length=120)
    pos_x: float = Field(default=0.0, ge=-1000.0, le=1000.0)
    pos_y: float = Field(default=0.0, ge=-100.0, le=100.0)
    pos_z: float = Field(default=0.0, ge=-1000.0, le=1000.0)
    rot_y_graus: float = Field(default=0.0, ge=-360.0, le=360.0)
    travado: bool = False
    ordem_exibicao: int = Field(default=0, ge=0)

    @field_validator("rotulo", mode="before")
    @classmethod
    def _normalize_rotulo(cls, value: Any) -> Any:
        return blank_to_none(value)


class AmbienteItemResponse(BaseModel):
    """Serialized positioned item inside an Ambiente3D."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: UUID
    ambiente_id: UUID
    modelo_id: UUID
    rotulo: str | None = None
    pos_x: float
    pos_y: float
    pos_z: float
    rot_y_graus: float
    travado: bool
    ordem_exibicao: int = Field(ge=0)
    created_at: datetime
    updated_at: datetime

    @field_validator("pos_x", "pos_y", "pos_z", "rot_y_graus", mode="before")
    @classmethod
    def _coerce_numeric(cls, value: Any) -> float:
        return _decimal_to_float(value)


class AmbienteCreateRequest(BaseModel):
    """Payload for POST /api/v1/ambientes."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    nome: str = Field(min_length=1, max_length=200)
    descricao: str | None = Field(default=None, max_length=2000)
    unidade_exibicao: UnidadeMedida = UnidadeMedida.CM
    sala_config: SalaConfigSchema = Field(default_factory=SalaConfigSchema)
    snap_config: SnapConfigSchema = Field(default_factory=SnapConfigSchema)
    itens: list[AmbienteItemUpsertInput] = Field(default_factory=list, max_length=200)

    @field_validator("descricao", mode="before")
    @classmethod
    def _normalize_desc(cls, value: Any) -> Any:
        return blank_to_none(value)


class AmbienteUpdateRequest(BaseModel):
    """Payload for PATCH /api/v1/ambientes/{ambiente_id}."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    nome: str | None = Field(default=None, min_length=1, max_length=200)
    descricao: str | None = Field(default=None, max_length=2000)
    unidade_exibicao: UnidadeMedida | None = None

    @field_validator("descricao", mode="before")
    @classmethod
    def _normalize_desc(cls, value: Any) -> Any:
        return blank_to_none(value)

    @field_validator("nome", "unidade_exibicao", mode="before")
    @classmethod
    def _reject_null_required(cls, value: Any) -> Any:
        if value is None:
            raise ValueError("Campo não pode ser nulo.")
        return value


class AmbienteCenaSyncRequest(BaseModel):
    """Atomic scene sync payload for PUT /api/v1/ambientes/{ambiente_id}/cena."""

    model_config = ConfigDict(extra="forbid")

    unidade_exibicao: UnidadeMedida | None = None
    sala_config: SalaConfigSchema
    snap_config: SnapConfigSchema
    itens: list[AmbienteItemUpsertInput] = Field(default_factory=list, max_length=200)


class AmbienteResponse(BaseModel):
    """Serialized Ambiente3D summary."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: UUID
    nome: str
    descricao: str | None = None
    unidade_exibicao: UnidadeMedida
    sala_config: SalaConfigSchema
    snap_config: SnapConfigSchema
    total_itens: int = Field(ge=0)
    created_at: datetime
    updated_at: datetime


class AmbienteDetailResponse(BaseModel):
    """Ambiente3D paired with its ordered placed items."""

    model_config = ConfigDict(extra="forbid")

    ambiente: AmbienteResponse
    itens: list[AmbienteItemResponse]


class AmbienteListResponse(BaseModel):
    """Paginated list of saved configurator environments."""

    model_config = ConfigDict(extra="forbid")

    items: list[AmbienteResponse]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)


def build_ambiente_response(ambiente: Any, *, total_itens: int | None = None) -> AmbienteResponse:
    """Build AmbienteResponse from ORM Ambiente3D."""
    resolved_total = (
        total_itens
        if total_itens is not None
        else len(getattr(ambiente, "itens", []) or [])
    )
    return AmbienteResponse(
        id=ambiente.id,
        nome=ambiente.nome,
        descricao=ambiente.descricao,
        unidade_exibicao=UnidadeMedida(ambiente.unidade_exibicao),
        sala_config=SalaConfigSchema.model_validate(ambiente.sala_config),
        snap_config=SnapConfigSchema.model_validate(ambiente.snap_config),
        total_itens=resolved_total,
        created_at=ambiente.created_at,
        updated_at=ambiente.updated_at,
    )
