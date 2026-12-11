"""SQLAlchemy 2.0 ORM model for modelos_3d."""

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from app.db.base import Base, UTCDateTime, utc_now
from sqlalchemy import JSON, BigInteger, CheckConstraint, Index, Integer, String, Text, Uuid, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

if TYPE_CHECKING:
    from app.modules.ambientes.models import AmbienteItem3D
    from app.modules.pecas.models import Peca3D, Subconjunto3D


class Modelo3D(Base):
    """Root aggregate representing a 3D product/assembly and its active .glb artifact."""

    __tablename__ = "modelos_3d"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    cod_modelo: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    nome: Mapped[str | None] = mapped_column(String(200), nullable=True, default=None)
    descricao: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    codigo_produto_externo: Mapped[str | None] = mapped_column(
        String(100),
        nullable=True,
        default=None,
    )
    unidade_medida: Mapped[str] = mapped_column(
        String(4),
        nullable=False,
        default="mm",
        server_default=text("'mm'"),
    )
    glb_storage_key: Mapped[str] = mapped_column(String(512), nullable=False)
    glb_nome_original: Mapped[str] = mapped_column(String(255), nullable=False)
    glb_tamanho_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    glb_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    glb_versao: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=1,
        server_default=text("1"),
    )
    contorno_poligono: Mapped[dict[str, Any] | None] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=True,
        default=None,
    )
    glb_metricas: Mapped[dict[str, Any] | None] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=True,
        default=None,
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

    pecas: Mapped[list["Peca3D"]] = relationship(
        "Peca3D",
        back_populates="modelo",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    subconjuntos: Mapped[list["Subconjunto3D"]] = relationship(
        "Subconjunto3D",
        back_populates="modelo",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )
    ambiente_itens: Mapped[list["AmbienteItem3D"]] = relationship(
        "AmbienteItem3D",
        back_populates="modelo",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )

    __table_args__ = (
        CheckConstraint("length(trim(cod_modelo)) > 0", name="cod_modelo_nonempty"),
        CheckConstraint("unidade_medida IN ('mm', 'cm', 'm')", name="unidade_medida"),
        CheckConstraint("length(trim(glb_storage_key)) > 0", name="glb_storage_key_nonempty"),
        CheckConstraint(
            "length(trim(glb_nome_original)) > 0",
            name="glb_nome_original_nonempty",
        ),
        CheckConstraint("glb_tamanho_bytes > 0", name="glb_tamanho_pos"),
        CheckConstraint("length(glb_sha256) = 64", name="glb_sha256_len"),
        CheckConstraint("glb_versao >= 1", name="glb_versao_pos"),
        Index("ix_modelos_3d_codigo_produto_externo", "codigo_produto_externo"),
    )
