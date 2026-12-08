"""Pydantic v2 schemas for subconjuntos_3d, pecas_3d, and peca_atributos_3d."""

from datetime import datetime
from enum import StrEnum
from typing import Annotated, Any, Literal
from uuid import UUID

from app.modules.acabamentos.schemas import AcabamentoSummary, CategoriaAcabamento
from app.modules.pecas.models import Peca3D, Subconjunto3D
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, model_validator


class StatusConciliacao(StrEnum):
    """Lifecycle status of a part across .glb captures and manual curation."""

    ATIVA = "ativa"
    PENDENTE_REVISAO = "pendente_revisao"
    AUSENTE_NO_3D = "ausente_no_3d"
    IGNORADA = "ignorada"


class StatusConciliacaoManual(StrEnum):
    """Manual reconciliation statuses allowed in PATCH /pecas/{peca_id}."""

    ATIVA = "ativa"
    IGNORADA = "ignorada"


class SentidoVeio(StrEnum):
    """Physical wood-grain orientation relative to part geometry."""

    COMPRIMENTO = "comprimento"
    LARGURA = "largura"
    NAO_APLICA = "nao_aplica"


class SentidoTrama(StrEnum):
    """Physical fabric weave orientation relative to part geometry."""

    PADRAO = "padrao"
    ROTACIONADO_90 = "rotacionado_90"


def _blank_to_none(value: Any) -> Any:
    """Normalize blank or whitespace-only optional strings to None before validation."""
    if isinstance(value, str):
        stripped = value.strip()
        return None if stripped == "" else stripped
    return value


NullableShortCode = Annotated[str | None, BeforeValidator(_blank_to_none)]
NullableText = Annotated[str | None, BeforeValidator(_blank_to_none)]


class PecaCreateRequest(BaseModel):
    """Create payload for logical parts (node_name_3d=null) or active .glb node linking."""

    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        allow_inf_nan=False,
    )

    rotulo_exibicao: str = Field(min_length=1, max_length=200)
    node_name_3d: str | None = Field(default=None, min_length=1, max_length=255)
    subconjunto_id: UUID | None = None
    codigo_peca_externo: NullableShortCode = Field(default=None, max_length=100)
    dim_x: float = Field(default=0.0, ge=0.0, le=99_999_999.9999)
    dim_y: float = Field(default=0.0, ge=0.0, le=99_999_999.9999)
    dim_z: float = Field(default=0.0, ge=0.0, le=99_999_999.9999)
    visivel_padrao: bool = True
    observacoes: NullableText = Field(default=None, max_length=2000)


class PecaUpdateRequest(BaseModel):
    """Partial update payload for pecas_3d metadata, visibility, and status transitions."""

    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        allow_inf_nan=False,
    )

    rotulo_exibicao: str | None = Field(default=None, min_length=1, max_length=200)
    node_name_3d: str | None = Field(default=None, min_length=1, max_length=255)
    subconjunto_id: UUID | None = None
    codigo_peca_externo: NullableShortCode = Field(default=None, max_length=100)
    dim_x: float | None = Field(default=None, ge=0.0, le=99_999_999.9999)
    dim_y: float | None = Field(default=None, ge=0.0, le=99_999_999.9999)
    dim_z: float | None = Field(default=None, ge=0.0, le=99_999_999.9999)
    visivel_padrao: bool | None = None
    status_conciliacao: StatusConciliacaoManual | None = None
    observacoes: NullableText = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def _reject_null_non_nullable_fields(self) -> "PecaUpdateRequest":
        """Reject explicit null on non-nullable fields per OpenAPI contract."""
        non_nullable = (
            "rotulo_exibicao",
            "dim_x",
            "dim_y",
            "dim_z",
            "visivel_padrao",
            "status_conciliacao",
        )
        for field_name in non_nullable:
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"O campo '{field_name}' não pode ser nulo.")
        return self


class PecaAtributosUpsertRequest(BaseModel):
    """Payload to link a catalog finish and grain/weave orientation to a part."""

    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        allow_inf_nan=False,
    )

    acabamento_id: UUID
    sentido_veio: SentidoVeio | None = None
    angulo_veio_graus: float | None = Field(default=None, ge=-180.0, le=180.0)
    sentido_trama: SentidoTrama | None = None
    escala_textura_u: float = Field(default=1.0, ge=0.05, le=100.0)
    escala_textura_v: float = Field(default=1.0, ge=0.05, le=100.0)
    rotacao_textura_graus: float = Field(default=0.0, ge=-180.0, le=180.0)
    usar_projecao_planar: bool = False
    observacao_visual: NullableText = Field(default=None, max_length=255)


class PecaAtributosBatchUpsertRequest(BaseModel):
    """Payload to apply a catalog finish and orientation to multiple parts and/or subconjuntos."""

    model_config = ConfigDict(
        extra="forbid",
        str_strip_whitespace=True,
        allow_inf_nan=False,
    )

    peca_ids: list[UUID] = Field(default_factory=list)
    subconjunto_ids: list[UUID] = Field(default_factory=list)
    acabamento_id: UUID
    sentido_veio: SentidoVeio | None = None
    angulo_veio_graus: float | None = Field(default=None, ge=-180.0, le=180.0)
    sentido_trama: SentidoTrama | None = None
    escala_textura_u: float = Field(default=1.0, ge=0.05, le=100.0)
    escala_textura_v: float = Field(default=1.0, ge=0.05, le=100.0)
    rotacao_textura_graus: float = Field(default=0.0, ge=-180.0, le=180.0)
    usar_projecao_planar: bool = False
    observacao_visual: NullableText = Field(default=None, max_length=255)

    @model_validator(mode="after")
    def _require_at_least_one_target(self) -> "PecaAtributosBatchUpsertRequest":
        if not self.peca_ids and not self.subconjunto_ids:
            raise ValueError("Informe ao menos uma peça ou subconjunto para aplicação em lote.")
        return self


class PecaAtributosBatchDeleteRequest(BaseModel):
    """Payload to remove linked finishes from multiple parts and/or subconjuntos."""

    model_config = ConfigDict(extra="forbid")

    peca_ids: list[UUID] = Field(default_factory=list)
    subconjunto_ids: list[UUID] = Field(default_factory=list)

    @model_validator(mode="after")
    def _require_at_least_one_target(self) -> "PecaAtributosBatchDeleteRequest":
        if not self.peca_ids and not self.subconjunto_ids:
            raise ValueError("Informe ao menos uma peça ou subconjunto para remoção em lote.")
        return self


class PecaAtributosResponse(BaseModel):
    """Serialized presentation attributes attached to a Peca3D."""

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    peca_id: UUID
    acabamento_id: UUID
    acabamento: AcabamentoSummary
    sentido_veio: SentidoVeio | None = None
    angulo_veio_graus: float | None = None
    sentido_trama: SentidoTrama | None = None
    escala_textura_u: float = 1.0
    escala_textura_v: float = 1.0
    rotacao_textura_graus: float = 0.0
    usar_projecao_planar: bool = False
    observacao_visual: str | None = None
    updated_at: datetime

    @classmethod
    def from_orm_model(cls, atributos: Any) -> "PecaAtributosResponse":
        """Build PecaAtributosResponse including USDZ PBR manifest and UV transform fields."""
        return cls(
            id=atributos.id,
            peca_id=atributos.peca_id,
            acabamento_id=atributos.acabamento_id,
            acabamento=AcabamentoSummary.from_orm_model(atributos.acabamento),
            sentido_veio=(
                SentidoVeio(atributos.sentido_veio)
                if atributos.sentido_veio is not None
                else None
            ),
            angulo_veio_graus=(
                float(atributos.angulo_veio_graus)
                if atributos.angulo_veio_graus is not None
                else None
            ),
            sentido_trama=(
                SentidoTrama(atributos.sentido_trama)
                if atributos.sentido_trama is not None
                else None
            ),
            escala_textura_u=float(getattr(atributos, "escala_textura_u", 1.0) or 1.0),
            escala_textura_v=float(getattr(atributos, "escala_textura_v", 1.0) or 1.0),
            rotacao_textura_graus=float(getattr(atributos, "rotacao_textura_graus", 0.0) or 0.0),
            usar_projecao_planar=bool(getattr(atributos, "usar_projecao_planar", False)),
            observacao_visual=atributos.observacao_visual,
            updated_at=atributos.updated_at,
        )


class PecaResponse(BaseModel):
    """Complete part representation with Numeric->float dimensions and gray-fallback flag."""

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    modelo_id: UUID
    subconjunto_id: UUID | None = None
    subconjunto_nome: str | None = None
    node_name_3d: str | None = None
    node_path_3d: str | None = None
    rotulo_exibicao: str
    codigo_peca_externo: str | None = None
    dim_x: float = Field(ge=0.0, le=99_999_999.9999)
    dim_y: float = Field(ge=0.0, le=99_999_999.9999)
    dim_z: float = Field(ge=0.0, le=99_999_999.9999)
    tem_material_glb: bool
    usa_cor_padrao_cinza: bool
    cor_padrao_hex: Literal["#9CA3AF"] = "#9CA3AF"
    visivel_padrao: bool
    status_conciliacao: StatusConciliacao
    observacoes: str | None = None
    ordem_exibicao: int = Field(ge=0)
    atributos: PecaAtributosResponse | None = None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_orm_model(cls, peca: Peca3D) -> "PecaResponse":
        """Build PecaResponse from an ORM Peca3D instance including derived visual fields."""
        atributos_resp = (
            PecaAtributosResponse.from_orm_model(peca.atributos)
            if peca.atributos is not None
            else None
        )
        return cls(
            id=peca.id,
            modelo_id=peca.modelo_id,
            subconjunto_id=peca.subconjunto_id,
            subconjunto_nome=peca.subconjunto.nome if peca.subconjunto is not None else None,
            node_name_3d=peca.node_name_3d,
            node_path_3d=peca.node_path_3d,
            rotulo_exibicao=peca.rotulo_exibicao,
            codigo_peca_externo=peca.codigo_peca_externo,
            dim_x=float(peca.dim_x),
            dim_y=float(peca.dim_y),
            dim_z=float(peca.dim_z),
            tem_material_glb=peca.tem_material_glb,
            usa_cor_padrao_cinza=(not peca.tem_material_glb) and (atributos_resp is None),
            cor_padrao_hex="#9CA3AF",
            visivel_padrao=peca.visivel_padrao,
            status_conciliacao=StatusConciliacao(peca.status_conciliacao),
            observacoes=peca.observacoes,
            ordem_exibicao=peca.ordem_exibicao,
            atributos=atributos_resp,
            created_at=peca.created_at,
            updated_at=peca.updated_at,
        )


class PecaListResponse(BaseModel):
    """List response for parts belonging to a Modelo3D."""

    model_config = ConfigDict(extra="forbid")

    items: list[PecaResponse]
    total: int = Field(ge=0)


class PecaAtributosBatchResponse(BaseModel):
    """Batch response containing updated parts after applying or removing finishes."""

    model_config = ConfigDict(extra="forbid")

    total_atualizadas: int = Field(ge=0)
    pecas: list[PecaResponse]


class RegrasAcabamentoSubconjuntoSchema(BaseModel):
    """Allowed/banned finish categories and IDs scoped to a Subconjunto3D."""

    model_config = ConfigDict(extra="forbid")

    categorias_permitidas: list[CategoriaAcabamento] = Field(default_factory=list)
    acabamentos_permitidos_ids: list[UUID] = Field(default_factory=list)
    categorias_banidas: list[CategoriaAcabamento] = Field(default_factory=list)
    acabamentos_banidos_ids: list[UUID] = Field(default_factory=list)

    @model_validator(mode="after")
    def _dedupe_preserving_order(self) -> "RegrasAcabamentoSubconjuntoSchema":
        self.categorias_permitidas = list(dict.fromkeys(self.categorias_permitidas))
        self.acabamentos_permitidos_ids = list(dict.fromkeys(self.acabamentos_permitidos_ids))
        self.categorias_banidas = list(dict.fromkeys(self.categorias_banidas))
        self.acabamentos_banidos_ids = list(dict.fromkeys(self.acabamentos_banidos_ids))
        return self

    def is_empty(self) -> bool:
        return not (
            self.categorias_permitidas
            or self.acabamentos_permitidos_ids
            or self.categorias_banidas
            or self.acabamentos_banidos_ids
        )


class SubconjuntoCreateRequest(BaseModel):
    """Create payload for a named Subconjunto3D and its initial member parts."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    nome: str = Field(min_length=1, max_length=120)
    descricao: NullableText = Field(default=None, max_length=500)
    peca_ids: list[UUID] = Field(default_factory=list)
    regras_acabamento: RegrasAcabamentoSubconjuntoSchema | None = None


class SubconjuntoUpdateRequest(BaseModel):
    """Partial update payload for a Subconjunto3D (rename, description, or member swap)."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    nome: str | None = Field(default=None, min_length=1, max_length=120)
    descricao: NullableText = Field(default=None, max_length=500)
    peca_ids: list[UUID] | None = None
    regras_acabamento: RegrasAcabamentoSubconjuntoSchema | None = None

    @model_validator(mode="after")
    def _reject_null_non_nullable_fields(self) -> "SubconjuntoUpdateRequest":
        for field_name in ("nome", "peca_ids"):
            if field_name in self.model_fields_set and getattr(self, field_name) is None:
                raise ValueError(f"O campo '{field_name}' não pode ser nulo.")
        return self


class SubconjuntoResponse(BaseModel):
    """Serialized Subconjunto3D with ordered member part IDs."""

    model_config = ConfigDict(from_attributes=True, extra="forbid")

    id: UUID
    modelo_id: UUID
    nome: str
    descricao: str | None = None
    ordem_exibicao: int = Field(ge=0)
    total_pecas: int = Field(ge=0)
    peca_ids: list[UUID]
    regras_acabamento: RegrasAcabamentoSubconjuntoSchema | None = None
    created_at: datetime
    updated_at: datetime

    @classmethod
    def from_orm_model(cls, subconjunto: Subconjunto3D) -> "SubconjuntoResponse":
        """Build SubconjuntoResponse from an ORM Subconjunto3D instance."""
        ordered_pecas = sorted(
            subconjunto.pecas,
            key=lambda p: (p.ordem_exibicao, p.rotulo_exibicao, str(p.id)),
        )
        raw_regras = getattr(subconjunto, "regras_acabamento", None)
        regras = (
            RegrasAcabamentoSubconjuntoSchema.model_validate(raw_regras)
            if raw_regras is not None
            else None
        )
        return cls(
            id=subconjunto.id,
            modelo_id=subconjunto.modelo_id,
            nome=subconjunto.nome,
            descricao=subconjunto.descricao,
            ordem_exibicao=subconjunto.ordem_exibicao,
            total_pecas=len(ordered_pecas),
            peca_ids=[peca.id for peca in ordered_pecas],
            regras_acabamento=regras,
            created_at=subconjunto.created_at,
            updated_at=subconjunto.updated_at,
        )


class SubconjuntoListResponse(BaseModel):
    """List response for subconjuntos belonging to a Modelo3D."""

    model_config = ConfigDict(extra="forbid")

    items: list[SubconjuntoResponse]
    total: int = Field(ge=0)
