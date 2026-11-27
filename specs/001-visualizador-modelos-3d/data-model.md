# Data Model: Cadastro e Visualização Interativa de Modelos 3D

**Feature Branch**: `001-visualizador-modelos-3d`  
**Date**: 2026-11-26  
**Database Engines**: SQLite 3.35+ (WAL mode, `PRAGMA foreign_keys=ON`) in local/single-node deployment, with full schema, constraint, session, Alembic, and operational parity for PostgreSQL 15+ (`postgresql+psycopg://`).

---

## 1. Entity Relationship Overview

```text
modelos_3d (1) ──────< (N) pecas_3d (1) ────── (0..1) peca_atributos_3d (N) >────── (1) acabamentos
               ON DELETE CASCADE            ON DELETE CASCADE              ON DELETE RESTRICT
```

- **`modelos_3d`**: Root aggregate representing a 3D product/assembly, its active `.glb` relative storage key (active-only file retention, max 100 MB), SHA-256 fingerprint, monotonic version counter (`glb_versao`), and explicit frontend display unit (`mm`, `cm`, `m`, defaulting to canonical `mm` storage).
- **`pecas_3d`**: Individual components extracted from `.glb` nodes (`node_name_3d IS NOT NULL`) or created manually as logical parts (`node_name_3d IS NULL`), storing calculated bounding box dimensions, embedded material flag, default visibility, deterministic display order, and reconciliation status.
- **`acabamentos`**: Reusable catalog of standardized finishes across the four domain categories (`madeira`, `laca`, `pintura_eletrostatica`, `tecido`) with strict category-specific attributes and visual parameters.
- **`peca_atributos_3d`**: 1-to-0..1 presentation assignment linking a `pecas_3d` row to an `acabamentos` catalog entry along with geometry-dependent grain/weave orientation (`sentido_veio`, `angulo_veio_graus`, `sentido_trama`) and optional `observacao_visual`.

---

## 2. Portable SQLAlchemy 2.0 Types, `MetaData` Naming Convention & Dialect Parity

### 2.1 `MetaData` Naming Convention (`backend/app/db/base.py`)

All ORM models inherit from a single `DeclarativeBase` configured with a deterministic `MetaData(naming_convention=...)` dictionary. This ensures Alembic generates identical, predictable constraint and index names across SQLite batch migrations and PostgreSQL native `ALTER TABLE` migrations:

```python
NAMING_CONVENTION: dict[str, str] = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}
```

> **Naming Rule**: Every `CheckConstraint(..., name="<short_name>")` receives the short constraint name (e.g., `name="unidade_medida"`), which SQLAlchemy automatically expands via `NAMING_CONVENTION` to `ck_modelos_3d_unidade_medida`. Explicit partial/composite indexes use explicit names (`uq_pecas_3d_modelo_node`, `ix_pecas_3d_modelo_status`).

### 2.2 Cross-Dialect Type Parity Matrix

| Logical Domain Type                        | SQLAlchemy 2.0 Type                                             | SQLite Storage & Behavior                                                                   | PostgreSQL (`psycopg`) Storage & Behavior                            | Python / API Contract & Parity Rules                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| :----------------------------------------- | :-------------------------------------------------------------- | :------------------------------------------------------------------------------------------ | :------------------------------------------------------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **UUID Identifier**                        | `Uuid(as_uuid=True)`                                            | `CHAR(32)` (lowercase hex without hyphens; SQLAlchemy 2.0 built-in default on SQLite)       | Native `UUID` (16-byte binary)                                       | Always returns `uuid.UUID` in Python ORM; serialized as standard 36-char hyphenated RFC 4122 UUID string in JSON (`format: uuid`). Never assume `CHAR(36)` raw SQL substrings in SQLite.                                                                                                                                                                                                                                                                                   |
| **UTC Timestamp**                          | `UTCDateTime(TypeDecorator)` wrapping `DateTime(timezone=True)` | `DATETIME` text; SQLite has no native timezone storage and returns naive `datetime` objects | `TIMESTAMP WITH TIME ZONE` (`TIMESTAMPTZ`), stored & returned in UTC | `UTCDateTime.process_bind_param` requires/normalizes `timezone.utc` (`astimezone(timezone.utc)`); `process_result_value` attaches `timezone.utc` when SQLite returns naive `datetime`. Columns combine `server_default=func.now()` with Python UTC `default`/`onupdate=lambda: datetime.now(timezone.utc)`.                                                                                                                                                                |
| **Dimensions (`dim_x`, `dim_y`, `dim_z`)** | `Numeric(12, 4)`                                                | `NUMERIC` affinity (stored as `INTEGER`/`REAL` float internally by SQLite)                  | Exact fixed-point `NUMERIC(12, 4)`                                   | ORM returns `decimal.Decimal` (`asdecimal=True`). Strict bounded range `0 <= dim_* <= 99999999.9999` (`10^8 - 10^-4`) enforced both in Pydantic (`minimum: 0`, `maximum: 99999999.9999`) and portable DB `CHECK` constraints so SQLite never accepts values that overflow PostgreSQL `NUMERIC(12, 4)`. Pydantic response schemas (`PecaResponse`) **MUST** serialize as JSON `number` (`float`), never `Decimal` JSON string. Dual-DB tests assert equality within `1e-4`. |
| **Grain Angle (`angulo_veio_graus`)**      | `Numeric(6, 2)`                                                 | `NUMERIC` affinity (`REAL` float internally)                                                | Exact fixed-point `NUMERIC(6, 2)`                                    | ORM returns `decimal.Decimal                                                                                                                                                                                                                                                                                                                                                                                                                                               | None`. Pydantic response schemas (`PecaAtributosResponse`) **MUST** serialize as JSON `number | null` (`float | None`). Dual-DB tests assert equality within `1e-2`. |
| **Visual Hints (`parametros_visuais`)**    | `JSON().with_variant(JSONB(), "postgresql")`                    | `TEXT` storing UTF-8 JSON                                                                   | Binary `JSONB`                                                       | Treated strictly as an opaque JSON object validated by Pydantic `ParametrosVisuais` (`roughness`, `metalness`, `grain_contrast`). **Prohibited**: SQL-dialect-specific JSON operators (`->>`, `@>`, `json_extract`) in queries.                                                                                                                                                                                                                                            |
| **Boolean Flags**                          | `Boolean`                                                       | `INTEGER` (`0`/`1`) with `CHECK` generated by SQLAlchemy                                    | Native `BOOLEAN` (`false`/`true`)                                    | **MUST** use `server_default=sa.false()` or `server_default=sa.true()` (never raw `0`/`1`, which PostgreSQL rejects on `BOOLEAN` columns), paired with Python `default=False`/`True`.                                                                                                                                                                                                                                                                                      |
| **Bounded Codes & Enums**                  | `String(N)` + named `CHECK`                                     | `VARCHAR(N)` with `CHECK` constraint                                                        | `VARCHAR(N)` with `CHECK` constraint                                 | Portable `String(N) + CHECK` avoids PostgreSQL `CREATE TYPE ... ENUM` migration friction (`ALTER TYPE`) while enforcing identical allowed values on both engines.                                                                                                                                                                                                                                                                                                          |
| **Long Text**                              | `Text`                                                          | `TEXT`                                                                                      | `TEXT`                                                               | Identical unbounded UTF-8 text behavior (`descricao`, `observacoes`).                                                                                                                                                                                                                                                                                                                                                                                                      |
| **Counters & Byte Sizes**                  | `Integer` / `BigInteger`                                        | `INTEGER` / `BIGINT` (64-bit signed)                                                        | `INTEGER` (32-bit) / `BIGINT` (64-bit)                               | `glb_tamanho_bytes` uses `BigInteger` for >2 GB headroom; `glb_versao` and `ordem_exibicao` use `Integer`.                                                                                                                                                                                                                                                                                                                                                                 |

### 2.3 Dialect Nuances & Mandatory Serialization Rules

1. **`UTCDateTime` `TypeDecorator` Behavior**:
   - `cache_ok = True` on `UTCDateTime(TypeDecorator)` so SQLAlchemy statement caching remains enabled.
   - Direct SQL `func.now()` (`CURRENT_TIMESTAMP`) in SQLite has 1-second precision and returns a naive string converted by SQLAlchemy; Python-side `default=lambda: datetime.now(timezone.utc)` and `onupdate=lambda: datetime.now(timezone.utc)` guarantee microsecond precision on ORM writes across both SQLite and PostgreSQL, while `server_default=func.now()` keeps raw SQL/migration inserts valid.
2. **`cor_hex` Validation Nuance (`#RRGGBB`)**:
   - SQLite `LIKE` is ASCII case-insensitive (`GLOB` is SQLite-only and case-sensitive), whereas PostgreSQL `LIKE` is case-sensitive and regex `~ '^#[0-9A-Fa-f]{6}$'` is PostgreSQL-only. Neither standard `LIKE` nor `GLOB`/`~` alone is both hex-strict and single-DDL portable.
   - Therefore, the schema defines a **portable `CHECK`** (`length(cor_hex) = 7 AND cor_hex LIKE '#______'`) that executes identically on both SQLite and PostgreSQL, while Pydantic enforces the exact regex `^#[0-9A-Fa-f]{6}$` on all API inputs prior to commit.
3. **Numeric `Decimal` → JSON `number` (`float`)**:
   - In Pydantic v2, `Decimal` fields serialize to JSON strings (`"620.0000"`) by default, violating `openapi.yaml`'s `type: number` contract. Response schemas (`PecaResponse`, `PecaAtributosResponse`) declare `float` (or `float | None`) with `from_attributes=True`, coercing ORM `Decimal` values to JSON numbers cleanly.

---

## 3. Tables, Columns, Named Constraints & Indexes

### 3.1 `modelos_3d`

| Column                   | SQLAlchemy / Portable Type | Nullable   | Default (Python / Server)  | Constraints & Validation                                                                                                                                                                      |
| :----------------------- | :------------------------- | :--------- | :------------------------- | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                     | `Uuid(as_uuid=True)`       | `NOT NULL` | `uuid.uuid4` / —           | `PRIMARY KEY` (`pk_modelos_3d`)                                                                                                                                                               |
| `cod_modelo`             | `String(64)`               | `NOT NULL` | —                          | `UNIQUE` (`uq_modelos_3d_cod_modelo`); `ck_modelos_3d_cod_modelo_nonempty`; API pattern `^[A-Za-z0-9._-]+$`                                                                                   |
| `nome`                   | `String(200)`              | `NULL`     | `None` / `NULL`            | Optional display title (blank multipart strings normalized to `NULL`)                                                                                                                         |
| `descricao`              | `Text`                     | `NULL`     | `None` / `NULL`            | Optional technical description (blank multipart strings normalized to `NULL`)                                                                                                                 |
| `codigo_produto_externo` | `String(100)`              | `NULL`     | `None` / `NULL`            | Lightweight external ERP/spec reference (Principle I; blank normalized to `NULL`)                                                                                                             |
| `unidade_medida`         | `String(4)`                | `NOT NULL` | `'mm'` / `sa.text("'mm'")` | `ck_modelos_3d_unidade_medida`: `unidade_medida IN ('mm', 'cm', 'm')`; canonical storage is `mm` — changing this field alters only converted frontend display (`mm` ×1, `cm` ÷10, `m` ÷1000)  |
| `glb_storage_key`        | `String(512)`              | `NOT NULL` | —                          | `ck_modelos_3d_glb_storage_key_nonempty`; relative POSIX path under `STORAGE_DIR` (`modelos/<id>/v<ver>_<hash8>.glb`); active-only file retention (superseded binary deleted after DB commit) |
| `glb_nome_original`      | `String(255)`              | `NOT NULL` | —                          | `ck_modelos_3d_glb_nome_original_nonempty`; sanitized uploaded filename                                                                                                                       |
| `glb_tamanho_bytes`      | `BigInteger`               | `NOT NULL` | —                          | `ck_modelos_3d_glb_tamanho_pos`: `glb_tamanho_bytes > 0` (API enforces `<= MAX_GLB_SIZE_BYTES`, default `104857600` bytes / 100 MB)                                                           |
| `glb_sha256`             | `String(64)`               | `NOT NULL` | —                          | `ck_modelos_3d_glb_sha256_len`: `length(glb_sha256) = 64` (lowercase 64-char hex validated in service)                                                                                        |
| `glb_versao`             | `Integer`                  | `NOT NULL` | `1` / `sa.text("1")`       | `ck_modelos_3d_glb_versao_pos`: `glb_versao >= 1` — monotonically incremented on distinct `.glb` replacement while retaining only the active file on disk                                     |
| `created_at`             | `UTCDateTime`              | `NOT NULL` | `UTC now` / `func.now()`   | Immutable creation timestamp                                                                                                                                                                  |
| `updated_at`             | `UTCDateTime`              | `NOT NULL` | `UTC now` / `func.now()`   | Auto-updated on metadata or `.glb` changes                                                                                                                                                    |

**Named `CHECK` Constraints**:

- `ck_modelos_3d_cod_modelo_nonempty`: `length(trim(cod_modelo)) > 0`
- `ck_modelos_3d_unidade_medida`: `unidade_medida IN ('mm', 'cm', 'm')`
- `ck_modelos_3d_glb_storage_key_nonempty`: `length(trim(glb_storage_key)) > 0`
- `ck_modelos_3d_glb_nome_original_nonempty`: `length(trim(glb_nome_original)) > 0`
- `ck_modelos_3d_glb_tamanho_pos`: `glb_tamanho_bytes > 0`
- `ck_modelos_3d_glb_sha256_len`: `length(glb_sha256) = 64`
- `ck_modelos_3d_glb_versao_pos`: `glb_versao >= 1`

**Indexes**:

- `uq_modelos_3d_cod_modelo` (`UNIQUE` on `cod_modelo`)
- `ix_modelos_3d_codigo_produto_externo` (non-unique on `codigo_produto_externo`, for external cross-reference filtering)

**Derived API Counters (`ModeloResponse`, computed by SQL aggregation — never stored as denormalized columns)**:

- `total_pecas`: `COUNT(pecas_3d.id)` where `pecas_3d.modelo_id = modelos_3d.id` (all parts registered in the model table across all statuses).
- `pecas_pendentes_revisao`: `COUNT(pecas_3d.id)` where `pecas_3d.modelo_id = modelos_3d.id AND pecas_3d.status_conciliacao = 'pendente_revisao'`.
- `pecas_ausentes_no_3d`: `COUNT(pecas_3d.id)` where `pecas_3d.modelo_id = modelos_3d.id AND pecas_3d.status_conciliacao = 'ausente_no_3d'`.

---

### 3.2 `acabamentos`

| Column               | SQLAlchemy / Portable Type                   | Nullable   | Default (Python / Server) | Constraints & Validation                                                                                                                                 |
| :------------------- | :------------------------------------------- | :--------- | :------------------------ | :------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                 | `Uuid(as_uuid=True)`                         | `NOT NULL` | `uuid.uuid4` / —          | `PRIMARY KEY` (`pk_acabamentos`)                                                                                                                         |
| `codigo_acabamento`  | `String(64)`                                 | `NOT NULL` | —                         | `UNIQUE` (`uq_acabamentos_codigo_acabamento`); editable with uniqueness check (`409`); `ck_acabamentos_codigo_nonempty`; API pattern `^[A-Za-z0-9._-]+$` |
| `categoria`          | `String(32)`                                 | `NOT NULL` | —                         | `ck_acabamentos_categoria`: `categoria IN ('madeira', 'laca', 'pintura_eletrostatica', 'tecido')` (immutable after creation)                             |
| `descricao`          | `String(255)`                                | `NOT NULL` | —                         | `ck_acabamentos_descricao_nonempty`; human-readable finish name/description                                                                              |
| `cor_hex`            | `String(7)`                                  | `NOT NULL` | —                         | `ck_acabamentos_cor_hex_shape`: `length(cor_hex) = 7 AND cor_hex LIKE '#______'` (strict `^#[0-9A-Fa-f]{6}$` in Pydantic)                                |
| `codigo_lamina`      | `String(64)`                                 | `NULL`     | `None` / `NULL`           | Required non-empty when `categoria = 'madeira'`; `NULL` otherwise                                                                                        |
| `cor_codigo`         | `String(64)`                                 | `NULL`     | `None` / `NULL`           | Required non-empty when `categoria IN ('laca', 'pintura_eletrostatica')`; `NULL` otherwise                                                               |
| `brilho`             | `String(16)`                                 | `NULL`     | `None` / `NULL`           | `ck_acabamentos_brilho`: `brilho IS NULL OR brilho IN ('fosco', 'acetinado', 'brilho')`                                                                  |
| `textura`            | `String(24)`                                 | `NULL`     | `None` / `NULL`           | `ck_acabamentos_textura`: `textura IS NULL OR textura IN ('lisa', 'microtexturizada')`                                                                   |
| `codigo_tecido`      | `String(64)`                                 | `NULL`     | `None` / `NULL`           | Required non-empty when `categoria = 'tecido'`; `NULL` otherwise                                                                                         |
| `parametros_visuais` | `JSON().with_variant(JSONB(), "postgresql")` | `NULL`     | `None` / `NULL`           | Optional PBR hints (`roughness`, `metalness`, `grain_contrast`)                                                                                          |
| `created_at`         | `UTCDateTime`                                | `NOT NULL` | `UTC now` / `func.now()`  | Immutable creation timestamp                                                                                                                             |
| `updated_at`         | `UTCDateTime`                                | `NOT NULL` | `UTC now` / `func.now()`  | Auto-updated on finish edit                                                                                                                              |

**Named `CHECK` Constraints**:

- `ck_acabamentos_codigo_nonempty`: `length(trim(codigo_acabamento)) > 0`
- `ck_acabamentos_categoria`: `categoria IN ('madeira', 'laca', 'pintura_eletrostatica', 'tecido')`
- `ck_acabamentos_descricao_nonempty`: `length(trim(descricao)) > 0`
- `ck_acabamentos_cor_hex_shape`: `length(cor_hex) = 7 AND cor_hex LIKE '#______'`
- `ck_acabamentos_brilho`: `brilho IS NULL OR brilho IN ('fosco', 'acetinado', 'brilho')`
- `ck_acabamentos_textura`: `textura IS NULL OR textura IN ('lisa', 'microtexturizada')`
- **Category Integrity `CHECK` Constraints**:
  - `ck_acabamentos_madeira`: `(categoria != 'madeira') OR (codigo_lamina IS NOT NULL AND length(trim(codigo_lamina)) > 0 AND cor_codigo IS NULL AND brilho IS NULL AND textura IS NULL AND codigo_tecido IS NULL)`
  - `ck_acabamentos_laca`: `(categoria != 'laca') OR (cor_codigo IS NOT NULL AND length(trim(cor_codigo)) > 0 AND brilho IS NOT NULL AND codigo_lamina IS NULL AND textura IS NULL AND codigo_tecido IS NULL)`
  - `ck_acabamentos_pintura`: `(categoria != 'pintura_eletrostatica') OR (cor_codigo IS NOT NULL AND length(trim(cor_codigo)) > 0 AND textura IS NOT NULL AND codigo_lamina IS NULL AND brilho IS NULL AND codigo_tecido IS NULL)`
  - `ck_acabamentos_tecido`: `(categoria != 'tecido') OR (codigo_tecido IS NOT NULL AND length(trim(codigo_tecido)) > 0 AND codigo_lamina IS NULL AND cor_codigo IS NULL AND brilho IS NULL AND textura IS NULL)`

**Indexes**:

- `uq_acabamentos_codigo_acabamento` (`UNIQUE` on `codigo_acabamento`)
- `ix_acabamentos_categoria` on `(categoria)`

**Derived API Counter (`AcabamentoResponse`)**:

- `pecas_vinculadas_count`: `COUNT(peca_atributos_3d.id)` where `peca_atributos_3d.acabamento_id = acabamentos.id`.

---

### 3.3 `pecas_3d`

| Column                | SQLAlchemy / Portable Type | Nullable   | Default (Python / Server)                              | Constraints & Validation                                                                                                                                                                                                       |
| :-------------------- | :------------------------- | :--------- | :----------------------------------------------------- | :----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                  | `Uuid(as_uuid=True)`       | `NOT NULL` | `uuid.uuid4` / —                                       | `PRIMARY KEY` (`pk_pecas_3d`)                                                                                                                                                                                                  |
| `modelo_id`           | `Uuid(as_uuid=True)`       | `NOT NULL` | —                                                      | `FOREIGN KEY (modelo_id) REFERENCES modelos_3d(id) ON DELETE CASCADE` (`fk_pecas_3d_modelo_id_modelos_3d`)                                                                                                                     |
| `node_name_3d`        | `String(255)`              | `NULL`     | `None` / `NULL`                                        | Deterministic 3D scene mesh key (`NULL` for logical parts); `ck_pecas_3d_node_name_nonempty`                                                                                                                                   |
| `node_path_3d`        | `String(512)`              | `NULL`     | `None` / `NULL`                                        | Scene-graph hierarchy path (e.g., `Cena/Base/Tampo`)                                                                                                                                                                           |
| `rotulo_exibicao`     | `String(200)`              | `NOT NULL` | —                                                      | `ck_pecas_3d_rotulo_nonempty`; editable display label initialized from `node_name_3d` on capture                                                                                                                               |
| `codigo_peca_externo` | `String(100)`              | `NULL`     | `None` / `NULL`                                        | Optional external ERP/BOM part code                                                                                                                                                                                            |
| `dim_x`               | `Numeric(12, 4)`           | `NOT NULL` | `Decimal("0.0000")` / `sa.text("0")`                   | Width (Largura) in canonical `mm` (never mutated on `unidade_medida` display switch); `ck_pecas_3d_dim_x_range` (`0 <= dim_x <= 99999999.9999`)                                                                                |
| `dim_y`               | `Numeric(12, 4)`           | `NOT NULL` | `Decimal("0.0000")` / `sa.text("0")`                   | Height (Altura) in canonical `mm` (never mutated on `unidade_medida` display switch); `ck_pecas_3d_dim_y_range` (`0 <= dim_y <= 99999999.9999`)                                                                                |
| `dim_z`               | `Numeric(12, 4)`           | `NOT NULL` | `Decimal("0.0000")` / `sa.text("0")`                   | Depth (Profundidade) in canonical `mm` (never mutated on `unidade_medida` display switch); `ck_pecas_3d_dim_z_range` (`0 <= dim_z <= 99999999.9999`)                                                                           |
| `tem_material_glb`    | `Boolean`                  | `NOT NULL` | `False` / `sa.false()`                                 | `True` if glTF mesh primitive defines an embedded material                                                                                                                                                                     |
| `visivel_padrao`      | `Boolean`                  | `NOT NULL` | `True` / `sa.true()`                                   | Default initial visibility in the 3D viewport                                                                                                                                                                                  |
| `status_conciliacao`  | `String(24)`               | `NOT NULL` | `'pendente_revisao'` / `sa.text("'pendente_revisao'")` | `ck_pecas_3d_status_conciliacao`: `status_conciliacao IN ('ativa', 'pendente_revisao', 'ausente_no_3d', 'ignorada')` (`.glb` captures start `'pendente_revisao'`; manual logical parts `node_name_3d IS NULL` start `'ativa'`) |
| `observacoes`         | `Text`                     | `NULL`     | `None` / `NULL`                                        | Optional engineering/technical notes                                                                                                                                                                                           |
| `ordem_exibicao`      | `Integer`                  | `NOT NULL` | `0` / `sa.text("0")`                                   | `ck_pecas_3d_ordem_nonneg`: `ordem_exibicao >= 0`; deterministic scene traversal order                                                                                                                                         |
| `created_at`          | `UTCDateTime`              | `NOT NULL` | `UTC now` / `func.now()`                               | Immutable creation timestamp                                                                                                                                                                                                   |
| `updated_at`          | `UTCDateTime`              | `NOT NULL` | `UTC now` / `func.now()`                               | Auto-updated on edit or reconciliation                                                                                                                                                                                         |

**Named `CHECK` Constraints**:

- `ck_pecas_3d_node_name_nonempty`: `node_name_3d IS NULL OR length(trim(node_name_3d)) > 0`
- `ck_pecas_3d_rotulo_nonempty`: `length(trim(rotulo_exibicao)) > 0`
- `ck_pecas_3d_dim_x_range`: `dim_x >= 0 AND dim_x <= 99999999.9999`
- `ck_pecas_3d_dim_y_range`: `dim_y >= 0 AND dim_y <= 99999999.9999`
- `ck_pecas_3d_dim_z_range`: `dim_z >= 0 AND dim_z <= 99999999.9999`
- `ck_pecas_3d_status_conciliacao`: `status_conciliacao IN ('ativa', 'pendente_revisao', 'ausente_no_3d', 'ignorada')`
- `ck_pecas_3d_ordem_nonneg`: `ordem_exibicao >= 0`

**Portable Partial Unique Index & Regular Indexes**:

- **SQLAlchemy Dual-Dialect Declaration** (`pecas_3d.__table_args__`):
  ```python
  Index(
      "uq_pecas_3d_modelo_node",
      "modelo_id",
      "node_name_3d",
      unique=True,
      sqlite_where=text("node_name_3d IS NOT NULL"),
      postgresql_where=text("node_name_3d IS NOT NULL"),
  )
  ```
  - **DDL Emitted on Both SQLite (3.8+) & PostgreSQL**:
    `CREATE UNIQUE INDEX uq_pecas_3d_modelo_node ON pecas_3d (modelo_id, node_name_3d) WHERE node_name_3d IS NOT NULL;`
  - Permits arbitrarily many logical parts with `node_name_3d IS NULL` per model while guaranteeing unique non-null 3D node bindings per model.
- `ix_pecas_3d_modelo_status` on `(modelo_id, status_conciliacao)`
- `ix_pecas_3d_modelo_ordem` on `(modelo_id, ordem_exibicao)`

**Derived API Visual Rule (`PecaResponse`)**:

- `usa_cor_padrao_cinza`: `(not tem_material_glb) and (atributos is None)` (when `True`, frontend renders `#9CA3AF`).

---

### 3.4 `peca_atributos_3d`

| Column              | SQLAlchemy / Portable Type | Nullable   | Default (Python / Server) | Constraints & Validation                                                                                                                               |
| :------------------ | :------------------------- | :--------- | :------------------------ | :----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                | `Uuid(as_uuid=True)`       | `NOT NULL` | `uuid.uuid4` / —          | `PRIMARY KEY` (`pk_peca_atributos_3d`)                                                                                                                 |
| `peca_id`           | `Uuid(as_uuid=True)`       | `NOT NULL` | —                         | `UNIQUE` (`uq_peca_atributos_3d_peca_id`); `FOREIGN KEY (peca_id) REFERENCES pecas_3d(id) ON DELETE CASCADE` (`fk_peca_atributos_3d_peca_id_pecas_3d`) |
| `acabamento_id`     | `Uuid(as_uuid=True)`       | `NOT NULL` | —                         | `FOREIGN KEY (acabamento_id) REFERENCES acabamentos(id) ON DELETE RESTRICT` (`fk_peca_atributos_3d_acabamento_id_acabamentos`)                         |
| `sentido_veio`      | `String(16)`               | `NULL`     | `None` / `NULL`           | `ck_peca_atributos_3d_sentido_veio`: `sentido_veio IS NULL OR sentido_veio IN ('comprimento', 'largura', 'nao_aplica')`                                |
| `angulo_veio_graus` | `Numeric(6, 2)`            | `NULL`     | `None` / `NULL`           | `ck_peca_atributos_3d_angulo_range`: `angulo_veio_graus IS NULL OR (angulo_veio_graus >= -180.0 AND angulo_veio_graus <= 180.0)`                       |
| `sentido_trama`     | `String(16)`               | `NULL`     | `None` / `NULL`           | `ck_peca_atributos_3d_sentido_trama`: `sentido_trama IS NULL OR sentido_trama IN ('padrao', 'rotacionado_90')`                                         |
| `observacao_visual` | `String(255)`              | `NULL`     | `None` / `NULL`           | Optional visual presentation note (`maxLength: 255`)                                                                                                   |
| `created_at`        | `UTCDateTime`              | `NOT NULL` | `UTC now` / `func.now()`  | Immutable creation timestamp                                                                                                                           |
| `updated_at`        | `UTCDateTime`              | `NOT NULL` | `UTC now` / `func.now()`  | Auto-updated on attribute edit                                                                                                                         |

**Named `CHECK` Constraints**:

- `ck_peca_atributos_3d_sentido_veio`: `sentido_veio IS NULL OR sentido_veio IN ('comprimento', 'largura', 'nao_aplica')`
- `ck_peca_atributos_3d_angulo_range`: `angulo_veio_graus IS NULL OR (angulo_veio_graus >= -180.0 AND angulo_veio_graus <= 180.0)`
- `ck_peca_atributos_3d_sentido_trama`: `sentido_trama IS NULL OR sentido_trama IN ('padrao', 'rotacionado_90')`

**Indexes**:

- `uq_peca_atributos_3d_peca_id` (`UNIQUE` on `peca_id`)
- `ix_peca_atributos_3d_acabamento_id` on `(acabamento_id)` — mandatory because PostgreSQL does not auto-index FK columns; prevents sequential scans during `ON DELETE RESTRICT` checks and `pecas_vinculadas_count` queries.

**Application-Level Cross-Table Validation Rules** (enforced on `PUT /api/v1/pecas/{peca_id}/atributos` before commit):

1. When linked `acabamentos.categoria == 'madeira'`:
   - `sentido_veio` is **REQUIRED** (`'comprimento'`, `'largura'`, or `'nao_aplica'`).
   - `angulo_veio_graus` is optional (`-180.0` to `180.0`), only accepted when `sentido_veio != 'nao_aplica'` (must be `NULL` if `sentido_veio == 'nao_aplica'`).
   - `sentido_trama` MUST be `NULL`.
2. When linked `acabamentos.categoria == 'tecido'`:
   - `sentido_trama` is **REQUIRED** (`'padrao'` or `'rotacionado_90'`).
   - `sentido_veio` and `angulo_veio_graus` MUST be `NULL`.
3. When linked `acabamentos.categoria IN ('laca', 'pintura_eletrostatica')`:
   - `sentido_veio`, `angulo_veio_graus`, and `sentido_trama` MUST all be `NULL`.
4. Removing a finish assignment (`DELETE /api/v1/pecas/{peca_id}/atributos`) deletes the `peca_atributos_3d` row, reverting visual rendering to original GLB material (if `tem_material_glb = True`) or neutral gray fallback (`#9CA3AF`).

---

## 4. Deletion & Cascade Behavior Summary

| Parent Action        | Dependent Entity    | FK Policy            | SQLite Enforcement                                               | PostgreSQL Enforcement                                 | Resulting Behavior                                                                                                                                    |
| :------------------- | :------------------ | :------------------- | :--------------------------------------------------------------- | :----------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Delete `modelos_3d`  | `pecas_3d`          | `ON DELETE CASCADE`  | `PRAGMA foreign_keys=ON` per connection + `passive_deletes=True` | Native FK `ON DELETE CASCADE`                          | All model parts and their `peca_atributos_3d` are deleted; backend removes stored `.glb` files for that model after DB commit.                        |
| Delete `pecas_3d`    | `peca_atributos_3d` | `ON DELETE CASCADE`  | `PRAGMA foreign_keys=ON` per connection + `passive_deletes=True` | Native FK `ON DELETE CASCADE`                          | Part's finish assignment is deleted automatically; catalog `acabamentos` row remains intact.                                                          |
| Delete `acabamentos` | `peca_atributos_3d` | `ON DELETE RESTRICT` | `PRAGMA foreign_keys=ON` raises `IntegrityError`                 | Native FK `ON DELETE RESTRICT` raises `IntegrityError` | Blocked cleanly at service (`409 Conflict`, `ACABAMENTO_IN_USE` with exact `pecas_vinculadas_count`) and enforced at DB level against direct deletes. |

> **Active-Only `.glb` File Retention (`PUT /api/v1/modelos/{modelo_id}/glb`)**: When replacing a model's `.glb` with a distinct SHA-256 (`<= 100 MB` / `MAX_GLB_SIZE_BYTES = 104857600`), the backend writes the new file atomically, commits the DB transaction incrementing `glb_versao` and updating `glb_sha256` / `glb_storage_key`, and immediately deletes the superseded previous `.glb` binary from disk so only the active `.glb` version is retained while preserving version and hash history metadata.

---

## 5. State Machine: `pecas_3d.status_conciliacao`

```text
  [Initial .glb Upload] ──────────────────────────────► pendente_revisao
  [Manual Logical Part (node_name_3d = NULL)] ────────► ativa

  [Re-upload .glb: New Node] ─────────────────────────► pendente_revisao
  [Re-upload .glb: Node Missing]
     ├─ ativa / pendente_revisao ─────────────────────► ausente_no_3d
     └─ ignorada ─────────────────────────────────────► ignorada (preserved)
  [Re-upload .glb: Previously ausente_no_3d Reappears] ► pendente_revisao

  [User Action on pendente_revisao]
     ├─ Explicit approve ("Aprovar (Ativa)") ─────────► ativa
     ├─ Save edit / finish (PATCH or PUT /atributos) ─► ativa (auto-promoted)
     └─ Mark auxiliary / non-technical ───────────────► ignorada

  [User Action on ativa]
     └─ Mark auxiliary / non-technical ───────────────► ignorada

  [User Action on ignorada]
     ├─ Restore if logical (node_name_3d = NULL) or node exists in active .glb ─► ativa
     └─ Restore if node absent from active .glb (requires node_name_3d = NULL) ─► ativa (logical)

  [User Action on ausente_no_3d]
     ├─ Convert to logical part (clear node_name_3d) ─► ativa
     ├─ Mark ignored ─────────────────────────────────► ignorada
     └─ Explicit delete (DELETE /pecas/{id}) ─────────► (removed)
```

### Allowed Transitions Summary

- **Automatic (system capture & reconciliation)**:
  - Initial registration (`.glb` capture): `→ pendente_revisao` (manual logical part `node_name_3d IS NULL`: `→ ativa`)
  - Re-upload new node: `→ pendente_revisao`
  - Re-upload matched node: `ativa → ativa`, `pendente_revisao → pendente_revisao`, `ignorada → ignorada`, `ausente_no_3d → pendente_revisao`
  - Re-upload missing node: `ativa → ausente_no_3d`, `pendente_revisao → ausente_no_3d`, `ignorada → ignorada`
- **Manual & Save-Driven (`PATCH /api/v1/pecas/{peca_id}` and `PUT /api/v1/pecas/{peca_id}/atributos`)**:
  - `pendente_revisao → ativa | ignorada`:
    - Explicit approval (`PATCH /api/v1/pecas/{peca_id}` with `status_conciliacao = "ativa"`).
    - Automatic promotion (`pendente_revisao → ativa`) when saving part metadata edits (`PATCH /api/v1/pecas/{peca_id}`, unless `status_conciliacao = "ignorada"` is explicitly set) or saving finish/orientation attributes (`PUT /api/v1/pecas/{peca_id}/atributos`).
  - `ativa → ignorada`
  - `ignorada → ativa`:
    - When `node_name_3d IS NULL` (logical part): allowed directly.
    - When `node_name_3d IS NOT NULL`: allowed **only** if `node_name_3d` still exists in the active `.glb` file (i.e., was NOT originally `ausente_no_3d` / missing from the current `.glb`); if `node_name_3d` is absent from the active `.glb`, transitioning to `ativa` **MUST** pass `node_name_3d = None` in the same `PATCH` (converting to a logical part) or be rejected with `400 Bad Request` (`INVALID_STATE_TRANSITION`).
  - `ausente_no_3d → ativa` (only when detaching `node_name_3d = None` to convert into a logical part) or `ausente_no_3d → ignorada` (or permanent deletion via `DELETE /api/v1/pecas/{peca_id}`).
  - Reject invalid manual transitions (e.g., setting `ausente_no_3d` directly to `ativa` while keeping an unmatched `node_name_3d`, promoting `ignorada → ativa` when its `node_name_3d` is absent from the active `.glb` without passing `node_name_3d = None`, or manually setting status to `ausente_no_3d`) with `400 Bad Request` (`INVALID_STATE_TRANSITION`).

---

## 6. Engine, Session & Alembic Configuration (Dialect-Guarded)

### 6.1 Dialect-Guarded Engine & Session (`backend/app/db/session.py`)

Engine initialization inspects `DATABASE_URL` / `engine.dialect.name` so SQLite-only pragmas and threadpool kwargs never run on PostgreSQL, and PostgreSQL pooling parameters never leak into SQLite:

- **When `dialect == "sqlite"`** (`sqlite:///...`):
  - `create_engine(database_url, connect_args={"check_same_thread": False}, future=True)`
  - Register `@event.listens_for(engine, "connect")` listener ONLY on SQLite engines:
    ```python
    cursor.execute("PRAGMA journal_mode=WAL;")
    cursor.execute("PRAGMA foreign_keys=ON;")
    cursor.execute("PRAGMA busy_timeout=5000;")
    cursor.execute("PRAGMA synchronous=NORMAL;")
    ```
- **When `dialect == "postgresql"`** (`postgresql+psycopg://...`):
  - `create_engine(database_url, pool_pre_ping=True, pool_size=10, max_overflow=20, pool_recycle=1800, connect_args={"options": "-c timezone=utc"}, future=True)`
  - Zero SQLite `PRAGMA` statements or `check_same_thread` arguments are passed.
- **Session Factory**:
  - `SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)`
  - FastAPI dependency `get_db()` yields a `Session`, rolls back on unhandled exception, and closes in `finally`.

### 6.2 Alembic Configuration (`backend/alembic/env.py`)

- `target_metadata = Base.metadata` (importing all ORM modules in `app/modules/*/models.py` so `NAMING_CONVENTION`, `CHECK` constraints, and `uq_pecas_3d_modelo_node` are discovered consistently).
- Reads `settings.DATABASE_URL` dynamically (overriding `alembic.ini`) so migrations target SQLite locally and PostgreSQL in staging/production/CI via environment variable alone.
- **Dialect-Conditional Batch Mode**:
  - Online mode: `render_as_batch=(context.get_bind().dialect.name == "sqlite")`
  - Offline mode: `render_as_batch=url.startswith("sqlite")`
  - Also sets `compare_type=True` and `compare_server_default=True`.
  - **Why**: SQLite `ALTER TABLE` does not natively support dropping columns or altering/adding named `CHECK`, `UNIQUE`, or `FOREIGN KEY` constraints; `render_as_batch=True` transparently recreates the table on SQLite while PostgreSQL runs native transactional DDL (`render_as_batch=False`).

---

## 7. SQLite ↔ PostgreSQL Migration Strategy & Runbook

### 7.1 SQLite → PostgreSQL Cutover Runbook

1. **Pre-Flight Checks**:
   - Confirm source SQLite database is at Alembic `head` (`alembic current`) and passes `PRAGMA integrity_check;` and `PRAGMA foreign_key_check;`.
   - Confirm all `modelos_3d.glb_storage_key` values are relative POSIX paths (`modelos/<modelo_id>/v<ver>_<hash8>.glb`) — never absolute OS paths — and verify every referenced `.glb` exists under `STORAGE_DIR` matching `glb_sha256`.
   - Provision target PostgreSQL 15+ database with `ENCODING 'UTF8'` and `TIMEZONE 'UTC'`.
2. **Freeze Writes & Backup**:
   - Put the service in maintenance mode (stop FastAPI writers), checkpoint SQLite WAL (`PRAGMA wal_checkpoint(TRUNCATE);`), and create a timestamped backup of both the SQLite file and `STORAGE_DIR`.
3. **Create Target Schema via Alembic**:
   - Set `DATABASE_URL=postgresql+psycopg://<user>:<pass>@<host>:<port>/<db>` and execute `alembic upgrade head` against the empty PostgreSQL database. All tables, `NAMING_CONVENTION` constraints, `CHECK` constraints, `ON DELETE` rules, and `uq_pecas_3d_modelo_node` partial unique index are created via the exact same migration chain.
4. **Deterministic FK-Safe Table Copy Order**:
   - Read from source SQLite via SQLAlchemy ORM/Core models and write inside a single target PostgreSQL transaction in strict topological FK order:
     1. `modelos_3d` (root aggregate; no FK dependencies)
     2. `acabamentos` (catalog; no FK dependencies)
     3. `pecas_3d` (FK → `modelos_3d.id`)
     4. `peca_atributos_3d` (FK → `pecas_3d.id`, `acabamentos.id`)
   - Preserve exact values:
     - `Uuid(as_uuid=True)`: `uuid.UUID` objects converted cleanly from SQLite `CHAR(32)` to PostgreSQL `UUID`.
     - `UTCDateTime`: naive SQLite timestamps normalized to timezone-aware UTC `TIMESTAMPTZ`.
     - `Numeric(12, 4)` / `Numeric(6, 2)`: quantized `Decimal` values preserved without precision loss.
     - `JSON` → `JSONB`: parsed JSON objects written cleanly to `parametros_visuais`.
     - `glb_versao`, `glb_sha256`, `glb_tamanho_bytes`, and relative `glb_storage_key` preserved verbatim.
5. **Post-Migration Validation**:
   - Assert exact row-count parity across all 4 tables (`modelos_3d`, `acabamentos`, `pecas_3d`, `peca_atributos_3d`).
   - Assert zero orphan FKs, verify `uq_pecas_3d_modelo_node` permits existing `NULL` logical parts while enforcing non-null `(modelo_id, node_name_3d)` uniqueness, and verify sample `glb_sha256`, UTC `tzinfo`, `parametros_visuais`, and `dim_x/y/z` values (within `1e-4`).
6. **Cutover**:
   - Deploy/restart FastAPI with `DATABASE_URL=postgresql+psycopg://...` and shared `STORAGE_DIR`, verify `GET /api/v1/health` returns `{"status": "ok", "database": "ok", ...}`, and run read/write smoke checks.

### 7.2 Rollback & Reverse Export (PostgreSQL → SQLite)

- **Immediate Rollback (Pre-New-Writes)**: Revert `DATABASE_URL` to the preserved pre-cutover SQLite snapshot and restart FastAPI.
- **Reverse Export (`PostgreSQL → SQLite`)**: For offline/local snapshot extraction after PostgreSQL writes have occurred:
  1. Initialize a clean SQLite file via `alembic upgrade head` (with `PRAGMA foreign_keys=ON`).
  2. Copy tables in the exact same FK-safe order (`modelos_3d` → `acabamentos` → `pecas_3d` → `peca_atributos_3d`), mapping PG `UUID` → `uuid.UUID`, `TIMESTAMPTZ` → UTC `datetime`, `JSONB` → `JSON`, and `NUMERIC` → `Decimal`.
  3. Validate row counts, `PRAGMA integrity_check;`, `PRAGMA foreign_key_check;`, and `.glb` file availability under `STORAGE_DIR`.

---

## 8. Dual-Database Validation & Test Specification

All persistence, migration, and contract integration tests (`backend/tests/integration/` and `backend/tests/contract/`) MUST be parameterized via `TEST_DATABASE_URL` so the exact same test suite runs against **SQLite** (default isolated temp DB) and **PostgreSQL** (when `TEST_DATABASE_URL=postgresql+psycopg://...` is provided):

| Verification Area                                    | Assertions Verified on BOTH SQLite & PostgreSQL                                                                                                                                                                                                                                                                                                                                                                         |
| :--------------------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Alembic Lifecycle**                                | `alembic upgrade head` → `alembic downgrade base` → `alembic upgrade head` succeeds cleanly (`render_as_batch=True` on SQLite, native DDL on PostgreSQL).                                                                                                                                                                                                                                                               |
| **Named `CHECK` Constraints**                        | Rejects invalid enums (`unidade_medida`, `categoria`, `brilho`, `textura`, `status_conciliacao`, `sentido_veio`, `sentido_trama`), blank trimmed codes (`length(trim(...)) = 0`), out-of-range `dim_*` (`< 0` or `> 99999999.9999`) or negative `ordem_exibicao`, `angulo_veio_graus` outside `[-180, 180]`, `glb_tamanho_bytes <= 0`, `glb_versao < 1`, and invalid category column combinations (`ck_acabamentos_*`). |
| **Partial Unique Index (`uq_pecas_3d_modelo_node`)** | Allows inserting 2+ logical parts with `node_name_3d IS NULL` in the same `modelo_id`; raises `IntegrityError` on duplicate non-null `(modelo_id, node_name_3d)`; allows identical `node_name_3d` across different models.                                                                                                                                                                                              |
| **FK `CASCADE` & `RESTRICT` Parity**                 | Deleting `modelos_3d` cascades to `pecas_3d` and `peca_atributos_3d`; deleting `pecas_3d` cascades to `peca_atributos_3d`; deleting referenced `acabamentos` raises `IntegrityError` at DB level and `409 Conflict` (`ACABAMENTO_IN_USE`) at API level.                                                                                                                                                                 |
| **Type Round-Trip & API Serialization**              | `Uuid(as_uuid=True)` round-trips as `uuid.UUID` (API 36-char string); `UTCDateTime` always returns `tzinfo == timezone.utc`; `Numeric(12,4)` / `Numeric(6,2)` match within `1e-4` / `1e-2` tolerance and serialize as JSON `number` (`float`); `JSON`/`JSONB` round-trips `parametros_visuais` identically; `Boolean` defaults (`sa.false()`/`sa.true()`) work identically.                                             |
