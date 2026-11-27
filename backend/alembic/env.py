"""Alembic migration environment with SQLite/PostgreSQL dialect parity."""

from logging.config import fileConfig

from alembic import context
from app.core.config import get_settings
from app.db.base import Base
from app.db.session import create_db_engine
from app.modules.acabamentos.models import Acabamento
from app.modules.modelos.models import Modelo3D
from app.modules.pecas.models import Peca3D, PecaAtributo3D, Subconjunto3D
from sqlalchemy import Connection

# Ensure all ORM models are registered on Base.metadata for autogenerate discovery.
_REGISTERED_MODELS = (Modelo3D, Acabamento, Subconjunto3D, Peca3D, PecaAtributo3D)

config = context.config

if config.config_file_name is not None and config.attributes.get("configure_logger", True):
    fileConfig(config.config_file_name, disable_existing_loggers=False)

target_metadata = Base.metadata

_INI_PLACEHOLDER_URL = "driver://user:pass@localhost/dbname"


def _resolve_database_url() -> str:
    """Resolve database URL from explicit Alembic option or runtime Settings."""
    configured_url = config.get_main_option("sqlalchemy.url")
    if configured_url and configured_url != _INI_PLACEHOLDER_URL:
        return configured_url
    return get_settings().DATABASE_URL


def run_migrations_offline() -> None:
    """Run migrations in 'offline' mode."""
    url = _resolve_database_url()
    context.configure(
        url=url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        render_as_batch=url.startswith("sqlite"),
        compare_type=True,
        compare_server_default=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def _configure_and_run_online(connection: Connection) -> None:
    dialect_name = connection.dialect.name
    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        render_as_batch=(dialect_name == "sqlite"),
        compare_type=True,
        compare_server_default=True,
    )

    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    """Run migrations in 'online' mode."""
    external_connection = config.attributes.get("connection")
    if isinstance(external_connection, Connection):
        _configure_and_run_online(external_connection)
        return

    connectable = create_db_engine(_resolve_database_url())
    try:
        with connectable.connect() as connection:
            _configure_and_run_online(connection)
    finally:
        connectable.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
