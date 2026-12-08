"""Add regras_acabamento JSON/JSONB columns to modelos_3d and subconjuntos_3d.

Revision ID: 0005_regras_acabamento_modelo_subconjunto
Revises: 0004_configurador_ambientes_contorno
Create Date: 2026-12-08 09:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0005_regras_acabamento_modelo_subconjunto"
down_revision: str | Sequence[str] | None = "0004_configurador_ambientes_contorno"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add nullable regras_acabamento column to modelos_3d and subconjuntos_3d."""
    with op.batch_alter_table("modelos_3d", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "regras_acabamento",
                sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
                nullable=True,
            )
        )

    with op.batch_alter_table("subconjuntos_3d", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "regras_acabamento",
                sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
                nullable=True,
            )
        )


def downgrade() -> None:
    """Remove regras_acabamento column from subconjuntos_3d and modelos_3d."""
    with op.batch_alter_table("subconjuntos_3d", schema=None) as batch_op:
        batch_op.drop_column("regras_acabamento")

    with op.batch_alter_table("modelos_3d", schema=None) as batch_op:
        batch_op.drop_column("regras_acabamento")
