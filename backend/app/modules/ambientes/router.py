"""FastAPI router for /api/v1/ambientes CRUD and atomic scene sync."""

from uuid import UUID

from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.ambientes.schemas import (
    AmbienteCenaSyncRequest,
    AmbienteCreateRequest,
    AmbienteDetailResponse,
    AmbienteListResponse,
    AmbienteResponse,
    AmbienteUpdateRequest,
)
from app.modules.ambientes.service import AmbienteService
from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

router = APIRouter(prefix="/ambientes", tags=["Ambientes"])

_COMMON_ERROR_RESPONSES = {
    404: {"model": ErrorResponse, "description": "Ambiente ou modelo referenciado não encontrado"},
    422: {"model": ErrorResponse, "description": "Falha na validação estrita do contrato de entrada"},
}


@router.get(
    "",
    response_model=AmbienteListResponse,
    operation_id="listAmbientes",
    summary="Listar ambientes salvos do configurador 3D",
    responses={422: _COMMON_ERROR_RESPONSES[422]},
)
def list_ambientes(
    search: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
) -> AmbienteListResponse:
    service = AmbienteService(db)
    return service.list_ambientes(search=search, limit=limit, offset=offset)


@router.post(
    "",
    response_model=AmbienteDetailResponse,
    status_code=status.HTTP_201_CREATED,
    operation_id="createAmbiente",
    summary="Criar novo ambiente 3D com configuração de sala, snap e itens",
    responses={
        404: _COMMON_ERROR_RESPONSES[404],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
def create_ambiente(
    payload: AmbienteCreateRequest,
    db: Session = Depends(get_db),
) -> AmbienteDetailResponse:
    service = AmbienteService(db)
    return service.create_ambiente(payload)


@router.get(
    "/{ambiente_id}",
    response_model=AmbienteDetailResponse,
    operation_id="getAmbiente",
    summary="Consultar detalhes e itens posicionados de um ambiente 3D",
    responses={
        404: _COMMON_ERROR_RESPONSES[404],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
def get_ambiente(
    ambiente_id: UUID,
    db: Session = Depends(get_db),
) -> AmbienteDetailResponse:
    service = AmbienteService(db)
    return service.get_ambiente(ambiente_id)


@router.patch(
    "/{ambiente_id}",
    response_model=AmbienteResponse,
    operation_id="updateAmbiente",
    summary="Atualizar metadados de um ambiente 3D",
    responses={
        404: _COMMON_ERROR_RESPONSES[404],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
def update_ambiente(
    ambiente_id: UUID,
    payload: AmbienteUpdateRequest,
    db: Session = Depends(get_db),
) -> AmbienteResponse:
    service = AmbienteService(db)
    return service.update_ambiente(ambiente_id, payload)


@router.put(
    "/{ambiente_id}/cena",
    response_model=AmbienteDetailResponse,
    operation_id="saveAmbienteCena",
    summary="Sincronizar atomicamente paredes, snap e itens posicionados do ambiente",
    responses={
        404: _COMMON_ERROR_RESPONSES[404],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
def save_ambiente_cena(
    ambiente_id: UUID,
    payload: AmbienteCenaSyncRequest,
    db: Session = Depends(get_db),
) -> AmbienteDetailResponse:
    service = AmbienteService(db)
    return service.save_cena(ambiente_id, payload)


@router.delete(
    "/{ambiente_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="deleteAmbiente",
    summary="Excluir ambiente 3D e seus itens posicionados em cascata",
    responses={
        404: _COMMON_ERROR_RESPONSES[404],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
def delete_ambiente(
    ambiente_id: UUID,
    db: Session = Depends(get_db),
) -> Response:
    service = AmbienteService(db)
    service.delete_ambiente(ambiente_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
