"""Business rules and transactional orchestration for acabamentos."""

import logging
import re
import uuid
from pathlib import Path
from typing import Any

from app.core.config import Settings, get_settings
from app.core.errors import (
    AcabamentoInUseError,
    AppError,
    ConflictError,
    ErrorCode,
    ErrorDetail,
    InvalidCategoryAttributesError,
    NotFoundError,
)
from app.db.base import utc_now
from app.modules.acabamentos.models import Acabamento
from app.modules.acabamentos.repository import AcabamentoRepository
from app.modules.acabamentos.schemas import (
    AcabamentoCreateRequest,
    AcabamentoListResponse,
    AcabamentoResponse,
    AcabamentoUpdateRequest,
    CategoriaAcabamento,
    build_material_pbr_fields,
)
from app.modules.usdz_inspector import UsdzInspectionResult, UsdzInspectorError, inspect_usdz_bytes
from app.storage.material_store import MaterialAssetStorage
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

logger = logging.getLogger("visualizador3d.acabamentos")
_HEX_RE = re.compile(r"^#[0-9A-Fa-f]{6}$")

_CATEGORY_REQUIRED_FIELDS: dict[str, tuple[str, ...]] = {
    CategoriaAcabamento.MADEIRA: ("codigo_lamina",),
    CategoriaAcabamento.LACA: ("cor_codigo", "brilho"),
    CategoriaAcabamento.PINTURA_ELETROSTATICA: ("cor_codigo", "textura"),
    CategoriaAcabamento.TECIDO: ("codigo_tecido",),
}
_CATEGORY_SPECIFIC_FIELDS = ("codigo_lamina", "cor_codigo", "brilho", "textura", "codigo_tecido")


def _to_response(acabamento: Acabamento, linked_count: int) -> AcabamentoResponse:
    usdz_fields = build_material_pbr_fields(acabamento)
    return AcabamentoResponse(
        id=acabamento.id,
        codigo_acabamento=acabamento.codigo_acabamento,
        categoria=CategoriaAcabamento(acabamento.categoria),
        descricao=acabamento.descricao,
        cor_hex=acabamento.cor_hex,
        codigo_lamina=acabamento.codigo_lamina,
        cor_codigo=acabamento.cor_codigo,
        brilho=acabamento.brilho,
        textura=acabamento.textura,
        codigo_tecido=acabamento.codigo_tecido,
        parametros_visuais=acabamento.parametros_visuais,
        rotacao_padrao_graus=float(getattr(acabamento, "rotacao_padrao_graus", 0.0) or 0.0),
        pecas_vinculadas_count=linked_count,
        created_at=acabamento.created_at,
        updated_at=acabamento.updated_at,
        **usdz_fields,
    )


def _enum_or_raw(value: Any) -> Any:
    return value.value if hasattr(value, "value") else value


def _build_manifest_dict(
    inspection: UsdzInspectionResult,
    written_keys: dict[str, str],
) -> dict[str, Any]:
    maps_dict: dict[str, dict[str, Any]] = {}
    for channel, asset in inspection.textures.items():
        storage_key = written_keys.get(asset.filename)
        if not storage_key:
            continue
        maps_dict[channel] = {
            "filename": asset.filename,
            "storage_key": storage_key,
            "mime_type": asset.mime_type,
            "width": asset.width,
            "height": asset.height,
            "color_space": asset.color_space,
            "wrap_s": asset.wrap_s,
            "wrap_t": asset.wrap_t,
        }

    scalars_dict: dict[str, Any] = {}
    for field_name in (
        "diffuse_hex",
        "roughness",
        "metalness",
        "clearcoat",
        "clearcoat_roughness",
        "ior",
        "opacity",
        "emissive_hex",
    ):
        val = getattr(inspection.scalars, field_name)
        if val is not None:
            scalars_dict[field_name] = val

    preview_filename = (
        inspection.preview_asset.filename
        if inspection.preview_asset is not None
        and inspection.preview_asset.filename in written_keys
        else None
    )
    preview_storage_key = (
        written_keys.get(preview_filename) if preview_filename else None
    )

    return {
        "shader_type": inspection.shader_type,
        "material_name": inspection.material_name,
        "tile_width_mm": inspection.tile_width_mm,
        "tile_height_mm": inspection.tile_height_mm,
        "default_scale_u": inspection.default_scale_u,
        "default_scale_v": inspection.default_scale_v,
        "default_rotation_graus": inspection.default_rotation_graus,
        "scalars": scalars_dict,
        "maps": maps_dict,
        "preview_filename": preview_filename,
        "preview_storage_key": preview_storage_key,
        "warnings": list(inspection.warnings),
    }


class AcabamentoService:
    """Service layer enforcing category invariants, uniqueness, USDZ assets, and deletion guards."""

    def __init__(self, db: Session, settings: Settings | None = None) -> None:
        self.db = db
        self.settings = settings or get_settings()
        self.repo = AcabamentoRepository(db)

    def list_acabamentos(
        self,
        *,
        categoria: CategoriaAcabamento | None = None,
        search: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> AcabamentoListResponse:
        """List finishes with optional category/search filtering and pagination."""
        normalized_search = search.strip() if search else None
        if normalized_search == "":
            normalized_search = None

        rows, total = self.repo.list_paginated(
            categoria=categoria.value if categoria is not None else None,
            search=normalized_search,
            limit=limit,
            offset=offset,
        )
        return AcabamentoListResponse(
            items=[_to_response(item, count) for item, count in rows],
            total=total,
            limit=limit,
            offset=offset,
        )

    def create_acabamento(self, payload: AcabamentoCreateRequest) -> AcabamentoResponse:
        """Create a validated finish across one of the 4 discriminated categories."""
        if self.repo.get_by_codigo(payload.codigo_acabamento) is not None:
            raise ConflictError(
                f"Já existe um acabamento cadastrado com código '{payload.codigo_acabamento}'.",
                error_code=ErrorCode.DUPLICATE_CODIGO_ACABAMENTO,
                details=[
                    ErrorDetail(
                        field="codigo_acabamento",
                        reason="Código de acabamento já cadastrado.",
                        error_type="unique_violation",
                    )
                ],
            )

        parametros = (
            payload.parametros_visuais.model_dump(exclude_none=True)
            if payload.parametros_visuais is not None
            else None
        )

        acabamento = Acabamento(
            codigo_acabamento=payload.codigo_acabamento,
            categoria=payload.categoria.value,
            descricao=payload.descricao,
            cor_hex=payload.cor_hex,
            codigo_lamina=getattr(payload, "codigo_lamina", None),
            cor_codigo=getattr(payload, "cor_codigo", None),
            brilho=_enum_or_raw(getattr(payload, "brilho", None)),
            textura=_enum_or_raw(getattr(payload, "textura", None)),
            codigo_tecido=getattr(payload, "codigo_tecido", None),
            parametros_visuais=parametros,
            rotacao_padrao_graus=payload.rotacao_padrao_graus,
        )

        try:
            self.repo.add(acabamento)
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise ConflictError(
                f"Já existe um acabamento cadastrado com código '{payload.codigo_acabamento}'.",
                error_code=ErrorCode.DUPLICATE_CODIGO_ACABAMENTO,
                details=[
                    ErrorDetail(
                        field="codigo_acabamento",
                        reason="Código de acabamento já cadastrado.",
                        error_type="unique_violation",
                    )
                ],
            ) from exc

        self.db.refresh(acabamento)
        return _to_response(acabamento, 0)

    def get_acabamento(self, acabamento_id: uuid.UUID) -> AcabamentoResponse:
        """Return finish details and linked part count or raise 404 NOT_FOUND."""
        row = self.repo.get_by_id_with_count(acabamento_id)
        if row is None:
            raise NotFoundError(f"Acabamento '{acabamento_id}' não encontrado.")
        acabamento, linked_count = row
        return _to_response(acabamento, linked_count)

    def update_acabamento(
        self,
        acabamento_id: uuid.UUID,
        payload: AcabamentoUpdateRequest,
    ) -> AcabamentoResponse:
        """Update finish fields while enforcing persisted category invariants."""
        row = self.repo.get_by_id_with_count(acabamento_id)
        if row is None:
            raise NotFoundError(f"Acabamento '{acabamento_id}' não encontrado.")
        acabamento, linked_count = row

        fields_set = payload.model_fields_set

        if (
            "codigo_acabamento" in fields_set
            and payload.codigo_acabamento is not None
            and payload.codigo_acabamento != acabamento.codigo_acabamento
        ):
            existing = self.repo.get_by_codigo(payload.codigo_acabamento)
            if existing is not None and existing.id != acabamento.id:
                raise ConflictError(
                    f"Já existe um acabamento cadastrado com código '{payload.codigo_acabamento}'.",
                    error_code=ErrorCode.DUPLICATE_CODIGO_ACABAMENTO,
                    details=[
                        ErrorDetail(
                            field="codigo_acabamento",
                            reason="Código de acabamento já cadastrado.",
                            error_type="unique_violation",
                        )
                    ],
                )

        # Validate sent category-specific fields against persisted categoria.
        allowed_fields = set(_CATEGORY_REQUIRED_FIELDS[acabamento.categoria])
        for field_name in _CATEGORY_SPECIFIC_FIELDS:
            if field_name not in fields_set:
                continue
            incoming_val = _enum_or_raw(getattr(payload, field_name))
            if field_name not in allowed_fields and incoming_val is not None:
                raise InvalidCategoryAttributesError(
                    f"O campo '{field_name}' não é permitido para acabamentos da categoria '{acabamento.categoria}'.",
                    details=[
                        ErrorDetail(
                            field=field_name,
                            reason=f"Campo incompatível com a categoria '{acabamento.categoria}'.",
                            error_type="invalid_category_attributes",
                        )
                    ],
                )
            if field_name in allowed_fields and incoming_val is None:
                raise InvalidCategoryAttributesError(
                    f"O campo '{field_name}' é obrigatório para acabamentos da categoria '{acabamento.categoria}'.",
                    details=[
                        ErrorDetail(
                            field=field_name,
                            reason=f"Campo obrigatório para a categoria '{acabamento.categoria}' não pode ser nulo.",
                            error_type="invalid_category_attributes",
                        )
                    ],
                )

        if "codigo_acabamento" in fields_set and payload.codigo_acabamento is not None:
            acabamento.codigo_acabamento = payload.codigo_acabamento
        if "descricao" in fields_set and payload.descricao is not None:
            acabamento.descricao = payload.descricao
        if "cor_hex" in fields_set and payload.cor_hex is not None:
            acabamento.cor_hex = payload.cor_hex

        for field_name in allowed_fields:
            if field_name in fields_set:
                setattr(acabamento, field_name, _enum_or_raw(getattr(payload, field_name)))

        if "parametros_visuais" in fields_set:
            acabamento.parametros_visuais = (
                payload.parametros_visuais.model_dump(exclude_none=True)
                if payload.parametros_visuais is not None
                else None
            )

        if "rotacao_padrao_graus" in fields_set and payload.rotacao_padrao_graus is not None:
            acabamento.rotacao_padrao_graus = payload.rotacao_padrao_graus

        if fields_set:
            acabamento.updated_at = utc_now()

        try:
            self.repo.flush()
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise ConflictError(
                "Conflito de unicidade ao atualizar o acabamento.",
                error_code=ErrorCode.DUPLICATE_CODIGO_ACABAMENTO,
                details=[
                    ErrorDetail(
                        field="codigo_acabamento",
                        reason="Código de acabamento já cadastrado.",
                        error_type="unique_violation",
                    )
                ],
            ) from exc

        self.db.refresh(acabamento)
        return _to_response(acabamento, linked_count)

    def delete_acabamento(self, acabamento_id: uuid.UUID) -> None:
        """Delete an unreferenced finish or raise 409 ACABAMENTO_IN_USE."""
        acabamento = self.repo.get_by_id(acabamento_id)
        if acabamento is None:
            raise NotFoundError(f"Acabamento '{acabamento_id}' não encontrado.")

        linked_count = self.repo.count_linked_parts(acabamento_id)
        if linked_count > 0:
            raise AcabamentoInUseError(
                f"Acabamento '{acabamento.codigo_acabamento}' está vinculado a {linked_count} peça(s) e não pode ser excluído.",
                pecas_vinculadas_count=linked_count,
            )

        try:
            self.repo.delete(acabamento)
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            concurrent_count = self.repo.count_linked_parts(acabamento_id)
            raise AcabamentoInUseError(
                f"Acabamento '{acabamento.codigo_acabamento}' está vinculado a {concurrent_count} peça(s) e não pode ser excluído.",
                pecas_vinculadas_count=max(concurrent_count, 1),
            ) from exc

        self._cleanup_acabamento_dir_best_effort(acabamento_id)

    def _cleanup_version_dir_best_effort(
        self,
        storage: MaterialAssetStorage,
        source_storage_key: str | None,
    ) -> None:
        if not source_storage_key:
            return
        try:
            storage.delete_version_dir(source_storage_key)
        except (OSError, ValueError) as exc:
            logger.warning(
                "Failed best-effort cleanup of USDZ version directory",
                extra={"storage_key": source_storage_key, "error": str(exc)},
            )

    def _cleanup_acabamento_dir_best_effort(self, acabamento_id: uuid.UUID) -> None:
        storage = MaterialAssetStorage(self.settings.STORAGE_DIR)
        try:
            storage.delete_acabamento_dir(acabamento_id)
        except (OSError, ValueError) as exc:
            logger.warning(
                "Failed best-effort cleanup of acabamento storage directory",
                extra={"acabamento_id": str(acabamento_id), "error": str(exc)},
            )

    def upload_material_usdz(
        self,
        acabamento_id: uuid.UUID,
        *,
        filename: str | None,
        data: bytes,
        atualizar_cor_hex: bool = False,
    ) -> AcabamentoResponse:
        """Validate, extract PBR textures/scalars from a .usdz file, and attach to Acabamento."""
        row = self.repo.get_by_id_with_count(acabamento_id)
        if row is None:
            raise NotFoundError(f"Acabamento '{acabamento_id}' não encontrado.")
        acabamento, linked_count = row

        try:
            inspection = inspect_usdz_bytes(
                data,
                max_size_bytes=self.settings.MAX_USDZ_SIZE_BYTES,
                max_uncompressed_bytes=self.settings.MAX_USDZ_UNCOMPRESSED_BYTES,
            )
        except UsdzInspectorError as exc:
            raise AppError(
                exc.message,
                status_code=exc.status_code,
                error_code=ErrorCode(exc.error_code),
            ) from exc

        previous_storage_key = acabamento.material_usdz_storage_key
        next_version = int(acabamento.material_usdz_versao or 0) + 1

        extracted_files: dict[str, bytes] = {
            asset.filename: asset.content_bytes
            for asset in inspection.textures.values()
        }
        if inspection.preview_asset is not None:
            extracted_files[inspection.preview_asset.filename] = (
                inspection.preview_asset.content_bytes
            )

        storage = MaterialAssetStorage(self.settings.STORAGE_DIR)
        source_storage_key, written_keys = storage.save_material_package(
            acabamento.id,
            next_version,
            inspection.sha256,
            data,
            extracted_files,
        )

        manifest = _build_manifest_dict(inspection, written_keys)
        clean_name = Path(filename or "material.usdz").name or "material.usdz"

        try:
            acabamento.material_usdz_storage_key = source_storage_key
            acabamento.material_usdz_nome_original = clean_name[:255]
            acabamento.material_usdz_tamanho_bytes = inspection.tamanho_bytes
            acabamento.material_usdz_sha256 = inspection.sha256
            acabamento.material_usdz_versao = next_version
            acabamento.material_pbr_manifest = manifest
            if (
                atualizar_cor_hex
                and inspection.scalars.diffuse_hex
                and _HEX_RE.match(inspection.scalars.diffuse_hex)
            ):
                acabamento.cor_hex = inspection.scalars.diffuse_hex.upper()
            acabamento.updated_at = utc_now()

            self.repo.flush()
            self.db.commit()
        except Exception:
            self.db.rollback()
            self._cleanup_version_dir_best_effort(storage, source_storage_key)
            raise

        if previous_storage_key and previous_storage_key != source_storage_key:
            self._cleanup_version_dir_best_effort(storage, previous_storage_key)

        self.db.refresh(acabamento)
        return _to_response(acabamento, linked_count)

    def delete_material_usdz(self, acabamento_id: uuid.UUID) -> AcabamentoResponse:
        """Detach .usdz PBR package from an Acabamento and clean up stored assets."""
        row = self.repo.get_by_id_with_count(acabamento_id)
        if row is None:
            raise NotFoundError(f"Acabamento '{acabamento_id}' não encontrado.")
        acabamento, linked_count = row

        previous_storage_key = acabamento.material_usdz_storage_key
        if previous_storage_key is not None or acabamento.material_pbr_manifest is not None:
            acabamento.material_usdz_storage_key = None
            acabamento.material_usdz_nome_original = None
            acabamento.material_usdz_tamanho_bytes = None
            acabamento.material_usdz_sha256 = None
            acabamento.material_pbr_manifest = None
            acabamento.updated_at = utc_now()
            self.repo.flush()
            self.db.commit()
            self.db.refresh(acabamento)
            self._cleanup_acabamento_dir_best_effort(acabamento_id)

        return _to_response(acabamento, linked_count)

    def resolve_material_asset(
        self,
        acabamento_id: uuid.UUID,
        asset_name: str,
    ) -> tuple[Path, str]:
        """Resolve an extracted PBR texture, preview, or source.usdz safely from manifest."""
        acabamento = self.repo.get_by_id(acabamento_id)
        if acabamento is None:
            raise NotFoundError(f"Acabamento '{acabamento_id}' não encontrado.")

        manifest = acabamento.material_pbr_manifest
        if not acabamento.material_usdz_storage_key or not isinstance(manifest, dict):
            raise NotFoundError(
                f"Acabamento '{acabamento_id}' não possui pacote de material .usdz vinculado."
            )

        storage_key: str | None = None
        media_type = "application/octet-stream"

        if asset_name == "source.usdz":
            storage_key = acabamento.material_usdz_storage_key
            media_type = "model/vnd.usdz+zip"
        elif asset_name == manifest.get("preview_filename") and manifest.get("preview_storage_key"):
            storage_key = str(manifest["preview_storage_key"])
            media_type = "image/png"
        else:
            raw_maps = manifest.get("maps") or {}
            if isinstance(raw_maps, dict):
                for entry in raw_maps.values():
                    if isinstance(entry, dict) and entry.get("filename") == asset_name:
                        storage_key = str(entry.get("storage_key") or "")
                        media_type = str(entry.get("mime_type") or "image/png")
                        break

        if not storage_key:
            raise NotFoundError(
                f"Asset '{asset_name}' não encontrado para o acabamento '{acabamento_id}'."
            )

        storage = MaterialAssetStorage(self.settings.STORAGE_DIR)
        try:
            resolved = storage.resolve_path(storage_key)
        except ValueError as exc:
            raise NotFoundError(f"Asset '{asset_name}' inválido.") from exc

        if not resolved.is_file():
            raise NotFoundError(f"Arquivo de asset '{asset_name}' ausente no armazenamento.")

        return resolved, media_type
