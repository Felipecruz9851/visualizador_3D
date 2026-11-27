"""Initial portable schema for modelos_3d, acabamentos, pecas_3d, and peca_atributos_3d.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-11-26 17:30:00.000000

"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "0001_initial_schema"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """Create initial tables, named CHECK constraints, FKs, and indexes."""
    op.create_table(
        "modelos_3d",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("cod_modelo", sa.String(length=64), nullable=False),
        sa.Column("nome", sa.String(length=200), nullable=True),
        sa.Column("descricao", sa.Text(), nullable=True),
        sa.Column("codigo_produto_externo", sa.String(length=100), nullable=True),
        sa.Column(
            "unidade_medida",
            sa.String(length=4),
            server_default=sa.text("'mm'"),
            nullable=False,
        ),
        sa.Column("glb_storage_key", sa.String(length=512), nullable=False),
        sa.Column("glb_nome_original", sa.String(length=255), nullable=False),
        sa.Column("glb_tamanho_bytes", sa.BigInteger(), nullable=False),
        sa.Column("glb_sha256", sa.String(length=64), nullable=False),
        sa.Column(
            "glb_versao",
            sa.Integer(),
            server_default=sa.text("1"),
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
            "length(trim(cod_modelo)) > 0",
            name=op.f("ck_modelos_3d_cod_modelo_nonempty"),
        ),
        sa.CheckConstraint(
            "unidade_medida IN ('mm', 'cm', 'm')",
            name=op.f("ck_modelos_3d_unidade_medida"),
        ),
        sa.CheckConstraint(
            "length(trim(glb_storage_key)) > 0",
            name=op.f("ck_modelos_3d_glb_storage_key_nonempty"),
        ),
        sa.CheckConstraint(
            "length(trim(glb_nome_original)) > 0",
            name=op.f("ck_modelos_3d_glb_nome_original_nonempty"),
        ),
        sa.CheckConstraint(
            "glb_tamanho_bytes > 0",
            name=op.f("ck_modelos_3d_glb_tamanho_pos"),
        ),
        sa.CheckConstraint(
            "length(glb_sha256) = 64",
            name=op.f("ck_modelos_3d_glb_sha256_len"),
        ),
        sa.CheckConstraint(
            "glb_versao >= 1",
            name=op.f("ck_modelos_3d_glb_versao_pos"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_modelos_3d")),
        sa.UniqueConstraint("cod_modelo", name=op.f("uq_modelos_3d_cod_modelo")),
    )
    op.create_index(
        "ix_modelos_3d_codigo_produto_externo",
        "modelos_3d",
        ["codigo_produto_externo"],
        unique=False,
    )

    op.create_table(
        "acabamentos",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("codigo_acabamento", sa.String(length=64), nullable=False),
        sa.Column("categoria", sa.String(length=32), nullable=False),
        sa.Column("descricao", sa.String(length=255), nullable=False),
        sa.Column("cor_hex", sa.String(length=7), nullable=False),
        sa.Column("codigo_lamina", sa.String(length=64), nullable=True),
        sa.Column("cor_codigo", sa.String(length=64), nullable=True),
        sa.Column("brilho", sa.String(length=16), nullable=True),
        sa.Column("textura", sa.String(length=24), nullable=True),
        sa.Column("codigo_tecido", sa.String(length=64), nullable=True),
        sa.Column(
            "parametros_visuais",
            sa.JSON().with_variant(postgresql.JSONB(astext_type=sa.Text()), "postgresql"),
            nullable=True,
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
            "length(trim(codigo_acabamento)) > 0",
            name=op.f("ck_acabamentos_codigo_nonempty"),
        ),
        sa.CheckConstraint(
            "categoria IN ('madeira', 'laca', 'pintura_eletrostatica', 'tecido')",
            name=op.f("ck_acabamentos_categoria"),
        ),
        sa.CheckConstraint(
            "length(trim(descricao)) > 0",
            name=op.f("ck_acabamentos_descricao_nonempty"),
        ),
        sa.CheckConstraint(
            "length(cor_hex) = 7 AND cor_hex LIKE '#______'",
            name=op.f("ck_acabamentos_cor_hex_shape"),
        ),
        sa.CheckConstraint(
            "brilho IS NULL OR brilho IN ('fosco', 'acetinado', 'brilho')",
            name=op.f("ck_acabamentos_brilho"),
        ),
        sa.CheckConstraint(
            "textura IS NULL OR textura IN ('lisa', 'microtexturizada')",
            name=op.f("ck_acabamentos_textura"),
        ),
        sa.CheckConstraint(
            "(categoria != 'madeira') OR ("
            "codigo_lamina IS NOT NULL AND length(trim(codigo_lamina)) > 0 "
            "AND cor_codigo IS NULL AND brilho IS NULL "
            "AND textura IS NULL AND codigo_tecido IS NULL"
            ")",
            name=op.f("ck_acabamentos_madeira"),
        ),
        sa.CheckConstraint(
            "(categoria != 'laca') OR ("
            "cor_codigo IS NOT NULL AND length(trim(cor_codigo)) > 0 "
            "AND brilho IS NOT NULL AND codigo_lamina IS NULL "
            "AND textura IS NULL AND codigo_tecido IS NULL"
            ")",
            name=op.f("ck_acabamentos_laca"),
        ),
        sa.CheckConstraint(
            "(categoria != 'pintura_eletrostatica') OR ("
            "cor_codigo IS NOT NULL AND length(trim(cor_codigo)) > 0 "
            "AND textura IS NOT NULL AND codigo_lamina IS NULL "
            "AND brilho IS NULL AND codigo_tecido IS NULL"
            ")",
            name=op.f("ck_acabamentos_pintura"),
        ),
        sa.CheckConstraint(
            "(categoria != 'tecido') OR ("
            "codigo_tecido IS NOT NULL AND length(trim(codigo_tecido)) > 0 "
            "AND codigo_lamina IS NULL AND cor_codigo IS NULL "
            "AND brilho IS NULL AND textura IS NULL"
            ")",
            name=op.f("ck_acabamentos_tecido"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_acabamentos")),
        sa.UniqueConstraint("codigo_acabamento", name=op.f("uq_acabamentos_codigo_acabamento")),
    )
    op.create_index("ix_acabamentos_categoria", "acabamentos", ["categoria"], unique=False)

    op.create_table(
        "pecas_3d",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("modelo_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("node_name_3d", sa.String(length=255), nullable=True),
        sa.Column("node_path_3d", sa.String(length=512), nullable=True),
        sa.Column("rotulo_exibicao", sa.String(length=200), nullable=False),
        sa.Column("codigo_peca_externo", sa.String(length=100), nullable=True),
        sa.Column(
            "dim_x",
            sa.Numeric(precision=12, scale=4),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "dim_y",
            sa.Numeric(precision=12, scale=4),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "dim_z",
            sa.Numeric(precision=12, scale=4),
            server_default=sa.text("0"),
            nullable=False,
        ),
        sa.Column(
            "tem_material_glb",
            sa.Boolean(),
            server_default=sa.false(),
            nullable=False,
        ),
        sa.Column(
            "visivel_padrao",
            sa.Boolean(),
            server_default=sa.true(),
            nullable=False,
        ),
        sa.Column(
            "status_conciliacao",
            sa.String(length=24),
            server_default=sa.text("'pendente_revisao'"),
            nullable=False,
        ),
        sa.Column("observacoes", sa.Text(), nullable=True),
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
            "node_name_3d IS NULL OR length(trim(node_name_3d)) > 0",
            name=op.f("ck_pecas_3d_node_name_nonempty"),
        ),
        sa.CheckConstraint(
            "length(trim(rotulo_exibicao)) > 0",
            name=op.f("ck_pecas_3d_rotulo_nonempty"),
        ),
        sa.CheckConstraint(
            "dim_x >= 0 AND dim_x <= 99999999.9999",
            name=op.f("ck_pecas_3d_dim_x_range"),
        ),
        sa.CheckConstraint(
            "dim_y >= 0 AND dim_y <= 99999999.9999",
            name=op.f("ck_pecas_3d_dim_y_range"),
        ),
        sa.CheckConstraint(
            "dim_z >= 0 AND dim_z <= 99999999.9999",
            name=op.f("ck_pecas_3d_dim_z_range"),
        ),
        sa.CheckConstraint(
            "status_conciliacao IN ('ativa', 'pendente_revisao', 'ausente_no_3d', 'ignorada')",
            name=op.f("ck_pecas_3d_status_conciliacao"),
        ),
        sa.CheckConstraint(
            "ordem_exibicao >= 0",
            name=op.f("ck_pecas_3d_ordem_nonneg"),
        ),
        sa.ForeignKeyConstraint(
            ["modelo_id"],
            ["modelos_3d.id"],
            name=op.f("fk_pecas_3d_modelo_id_modelos_3d"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_pecas_3d")),
    )
    op.create_index("ix_pecas_3d_modelo_ordem", "pecas_3d", ["modelo_id", "ordem_exibicao"], unique=False)
    op.create_index("ix_pecas_3d_modelo_status", "pecas_3d", ["modelo_id", "status_conciliacao"], unique=False)
    op.create_index(
        "uq_pecas_3d_modelo_node",
        "pecas_3d",
        ["modelo_id", "node_name_3d"],
        unique=True,
        sqlite_where=sa.text("node_name_3d IS NOT NULL"),
        postgresql_where=sa.text("node_name_3d IS NOT NULL"),
    )

    op.create_table(
        "peca_atributos_3d",
        sa.Column("id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("peca_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("acabamento_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("sentido_veio", sa.String(length=16), nullable=True),
        sa.Column("angulo_veio_graus", sa.Numeric(precision=6, scale=2), nullable=True),
        sa.Column("sentido_trama", sa.String(length=16), nullable=True),
        sa.Column("observacao_visual", sa.String(length=255), nullable=True),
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
            "sentido_veio IS NULL OR sentido_veio IN ('comprimento', 'largura', 'nao_aplica')",
            name=op.f("ck_peca_atributos_3d_sentido_veio"),
        ),
        sa.CheckConstraint(
            "angulo_veio_graus IS NULL OR "
            "(angulo_veio_graus >= -180.0 AND angulo_veio_graus <= 180.0)",
            name=op.f("ck_peca_atributos_3d_angulo_range"),
        ),
        sa.CheckConstraint(
            "sentido_trama IS NULL OR sentido_trama IN ('padrao', 'rotacionado_90')",
            name=op.f("ck_peca_atributos_3d_sentido_trama"),
        ),
        sa.ForeignKeyConstraint(
            ["acabamento_id"],
            ["acabamentos.id"],
            name=op.f("fk_peca_atributos_3d_acabamento_id_acabamentos"),
            ondelete="RESTRICT",
        ),
        sa.ForeignKeyConstraint(
            ["peca_id"],
            ["pecas_3d.id"],
            name=op.f("fk_peca_atributos_3d_peca_id_pecas_3d"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_peca_atributos_3d")),
        sa.UniqueConstraint("peca_id", name=op.f("uq_peca_atributos_3d_peca_id")),
    )
    op.create_index(
        "ix_peca_atributos_3d_acabamento_id",
        "peca_atributos_3d",
        ["acabamento_id"],
        unique=False,
    )


def downgrade() -> None:
    """Drop initial tables and indexes in reverse FK dependency order."""
    op.drop_index("ix_peca_atributos_3d_acabamento_id", table_name="peca_atributos_3d")
    op.drop_table("peca_atributos_3d")

    op.drop_index("uq_pecas_3d_modelo_node", table_name="pecas_3d")
    op.drop_index("ix_pecas_3d_modelo_status", table_name="pecas_3d")
    op.drop_index("ix_pecas_3d_modelo_ordem", table_name="pecas_3d")
    op.drop_table("pecas_3d")

    op.drop_index("ix_acabamentos_categoria", table_name="acabamentos")
    op.drop_table("acabamentos")

    op.drop_index("ix_modelos_3d_codigo_produto_externo", table_name="modelos_3d")
    op.drop_table("modelos_3d")
