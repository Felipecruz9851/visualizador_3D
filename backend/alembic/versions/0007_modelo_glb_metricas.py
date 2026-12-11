"""Add glb_metricas (JSON) to modelos_3d for geometry budget tagging.

Revision ID: 0007_modelo_glb_metricas
Revises: 0006_acabamento_rotacao_padrao
Create Date: 2026-12-10 13:50:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0007_modelo_glb_metricas"
down_revision: str | Sequence[str] | None = "0006_acabamento_rotacao_padrao"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add nullable glb_metricas JSON column."""
    with op.batch_alter_table("modelos_3d", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "glb_metricas",
                sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
                nullable=True,
            )
        )


def downgrade() -> None:
    """Drop glb_metricas column."""
    with op.batch_alter_table("modelos_3d", schema=None) as batch_op:
        batch_op.drop_column("glb_metricas")
