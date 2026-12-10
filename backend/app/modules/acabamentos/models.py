"""SQLAlchemy 2.0 ORM model for acabamentos."""

import uuid
from datetime import datetime
from decimal import Decimal
from typing import TYPE_CHECKING, Any

from app.db.base import Base, UTCDateTime, utc_now
from sqlalchemy import JSON, CheckConstraint, Index, Integer, Numeric, String, Uuid, func, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

if TYPE_CHECKING:
    from app.modules.pecas.models import PecaAtributo3D


class Acabamento(Base):
    """Reusable standardized catalog finish across madeira, laca, pintura, and tecido."""

    __tablename__ = "acabamentos"

    id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
    )
    codigo_acabamento: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    categoria: Mapped[str] = mapped_column(String(32), nullable=False)
    descricao: Mapped[str] = mapped_column(String(255), nullable=False)
    cor_hex: Mapped[str] = mapped_column(String(7), nullable=False)
    codigo_lamina: Mapped[str | None] = mapped_column(String(64), nullable=True, default=None)
    cor_codigo: Mapped[str | None] = mapped_column(String(64), nullable=True, default=None)
    brilho: Mapped[str | None] = mapped_column(String(16), nullable=True, default=None)
    textura: Mapped[str | None] = mapped_column(String(24), nullable=True, default=None)
    codigo_tecido: Mapped[str | None] = mapped_column(String(64), nullable=True, default=None)
    parametros_visuais: Mapped[dict[str, Any] | None] = mapped_column(
        JSON().with_variant(JSONB(), "postgresql"),
        nullable=True,
        default=None,
    )
    rotacao_padrao_graus: Mapped[Decimal] = mapped_column(
        Numeric(6, 2),
        nullable=False,
        default=Decimal("0.00"),
        server_default=text("0.00"),
    )
    material_usdz_storage_key: Mapped[str | None] = mapped_column(
        String(512),
        nullable=True,
        default=None,
    )
    material_usdz_nome_original: Mapped[str | None] = mapped_column(
        String(255),
        nullable=True,
        default=None,
    )
    material_usdz_tamanho_bytes: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
        default=None,
    )
    material_usdz_sha256: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
        default=None,
    )
    material_usdz_versao: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    material_pbr_manifest: Mapped[dict[str, Any] | None] = mapped_column(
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

    peca_atributos: Mapped[list["PecaAtributo3D"]] = relationship(
        "PecaAtributo3D",
        back_populates="acabamento",
        passive_deletes=True,
    )

    __table_args__ = (
        CheckConstraint("length(trim(codigo_acabamento)) > 0", name="codigo_nonempty"),
        CheckConstraint(
            "categoria IN ('madeira', 'laca', 'pintura_eletrostatica', 'tecido')",
            name="categoria",
        ),
        CheckConstraint("length(trim(descricao)) > 0", name="descricao_nonempty"),
        CheckConstraint(
            "length(cor_hex) = 7 AND cor_hex LIKE '#______'",
            name="cor_hex_shape",
        ),
        CheckConstraint(
            "brilho IS NULL OR brilho IN ('fosco', 'acetinado', 'brilho')",
            name="brilho",
        ),
        CheckConstraint(
            "textura IS NULL OR textura IN ('lisa', 'microtexturizada')",
            name="textura",
        ),
        CheckConstraint(
            "(categoria != 'madeira') OR ("
            "codigo_lamina IS NOT NULL AND length(trim(codigo_lamina)) > 0 "
            "AND cor_codigo IS NULL AND brilho IS NULL "
            "AND textura IS NULL AND codigo_tecido IS NULL"
            ")",
            name="madeira",
        ),
        CheckConstraint(
            "(categoria != 'laca') OR ("
            "cor_codigo IS NOT NULL AND length(trim(cor_codigo)) > 0 "
            "AND brilho IS NOT NULL AND codigo_lamina IS NULL "
            "AND textura IS NULL AND codigo_tecido IS NULL"
            ")",
            name="laca",
        ),
        CheckConstraint(
            "(categoria != 'pintura_eletrostatica') OR ("
            "cor_codigo IS NOT NULL AND length(trim(cor_codigo)) > 0 "
            "AND textura IS NOT NULL AND codigo_lamina IS NULL "
            "AND brilho IS NULL AND codigo_tecido IS NULL"
            ")",
            name="pintura",
        ),
        CheckConstraint(
            "(categoria != 'tecido') OR ("
            "codigo_tecido IS NOT NULL AND length(trim(codigo_tecido)) > 0 "
            "AND codigo_lamina IS NULL AND cor_codigo IS NULL "
            "AND brilho IS NULL AND textura IS NULL"
            ")",
            name="tecido",
        ),
        CheckConstraint("material_usdz_versao >= 0", name="usdz_versao_nonneg"),
        CheckConstraint(
            "rotacao_padrao_graus >= -180.0 AND rotacao_padrao_graus <= 180.0",
            name="rotacao_padrao_range",
        ),
        Index("ix_acabamentos_categoria", "categoria"),
    )
