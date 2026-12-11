"""Pydantic v2 request and response schemas for the modelos domain."""

from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any, Literal
from uuid import UUID

from app.modules.acabamentos.schemas import (
    MaterialPbrSummary,
    build_material_pbr_fields,
)
from app.core.config import get_settings
from app.modules.modelos.geometry_validator import validate_and_normalize_polygon
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class UnidadeMedida(StrEnum):
    """Display unit selected in the UI; canonical storage is always mm."""

    MM = "mm"
    CM = "cm"
    M = "m"


class StatusConciliacao(StrEnum):
    """Lifecycle reconciliation state for pecas_3d."""

    ATIVA = "ativa"
    PENDENTE_REVISAO = "pendente_revisao"
    AUSENTE_NO_3D = "ausente_no_3d"
    IGNORADA = "ignorada"


class CategoriaAcabamento(StrEnum):
    """Standardized catalog finish categories."""

    MADEIRA = "madeira"
    LACA = "laca"
    PINTURA_ELETROSTATICA = "pintura_eletrostatica"
    TECIDO = "tecido"


class BrilhoLaca(StrEnum):
    """Gloss options for laca finishes."""

    FOSCO = "fosco"
    ACETINADO = "acetinado"
    BRILHO = "brilho"


class TexturaPintura(StrEnum):
    """Texture options for electrostatic paint finishes."""

    LISA = "lisa"
    MICROTEXTURIZADA = "microtexturizada"


class SentidoVeio(StrEnum):
    """Wood grain direction options."""

    COMPRIMENTO = "comprimento"
    LARGURA = "largura"
    NAO_APLICA = "nao_aplica"


class SentidoTrama(StrEnum):
    """Fabric weave orientation options."""

    PADRAO = "padrao"
    ROTACIONADO_90 = "rotacionado_90"


_COD_MODELO_PATTERN = r"^[A-Za-z0-9._-]+$"
_SHA256_PATTERN = r"^[0-9a-f]{64}$"
_COR_HEX_PATTERN = r"^#[0-9A-Fa-f]{6}$"


def blank_to_none(value: Any) -> Any:
    """Trim strings and convert empty or whitespace-only strings to None."""
    if isinstance(value, str):
        stripped = value.strip()
        return None if stripped == "" else stripped
    return value


def _decimal_to_float(value: Any) -> float | None:
    """Convert Decimal values to float for JSON number serialization."""
    if value is None:
        return None
    if isinstance(value, Decimal):
        return float(value)
    return float(value)


class ModeloCreateInput(BaseModel):
    """Validated multipart metadata fields for POST /api/v1/modelos."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    cod_modelo: str = Field(min_length=1, max_length=64, pattern=_COD_MODELO_PATTERN)
    unidade_medida: UnidadeMedida = UnidadeMedida.MM
    nome: str | None = Field(default=None, max_length=200)
    descricao: str | None = Field(default=None, max_length=2000)
    codigo_produto_externo: str | None = Field(default=None, max_length=100)

    @field_validator("nome", "descricao", "codigo_produto_externo", mode="before")
    @classmethod
    def _normalize_optional_blank(cls, value: Any) -> Any:
        return blank_to_none(value)

    @field_validator("cod_modelo", "unidade_medida", mode="before")
    @classmethod
    def _reject_explicit_null(cls, value: Any) -> Any:
        if value is None:
            raise ValueError("Campo obrigatório não pode ser nulo.")
        return value


class RegrasAcabamentoSchema(BaseModel):
    """Allowed/banned finish categories and IDs for a Modelo3D or Subconjunto3D."""

    model_config = ConfigDict(extra="forbid")

    categorias_permitidas: list[CategoriaAcabamento] = Field(default_factory=list)
    acabamentos_permitidos_ids: list[UUID] = Field(default_factory=list)
    categorias_banidas: list[CategoriaAcabamento] = Field(default_factory=list)
    acabamentos_banidos_ids: list[UUID] = Field(default_factory=list)

    @model_validator(mode="after")
    def _dedupe_preserving_order(self) -> "RegrasAcabamentoSchema":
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


class ModeloUpdateRequest(BaseModel):
    """Partial metadata update payload for PATCH /api/v1/modelos/{modelo_id}."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    cod_modelo: str | None = Field(
        default=None,
        min_length=1,
        max_length=64,
        pattern=_COD_MODELO_PATTERN,
    )
    nome: str | None = Field(default=None, max_length=200)
    descricao: str | None = Field(default=None, max_length=2000)
    codigo_produto_externo: str | None = Field(default=None, max_length=100)
    unidade_medida: UnidadeMedida | None = Field(default=None)
    regras_acabamento: RegrasAcabamentoSchema | None = Field(default=None)

    @field_validator("nome", "descricao", "codigo_produto_externo", mode="before")
    @classmethod
    def _normalize_optional_blank(cls, value: Any) -> Any:
        return blank_to_none(value)

    @field_validator("cod_modelo", "unidade_medida", mode="before")
    @classmethod
    def _reject_null_on_required_fields(cls, value: Any) -> Any:
        if value is None:
            raise ValueError("Campo não pode ser nulo.")
        return value


class VerticePoligono2D(BaseModel):
    """2D vertex in XZ plane (meters, centered on model base pivot)."""

    model_config = ConfigDict(extra="forbid")

    x: float = Field(ge=-100.0, le=100.0)
    z: float = Field(ge=-100.0, le=100.0)


class ContornoPoligonoSchema(BaseModel):
    """Normalized simple 2D polygon footprint saved on Modelo3D for configurator snap."""

    model_config = ConfigDict(extra="forbid")

    versao: Literal[1] = 1
    unidade: Literal["m"] = "m"
    origem: Literal["centro_base"] = "centro_base"
    vertices: list[VerticePoligono2D] = Field(min_length=3, max_length=64)
    arestas_snap_desabilitadas: list[int] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_polygon_geometry(self) -> "ContornoPoligonoSchema":
        raw_vertices = [(v.x, v.z) for v in self.vertices]
        norm_vertices, norm_disabled = validate_and_normalize_polygon(
            raw_vertices,
            self.arestas_snap_desabilitadas,
        )
        self.vertices = [VerticePoligono2D(x=x, z=z) for x, z in norm_vertices]
        self.arestas_snap_desabilitadas = norm_disabled
        return self


class ContornoPoligonoUpdateRequest(BaseModel):
    """Request payload for PUT /api/v1/modelos/{modelo_id}/contorno."""

    model_config = ConfigDict(extra="forbid")

    vertices: list[VerticePoligono2D] = Field(min_length=3, max_length=64)
    arestas_snap_desabilitadas: list[int] = Field(default_factory=list)

    @model_validator(mode="after")
    def _validate_polygon_geometry(self) -> "ContornoPoligonoUpdateRequest":
        raw_vertices = [(v.x, v.z) for v in self.vertices]
        norm_vertices, norm_disabled = validate_and_normalize_polygon(
            raw_vertices,
            self.arestas_snap_desabilitadas,
        )
        self.vertices = [VerticePoligono2D(x=x, z=z) for x, z in norm_vertices]
        self.arestas_snap_desabilitadas = norm_disabled
        return self


class GlbMetricasSchema(BaseModel):
    """Geometry budget metrics captured at upload (accessor counts, no buffer decode)."""

    model_config = ConfigDict(extra="ignore", from_attributes=True)

    total_triangulos: int = Field(ge=0)
    total_primitives: int = Field(ge=0)
    total_meshes: int = Field(ge=0)
    max_triangulos_mesh: int = Field(ge=0)


TAG_TRIANGULOS_ALTOS = "triangulos_altos"
TAG_PRIMITIVES_ALTAS = "primitives_altas"


def compute_tags_otimizacao(
    metricas: GlbMetricasSchema | None,
    *,
    max_triangulos: int,
    max_primitives: int,
) -> list[str]:
    """Non-blocking optimization tags for models exceeding configured geometry budgets."""
    if metricas is None:
        return []
    tags: list[str] = []
    if metricas.total_triangulos > max_triangulos:
        tags.append(TAG_TRIANGULOS_ALTOS)
    if metricas.total_primitives > max_primitives:
        tags.append(TAG_PRIMITIVES_ALTAS)
    return tags


class ModeloResponse(BaseModel):
    """Serialized Modelo3D representation with derived part counters."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: UUID
    cod_modelo: str
    nome: str | None = None
    descricao: str | None = None
    codigo_produto_externo: str | None = None
    unidade_medida: UnidadeMedida
    glb_nome_original: str
    glb_tamanho_bytes: int = Field(ge=1)
    glb_sha256: str = Field(min_length=64, max_length=64, pattern=_SHA256_PATTERN)
    glb_versao: int = Field(ge=1)
    glb_download_url: str
    contorno_poligono: ContornoPoligonoSchema | None = None
    regras_acabamento: RegrasAcabamentoSchema | None = None
    glb_metricas: GlbMetricasSchema | None = None
    tags_otimizacao: list[str] = Field(default_factory=list)
    total_pecas: int = Field(ge=0)
    pecas_pendentes_revisao: int = Field(ge=0)
    pecas_ausentes_no_3d: int = Field(ge=0)
    created_at: datetime
    updated_at: datetime


class ModeloListResponse(BaseModel):
    """Paginated list of ModeloResponse items."""

    model_config = ConfigDict(extra="forbid")

    items: list[ModeloResponse]
    total: int = Field(ge=0)
    limit: int = Field(ge=1)
    offset: int = Field(ge=0)


class ModeloParametrosVisuais(BaseModel):
    """Local serializer matching ParametrosVisuais without cross-module schema imports."""

    model_config = ConfigDict(extra="forbid")

    roughness: float | None = Field(default=None, ge=0.0, le=1.0)
    metalness: float | None = Field(default=None, ge=0.0, le=1.0)
    grain_contrast: float | None = Field(default=None, ge=0.0, le=1.0)


class ModeloAcabamentoSummary(BaseModel):
    """Local serializer matching AcabamentoSummary without cross-module schema imports."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: UUID
    codigo_acabamento: str
    categoria: CategoriaAcabamento
    descricao: str
    cor_hex: str = Field(pattern=_COR_HEX_PATTERN)
    codigo_lamina: str | None = None
    cor_codigo: str | None = None
    brilho: BrilhoLaca | None = None
    textura: TexturaPintura | None = None
    codigo_tecido: str | None = None
    parametros_visuais: ModeloParametrosVisuais | None = None
    rotacao_padrao_graus: float = Field(default=0.0, ge=-180.0, le=180.0)
    possui_material_usdz: bool = False
    material_usdz_nome_original: str | None = None
    material_usdz_tamanho_bytes: int | None = None
    material_usdz_versao: int = Field(default=0, ge=0)
    material_preview_url: str | None = None
    material_pbr: MaterialPbrSummary | None = None

    @field_validator("rotacao_padrao_graus", mode="before")
    @classmethod
    def _coerce_rotacao_padrao_float(cls, value: Any) -> float:
        coerced = _decimal_to_float(value)
        return 0.0 if coerced is None else coerced


class ModeloPecaAtributosResponse(BaseModel):
    """Local serializer matching PecaAtributosResponse without importing pecas/schemas.py."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: UUID
    peca_id: UUID
    acabamento_id: UUID
    acabamento: ModeloAcabamentoSummary
    sentido_veio: SentidoVeio | None = None
    angulo_veio_graus: float | None = Field(default=None, ge=-180.0, le=180.0)
    sentido_trama: SentidoTrama | None = None
    escala_textura_u: float = Field(default=1.0, ge=0.05, le=100.0)
    escala_textura_v: float = Field(default=1.0, ge=0.05, le=100.0)
    rotacao_textura_graus: float = Field(default=0.0, ge=-180.0, le=180.0)
    usar_projecao_planar: bool = False
    observacao_visual: str | None = Field(default=None, max_length=255)
    updated_at: datetime

    @field_validator("angulo_veio_graus", "rotacao_textura_graus", mode="before")
    @classmethod
    def _coerce_angle_float(cls, value: Any) -> float | None:
        return _decimal_to_float(value)

    @field_validator("escala_textura_u", "escala_textura_v", mode="before")
    @classmethod
    def _coerce_scale_float(cls, value: Any) -> float:
        coerced = _decimal_to_float(value)
        return 1.0 if coerced is None else coerced


class ModeloPecaResponse(BaseModel):
    """Local serializer matching PecaResponse without importing pecas/schemas.py."""

    model_config = ConfigDict(extra="forbid", from_attributes=True)

    id: UUID
    modelo_id: UUID
    subconjunto_id: UUID | None = None
    subconjunto_nome: str | None = None
    node_name_3d: str | None = None
    node_path_3d: str | None = None
    rotulo_exibicao: str
    codigo_peca_externo: str | None = None
    dim_x: float = Field(ge=0.0, le=99999999.9999)
    dim_y: float = Field(ge=0.0, le=99999999.9999)
    dim_z: float = Field(ge=0.0, le=99999999.9999)
    tem_material_glb: bool
    usa_cor_padrao_cinza: bool
    cor_padrao_hex: Literal["#9CA3AF"] = "#9CA3AF"
    visivel_padrao: bool
    status_conciliacao: StatusConciliacao
    observacoes: str | None = None
    ordem_exibicao: int = Field(ge=0)
    atributos: ModeloPecaAtributosResponse | None = None
    created_at: datetime
    updated_at: datetime

    @field_validator("dim_x", "dim_y", "dim_z", mode="before")
    @classmethod
    def _coerce_dim_float(cls, value: Any) -> float:
        coerced = _decimal_to_float(value)
        return 0.0 if coerced is None else coerced


class ModeloComPecasResponse(BaseModel):
    """Detailed ModeloResponse paired with its ordered PecaResponse items."""

    model_config = ConfigDict(extra="forbid")

    modelo: ModeloResponse
    pecas: list[ModeloPecaResponse]


class ConciliacaoResumo(BaseModel):
    """Mutually exclusive non-destructive reconciliation summary counters."""

    model_config = ConfigDict(extra="forbid")

    idempotente: bool
    versao_anterior: int = Field(ge=1)
    versao_nova: int = Field(ge=1)
    glb_sha256: str = Field(min_length=64, max_length=64, pattern=_SHA256_PATTERN)
    mantidas: int = Field(ge=0)
    novas_pendente_revisao: int = Field(ge=0)
    ausentes_no_3d: int = Field(ge=0)
    reaparecidas_pendente_revisao: int = Field(ge=0)
    ignoradas_preservadas: int = Field(ge=0)
    logicas_preservadas: int = Field(ge=0)


class ModeloConciliacaoResponse(BaseModel):
    """Response payload for PUT /api/v1/modelos/{modelo_id}/glb."""

    model_config = ConfigDict(extra="forbid")

    modelo: ModeloResponse
    conciliacao: ConciliacaoResumo
    pecas: list[ModeloPecaResponse]


def build_modelo_response(
    modelo: Any,
    *,
    total_pecas: int = 0,
    pecas_pendentes_revisao: int = 0,
    pecas_ausentes_no_3d: int = 0,
) -> ModeloResponse:
    """Build ModeloResponse from an ORM Modelo3D instance and aggregated part counts."""
    raw_contorno = getattr(modelo, "contorno_poligono", None)
    contorno = (
        ContornoPoligonoSchema.model_validate(raw_contorno)
        if raw_contorno is not None
        else None
    )
    raw_regras = getattr(modelo, "regras_acabamento", None)
    regras = (
        RegrasAcabamentoSchema.model_validate(raw_regras)
        if raw_regras is not None
        else None
    )
    raw_metricas = getattr(modelo, "glb_metricas", None)
    metricas = GlbMetricasSchema.model_validate(raw_metricas) if raw_metricas else None
    _settings = get_settings()
    return ModeloResponse(
        id=modelo.id,
        cod_modelo=modelo.cod_modelo,
        nome=modelo.nome,
        descricao=modelo.descricao,
        codigo_produto_externo=modelo.codigo_produto_externo,
        unidade_medida=UnidadeMedida(modelo.unidade_medida),
        glb_nome_original=modelo.glb_nome_original,
        glb_tamanho_bytes=modelo.glb_tamanho_bytes,
        glb_sha256=modelo.glb_sha256,
        glb_versao=modelo.glb_versao,
        glb_download_url=f"/api/v1/modelos/{modelo.id}/glb",
        contorno_poligono=contorno,
        regras_acabamento=regras,
        glb_metricas=metricas,
        tags_otimizacao=compute_tags_otimizacao(
            metricas,
            max_triangulos=_settings.GLB_ALERTA_TRIANGULOS,
            max_primitives=_settings.GLB_ALERTA_PRIMITIVES,
        ),
        total_pecas=total_pecas,
        pecas_pendentes_revisao=pecas_pendentes_revisao,
        pecas_ausentes_no_3d=pecas_ausentes_no_3d,
        created_at=modelo.created_at,
        updated_at=modelo.updated_at,
    )


def build_peca_response(peca: Any) -> ModeloPecaResponse:
    """Build local PecaResponse-compatible schema from an ORM Peca3D instance."""
    attrs_obj = peca.atributos
    atributos_resp: ModeloPecaAtributosResponse | None = None
    if attrs_obj is not None:
        acab = attrs_obj.acabamento
        param_vis = (
            ModeloParametrosVisuais.model_validate(acab.parametros_visuais)
            if acab.parametros_visuais is not None
            else None
        )
        usdz_fields = build_material_pbr_fields(acab)
        atributos_resp = ModeloPecaAtributosResponse(
            id=attrs_obj.id,
            peca_id=attrs_obj.peca_id,
            acabamento_id=attrs_obj.acabamento_id,
            acabamento=ModeloAcabamentoSummary(
                id=acab.id,
                codigo_acabamento=acab.codigo_acabamento,
                categoria=CategoriaAcabamento(acab.categoria),
                descricao=acab.descricao,
                cor_hex=acab.cor_hex,
                codigo_lamina=acab.codigo_lamina,
                cor_codigo=acab.cor_codigo,
                brilho=BrilhoLaca(acab.brilho) if acab.brilho is not None else None,
                textura=TexturaPintura(acab.textura) if acab.textura is not None else None,
                codigo_tecido=acab.codigo_tecido,
                parametros_visuais=param_vis,
                rotacao_padrao_graus=float(getattr(acab, "rotacao_padrao_graus", 0.0) or 0.0),
                **usdz_fields,
            ),
            sentido_veio=(
                SentidoVeio(attrs_obj.sentido_veio)
                if attrs_obj.sentido_veio is not None
                else None
            ),
            angulo_veio_graus=_decimal_to_float(attrs_obj.angulo_veio_graus),
            sentido_trama=(
                SentidoTrama(attrs_obj.sentido_trama)
                if attrs_obj.sentido_trama is not None
                else None
            ),
            escala_textura_u=float(getattr(attrs_obj, "escala_textura_u", 1.0) or 1.0),
            escala_textura_v=float(getattr(attrs_obj, "escala_textura_v", 1.0) or 1.0),
            rotacao_textura_graus=float(getattr(attrs_obj, "rotacao_textura_graus", 0.0) or 0.0),
            usar_projecao_planar=bool(getattr(attrs_obj, "usar_projecao_planar", False)),
            observacao_visual=attrs_obj.observacao_visual,
            updated_at=attrs_obj.updated_at,
        )

    usa_cor_padrao_cinza = (not bool(peca.tem_material_glb)) and (attrs_obj is None)
    return ModeloPecaResponse(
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
        tem_material_glb=bool(peca.tem_material_glb),
        usa_cor_padrao_cinza=usa_cor_padrao_cinza,
        cor_padrao_hex="#9CA3AF",
        visivel_padrao=bool(peca.visivel_padrao),
        status_conciliacao=StatusConciliacao(peca.status_conciliacao),
        observacoes=peca.observacoes,
        ordem_exibicao=peca.ordem_exibicao,
        atributos=atributos_resp,
        created_at=peca.created_at,
        updated_at=peca.updated_at,
    )
