"""Healthcheck endpoint verifying service and database connectivity."""

from typing import Literal

from app.core.config import Settings, get_settings
from app.db.session import get_db
from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict
from sqlalchemy import text
from sqlalchemy.orm import Session

router = APIRouter(tags=["Health"])


class HealthResponse(BaseModel):
    """Healthcheck response payload matching contracts/openapi.yaml."""

    model_config = ConfigDict(extra="forbid")

    status: Literal["ok"] = "ok"
    database: Literal["ok"] = "ok"
    version: str


@router.get(
    "/health",
    response_model=HealthResponse,
    operation_id="getHealth",
    summary="Healthcheck do serviço e banco de dados",
)
def get_health(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> HealthResponse:
    """Verify database connectivity via SELECT 1 and return service metadata."""
    db.execute(text("SELECT 1"))
    return HealthResponse(status="ok", database="ok", version=settings.APP_VERSION)
