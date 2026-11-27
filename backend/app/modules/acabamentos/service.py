"""Business rules and transactional orchestration for acabamentos."""

import uuid
from typing import Any

from app.core.errors import (
    AcabamentoInUseError,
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
)
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

_CATEGORY_REQUIRED_FIELDS: dict[str, tuple[str, ...]] = {
    CategoriaAcabamento.MADEIRA: ("codigo_lamina",),
    CategoriaAcabamento.LACA: ("cor_codigo", "brilho"),
    CategoriaAcabamento.PINTURA_ELETROSTATICA: ("cor_codigo", "textura"),
    CategoriaAcabamento.TECIDO: ("codigo_tecido",),
}
_CATEGORY_SPECIFIC_FIELDS = ("codigo_lamina", "cor_codigo", "brilho", "textura", "codigo_tecido")


def _to_response(acabamento: Acabamento, linked_count: int) -> AcabamentoResponse:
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
        pecas_vinculadas_count=linked_count,
        created_at=acabamento.created_at,
        updated_at=acabamento.updated_at,
    )


def _enum_or_raw(value: Any) -> Any:
    return value.value if hasattr(value, "value") else value


class AcabamentoService:
    """Service layer enforcing category invariants, uniqueness, and deletion guards."""

    def __init__(self, db: Session) -> None:
        self.db = db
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
