"""Add contorno_poligono to modelos_3d and create ambientes_3d / ambiente_itens_3d tables.

Revision ID: 0004_configurador_ambientes_contorno
Revises: 0003_usdz_material_uv
Create Date: 2026-12-08 08:15:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0004_configurador_ambientes_contorno"
down_revision: str | Sequence[str] | None = "0003_usdz_material_uv"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add contorno_poligono on modelos_3d and create configurator environment tables."""
    with op.batch_alter_table("modelos_3d", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "contorno_poligono",
                sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
                nullable=True,
            )
        )

    op.create_table(
        "ambientes_3d",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("nome", sa.String(length=200), nullable=False),
        sa.Column("descricao", sa.Text(), nullable=True),
        sa.Column(
            "unidade_exibicao",
            sa.String(length=4),
            server_default=sa.text("'cm'"),
            nullable=False,
        ),
        sa.Column(
            "sala_config",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=False,
        ),
        sa.Column(
            "snap_config",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "length(trim(nome)) > 0",
            name=op.f("ck_ambientes_3d_nome_nonempty"),
        ),
        sa.CheckConstraint(
            "unidade_exibicao IN ('mm', 'cm', 'm')",
            name=op.f("ck_ambientes_3d_unidade_exibicao"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ambientes_3d")),
    )

    op.create_table(
        "ambiente_itens_3d",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("ambiente_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("modelo_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("rotulo", sa.String(length=120), nullable=True),
        sa.Column(
            "pos_x",
            sa.Numeric(precision=12, scale=4),
            server_default=sa.text("0.0000"),
            nullable=False,
        ),
        sa.Column(
            "pos_y",
            sa.Numeric(precision=12, scale=4),
            server_default=sa.text("0.0000"),
            nullable=False,
        ),
        sa.Column(
            "pos_z",
            sa.Numeric(precision=12, scale=4),
            server_default=sa.text("0.0000"),
            nullable=False,
        ),
        sa.Column(
            "rot_y_graus",
            sa.Numeric(precision=8, scale=3),
            server_default=sa.text("0.000"),
            nullable=False,
        ),
        sa.Column(
            "travado",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
        sa.Column(
            "ordem_exibicao",
            sa.Integer(),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "rot_y_graus >= -360.0 AND rot_y_graus <= 360.0",
            name=op.f("ck_ambiente_itens_3d_rot_y_range"),
        ),
        sa.CheckConstraint(
            "ordem_exibicao >= 0",
            name=op.f("ck_ambiente_itens_3d_ordem_nonneg"),
        ),
        sa.ForeignKeyConstraint(
            ["ambiente_id"],
            ["ambientes_3d.id"],
            name=op.f("fk_ambiente_itens_3d_ambiente_id_ambientes_3d"),
            ondelete="CASCADE",
        ),
        sa.ForeignKeyConstraint(
            ["modelo_id"],
            ["modelos_3d.id"],
            name=op.f("fk_ambiente_itens_3d_modelo_id_modelos_3d"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_ambiente_itens_3d")),
    )
    op.create_index(
        "ix_ambiente_itens_3d_ambiente_ordem",
        "ambiente_itens_3d",
        ["ambiente_id", "ordem_exibicao"],
        unique=False,
    )
    op.create_index(
        "ix_ambiente_itens_3d_modelo_id",
        "ambiente_itens_3d",
        ["modelo_id"],
        unique=False,
    )


def downgrade() -> None:
    """Drop configurator tables and modelos_3d.contorno_poligono."""
    op.drop_index("ix_ambiente_itens_3d_modelo_id", table_name="ambiente_itens_3d")
    op.drop_index("ix_ambiente_itens_3d_ambiente_ordem", table_name="ambiente_itens_3d")
    op.drop_table("ambiente_itens_3d")
    op.drop_table("ambientes_3d")

    with op.batch_alter_table("modelos_3d", schema=None) as batch_op:
        batch_op.drop_column("contorno_poligono")
