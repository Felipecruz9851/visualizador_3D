"""Add subconjuntos_3d table and nullable subconjunto_id FK on pecas_3d.

Revision ID: 0002_subconjuntos_3d
Revises: 0001_initial_schema
Create Date: 2026-11-27 09:05:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0002_subconjuntos_3d"
down_revision: str | Sequence[str] | None = "0001_initial_schema"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create subconjuntos_3d and add pecas_3d.subconjunto_id with SQLite-safe partial index handling."""
    op.create_table(
        "subconjuntos_3d",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("modelo_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("nome", sa.String(length=120), nullable=False),
        sa.Column("descricao", sa.String(length=500), nullable=True),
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
            "length(trim(nome)) > 0",
            name=op.f("ck_subconjuntos_3d_nome_nonempty"),
        ),
        sa.CheckConstraint(
            "ordem_exibicao >= 0",
            name=op.f("ck_subconjuntos_3d_ordem_nonneg"),
        ),
        sa.ForeignKeyConstraint(
            ["modelo_id"],
            ["modelos_3d.id"],
            name=op.f("fk_subconjuntos_3d_modelo_id_modelos_3d"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_subconjuntos_3d")),
        sa.UniqueConstraint("modelo_id", "nome", name="uq_subconjuntos_3d_modelo_nome"),
    )
    op.create_index(
        "ix_subconjuntos_3d_modelo_ordem",
        "subconjuntos_3d",
        ["modelo_id", "ordem_exibicao"],
        unique=False,
    )

    op.drop_index("uq_pecas_3d_modelo_node", table_name="pecas_3d")
    with op.batch_alter_table("pecas_3d", schema=None) as batch_op:
        batch_op.add_column(sa.Column("subconjunto_id", sa.Uuid(as_uuid=True), nullable=True))
        batch_op.create_foreign_key(
            op.f("fk_pecas_3d_subconjunto_id_subconjuntos_3d"),
            "subconjuntos_3d",
            ["subconjunto_id"],
            ["id"],
            ondelete="SET NULL",
        )
        batch_op.create_index("ix_pecas_3d_subconjunto_id", ["subconjunto_id"], unique=False)

    op.create_index(
        "uq_pecas_3d_modelo_node",
        "pecas_3d",
        ["modelo_id", "node_name_3d"],
        unique=True,
        sqlite_where=sa.text("node_name_3d IS NOT NULL"),
        postgresql_where=sa.text("node_name_3d IS NOT NULL"),
    )


def downgrade() -> None:
    """Drop pecas_3d.subconjunto_id and subconjuntos_3d in reverse FK order."""
    op.drop_index("uq_pecas_3d_modelo_node", table_name="pecas_3d")
    with op.batch_alter_table("pecas_3d", schema=None) as batch_op:
        batch_op.drop_index("ix_pecas_3d_subconjunto_id")
        batch_op.drop_constraint(
            op.f("fk_pecas_3d_subconjunto_id_subconjuntos_3d"),
            type_="foreignkey",
        )
        batch_op.drop_column("subconjunto_id")

    op.create_index(
        "uq_pecas_3d_modelo_node",
        "pecas_3d",
        ["modelo_id", "node_name_3d"],
        unique=True,
        sqlite_where=sa.text("node_name_3d IS NOT NULL"),
        postgresql_where=sa.text("node_name_3d IS NOT NULL"),
    )

    op.drop_index("ix_subconjuntos_3d_modelo_ordem", table_name="subconjuntos_3d")
    op.drop_table("subconjuntos_3d")
