"""Add rotacao_padrao_graus column and range check constraint on acabamentos.

Revision ID: 0006_acabamento_rotacao_padrao
Revises: 0005_regras_acabamento_modelo_subconjunto
Create Date: 2026-12-10 07:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

# revision identifiers, used by Alembic.
revision: str = "0006_acabamento_rotacao_padrao"
down_revision: str | Sequence[str] | None = "0005_regras_acabamento_modelo_subconjunto"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add rotacao_padrao_graus (-180..180, default 0.00) to acabamentos."""
    with op.batch_alter_table("acabamentos", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "rotacao_padrao_graus",
                sa.Numeric(precision=6, scale=2),
                server_default=sa.text("0.00"),
                nullable=False,
            )
        )
        batch_op.create_check_constraint(
            op.f("ck_acabamentos_rotacao_padrao_range"),
            "rotacao_padrao_graus >= -180.0 AND rotacao_padrao_graus <= 180.0",
        )


def downgrade() -> None:
    """Remove rotacao_padrao_graus column and constraint from acabamentos."""
    with op.batch_alter_table("acabamentos", schema=None) as batch_op:
        batch_op.drop_constraint(
            op.f("ck_acabamentos_rotacao_padrao_range"),
            type_="check",
        )
        batch_op.drop_column("rotacao_padrao_graus")
