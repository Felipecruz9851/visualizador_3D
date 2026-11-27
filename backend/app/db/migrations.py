"""Idempotent Alembic schema bootstrap for runtime startup."""

from pathlib import Path

from alembic import command
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory
from app.core.config import BACKEND_DIR
from sqlalchemy import Engine
from sqlalchemy.engine.url import make_url


def ensure_database_migrated(database_url: str, bind_engine: Engine) -> None:
    """Ensure the target database is at Alembic head, upgrading only if needed."""
    cfg = Config(str(BACKEND_DIR / "alembic.ini"))
    cfg.set_main_option("script_location", str(BACKEND_DIR / "alembic"))
    cfg.set_main_option("sqlalchemy.url", database_url)
    cfg.attributes["configure_logger"] = False

    expected_heads = set(ScriptDirectory.from_config(cfg).get_heads())

    parsed = make_url(database_url)
    is_memory_sqlite = parsed.get_backend_name() == "sqlite" and parsed.database == ":memory:"
    if parsed.get_backend_name() == "sqlite" and parsed.database and not is_memory_sqlite:
        Path(parsed.database).parent.mkdir(parents=True, exist_ok=True)

    with bind_engine.connect() as conn:
        current_heads = set(MigrationContext.configure(conn).get_current_heads())

    if current_heads == expected_heads:
        return

    if is_memory_sqlite:
        with bind_engine.connect() as conn:
            cfg.attributes["connection"] = conn
            command.upgrade(cfg, "head")
            if conn.in_transaction():
                conn.commit()
    else:
        command.upgrade(cfg, "head")
