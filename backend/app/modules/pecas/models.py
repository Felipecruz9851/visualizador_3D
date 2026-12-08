"""SQLAlchemy 2.0 ORM models for subconjuntos_3d, pecas_3d, and peca_atributos_3d."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any

import sqlalchemy as sa
from app.db.base import Base, UTCDateTime, utc_now
from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

if TYPE_CHECKING:
    from app.modules.acabamentos.models import Acabamento
    from app.modules.modelos.models import Modelo3D


class Subconjunto3D(Base):
    """Named grouping of parts (e.g. 'Tampo' composed of 3 parts) within a Modelo3D."""

    __tablename__ = "subconjuntos_3d"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    modelo_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("modelos_3d.id", ondelete="CASCADE"),
        nullable=False,
    )
    nome: Mapped[str] = mapped_column(String(120), nullable=False)
    descricao: Mapped[str | None] = mapped_column(String(500), nullable=True, default=None)
    ordem_exibicao: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    regras_acabamento: Mapped[dict[str, Any] | None] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=True,
        default=None,
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(),
        nullable=False,
        default=utc_now,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
        server_default=func.now(),
    )

    modelo: Mapped["Modelo3D"] = relationship("Modelo3D", back_populates="subconjuntos")
    pecas: Mapped[list["Peca3D"]] = relationship(
        "Peca3D",
        back_populates="subconjunto",
        passive_deletes=True,
    )

    __table_args__ = (
        CheckConstraint("length(trim(nome)) > 0", name="nome_nonempty"),
        CheckConstraint("ordem_exibicao >= 0", name="ordem_nonneg"),
        UniqueConstraint("modelo_id", "nome", name="uq_subconjuntos_3d_modelo_nome"),
        Index("ix_subconjuntos_3d_modelo_ordem", "modelo_id", "ordem_exibicao"),
    )


class Peca3D(Base):
    """Extracted 3D mesh part or manual logical part belonging to a Modelo3D."""

    __tablename__ = "pecas_3d"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    modelo_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("modelos_3d.id", ondelete="CASCADE"),
        nullable=False,
    )
    subconjunto_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("subconjuntos_3d.id", ondelete="SET NULL"),
        nullable=True,
        default=None,
    )
    node_name_3d: Mapped[str | None] = mapped_column(String(255), nullable=True, default=None)
    node_path_3d: Mapped[str | None] = mapped_column(String(512), nullable=True, default=None)
    rotulo_exibicao: Mapped[str] = mapped_column(String(200), nullable=False)
    codigo_peca_externo: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
        default=None,
    )
    dim_x: Mapped[Decimal] = mapped_column(
        Numeric(12, 4),
        nullable=False,
        default=Decimal("0.0000"),
        server_default=text("0"),
    )
    dim_y: Mapped[Decimal] = mapped_column(
        Numeric(12, 4),
        nullable=False,
        default=Decimal("0.0000"),
        server_default=text("0"),
    )
    dim_z: Mapped[Decimal] = mapped_column(
        Numeric(12, 4),
        nullable=False,
        default=Decimal("0.0000"),
        server_default=text("0"),
    )
    tem_material_glb: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=sa.false(),
    )
    visivel_padrao: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        server_default=sa.true(),
    )
    status_conciliacao: Mapped[str] = mapped_column(
        String(24),
        nullable=False,
        default="pendente_revisao",
        server_default=text("'pendente_revisao'"),
    )
    observacoes: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    ordem_exibicao: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(),
        nullable=False,
        default=utc_now,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
        server_default=func.now(),
    )

    modelo: Mapped["Modelo3D"] = relationship("Modelo3D", back_populates="pecas")
    subconjunto: Mapped["Subconjunto3D | None"] = relationship(
        "Subconjunto3D",
        back_populates="pecas",
    )
    atributos: Mapped["PecaAtributo3D | None"] = relationship(
        "PecaAtributo3D",
        back_populates="peca",
        uselist=False,
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    __table_args__ = (
        CheckConstraint(
            "node_name_3d IS NULL OR length(trim(node_name_3d)) > 0",
            name="node_name_nonempty",
        ),
        CheckConstraint("length(trim(rotulo_exibicao)) > 0", name="rotulo_nonempty"),
        CheckConstraint("dim_x >= 0 AND dim_x <= 99999999.9999", name="dim_x_range"),
        CheckConstraint("dim_y >= 0 AND dim_y <= 99999999.9999", name="dim_y_range"),
        CheckConstraint("dim_z >= 0 AND dim_z <= 99999999.9999", name="dim_z_range"),
        CheckConstraint(
            "status_conciliacao IN ('ativa', 'pendente_revisao', 'ausente_no_3d', 'ignorada')",
            name="status_conciliacao",
        ),
        CheckConstraint("ordem_exibicao >= 0", name="ordem_nonneg"),
        Index(
            "uq_pecas_3d_modelo_node",
            "modelo_id",
            "node_name_3d",
            unique=True,
            sqlite_where=text("node_name_3d IS NOT NULL"),
            postgresql_where=text("node_name_3d IS NOT NULL"),
        ),
        Index("ix_pecas_3d_modelo_status", "modelo_id", "status_conciliacao"),
        Index("ix_pecas_3d_modelo_ordem", "modelo_id", "ordem_exibicao"),
        Index("ix_pecas_3d_subconjunto_id", "subconjunto_id"),
    )


class PecaAtributo3D(Base):
    """1-to-0..1 presentation assignment linking a Peca3D to an Acabamento."""

    __tablename__ = "peca_atributos_3d"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    peca_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("pecas_3d.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    acabamento_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("acabamentos.id", ondelete="RESTRICT"),
        nullable=False,
    )
    sentido_veio: Mapped[str | None] = mapped_column(String(16), nullable=True, default=None)
    angulo_veio_graus: Mapped[Decimal | None] = mapped_column(
        Numeric(6, 2),
        nullable=True,
        default=None,
    )
    sentido_trama: Mapped[str | None] = mapped_column(String(16), nullable=True, default=None)
    escala_textura_u: Mapped[Decimal] = mapped_column(
        Numeric(8, 4),
        nullable=False,
        default=Decimal("1.0000"),
        server_default=text("1.0000"),
    )
    escala_textura_v: Mapped[Decimal] = mapped_column(
        Numeric(8, 4),
        nullable=False,
        default=Decimal("1.0000"),
        server_default=text("1.0000"),
    )
    rotacao_textura_graus: Mapped[Decimal] = mapped_column(
        Numeric(6, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default=text("0.00"),
    )
    usar_projecao_planar: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=sa.false(),
    )
    observacao_visual: Mapped[str | None] = mapped_column(String(255), nullable=True, default=None)
    created_at: Mapped[datetime] = mapped_column(
        UTCDateTime(),
        nullable=False,
        default=utc_now,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        UTCDateTime(),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
        server_default=func.now(),
    )

    peca: Mapped["Peca3D"] = relationship("Peca3D", back_populates="atributos")
    acabamento: Mapped["Acabamento"] = relationship("Acabamento", back_populates="peca_atributos")

    __table_args__ = (
        CheckConstraint(
            "sentido_veio IS NULL OR sentido_veio IN ('comprimento', 'largura', 'nao_aplica')",
            name="sentido_veio",
        ),
        CheckConstraint(
            "angulo_veio_graus IS NULL OR "
            "(angulo_veio_graus >= -180.0 AND angulo_veio_graus <= 180.0)",
            name="angulo_range",
        ),
        CheckConstraint(
            "sentido_trama IS NULL OR sentido_trama IN ('padrao', 'rotacionado_90')",
            name="sentido_trama",
        ),
        CheckConstraint(
            "escala_textura_u >= 0.05 AND escala_textura_u <= 100.0",
            name="escala_u_range",
        ),
        CheckConstraint(
            "escala_textura_v >= 0.05 AND escala_textura_v <= 100.0",
            name="escala_v_range",
        ),
        CheckConstraint(
            "rotacao_textura_graus >= -180.0 AND rotacao_textura_graus <= 180.0",
            name="rotacao_textura_range",
        ),
        Index("ix_peca_atributos_3d_acabamento_id", "acabamento_id"),
    )
