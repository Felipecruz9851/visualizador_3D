"""FastAPI HTTP router for /api/v1/acabamentos endpoints."""

import uuid

from app.core.config import Settings, get_settings
from app.db.session import get_db
from app.modules.acabamentos.schemas import (
    AcabamentoCreateRequest,
    AcabamentoListResponse,
    AcabamentoResponse,
    AcabamentoUpdateRequest,
    CategoriaAcabamento,
)
from app.modules.acabamentos.service import AcabamentoService
from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status
from fastapi.responses import FileResponse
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
    settings: Settings = Depends(get_settings),
) -> AcabamentoListResponse:
    """List catalog finishes with deterministic ordering and optional pagination/filters."""
    return AcabamentoService(db, settings).list_acabamentos(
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
    settings: Settings = Depends(get_settings),
) -> AcabamentoResponse:
    """Register a new standardized finish in the catalog."""
    return AcabamentoService(db, settings).create_acabamento(payload)


@router.get(
    "/{acabamento_id}",
    response_model=AcabamentoResponse,
    operation_id="getAcabamento",
    summary="Consultar detalhes de um acabamento do catálogo",
)
def get_acabamento(
    acabamento_id: uuid.UUID,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AcabamentoResponse:
    """Fetch a single finish by UUID."""
    return AcabamentoService(db, settings).get_acabamento(acabamento_id)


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
    settings: Settings = Depends(get_settings),
) -> AcabamentoResponse:
    """Update finish metadata while preserving immutable categoria."""
    return AcabamentoService(db, settings).update_acabamento(acabamento_id, payload)


@router.delete(
    "/{acabamento_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="deleteAcabamento",
    summary="Excluir acabamento do catálogo (bloqueado se houver peças vinculadas)",
)
def delete_acabamento(
    acabamento_id: uuid.UUID,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Delete an unlinked finish or return 409 ACABAMENTO_IN_USE."""
    AcabamentoService(db, settings).delete_acabamento(acabamento_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.put(
    "/{acabamento_id}/material-usdz",
    response_model=AcabamentoResponse,
    operation_id="uploadAcabamentoMaterialUsdz",
    summary="Enviar ou substituir pacote de material PBR (.usdz) do acabamento",
)
async def upload_acabamento_material_usdz(
    acabamento_id: uuid.UUID,
    arquivo_usdz: UploadFile = File(...),
    atualizar_cor_hex: bool = Form(default=False),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AcabamentoResponse:
    """Extract PBR maps/scalars from a .usdz file and attach to the catalog finish."""
    data = await arquivo_usdz.read()
    return AcabamentoService(db, settings).upload_material_usdz(
        acabamento_id,
        filename=arquivo_usdz.filename,
        data=data,
        atualizar_cor_hex=atualizar_cor_hex,
    )


@router.delete(
    "/{acabamento_id}/material-usdz",
    response_model=AcabamentoResponse,
    operation_id="deleteAcabamentoMaterialUsdz",
    summary="Remover pacote de material PBR (.usdz) vinculado ao acabamento",
)
def delete_acabamento_material_usdz(
    acabamento_id: uuid.UUID,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> AcabamentoResponse:
    """Remove the attached .usdz material package and revert to procedural/color rendering."""
    return AcabamentoService(db, settings).delete_material_usdz(acabamento_id)


@router.get(
    "/{acabamento_id}/material-assets/{asset_name}",
    operation_id="getAcabamentoMaterialAsset",
    summary="Baixar textura PBR extraída, preview ou arquivo .usdz de um acabamento",
)
def get_acabamento_material_asset(
    acabamento_id: uuid.UUID,
    asset_name: str,
    v: int | None = Query(default=None, ge=1),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> FileResponse:
    """Stream a manifest-allowlisted PBR texture, preview.png, or source.usdz."""
    file_path, media_type = AcabamentoService(db, settings).resolve_material_asset(
        acabamento_id,
        asset_name,
    )
    cache_control = "public, max-age=31536000, immutable" if v is not None else "no-cache"
    return FileResponse(
        path=file_path,
        media_type=media_type,
        headers={"Cache-Control": cache_control},
    )
