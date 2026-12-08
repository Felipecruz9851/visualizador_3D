"""FastAPI router for /api/v1/modelos CRUD, binary .glb streaming, and reconciliation."""

from uuid import UUID

from app.core.config import Settings, get_settings
from app.core.errors import ErrorResponse
from app.db.session import get_db
from app.modules.modelos.schemas import (
    ContornoPoligonoUpdateRequest,
    ModeloComPecasResponse,
    ModeloConciliacaoResponse,
    ModeloCreateInput,
    ModeloListResponse,
    ModeloResponse,
    ModeloUpdateRequest,
    UnidadeMedida,
)
from app.modules.modelos.service import ModeloService, read_upload_with_limit
from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import StreamingResponse
from pydantic import ValidationError
from sqlalchemy.orm import Session

router = APIRouter(prefix="/modelos", tags=["Modelos"])

_COMMON_ERROR_RESPONSES = {
    400: {"model": ErrorResponse, "description": "Requisição inválida ou arquivo .glb corrompido/sem geometria"},
    404: {"model": ErrorResponse, "description": "Recurso solicitado não encontrado"},
    409: {"model": ErrorResponse, "description": "Conflito de unicidade ou exclusão bloqueada por vínculos ativos"},
    413: {"model": ErrorResponse, "description": "Arquivo .glb excede o limite máximo permitido (100 MB)"},
    422: {"model": ErrorResponse, "description": "Falha na validação estrita do contrato de entrada"},
}


@router.get(
    "",
    response_model=ModeloListResponse,
    operation_id="listModelos",
    summary="Listar modelos 3D cadastrados",
    responses={422: _COMMON_ERROR_RESPONSES[422]},
)
def list_modelos(
    search: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ModeloListResponse:
    """List registered 3D models sorted deterministically with pagination."""
    service = ModeloService(db, settings)
    return service.list_modelos(search=search, limit=limit, offset=offset)


@router.post(
    "",
    response_model=ModeloComPecasResponse,
    status_code=status.HTTP_201_CREATED,
    operation_id="createModelo",
    summary="Cadastrar novo modelo 3D com upload e varredura automática de .glb",
    responses={
        400: _COMMON_ERROR_RESPONSES[400],
        409: _COMMON_ERROR_RESPONSES[409],
        413: _COMMON_ERROR_RESPONSES[413],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
async def create_modelo(
    cod_modelo: str = Form(...),
    unidade_medida: UnidadeMedida = Form(default=UnidadeMedida.MM),
    nome: str | None = Form(default=None),
    descricao: str | None = Form(default=None),
    codigo_produto_externo: str | None = Form(default=None),
    arquivo_glb: UploadFile = File(...),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ModeloComPecasResponse:
    """Register a 3D model, validate/store its .glb binary, and capture parts."""
    try:
        metadata = ModeloCreateInput(
            cod_modelo=cod_modelo,
            unidade_medida=unidade_medida,
            nome=nome,
            descricao=descricao,
            codigo_produto_externo=codigo_produto_externo,
        )
    except ValidationError as exc:
        raise RequestValidationError(exc.errors()) from exc

    glb_bytes = await read_upload_with_limit(arquivo_glb, settings.MAX_GLB_SIZE_BYTES)
    service = ModeloService(db, settings)
    return service.create_modelo(
        metadata,
        filename=arquivo_glb.filename,
        glb_bytes=glb_bytes,
    )


@router.get(
    "/{modelo_id}",
    response_model=ModeloComPecasResponse,
    operation_id="getModelo",
    summary="Consultar detalhes de um modelo 3D e suas peças",
    responses={
        404: _COMMON_ERROR_RESPONSES[404],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
def get_modelo(
    modelo_id: UUID,
    incluir_ignoradas: bool = Query(default=True),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ModeloComPecasResponse:
    """Retrieve a 3D model and its deterministically ordered parts."""
    service = ModeloService(db, settings)
    return service.get_modelo(modelo_id, incluir_ignoradas=incluir_ignoradas)


@router.patch(
    "/{modelo_id}",
    response_model=ModeloResponse,
    operation_id="updateModelo",
    summary="Atualizar metadados cadastrais de um modelo 3D",
    responses={
        400: _COMMON_ERROR_RESPONSES[400],
        404: _COMMON_ERROR_RESPONSES[404],
        409: _COMMON_ERROR_RESPONSES[409],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
def update_modelo(
    modelo_id: UUID,
    payload: ModeloUpdateRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ModeloResponse:
    """Update model registration metadata without mutating part dimensions."""
    service = ModeloService(db, settings)
    return service.update_modelo(modelo_id, payload)


@router.delete(
    "/{modelo_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    operation_id="deleteModelo",
    summary="Excluir modelo 3D, suas peças em cascata e arquivo .glb armazenado",
    responses={
        404: _COMMON_ERROR_RESPONSES[404],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
def delete_modelo(
    modelo_id: UUID,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> Response:
    """Delete model, cascade parts/attributes, and remove .glb directory after commit."""
    service = ModeloService(db, settings)
    service.delete_modelo(modelo_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/{modelo_id}/glb",
    operation_id="downloadModeloGlb",
    summary="Baixar o arquivo .glb ativo do modelo 3D",
    responses={
        200: {
            "description": "Fluxo binário glTF 2.0 (.glb)",
            "content": {"model/gltf-binary": {"schema": {"type": "string", "format": "binary"}}},
        },
        404: _COMMON_ERROR_RESPONSES[404],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
def download_modelo_glb(
    modelo_id: UUID,
    v: int | None = Query(default=None, ge=1),
    h: str | None = Query(default=None, min_length=8, max_length=64, pattern=r"^[0-9a-f]+$"),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> StreamingResponse:
    """Stream active .glb binary with ETag, Cache-Control, and Content-Disposition headers."""
    service = ModeloService(db, settings)
    modelo, stream, safe_filename = service.prepare_glb_download(modelo_id)
    cache_control = (
        "private, max-age=31536000, immutable"
        if (v is not None or h is not None)
        else "private, must-revalidate"
    )
    headers = {
        "ETag": f'"{modelo.glb_sha256}"',
        "Cache-Control": cache_control,
        "Content-Disposition": f'attachment; filename="{safe_filename}"',
        "Content-Length": str(modelo.glb_tamanho_bytes),
    }
    return StreamingResponse(
        stream,
        media_type="model/gltf-binary",
        headers=headers,
    )


@router.put(
    "/{modelo_id}/glb",
    response_model=ModeloConciliacaoResponse,
    operation_id="replaceModeloGlb",
    summary="Substituir arquivo .glb executando conciliação não-destrutiva das peças",
    responses={
        400: _COMMON_ERROR_RESPONSES[400],
        404: _COMMON_ERROR_RESPONSES[404],
        413: _COMMON_ERROR_RESPONSES[413],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
async def replace_modelo_glb(
    modelo_id: UUID,
    arquivo_glb: UploadFile = File(...),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ModeloConciliacaoResponse:
    """Replace active .glb and reconcile parts non-destructively with SHA-256 idempotency."""
    glb_bytes = await read_upload_with_limit(arquivo_glb, settings.MAX_GLB_SIZE_BYTES)
    service = ModeloService(db, settings)
    return service.replace_glb_and_reconcile(
        modelo_id,
        filename=arquivo_glb.filename,
        glb_bytes=glb_bytes,
    )


@router.put(
    "/{modelo_id}/contorno",
    response_model=ModeloResponse,
    operation_id="updateModeloContorno",
    summary="Salvar ou atualizar o polígono de contorno (vista de topo) do modelo 3D",
    responses={
        404: _COMMON_ERROR_RESPONSES[404],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
def update_modelo_contorno(
    modelo_id: UUID,
    payload: ContornoPoligonoUpdateRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ModeloResponse:
    """Validate and persist custom top-view polygon contour on Modelo3D."""
    service = ModeloService(db, settings)
    return service.update_contorno_poligono(modelo_id, payload)


@router.delete(
    "/{modelo_id}/contorno",
    response_model=ModeloResponse,
    operation_id="deleteModeloContorno",
    summary="Remover polígono customizado restaurando a bounding box automática do modelo",
    responses={
        404: _COMMON_ERROR_RESPONSES[404],
        422: _COMMON_ERROR_RESPONSES[422],
    },
)
def delete_modelo_contorno(
    modelo_id: UUID,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_settings),
) -> ModeloResponse:
    """Clear custom polygon contour so Modelo3D reverts to automatic Box3 footprint."""
    service = ModeloService(db, settings)
    return service.delete_contorno_poligono(modelo_id)
