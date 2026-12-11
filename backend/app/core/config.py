"""Application configuration loaded via Pydantic BaseSettings."""

from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine.url import make_url

BACKEND_DIR: Path = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Runtime settings supporting SQLite local mode and PostgreSQL via DATABASE_URL."""

    DATABASE_URL: str = f"sqlite:///{(BACKEND_DIR / 'visualizador3d.db').as_posix()}"
    STORAGE_DIR: Path = BACKEND_DIR / "storage"
    FRONTEND_DIST_DIR: Path = BACKEND_DIR.parent / "frontend" / "dist"
    AUTO_MIGRATE: bool = True
    MAX_GLB_SIZE_BYTES: int = Field(default=104_857_600, gt=0)
    MAX_USDZ_SIZE_BYTES: int = Field(default=52_428_800, gt=0)
    MAX_USDZ_UNCOMPRESSED_BYTES: int = Field(default=262_144_000, gt=0)
    # Tetos de sinalizacao (NAO bloqueiam o upload; apenas geram tags de otimizacao).
    GLB_ALERTA_TRIANGULOS: int = Field(default=100_000, gt=0)
    GLB_ALERTA_PRIMITIVES: int = Field(default=150, gt=0)
    CORS_ORIGINS: list[str] = Field(default_factory=lambda: ["http://localhost:5173"])
    LOG_LEVEL: str = "INFO"
    APP_VERSION: str = "1.0.0"
    HOST: str = "0.0.0.0"
    PORT: int = 9000
    RELOAD: bool = True

    model_config = SettingsConfigDict(
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @field_validator("STORAGE_DIR", mode="after")
    @classmethod
    def _resolve_storage_dir(cls, value: Path) -> Path:
        if value.is_absolute():
            return value
        return (BACKEND_DIR / value).resolve()

    @field_validator("DATABASE_URL", mode="after")
    @classmethod
    def _resolve_relative_sqlite_url(cls, value: str) -> str:
        parsed = make_url(value)
        if (
            parsed.get_backend_name() == "sqlite"
            and parsed.database
            and parsed.database != ":memory:"
            and not Path(parsed.database).is_absolute()
        ):
            resolved_db = (BACKEND_DIR / parsed.database).resolve().as_posix()
            return f"{parsed.drivername}:///{resolved_db}"
        return value


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
