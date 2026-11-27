"""Add USDZ material package columns on acabamentos and UV scale/rotation on peca_atributos_3d.

Revision ID: 0003_usdz_material_uv
Revises: 0002_subconjuntos_3d
Create Date: 2026-11-27 13:35:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0003_usdz_material_uv"
down_revision: str | Sequence[str] | None = "0002_subconjuntos_3d"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Add .usdz PBR storage/manifest columns to acabamentos and UV transform fields to peca_atributos_3d."""
    with op.batch_alter_table("acabamentos", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("material_usdz_storage_key", sa.String(length=512), nullable=True)
        )
        batch_op.add_column(
            sa.Column("material_usdz_nome_original", sa.String(length=255), nullable=True)
        )
        batch_op.add_column(
            sa.Column("material_usdz_tamanho_bytes", sa.Integer(), nullable=True)
        )
        batch_op.add_column(
            sa.Column("material_usdz_sha256", sa.String(length=64), nullable=True)
        )
        batch_op.add_column(
            sa.Column(
                "material_usdz_versao",
                sa.Integer(),
                server_default=sa.text("0"),
                nullable=False,
            )
        )
        batch_op.add_column(
            sa.Column(
                "material_pbr_manifest",
                sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
                nullable=True,
            )
        )
        batch_op.create_check_constraint(
            op.f("ck_acabamentos_usdz_versao_nonneg"),
            "material_usdz_versao >= 0",
        )

    with op.batch_alter_table("peca_atributos_3d", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column(
                "escala_textura_u",
                sa.Numeric(precision=8, scale=4),
                server_default=sa.text("1.0000"),
                nullable=False,
            )
        )
        batch_op.add_column(
            sa.Column(
                "escala_textura_v",
                sa.Numeric(precision=8, scale=4),
                server_default=sa.text("1.0000"),
                nullable=False,
            )
        )
        batch_op.add_column(
            sa.Column(
                "rotacao_textura_graus",
                sa.Numeric(precision=6, scale=2),
                server_default=sa.text("0.00"),
                nullable=False,
            )
        )
        batch_op.add_column(
            sa.Column(
                "usar_projecao_planar",
                sa.Boolean(),
                server_default=sa.false(),
                nullable=False,
            )
        )
        batch_op.create_check_constraint(
            op.f("ck_peca_atributos_3d_escala_u_range"),
            "escala_textura_u >= 0.05 AND escala_textura_u <= 100.0",
        )
        batch_op.create_check_constraint(
            op.f("ck_peca_atributos_3d_escala_v_range"),
            "escala_textura_v >= 0.05 AND escala_textura_v <= 100.0",
        )
        batch_op.create_check_constraint(
            op.f("ck_peca_atributos_3d_rotacao_textura_range"),
            "rotacao_textura_graus >= -180.0 AND rotacao_textura_graus <= 180.0",
        )


def downgrade() -> None:
    """Remove UV transform fields from peca_atributos_3d and USDZ columns from acabamentos."""
    with op.batch_alter_table("peca_atributos_3d", schema=None) as batch_op:
        batch_op.drop_constraint(
            op.f("ck_peca_atributos_3d_rotacao_textura_range"),
            type_="check",
        )
        batch_op.drop_constraint(
            op.f("ck_peca_atributos_3d_escala_v_range"),
            type_="check",
        )
        batch_op.drop_constraint(
            op.f("ck_peca_atributos_3d_escala_u_range"),
            type_="check",
        )
        batch_op.drop_column("usar_projecao_planar")
        batch_op.drop_column("rotacao_textura_graus")
        batch_op.drop_column("escala_textura_v")
        batch_op.drop_column("escala_textura_u")

    with op.batch_alter_table("acabamentos", schema=None) as batch_op:
        batch_op.drop_constraint(
            op.f("ck_acabamentos_usdz_versao_nonneg"),
            type_="check",
        )
        batch_op.drop_column("material_pbr_manifest")
        batch_op.drop_column("material_usdz_versao")
        batch_op.drop_column("material_usdz_sha256")
        batch_op.drop_column("material_usdz_tamanho_bytes")
        batch_op.drop_column("material_usdz_nome_original")
        batch_op.drop_column("material_usdz_storage_key")
