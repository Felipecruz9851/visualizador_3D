"""Idempotent topological SQLite <-> PostgreSQL data migration and verification CLI.

Usage:
    python -m scripts.migrate_sqlite_to_postgres \\
        --source sqlite:///./visualizador3d.db \\
        --target postgresql+psycopg://user:pass@localhost:5432/visualizador3d \\
        --storage-dir ./storage
"""

from __future__ import annotations

import argparse
import hashlib
import json
import sys
from collections.abc import Sequence
from dataclasses import asdict, dataclass, field
from datetime import UTC, datetime
from decimal import Decimal
from pathlib import Path
from typing import Any

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.db.session import create_db_engine  # noqa: E402
from app.modules.acabamentos.models import Acabamento  # noqa: E402
from app.modules.ambientes.models import Ambiente3D, AmbienteItem3D  # noqa: E402
from app.modules.modelos.models import Modelo3D  # noqa: E402
from app.modules.pecas.models import Peca3D, PecaAtributo3D, Subconjunto3D  # noqa: E402
from app.storage.glb_store import GlbStorage  # noqa: E402
from sqlalchemy import Table, bindparam, delete, func, inspect, select, text  # noqa: E402
from sqlalchemy.engine import Connection, Engine  # noqa: E402

TOPOLOGICAL_TABLES: tuple[Table, ...] = (
    Modelo3D.__table__,
    Acabamento.__table__,
    Subconjunto3D.__table__,
    Peca3D.__table__,
    PecaAtributo3D.__table__,
    Ambiente3D.__table__,
    AmbienteItem3D.__table__,
)
REVERSE_FK_TABLES: tuple[Table, ...] = tuple(reversed(TOPOLOGICAL_TABLES))


@dataclass
class TableMigrationStats:
    """Per-table counters recorded during migration and verification."""

    table_name: str
    source_rows: int = 0
    inserted: int = 0
    updated: int = 0
    target_rows: int = 0


@dataclass
class MigrationReport:
    """Structured result emitted by run_migration()."""

    dry_run: bool
    source_dialect: str
    target_dialect: str
    preflight_ok: bool
    verification_ok: bool
    tables: dict[str, TableMigrationStats] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)


def _compute_file_sha256(path: Path) -> str:
    hasher = hashlib.sha256()
    with open(path, "rb") as handle:
        while chunk := handle.read(65_536):
            hasher.update(chunk)
    return hasher.hexdigest()


def _normalize_row_values(row_mapping: dict[str, Any]) -> dict[str, Any]:
    """Normalize UTC datetimes and keep column types intact for cross-dialect binding."""
    normalized: dict[str, Any] = {}
    for key, val in row_mapping.items():
        if isinstance(val, datetime):
            if val.tzinfo is None:
                normalized[key] = val.replace(tzinfo=UTC)
            else:
                normalized[key] = val.astimezone(UTC)
        else:
            normalized[key] = val
    return normalized


def _run_preflight_checks(
    src_engine: Engine,
    dst_engine: Engine,
    *,
    storage_dir: Path | None,
) -> list[str]:
    """Validate SQLite integrity, target table presence, and optional .glb files."""
    errors: list[str] = []
    expected_names = {table.name for table in TOPOLOGICAL_TABLES}

    src_tables = set(inspect(src_engine).get_table_names())
    missing_src = sorted(expected_names - src_tables)
    if missing_src:
        errors.append(f"Source database missing required tables: {missing_src}")

    dst_tables = set(inspect(dst_engine).get_table_names())
    missing_dst = sorted(expected_names - dst_tables)
    if missing_dst:
        errors.append(f"Target database missing required tables (run alembic upgrade head): {missing_dst}")

    if src_engine.dialect.name == "sqlite" and not missing_src:
        with src_engine.connect() as conn:
            integrity = conn.execute(text("PRAGMA integrity_check;")).scalar_one()
            if str(integrity).lower() != "ok":
                errors.append(f"SQLite PRAGMA integrity_check failed: {integrity}")
            fk_violations = conn.execute(text("PRAGMA foreign_key_check;")).fetchall()
            if fk_violations:
                errors.append(f"SQLite PRAGMA foreign_key_check found {len(fk_violations)} violations.")

    if storage_dir is not None and not missing_src:
        store = GlbStorage(storage_dir)
        modelos_table = Modelo3D.__table__
        with src_engine.connect() as conn:
            rows = conn.execute(
                select(
                    modelos_table.c.id,
                    modelos_table.c.cod_modelo,
                    modelos_table.c.glb_storage_key,
                    modelos_table.c.glb_sha256,
                )
            ).mappings()
            for row in rows:
                key = str(row["glb_storage_key"])
                try:
                    resolved = store.resolve_path(key)
                except ValueError as exc:
                    errors.append(
                        f"Invalid glb_storage_key '{key}' for modelo {row['cod_modelo']}: {exc}"
                    )
                    continue
                if not resolved.is_file():
                    errors.append(
                        f"Missing .glb file on disk for modelo {row['cod_modelo']}: {key}"
                    )
                    continue
                actual_sha = _compute_file_sha256(resolved)
                if actual_sha != str(row["glb_sha256"]):
                    errors.append(
                        f"SHA-256 mismatch for {key}: db={row['glb_sha256']} disk={actual_sha}"
                    )

        acabamentos_table = Acabamento.__table__
        with src_engine.connect() as conn:
            usdz_rows = conn.execute(
                select(
                    acabamentos_table.c.id,
                    acabamentos_table.c.codigo_acabamento,
                    acabamentos_table.c.material_usdz_storage_key,
                    acabamentos_table.c.material_usdz_sha256,
                ).where(acabamentos_table.c.material_usdz_storage_key.is_not(None))
            ).mappings()
            for row in usdz_rows:
                key = str(row["material_usdz_storage_key"])
                try:
                    resolved = store.resolve_path(key)
                except ValueError as exc:
                    errors.append(
                        f"Invalid material_usdz_storage_key '{key}' for acabamento {row['codigo_acabamento']}: {exc}"
                    )
                    continue
                if not resolved.is_file():
                    errors.append(
                        f"Missing .usdz file on disk for acabamento {row['codigo_acabamento']}: {key}"
                    )
                    continue
                if row["material_usdz_sha256"]:
                    actual_sha = _compute_file_sha256(resolved)
                    if actual_sha != str(row["material_usdz_sha256"]):
                        errors.append(
                            f"SHA-256 mismatch for {key}: db={row['material_usdz_sha256']} disk={actual_sha}"
                        )

    return errors


def _iter_table_batches(
    conn: Connection,
    table: Table,
    batch_size: int,
) -> Sequence[list[dict[str, Any]]]:
    """Yield batches of normalized row dicts ordered deterministically by primary key."""
    stmt = select(table).order_by(table.c.id.asc())
    result = conn.execution_options(stream_results=True).execute(stmt)
    batches: list[list[dict[str, Any]]] = []
    while True:
        chunk = result.mappings().fetchmany(batch_size)
        if not chunk:
            break
        batches.append([_normalize_row_values(dict(row)) for row in chunk])
    return batches


def _verify_migration(
    src_engine: Engine,
    dst_engine: Engine,
    stats: dict[str, TableMigrationStats],
) -> list[str]:
    """Verify exact row-count parity, zero orphan FKs, and typed value round-trip."""
    errors: list[str] = []

    with src_engine.connect() as src_conn, dst_engine.connect() as dst_conn:
        for table in TOPOLOGICAL_TABLES:
            src_count = int(src_conn.execute(select(func.count()).select_from(table)).scalar_one())
            dst_count = int(dst_conn.execute(select(func.count()).select_from(table)).scalar_one())
            stats[table.name].target_rows = dst_count
            if src_count != dst_count:
                errors.append(
                    f"Row count mismatch on {table.name}: source={src_count}, target={dst_count}"
                )

        # Zero orphan foreign keys in target.
        modelos_t = Modelo3D.__table__
        acabamentos_t = Acabamento.__table__
        subconjuntos_t = Subconjunto3D.__table__
        pecas_t = Peca3D.__table__
        attrs_t = PecaAtributo3D.__table__

        orphan_subs = int(
            dst_conn.execute(
                select(func.count(subconjuntos_t.c.id))
                .select_from(
                    subconjuntos_t.outerjoin(
                        modelos_t, subconjuntos_t.c.modelo_id == modelos_t.c.id
                    )
                )
                .where(modelos_t.c.id.is_(None))
            ).scalar_one()
        )
        if orphan_subs:
            errors.append(f"Found {orphan_subs} orphan rows in subconjuntos_3d.")

        orphan_pecas = int(
            dst_conn.execute(
                select(func.count(pecas_t.c.id))
                .select_from(
                    pecas_t.outerjoin(modelos_t, pecas_t.c.modelo_id == modelos_t.c.id)
                )
                .where(modelos_t.c.id.is_(None))
            ).scalar_one()
        )
        if orphan_pecas:
            errors.append(f"Found {orphan_pecas} orphan rows in pecas_3d.")

        orphan_peca_subs = int(
            dst_conn.execute(
                select(func.count(pecas_t.c.id))
                .select_from(
                    pecas_t.outerjoin(
                        subconjuntos_t, pecas_t.c.subconjunto_id == subconjuntos_t.c.id
                    )
                )
                .where(pecas_t.c.subconjunto_id.is_not(None), subconjuntos_t.c.id.is_(None))
            ).scalar_one()
        )
        if orphan_peca_subs:
            errors.append(
                f"Found {orphan_peca_subs} orphan subconjunto_id references in pecas_3d."
            )

        orphan_attrs_peca = int(
            dst_conn.execute(
                select(func.count(attrs_t.c.id))
                .select_from(attrs_t.outerjoin(pecas_t, attrs_t.c.peca_id == pecas_t.c.id))
                .where(pecas_t.c.id.is_(None))
            ).scalar_one()
        )
        orphan_attrs_acab = int(
            dst_conn.execute(
                select(func.count(attrs_t.c.id))
                .select_from(
                    attrs_t.outerjoin(acabamentos_t, attrs_t.c.acabamento_id == acabamentos_t.c.id)
                )
                .where(acabamentos_t.c.id.is_(None))
            ).scalar_one()
        )
        if orphan_attrs_peca or orphan_attrs_acab:
            errors.append(
                f"Found orphan rows in peca_atributos_3d (peca={orphan_attrs_peca}, acabamento={orphan_attrs_acab})."
            )

        # Value parity checks across tables.
        src_modelos = {
            row["id"]: row
            for row in src_conn.execute(select(modelos_t)).mappings()
        }
        dst_modelos = {
            row["id"]: row
            for row in dst_conn.execute(select(modelos_t)).mappings()
        }
        for mid, srow in src_modelos.items():
            drow = dst_modelos.get(mid)
            if drow is None:
                errors.append(f"Missing modelo_id {mid} in target.")
                continue
            if (
                srow["glb_sha256"] != drow["glb_sha256"]
                or srow["glb_versao"] != drow["glb_versao"]
                or srow["glb_storage_key"] != drow["glb_storage_key"]
            ):
                errors.append(f"GLB metadata mismatch for modelo {mid}.")
            if drow["created_at"].tzinfo != UTC:
                errors.append(f"Non-UTC created_at on target modelo {mid}.")

        src_pecas = {row["id"]: row for row in src_conn.execute(select(pecas_t)).mappings()}
        dst_pecas = {row["id"]: row for row in dst_conn.execute(select(pecas_t)).mappings()}
        for pid, srow in src_pecas.items():
            drow = dst_pecas.get(pid)
            if drow is None:
                errors.append(f"Missing peca_id {pid} in target.")
                continue
            for axis in ("dim_x", "dim_y", "dim_z"):
                if abs(Decimal(srow[axis]) - Decimal(drow[axis])) > Decimal("0.0001"):
                    errors.append(f"Dimension {axis} parity mismatch for peca {pid}.")
            if srow["subconjunto_id"] != drow["subconjunto_id"]:
                errors.append(f"subconjunto_id parity mismatch for peca {pid}.")

        src_attrs = {row["id"]: row for row in src_conn.execute(select(attrs_t)).mappings()}
        dst_attrs = {row["id"]: row for row in dst_conn.execute(select(attrs_t)).mappings()}
        for aid, srow in src_attrs.items():
            drow = dst_attrs.get(aid)
            if drow is None:
                errors.append(f"Missing peca_atributos_3d id {aid} in target.")
                continue
            if srow["angulo_veio_graus"] is not None and (
                drow["angulo_veio_graus"] is None
                or abs(Decimal(srow["angulo_veio_graus"]) - Decimal(drow["angulo_veio_graus"]))
                > Decimal("0.01")
            ):
                errors.append(f"angulo_veio_graus parity mismatch for attr {aid}.")

        src_acabs = {
            row["id"]: row for row in src_conn.execute(select(acabamentos_t)).mappings()
        }
        dst_acabs = {
            row["id"]: row for row in dst_conn.execute(select(acabamentos_t)).mappings()
        }
        for ac_id, srow in src_acabs.items():
            drow = dst_acabs.get(ac_id)
            if drow is None:
                errors.append(f"Missing acabamento id {ac_id} in target.")
                continue
            if srow["parametros_visuais"] != drow["parametros_visuais"]:
                errors.append(f"parametros_visuais mismatch for acabamento {ac_id}.")
            if abs(
                Decimal(srow["rotacao_padrao_graus"]) - Decimal(drow["rotacao_padrao_graus"])
            ) > Decimal("0.01"):
                errors.append(f"rotacao_padrao_graus mismatch for acabamento {ac_id}.")

    return errors


def run_migration(
    *,
    source_url: str,
    target_url: str,
    storage_dir: Path | None = None,
    batch_size: int = 500,
    dry_run: bool = False,
    clean: bool = False,
    verify: bool = True,
) -> MigrationReport:
    """Execute idempotent topological copy from source_url to target_url."""
    if batch_size <= 0:
        raise ValueError("batch_size must be >= 1.")

    src_engine = create_db_engine(source_url)
    dst_engine = create_db_engine(target_url)

    try:
        preflight_errors = _run_preflight_checks(
            src_engine,
            dst_engine,
            storage_dir=storage_dir,
        )
        stats: dict[str, TableMigrationStats] = {
            table.name: TableMigrationStats(table_name=table.name)
            for table in TOPOLOGICAL_TABLES
        }

        if preflight_errors:
            return MigrationReport(
                dry_run=dry_run,
                source_dialect=src_engine.dialect.name,
                target_dialect=dst_engine.dialect.name,
                preflight_ok=False,
                verification_ok=False,
                tables=stats,
                errors=preflight_errors,
            )

        with src_engine.connect() as src_conn:
            for table in TOPOLOGICAL_TABLES:
                stats[table.name].source_rows = int(
                    src_conn.execute(select(func.count()).select_from(table)).scalar_one()
                )

            if dry_run:
                with dst_engine.connect() as dst_conn:
                    for table in TOPOLOGICAL_TABLES:
                        stats[table.name].target_rows = int(
                            dst_conn.execute(select(func.count()).select_from(table)).scalar_one()
                        )
                        if clean:
                            stats[table.name].inserted = stats[table.name].source_rows
                            continue
                        for batch in _iter_table_batches(src_conn, table, batch_size):
                            batch_ids = [row["id"] for row in batch]
                            existing_ids = set(
                                dst_conn.execute(
                                    select(table.c.id).where(table.c.id.in_(batch_ids))
                                ).scalars()
                            )
                            stats[table.name].updated += len(existing_ids)
                            stats[table.name].inserted += len(batch) - len(existing_ids)

                return MigrationReport(
                    dry_run=True,
                    source_dialect=src_engine.dialect.name,
                    target_dialect=dst_engine.dialect.name,
                    preflight_ok=True,
                    verification_ok=True,
                    tables=stats,
                    errors=[],
                )

            with dst_engine.begin() as dst_conn:
                if clean:
                    for rev_table in REVERSE_FK_TABLES:
                        dst_conn.execute(delete(rev_table))

                for table in TOPOLOGICAL_TABLES:
                    non_pk_cols = [col.name for col in table.columns if col.name != "id"]
                    update_stmt = (
                        table.update()
                        .where(table.c.id == bindparam("_pk_id"))
                        .values(**{col: bindparam(col) for col in non_pk_cols})
                    )

                    for batch in _iter_table_batches(src_conn, table, batch_size):
                        if clean:
                            existing_ids: set[Any] = set()
                        else:
                            batch_ids = [row["id"] for row in batch]
                            existing_ids = set(
                                dst_conn.execute(
                                    select(table.c.id).where(table.c.id.in_(batch_ids))
                                ).scalars()
                            )

                        to_insert = [row for row in batch if row["id"] not in existing_ids]
                        to_update = [row for row in batch if row["id"] in existing_ids]

                        if to_insert:
                            dst_conn.execute(table.insert(), to_insert)
                            stats[table.name].inserted += len(to_insert)

                        if to_update:
                            update_params = [
                                {
                                    "_pk_id": row["id"],
                                    **{col: row[col] for col in non_pk_cols},
                                }
                                for row in to_update
                            ]
                            dst_conn.execute(update_stmt, update_params)
                            stats[table.name].updated += len(to_update)

        verify_errors: list[str] = []
        if verify:
            verify_errors = _verify_migration(src_engine, dst_engine, stats)
        else:
            with dst_engine.connect() as dst_conn:
                for table in TOPOLOGICAL_TABLES:
                    stats[table.name].target_rows = int(
                        dst_conn.execute(select(func.count()).select_from(table)).scalar_one()
                    )

        return MigrationReport(
            dry_run=False,
            source_dialect=src_engine.dialect.name,
            target_dialect=dst_engine.dialect.name,
            preflight_ok=True,
            verification_ok=len(verify_errors) == 0,
            tables=stats,
            errors=verify_errors,
        )
    finally:
        src_engine.dispose()
        dst_engine.dispose()


def _parse_args(argv: Sequence[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Migrate Visualizador-3D data between SQLite and PostgreSQL in topological FK order.",
    )
    parser.add_argument("--source", required=True, help="Source SQLAlchemy database URL")
    parser.add_argument("--target", required=True, help="Target SQLAlchemy database URL")
    parser.add_argument(
        "--storage-dir",
        type=Path,
        default=None,
        help="Optional STORAGE_DIR path to verify .glb files and SHA-256 digests",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=500,
        help="Batch size for chunked reads/writes (default: 500)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Inspect source/target and compute planned inserts/updates without writing",
    )
    parser.add_argument(
        "--clean",
        action="store_true",
        help="Clear target tables in reverse FK order before copying within the transaction",
    )
    parser.add_argument(
        "--skip-verify",
        action="store_true",
        help="Skip post-migration row-count and value parity checks",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Emit migration summary as JSON",
    )
    return parser.parse_args(argv)


def main(argv: Sequence[str] | None = None) -> int:
    """CLI entrypoint returning 0 on success and 1 on preflight or verification failure."""
    args = _parse_args(argv)
    report = run_migration(
        source_url=args.source,
        target_url=args.target,
        storage_dir=args.storage_dir,
        batch_size=args.batch_size,
        dry_run=args.dry_run,
        clean=args.clean,
        verify=not args.skip_verify,
    )

    if args.json:
        print(json.dumps(asdict(report), indent=2))
    else:
        mode = "DRY-RUN" if report.dry_run else "EXECUTE"
        print(
            f"[{mode}] {report.source_dialect} -> {report.target_dialect} | "
            f"preflight_ok={report.preflight_ok} | verification_ok={report.verification_ok}"
        )
        for name, tbl in report.tables.items():
            print(
                f"  - {name}: source={tbl.source_rows}, inserted={tbl.inserted}, "
                f"updated={tbl.updated}, target={tbl.target_rows}"
            )
        if report.errors:
            print("Errors:")
            for err in report.errors:
                print(f"  * {err}")

    return 0 if (report.preflight_ok and report.verification_ok and not report.errors) else 1


if __name__ == "__main__":
    raise SystemExit(main())
