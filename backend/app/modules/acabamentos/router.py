"""FastAPI HTTP router for /api/v1/acabamentos endpoints."""

import uuid

from app.db.session import get_db
from app.modules.acabamentos.schemas import (
    AcabamentoCreateRequest,
    AcabamentoListResponse,
    AcabamentoResponse,
    AcabamentoUpdateRequest,
    CategoriaAcabamento,
)
from app.modules.acabamentos.service import AcabamentoService
from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

router = APIRouter(prefix="/acabamentos", tags=["Acabamentos"])


@router.get(
    "",
    response_model=AcabamentoListResponse,
    operation_id="listAcabamentos",
    summary="Listar acabamentos padronizados do catálogo",
)
def list_acabamentos(
    categoria: CategoriaAcabamento | None = Query(default=None),
    search: str | None = Query(default=None),
    limit: int = Query(default=100, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> AcabamentoListResponse:
    """List catalog finishes with deterministic ordering and optional pagination/filters."""
    return AcabamentoService(db).list_acabamentos(
        categoria=categoria,
        search=search,
        limit=limit,
        offset=offset,
    )


@router.post(
    "",
    response_model=AcabamentoResponse,
    status_code=status.HTTP_201_CREATED,
    operation_id="createAcabamento",
    summary="Cadastrar novo acabamento no catálogo",
)
def create_acabamento(
    payload: AcabamentoCreateRequest,
    db: Session = Depends(get_db),
) -> AcabamentoResponse:
    """Register a new standardized finish in the catalog."""
    return AcabamentoService(db).create_acabamento(payload)


@router.get(
    "/{acabamento_id}",
    response_model=AcabamentoResponse,
    operation_id="getAcabamento",
    summary="Consultar detalhes de um acabamento do catálogo",
)
def get_acabamento(
    acabamento_id: uuid.UUID,
    db: Session = Depends(get_db),
) -> AcabamentoResponse:
    """Fetch a single finish by UUID."""
    return AcabamentoService(db).get_acabamento(acabamento_id)


@router.patch(
    "/{acabamento_id}",
    response_model=AcabamentoResponse,
    operation_id="updateAcabamento",
    summary="Atualizar propriedades de um acabamento existente",
)
def update_acabamento(
    acabamento_id: uuid.UUID,
    payload: AcabamentoUpdateRequest,
    db: Session = Depends(get_db),
) -> AcabamentoResponse:
    """Update finish metadata while preserving immutable categoria."""
    return AcabamentoService(db).update_acabamento(acabamento_id, payload)


@router.delete(
    "/{acabamento_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="deleteAcabamento",
    summary="Excluir acabamento do catálogo (bloqueado se houver peças vinculadas)",
)
def delete_acabamento(
    acabamento_id: uuid.UUID,
    db: Session = Depends(get_db),
) -> Response:
    """Delete an unlinked finish or return 409 ACABAMENTO_IN_USE."""
    AcabamentoService(db).delete_acabamento(acabamento_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
