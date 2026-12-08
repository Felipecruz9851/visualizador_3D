"""SQLAlchemy 2.0 ORM models for ambientes_3d and ambiente_itens_3d."""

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
    Uuid,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

if TYPE_CHECKING:
    from app.modules.modelos.models import Modelo3D


class Ambiente3D(Base):
    """Saved 3D configurator scene containing room configuration, snap settings, and items."""

    __tablename__ = "ambientes_3d"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    nome: Mapped[str] = mapped_column(String(200), nullable=False)
    descricao: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    unidade_exibicao: Mapped[str] = mapped_column(
        String(4),
        nullable=False,
        default="cm",
        server_default=text("'cm'"),
    )
    sala_config: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=False,
    )
    snap_config: Mapped[dict[str, Any]] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=False,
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

    itens: Mapped[list["AmbienteItem3D"]] = relationship(
        "AmbienteItem3D",
        back_populates="ambiente",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="AmbienteItem3D.ordem_exibicao",
    )

    __table_args__ = (
        CheckConstraint("length(trim(nome)) > 0", name="nome_nonempty"),
        CheckConstraint("unidade_exibicao IN ('mm', 'cm', 'm')", name="unidade_exibicao"),
    )


class AmbienteItem3D(Base):
    """Positioned 3D product instance inside an Ambiente3D scene."""

    __tablename__ = "ambiente_itens_3d"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    ambiente_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("ambientes_3d.id", ondelete="CASCADE"),
        nullable=False,
    )
    modelo_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("modelos_3d.id", ondelete="CASCADE"),
        nullable=False,
    )
    rotulo: Mapped[str | None] = mapped_column(String(120), nullable=True, default=None)
    pos_x: Mapped[Decimal] = mapped_column(
        Numeric(12, 4),
        nullable=False,
        default=Decimal("0.0000"),
        server_default=text("0.0000"),
    )
    pos_y: Mapped[Decimal] = mapped_column(
        Numeric(12, 4),
        nullable=False,
        default=Decimal("0.0000"),
        server_default=text("0.0000"),
    )
    pos_z: Mapped[Decimal] = mapped_column(
        Numeric(12, 4),
        nullable=False,
        default=Decimal("0.0000"),
        server_default=text("0.0000"),
    )
    rot_y_graus: Mapped[Decimal] = mapped_column(
        Numeric(8, 3),
        nullable=False,
        default=Decimal("0.000"),
        server_default=text("0.000"),
    )
    travado: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
        server_default=sa.false(),
    )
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

    ambiente: Mapped["Ambiente3D"] = relationship("Ambiente3D", back_populates="itens")
    modelo: Mapped["Modelo3D"] = relationship("Modelo3D", back_populates="ambiente_itens")

    __table_args__ = (
        CheckConstraint("rot_y_graus >= -360.0 AND rot_y_graus <= 360.0", name="rot_y_range"),
        CheckConstraint("ordem_exibicao >= 0", name="ordem_nonneg"),
        Index("ix_ambiente_itens_3d_ambiente_ordem", "ambiente_id", "ordem_exibicao"),
        Index("ix_ambiente_itens_3d_modelo_id", "modelo_id"),
    )
