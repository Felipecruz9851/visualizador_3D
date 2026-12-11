"""Business logic for 3D model registration, CRUD, .glb streaming, and reconciliation."""

import logging
import re
import uuid
from typing import Any
from collections.abc import Iterator
from pathlib import Path
from uuid import UUID

from app.core.config import Settings
from app.core.errors import (
    AppError,
    ConflictError,
    ErrorCode,
    ErrorDetail,
    NotFoundError,
    PayloadTooLargeError,
)
from app.modules.glb_inspector.extractor import inspect_glb_bytes
from app.modules.glb_inspector.schemas import ExtractedNode, GlbInspectorError
from app.modules.modelos.models import Modelo3D
from app.modules.modelos.repository import ModeloPartCounts, ModeloRepository
from app.modules.modelos.schemas import (
    ConciliacaoResumo,
    ContornoPoligonoSchema,
    ContornoPoligonoUpdateRequest,
    ModeloComPecasResponse,
    ModeloConciliacaoResponse,
    ModeloCreateInput,
    ModeloListResponse,
    ModeloResponse,
    ModeloUpdateRequest,
    StatusConciliacao,
    build_modelo_response,
    build_peca_response,
)
from app.modules.pecas.models import Peca3D
from app.storage.glb_store import GlbStorage
from fastapi import UploadFile
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

logger = logging.getLogger("visualizador3d.modelos")

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")
_STREAM_CHUNK_SIZE = 65_536


def _sanitize_original_filename(filename: str | None) -> str:
    """Normalize uploaded filename to a safe non-empty single-segment name <= 255 chars."""
    raw = Path(filename or "modelo.glb").name
    cleaned = _CONTROL_CHARS_RE.sub("", raw).strip()
    if not cleaned:
        return "modelo.glb"
    return cleaned[:255]


def _safe_header_filename(filename: str) -> str:
    """Strip quotes and backslashes for safe Content-Disposition header inclusion."""
    sanitized = filename.replace('"', "").replace("\\", "").strip()
    return sanitized or "modelo.glb"


def _map_glb_error(exc: GlbInspectorError) -> AppError:
    """Translate GlbInspectorError into canonical API AppError."""
    details = (
        [ErrorDetail(**item) for item in exc.details]
        if exc.details
        else None
    )
    return AppError(
        exc.message,
        status_code=exc.status_code,
        error_code=ErrorCode(exc.error_code),
        details=details,
    )


async def read_upload_with_limit(upload: UploadFile, max_size_bytes: int) -> bytes:
    """Stream-read UploadFile enforcing max_size_bytes before full buffering."""
    chunks: list[bytes] = []
    total_bytes = 0
    while True:
        chunk = await upload.read(_STREAM_CHUNK_SIZE)
        if not chunk:
            break
        total_bytes += len(chunk)
        if total_bytes > max_size_bytes:
            raise PayloadTooLargeError(
                f"Arquivo .glb excede o limite máximo permitido de {max_size_bytes} bytes."
            )
        chunks.append(chunk)
    return b"".join(chunks)


def build_glb_metricas(inspection: Any) -> dict[str, int]:
    """Serialize geometry budget metrics from a GlbInspectionResult."""
    return {
        "total_triangulos": inspection.total_triangulos,
        "total_primitives": inspection.total_primitives,
        "total_meshes": inspection.total_meshes,
        "max_triangulos_mesh": inspection.max_triangulos_mesh,
    }


def _node_to_peca(modelo_id: UUID, node: ExtractedNode) -> Peca3D:
    """Create a newly captured Peca3D in initial pendente_revisao status (Q4)."""
    return Peca3D(
        id=uuid.uuid4(),
        modelo_id=modelo_id,
        node_name_3d=node.node_name_3d,
        node_path_3d=node.node_path_3d,
        rotulo_exibicao=node.node_name_3d[:200],
        codigo_peca_externo=None,
        dim_x=node.dim_x,
        dim_y=node.dim_y,
        dim_z=node.dim_z,
        tem_material_glb=node.tem_material_glb,
        visivel_padrao=True,
        status_conciliacao=StatusConciliacao.PENDENTE_REVISAO.value,
        observacoes=None,
        ordem_exibicao=node.ordem_exibicao,
    )


def _is_cod_modelo_conflict(exc: IntegrityError) -> bool:
    """Detect whether an IntegrityError stems from duplicate modelos_3d.cod_modelo."""
    msg = str(exc.orig or exc).lower()
    return "cod_modelo" in msg or "uq_modelos_3d_cod_modelo" in msg


class ModeloService:
    """Application service orchestrating Modelo3D lifecycle, storage, and reconciliation."""

    def __init__(self, db: Session, settings: Settings) -> None:
        self.db = db
        self.settings = settings
        self.repo = ModeloRepository(db)
        self.storage = GlbStorage(settings.STORAGE_DIR)

    def _cleanup_model_dir_best_effort(self, modelo_id: UUID, *, context: str) -> None:
        """Attempt storage directory cleanup without masking primary outcome or DB commit."""
        try:
            self.storage.delete_model_dir(modelo_id)
        except OSError as exc:
            logger.warning(
                "Falha ao remover diretório de armazenamento do modelo (%s).",
                context,
                extra={"modelo_id": str(modelo_id)},
                exc_info=exc,
            )

    def _cleanup_file_best_effort(
        self,
        storage_key: str,
        *,
        modelo_id: UUID,
        context: str,
    ) -> None:
        """Attempt single .glb cleanup without masking primary outcome or DB commit."""
        try:
            self.storage.delete_file(storage_key)
        except OSError as exc:
            logger.warning(
                "Falha ao remover arquivo .glb do armazenamento (%s).",
                context,
                extra={"modelo_id": str(modelo_id), "storage_key": storage_key},
                exc_info=exc,
            )

    def _require_modelo(self, modelo_id: UUID) -> Modelo3D:
        modelo = self.repo.get_by_id(modelo_id)
        if modelo is None:
            raise NotFoundError(f"Modelo 3D '{modelo_id}' não encontrado.")
        return modelo

    def _serialize_modelo(self, modelo: Modelo3D, counts: ModeloPartCounts | None = None) -> ModeloResponse:
        resolved = counts
        if resolved is None:
            counts_map = self.repo.get_part_counts_map([modelo.id])
            resolved = counts_map.get(modelo.id, ModeloPartCounts())
        return build_modelo_response(
            modelo,
            total_pecas=resolved.total_pecas,
            pecas_pendentes_revisao=resolved.pecas_pendentes_revisao,
            pecas_ausentes_no_3d=resolved.pecas_ausentes_no_3d,
        )

    def list_modelos(
        self,
        *,
        search: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> ModeloListResponse:
        """List models deterministically with SQL-aggregated part status counters."""
        modelos, total = self.repo.list_modelos(search=search, limit=limit, offset=offset)
        counts_map = self.repo.get_part_counts_map([m.id for m in modelos])
        items = [
            self._serialize_modelo(m, counts_map.get(m.id, ModeloPartCounts()))
            for m in modelos
        ]
        return ModeloListResponse(items=items, total=total, limit=limit, offset=offset)

    def create_modelo(
        self,
        metadata: ModeloCreateInput,
        *,
        filename: str | None,
        glb_bytes: bytes,
    ) -> ModeloComPecasResponse:
        """Validate .glb, persist atomic file + Modelo3D + pendente_revisao parts."""
        if self.repo.get_by_cod_modelo(metadata.cod_modelo) is not None:
            raise ConflictError(
                f"Já existe um modelo cadastrado com cod_modelo '{metadata.cod_modelo}'.",
                error_code=ErrorCode.DUPLICATE_COD_MODELO,
                details=[ErrorDetail(field="cod_modelo", reason="Código de modelo duplicado.")],
            )

        try:
            inspection = inspect_glb_bytes(
                glb_bytes,
                max_size_bytes=self.settings.MAX_GLB_SIZE_BYTES,
            )
        except GlbInspectorError as exc:
            raise _map_glb_error(exc) from exc

        modelo_id = uuid.uuid4()
        safe_filename = _sanitize_original_filename(filename)
        storage_key = self.storage.save_glb(
            modelo_id=modelo_id,
            versao=1,
            sha256=inspection.sha256,
            data=glb_bytes,
        )

        modelo = Modelo3D(
            id=modelo_id,
            cod_modelo=metadata.cod_modelo,
            nome=metadata.nome,
            descricao=metadata.descricao,
            codigo_produto_externo=metadata.codigo_produto_externo,
            unidade_medida=metadata.unidade_medida.value,
            glb_storage_key=storage_key,
            glb_nome_original=safe_filename,
            glb_tamanho_bytes=inspection.tamanho_bytes,
            glb_sha256=inspection.sha256,
            glb_versao=1,
            glb_metricas=build_glb_metricas(inspection),
        )
        pecas = [_node_to_peca(modelo_id, node) for node in inspection.nodes]

        try:
            self.repo.add_modelo(modelo)
            self.db.flush()
            self.repo.add_pecas(pecas)
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            self._cleanup_model_dir_best_effort(modelo_id, context="rollback create_modelo")
            if _is_cod_modelo_conflict(exc):
                raise ConflictError(
                    f"Já existe um modelo cadastrado com cod_modelo '{metadata.cod_modelo}'.",
                    error_code=ErrorCode.DUPLICATE_COD_MODELO,
                    details=[ErrorDetail(field="cod_modelo", reason="Código de modelo duplicado.")],
                ) from exc
            raise
        except Exception:
            self.db.rollback()
            self._cleanup_model_dir_best_effort(modelo_id, context="rollback create_modelo")
            raise

        persisted_pecas = self.repo.list_pecas_for_modelo(modelo_id, incluir_ignoradas=True)
        counts = ModeloPartCounts(
            total_pecas=len(persisted_pecas),
            pecas_pendentes_revisao=len(persisted_pecas),
            pecas_ausentes_no_3d=0,
        )
        return ModeloComPecasResponse(
            modelo=self._serialize_modelo(modelo, counts),
            pecas=[build_peca_response(peca) for peca in persisted_pecas],
        )

    def get_modelo(
        self,
        modelo_id: UUID,
        *,
        incluir_ignoradas: bool = True,
    ) -> ModeloComPecasResponse:
        """Fetch model details and deterministically ordered parts."""
        modelo = self._require_modelo(modelo_id)
        pecas = self.repo.list_pecas_for_modelo(
            modelo_id,
            incluir_ignoradas=incluir_ignoradas,
        )
        return ModeloComPecasResponse(
            modelo=self._serialize_modelo(modelo),
            pecas=[build_peca_response(peca) for peca in pecas],
        )

    def update_modelo(
        self,
        modelo_id: UUID,
        payload: ModeloUpdateRequest,
    ) -> ModeloResponse:
        """Update model metadata; changing unidade_medida never mutates pecas_3d.dim_* (Q3)."""
        modelo = self._require_modelo(modelo_id)
        fields_set = payload.model_fields_set

        if "cod_modelo" in fields_set and payload.cod_modelo is not None:
            if payload.cod_modelo != modelo.cod_modelo:
                existing = self.repo.get_by_cod_modelo(payload.cod_modelo)
                if existing is not None and existing.id != modelo.id:
                    raise ConflictError(
                        f"Já existe um modelo cadastrado com cod_modelo '{payload.cod_modelo}'.",
                        error_code=ErrorCode.DUPLICATE_COD_MODELO,
                        details=[
                            ErrorDetail(field="cod_modelo", reason="Código de modelo duplicado.")
                        ],
                    )
            modelo.cod_modelo = payload.cod_modelo

        if "nome" in fields_set:
            modelo.nome = payload.nome
        if "descricao" in fields_set:
            modelo.descricao = payload.descricao
        if "codigo_produto_externo" in fields_set:
            modelo.codigo_produto_externo = payload.codigo_produto_externo
        if "unidade_medida" in fields_set and payload.unidade_medida is not None:
            modelo.unidade_medida = payload.unidade_medida.value
        if "regras_acabamento" in fields_set:
            if payload.regras_acabamento is None or payload.regras_acabamento.is_empty():
                modelo.regras_acabamento = None
            else:
                modelo.regras_acabamento = payload.regras_acabamento.model_dump(mode="json")

        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            if _is_cod_modelo_conflict(exc):
                raise ConflictError(
                    f"Já existe um modelo cadastrado com cod_modelo '{payload.cod_modelo}'.",
                    error_code=ErrorCode.DUPLICATE_COD_MODELO,
                    details=[
                        ErrorDetail(field="cod_modelo", reason="Código de modelo duplicado.")
                    ],
                ) from exc
            raise

        self.db.refresh(modelo)
        return self._serialize_modelo(modelo)

    def delete_modelo(self, modelo_id: UUID) -> None:
        """Delete model + cascaded DB rows and remove stored .glb directory after commit."""
        modelo = self._require_modelo(modelo_id)
        self.repo.delete_modelo(modelo)
        self.db.commit()
        self._cleanup_model_dir_best_effort(modelo_id, context="post-commit delete_modelo")

    def update_contorno_poligono(
        self,
        modelo_id: UUID,
        payload: ContornoPoligonoUpdateRequest,
    ) -> ModeloResponse:
        """Persist normalized 2D top-view polygon contour on Modelo3D."""
        modelo = self._require_modelo(modelo_id)
        contorno = ContornoPoligonoSchema(
            vertices=payload.vertices,
            arestas_snap_desabilitadas=payload.arestas_snap_desabilitadas,
        )
        modelo.contorno_poligono = contorno.model_dump(mode="json")
        self.db.commit()
        self.db.refresh(modelo)
        return self._serialize_modelo(modelo)

    def delete_contorno_poligono(self, modelo_id: UUID) -> ModeloResponse:
        """Clear custom 2D polygon contour so the model falls back to automatic Box3 footprint."""
        modelo = self._require_modelo(modelo_id)
        modelo.contorno_poligono = None
        self.db.commit()
        self.db.refresh(modelo)
        return self._serialize_modelo(modelo)

    def prepare_glb_download(
        self,
        modelo_id: UUID,
    ) -> tuple[Modelo3D, Iterator[bytes], str]:
        """Validate model and stored .glb presence, returning stream iterator and safe filename."""
        modelo = self._require_modelo(modelo_id)
        if not self.storage.exists(modelo.glb_storage_key):
            raise NotFoundError(
                f"Arquivo .glb ativo do modelo '{modelo_id}' não encontrado no armazenamento."
            )
        stream = self.storage.iter_file(modelo.glb_storage_key)
        return modelo, stream, _safe_header_filename(modelo.glb_nome_original)

    def replace_glb_and_reconcile(
        self,
        modelo_id: UUID,
        *,
        filename: str | None,
        glb_bytes: bytes,
    ) -> ModeloConciliacaoResponse:
        """Replace active .glb with idempotent SHA-256 check and non-destructive reconciliation."""
        modelo = self._require_modelo(modelo_id)

        try:
            inspection = inspect_glb_bytes(
                glb_bytes,
                max_size_bytes=self.settings.MAX_GLB_SIZE_BYTES,
            )
        except GlbInspectorError as exc:
            raise _map_glb_error(exc) from exc

        existing_pecas = self.repo.list_pecas_for_modelo(modelo_id, incluir_ignoradas=True)

        if inspection.sha256 == modelo.glb_sha256:
            mantidas = 0
            ausentes = 0
            ignoradas = 0
            logicas = 0
            for peca in existing_pecas:
                if peca.node_name_3d is None:
                    logicas += 1
                elif peca.status_conciliacao == StatusConciliacao.IGNORADA.value:
                    ignoradas += 1
                elif peca.status_conciliacao == StatusConciliacao.AUSENTE_NO_3D.value:
                    ausentes += 1
                else:
                    mantidas += 1

            resumo = ConciliacaoResumo(
                idempotente=True,
                versao_anterior=modelo.glb_versao,
                versao_nova=modelo.glb_versao,
                glb_sha256=modelo.glb_sha256,
                mantidas=mantidas,
                novas_pendente_revisao=0,
                ausentes_no_3d=ausentes,
                reaparecidas_pendente_revisao=0,
                ignoradas_preservadas=ignoradas,
                logicas_preservadas=logicas,
            )
            return ModeloConciliacaoResponse(
                modelo=self._serialize_modelo(modelo),
                conciliacao=resumo,
                pecas=[build_peca_response(peca) for peca in existing_pecas],
            )

        old_storage_key = modelo.glb_storage_key
        versao_anterior = modelo.glb_versao
        versao_nova = versao_anterior + 1
        safe_filename = _sanitize_original_filename(filename)

        new_storage_key = self.storage.save_glb(
            modelo_id=modelo.id,
            versao=versao_nova,
            sha256=inspection.sha256,
            data=glb_bytes,
        )

        mantidas = 0
        novas_pendente_revisao = 0
        ausentes_no_3d = 0
        reaparecidas_pendente_revisao = 0
        ignoradas_preservadas = 0
        logicas_preservadas = 0

        try:
            modelo.glb_storage_key = new_storage_key
            modelo.glb_nome_original = safe_filename
            modelo.glb_tamanho_bytes = inspection.tamanho_bytes
            modelo.glb_sha256 = inspection.sha256
            modelo.glb_versao = versao_nova
            modelo.glb_metricas = build_glb_metricas(inspection)

            extracted_by_name = {node.node_name_3d: node for node in inspection.nodes}
            matched_names: set[str] = set()

            for peca in existing_pecas:
                if peca.node_name_3d is None:
                    logicas_preservadas += 1
                    continue

                node = extracted_by_name.get(peca.node_name_3d)
                if node is not None:
                    matched_names.add(peca.node_name_3d)
                    peca.node_path_3d = node.node_path_3d
                    peca.dim_x = node.dim_x
                    peca.dim_y = node.dim_y
                    peca.dim_z = node.dim_z
                    peca.tem_material_glb = node.tem_material_glb
                    peca.ordem_exibicao = node.ordem_exibicao

                    if peca.status_conciliacao == StatusConciliacao.IGNORADA.value:
                        ignoradas_preservadas += 1
                    elif peca.status_conciliacao == StatusConciliacao.AUSENTE_NO_3D.value:
                        peca.status_conciliacao = StatusConciliacao.PENDENTE_REVISAO.value
                        reaparecidas_pendente_revisao += 1
                    else:
                        mantidas += 1
                else:
                    if peca.status_conciliacao == StatusConciliacao.IGNORADA.value:
                        ignoradas_preservadas += 1
                    else:
                        peca.status_conciliacao = StatusConciliacao.AUSENTE_NO_3D.value
                        ausentes_no_3d += 1

            new_pecas: list[Peca3D] = []
            for node in inspection.nodes:
                if node.node_name_3d not in matched_names:
                    new_pecas.append(_node_to_peca(modelo.id, node))
                    novas_pendente_revisao += 1

            self.repo.add_pecas(new_pecas)
            self.db.commit()
        except Exception:
            self.db.rollback()
            if new_storage_key != old_storage_key:
                self._cleanup_file_best_effort(
                    new_storage_key,
                    modelo_id=modelo.id,
                    context="rollback replace_glb_and_reconcile",
                )
            raise

        # Active-only retention (Q5): remove superseded .glb only after DB commit succeeds.
        if old_storage_key != new_storage_key:
            self._cleanup_file_best_effort(
                old_storage_key,
                modelo_id=modelo.id,
                context="post-commit replace_glb_and_reconcile",
            )

        self.db.refresh(modelo)
        updated_pecas = self.repo.list_pecas_for_modelo(modelo_id, incluir_ignoradas=True)
        resumo = ConciliacaoResumo(
            idempotente=False,
            versao_anterior=versao_anterior,
            versao_nova=versao_nova,
            glb_sha256=modelo.glb_sha256,
            mantidas=mantidas,
            novas_pendente_revisao=novas_pendente_revisao,
            ausentes_no_3d=ausentes_no_3d,
            reaparecidas_pendente_revisao=reaparecidas_pendente_revisao,
            ignoradas_preservadas=ignoradas_preservadas,
            logicas_preservadas=logicas_preservadas,
        )
        return ModeloConciliacaoResponse(
            modelo=self._serialize_modelo(modelo),
            conciliacao=resumo,
            pecas=[build_peca_response(peca) for peca in updated_pecas],
        )
