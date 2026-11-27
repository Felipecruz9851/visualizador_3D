"""FastAPI HTTP router for /api/v1/modelos/{modelo_id}/pecas, subconjuntos, and batch endpoints."""

import uuid

from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.modules.pecas.schemas import (
    PecaAtributosBatchDeleteRequest,
    PecaAtributosBatchResponse,
    PecaAtributosBatchUpsertRequest,
    PecaAtributosUpsertRequest,
    PecaCreateRequest,
    PecaListResponse,
    PecaResponse,
    PecaUpdateRequest,
    StatusConciliacao,
    SubconjuntoCreateRequest,
    SubconjuntoListResponse,
    SubconjuntoResponse,
    SubconjuntoUpdateRequest,
)
from app.modules.pecas.service import PecaService
from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

router = APIRouter()


@router.get(
    "/modelos/{modelo_id}/pecas",
    tags=["Modelos", "Pecas"],
    response_model=PecaListResponse,
    operation_id="listModeloPecas",
    summary="Listar e filtrar peças de um modelo 3D",
)
def list_modelo_pecas(
    modelo_id: uuid.UUID,
    status_filter: StatusConciliacao | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None),
    incluir_ignoradas: bool = Query(default=True),
    subconjunto_id: uuid.UUID | None = Query(default=None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PecaListResponse:
    """List model parts with deterministic sorting and status-over-incluir_ignoradas precedence."""
    return PecaService(db, settings).list_modelo_pecas(
        modelo_id,
        status=status_filter,
        search=search,
        incluir_ignoradas=incluir_ignoradas,
        subconjunto_id=subconjunto_id,
    )


@router.post(
    "/modelos/{modelo_id}/pecas",
    tags=["Modelos", "Pecas"],
    response_model=PecaResponse,
    status_code=status.HTTP_201_CREATED,
    operation_id="createModeloPeca",
    summary="Cadastrar peça lógica ou manual na tabela do modelo",
)
def create_modelo_peca(
    modelo_id: uuid.UUID,
    payload: PecaCreateRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PecaResponse:
    """Create a manual logical part (starting ativa) or link an active .glb node."""
    return PecaService(db, settings).create_modelo_peca(modelo_id, payload)


@router.get(
    "/modelos/{modelo_id}/subconjuntos",
    tags=["Modelos", "Pecas"],
    response_model=SubconjuntoListResponse,
    operation_id="listModeloSubconjuntos",
    summary="Listar subconjuntos de peças de um modelo 3D",
)
def list_modelo_subconjuntos(
    modelo_id: uuid.UUID,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> SubconjuntoListResponse:
    """List named part groupings (subconjuntos) belonging to a model."""
    return PecaService(db, settings).list_modelo_subconjuntos(modelo_id)


@router.post(
    "/modelos/{modelo_id}/subconjuntos",
    tags=["Modelos", "Pecas"],
    response_model=SubconjuntoResponse,
    status_code=status.HTTP_201_CREATED,
    operation_id="createModeloSubconjunto",
    summary="Criar subconjunto agrupando peças de um modelo 3D",
)
def create_modelo_subconjunto(
    modelo_id: uuid.UUID,
    payload: SubconjuntoCreateRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> SubconjuntoResponse:
    """Create a named subconjunto and assign the selected model parts to it."""
    return PecaService(db, settings).create_modelo_subconjunto(modelo_id, payload)


@router.patch(
    "/subconjuntos/{subconjunto_id}",
    tags=["Pecas"],
    response_model=SubconjuntoResponse,
    operation_id="updateSubconjunto",
    summary="Atualizar nome, descrição ou peças membros de um subconjunto",
)
def update_subconjunto(
    subconjunto_id: uuid.UUID,
    payload: SubconjuntoUpdateRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> SubconjuntoResponse:
    """Rename a subconjunto or atomically update its member parts."""
    return PecaService(db, settings).update_subconjunto(subconjunto_id, payload)


@router.delete(
    "/subconjuntos/{subconjunto_id}",
    tags=["Pecas"],
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="deleteSubconjunto",
    summary="Excluir subconjunto preservando suas peças desagrupadas",
)
def delete_subconjunto(
    subconjunto_id: uuid.UUID,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Delete a subconjunto while keeping all member parts in the model."""
    PecaService(db, settings).delete_subconjunto(subconjunto_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put(
    "/modelos/{modelo_id}/pecas/atributos/lote",
    tags=["Modelos", "Pecas"],
    response_model=PecaAtributosBatchResponse,
    operation_id="batchUpsertPecaAtributos",
    summary="Aplicar acabamento em lote a múltiplas peças e/ou subconjuntos",
)
def batch_upsert_peca_atributos(
    modelo_id: uuid.UUID,
    payload: PecaAtributosBatchUpsertRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PecaAtributosBatchResponse:
    """Atomically link a catalog finish and grain/weave orientation across selected parts/subconjuntos."""
    return PecaService(db, settings).batch_upsert_peca_atributos(modelo_id, payload)


@router.post(
    "/modelos/{modelo_id}/pecas/atributos/lote/remover",
    tags=["Modelos", "Pecas"],
    response_model=PecaAtributosBatchResponse,
    operation_id="batchDeletePecaAtributos",
    summary="Remover acabamento em lote de múltiplas peças e/ou subconjuntos",
)
def batch_delete_peca_atributos(
    modelo_id: uuid.UUID,
    payload: PecaAtributosBatchDeleteRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PecaAtributosBatchResponse:
    """Atomically remove finish assignments across selected parts/subconjuntos."""
    return PecaService(db, settings).batch_delete_peca_atributos(modelo_id, payload)


@router.get(
    "/pecas/{peca_id}",
    tags=["Pecas"],
    response_model=PecaResponse,
    operation_id="getPeca",
    summary="Consultar detalhes de uma peça 3D e seus atributos de acabamento",
)
def get_peca(
    peca_id: uuid.UUID,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PecaResponse:
    """Fetch complete details for a part and its linked finish attributes."""
    return PecaService(db, settings).get_peca(peca_id)


@router.patch(
    "/pecas/{peca_id}",
    tags=["Pecas"],
    response_model=PecaResponse,
    operation_id="updatePeca",
    summary="Atualizar propriedades editáveis, visibilidade ou status de conciliação da peça",
)
def update_peca(
    peca_id: uuid.UUID,
    payload: PecaUpdateRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PecaResponse:
    """Update editable part metadata, logical dimensions, or reconciliation status."""
    return PecaService(db, settings).update_peca(peca_id, payload)


@router.delete(
    "/pecas/{peca_id}",
    tags=["Pecas"],
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="deletePeca",
    summary="Excluir peça da tabela do modelo",
)
def delete_peca(
    peca_id: uuid.UUID,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Delete a part from the model table."""
    PecaService(db, settings).delete_peca(peca_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put(
    "/pecas/{peca_id}/atributos",
    tags=["Pecas"],
    response_model=PecaResponse,
    operation_id="upsertPecaAtributos",
    summary="Vincular acabamento do catálogo e orientação de veio/trama à peça",
)
def upsert_peca_atributos(
    peca_id: uuid.UUID,
    payload: PecaAtributosUpsertRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PecaResponse:
    """Create or update finish assignment and grain/weave orientation for a part."""
    return PecaService(db, settings).upsert_peca_atributos(peca_id, payload)


@router.delete(
    "/pecas/{peca_id}/atributos",
    tags=["Pecas"],
    response_model=PecaResponse,
    operation_id="deletePecaAtributos",
    summary="Remover vínculo de acabamento da peça (retornando ao material do .glb ou cinza padrão)",
)
def delete_peca_atributos(
    peca_id: uuid.UUID,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> PecaResponse:
    """Remove finish assignment from a part and return its updated state."""
    return PecaService(db, settings).delete_peca_atributos(peca_id)
