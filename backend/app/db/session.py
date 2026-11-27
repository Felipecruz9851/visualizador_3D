"""Dialect-guarded SQLAlchemy engine, SessionLocal factory, and FastAPI get_db dependency."""

from collections.abc import Generator
from typing import Any

from app.core.config import get_settings
from sqlalchemy import Engine, create_engine, event
from sqlalchemy.engine.url import make_url
from sqlalchemy.orm import Session, sessionmaker


def create_db_engine(database_url: str) -> Engine:
    """Build a dialect-guarded SQLAlchemy Engine for SQLite or PostgreSQL."""
    parsed_url = make_url(database_url)
    backend_name = parsed_url.get_backend_name()

    if backend_name == "sqlite":
        db_engine = create_engine(
            database_url,
            connect_args={"check_same_thread": False},
            future=True,
        )

        @event.listens_for(db_engine, "connect")
        def _configure_sqlite_connection(
            dbapi_connection: Any,
            _connection_record: Any,
        ) -> None:
            cursor = dbapi_connection.cursor()
            try:
                cursor.execute("PRAGMA journal_mode=WAL;")
                cursor.execute("PRAGMA foreign_keys=ON;")
                cursor.execute("PRAGMA busy_timeout=5000;")
                cursor.execute("PRAGMA synchronous=NORMAL;")
            finally:
                cursor.close()

        return db_engine

    if backend_name == "postgresql":
        return create_engine(
            database_url,
            pool_pre_ping=True,
            pool_size=10,
            max_overflow=20,
            pool_recycle=1800,
            connect_args={"options": "-c timezone=utc"},
            future=True,
        )

    return create_engine(database_url, future=True)


def create_session_factory(bind_engine: Engine) -> sessionmaker[Session]:
    """Create a configured SQLAlchemy 2.0 sessionmaker bound to bind_engine."""
    return sessionmaker(
        bind=bind_engine,
        autoflush=False,
        autocommit=False,
        expire_on_commit=False,
    )


engine = create_db_engine(get_settings().DATABASE_URL)
SessionLocal = create_session_factory(engine)


def get_db() -> Generator[Session, None, None]:
    """Yield a transactional SQLAlchemy Session with rollback on error and close in finally."""
    db = SessionLocal()
    try:
        yield db
    except Exception:
        db.rollback()
        raise
    finally:
        db.close()
