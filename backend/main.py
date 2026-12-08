"""FastAPI application factory, middleware wiring, exception handlers, and /api/v1 routers."""

from collections.abc import AsyncIterator, Generator
from contextlib import asynccontextmanager
from pathlib import Path

from app.core.config import Settings, get_settings
from app.core.errors import register_exception_handlers
from app.core.logging import configure_logging
from app.core.middleware import ContentLengthGuardMiddleware, RequestIdMiddleware
from app.db.migrations import ensure_database_migrated
from app.db.session import create_db_engine, create_session_factory, engine, get_db
from app.modules.acabamentos.router import router as acabamentos_router
from app.modules.ambientes.router import router as ambientes_router
from app.modules.health.router import router as health_router
from app.modules.modelos.router import router as modelos_router
from app.modules.pecas.router import router as pecas_router
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session


def create_app(settings_override: Settings | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    base_settings = get_settings()
    settings = settings_override or base_settings
    configure_logging(settings.LOG_LEVEL)

    override_engine = None
    if settings_override is not None and settings_override.DATABASE_URL != base_settings.DATABASE_URL:
        override_engine = create_db_engine(settings_override.DATABASE_URL)

    active_engine = override_engine or engine

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        if settings.AUTO_MIGRATE:
            ensure_database_migrated(settings.DATABASE_URL, active_engine)
        try:
            yield
        finally:
            if override_engine is not None:
                override_engine.dispose()

    application = FastAPI(
        title="Visualizador-3D API",
        version=settings.APP_VERSION,
        description=(
            "API REST modular desacoplada para cadastro de Modelos 3D (.glb), "
            "inspeção e conciliação não-destrutiva de peças geométricas, "
            "gestão de atributos visuais e catálogo padronizado de acabamentos."
        ),
        lifespan=lifespan,
    )
    application.state.settings = settings

    if settings_override is not None:
        application.dependency_overrides[get_settings] = lambda: settings_override

    if override_engine is not None:
        override_session_factory = create_session_factory(override_engine)

        def _get_override_db() -> Generator[Session, None, None]:
            db = override_session_factory()
            try:
                yield db
            except Exception:
                db.rollback()
                raise
            finally:
                db.close()

        application.dependency_overrides[get_db] = _get_override_db

    register_exception_handlers(application)

    # Added in reverse execution order so RequestIdMiddleware wraps CORS and ContentLengthGuard.
    application.add_middleware(
        ContentLengthGuardMiddleware,
        max_glb_size_bytes=settings.MAX_GLB_SIZE_BYTES,
        max_usdz_size_bytes=settings.MAX_USDZ_SIZE_BYTES,
    )
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.CORS_ORIGINS,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )
    application.add_middleware(RequestIdMiddleware)

    application.include_router(health_router, prefix="/api/v1")
    application.include_router(modelos_router, prefix="/api/v1")
    application.include_router(pecas_router, prefix="/api/v1")
    application.include_router(acabamentos_router, prefix="/api/v1")
    application.include_router(ambientes_router, prefix="/api/v1")

    frontend_dist_dir = settings.FRONTEND_DIST_DIR.resolve()
    frontend_index = frontend_dist_dir / "index.html"
    if frontend_index.is_file():

        @application.get("/{full_path:path}", include_in_schema=False)
        async def serve_frontend(full_path: str) -> FileResponse:
            if full_path == "api" or full_path.startswith("api/"):
                raise HTTPException(status_code=404, detail="Not Found")

            normalized_path = full_path.lstrip("/")
            if normalized_path:
                candidate = (frontend_dist_dir / normalized_path).resolve()
                if candidate.is_relative_to(frontend_dist_dir) and candidate.is_file():
                    return FileResponse(candidate)

            return FileResponse(frontend_index)

    return application


app = create_app()

if __name__ == "__main__":
    import uvicorn

    runtime_settings: Settings = get_settings()
    uvicorn.run(
        "main:app",
        host=runtime_settings.HOST,
        port=runtime_settings.PORT,
        reload=runtime_settings.RELOAD,
        app_dir=str(Path(__file__).resolve().parent),
    )
