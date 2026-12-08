"""Business rules, state machine, subconjuntos, and batch finish orchestration for pecas."""

import uuid
from datetime import datetime
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Protocol

from app.core.config import Settings
from app.core.errors import (
    AppError,
    ConflictError,
    ErrorCode,
    ErrorDetail,
    InvalidCategoryAttributesError,
    InvalidStateTransitionError,
    LogicalPartConversionError,
    NotFoundError,
    ValidationDomainError,
)
from app.db.base import utc_now
from app.modules.acabamentos.schemas import CategoriaAcabamento
from app.modules.glb_inspector.extractor import inspect_glb_bytes
from app.modules.glb_inspector.schemas import ExtractedNode, GlbInspectorError
from app.modules.modelos.models import Modelo3D
from app.modules.pecas.models import Peca3D, PecaAtributo3D, Subconjunto3D
from app.modules.pecas.repository import PecaRepository
from app.modules.pecas.schemas import (
    PecaAtributosBatchDeleteRequest,
    PecaAtributosBatchResponse,
    PecaAtributosBatchUpsertRequest,
    PecaAtributosUpsertRequest,
    PecaCreateRequest,
    PecaListResponse,
    PecaResponse,
    PecaUpdateRequest,
    SentidoTrama,
    SentidoVeio,
    StatusConciliacao,
    SubconjuntoCreateRequest,
    SubconjuntoListResponse,
    SubconjuntoResponse,
    SubconjuntoUpdateRequest,
)
from app.storage.glb_store import GlbStorage
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

_DIM_QUANTUM = Decimal("0.0001")
_SCALE_QUANTUM = Decimal("0.0001")
_ANGLE_QUANTUM = Decimal("0.01")


class _AtributosInput(Protocol):
    sentido_veio: SentidoVeio | None
    angulo_veio_graus: float | None
    sentido_trama: SentidoTrama | None
    escala_textura_u: float
    escala_textura_v: float
    rotacao_textura_graus: float
    usar_projecao_planar: bool
    observacao_visual: str | None


def _quantize_dim(value: float) -> Decimal:
    return Decimal(str(value)).quantize(_DIM_QUANTUM, rounding=ROUND_HALF_UP)


def _quantize_scale(value: float) -> Decimal:
    return Decimal(str(value)).quantize(_SCALE_QUANTUM, rounding=ROUND_HALF_UP)


def _quantize_angle(value: float) -> Decimal:
    return Decimal(str(value)).quantize(_ANGLE_QUANTUM, rounding=ROUND_HALF_UP)


def _enum_or_raw(value: Any) -> Any:
    return value.value if hasattr(value, "value") else value


def _dedupe_uuids(values: list[uuid.UUID]) -> list[uuid.UUID]:
    return list(dict.fromkeys(values))


class PecaService:
    """Service layer enforcing reconciliation state machine, subconjuntos, and finish rules."""

    def __init__(self, db: Session, settings: Settings) -> None:
        self.db = db
        self.settings = settings
        self.repo = PecaRepository(db)

    def _inspect_active_glb_nodes(self, modelo: Modelo3D) -> dict[str, ExtractedNode]:
        """Load and inspect the model's active .glb binary, indexing nodes by node_name_3d."""
        storage = GlbStorage(self.settings.STORAGE_DIR)
        if not storage.exists(modelo.glb_storage_key):
            raise NotFoundError(
                f"Arquivo .glb ativo do modelo '{modelo.cod_modelo}' não encontrado no armazenamento."
            )
        glb_bytes = b"".join(storage.iter_file(modelo.glb_storage_key))
        try:
            inspection = inspect_glb_bytes(
                glb_bytes,
                max_size_bytes=self.settings.MAX_GLB_SIZE_BYTES,
            )
        except GlbInspectorError as exc:
            raise AppError(
                exc.message,
                status_code=exc.status_code,
                error_code=ErrorCode(exc.error_code),
            ) from exc
        return {node.node_name_3d: node for node in inspection.nodes}

    def _require_modelo(self, modelo_id: uuid.UUID) -> Modelo3D:
        modelo = self.repo.get_modelo(modelo_id)
        if modelo is None:
            raise NotFoundError(f"Modelo '{modelo_id}' não encontrado.")
        return modelo

    def _require_subconjunto_in_modelo(
        self,
        modelo_id: uuid.UUID,
        subconjunto_id: uuid.UUID,
    ) -> Subconjunto3D:
        subconjunto = self.repo.get_subconjunto_by_id(subconjunto_id)
        if subconjunto is None or subconjunto.modelo_id != modelo_id:
            raise NotFoundError(
                f"Subconjunto '{subconjunto_id}' não encontrado para o modelo '{modelo_id}'."
            )
        return subconjunto

    def _resolve_modelo_pecas_by_ids(
        self,
        modelo_id: uuid.UUID,
        peca_ids: list[uuid.UUID],
    ) -> list[Peca3D]:
        unique_ids = _dedupe_uuids(peca_ids)
        if not unique_ids:
            return []
        found = self.repo.list_by_modelo_and_ids(modelo_id, unique_ids)
        found_ids = {peca.id for peca in found}
        missing = [str(pid) for pid in unique_ids if pid not in found_ids]
        if missing:
            raise NotFoundError(
                f"Peça(s) não encontrada(s) no modelo '{modelo_id}': {', '.join(missing)}."
            )
        return found

    def _resolve_batch_target_pecas(
        self,
        modelo_id: uuid.UUID,
        *,
        peca_ids: list[uuid.UUID],
        subconjunto_ids: list[uuid.UUID],
    ) -> list[Peca3D]:
        """Validate and deduplicate union of parts referenced directly or via subconjuntos."""
        unique_peca_ids = _dedupe_uuids(peca_ids)
        unique_sub_ids = _dedupe_uuids(subconjunto_ids)

        direct_pecas = self._resolve_modelo_pecas_by_ids(modelo_id, unique_peca_ids)

        if unique_sub_ids:
            found_subs = self.repo.list_subconjuntos_by_modelo_and_ids(modelo_id, unique_sub_ids)
            found_sub_ids = {sub.id for sub in found_subs}
            missing_subs = [str(sid) for sid in unique_sub_ids if sid not in found_sub_ids]
            if missing_subs:
                raise NotFoundError(
                    f"Subconjunto(s) não encontrado(s) no modelo '{modelo_id}': {', '.join(missing_subs)}."
                )
            sub_pecas = self.repo.list_by_modelo_and_subconjunto_ids(modelo_id, unique_sub_ids)
        else:
            sub_pecas = []

        merged: dict[uuid.UUID, Peca3D] = {}
        for peca in direct_pecas:
            merged[peca.id] = peca
        for peca in sub_pecas:
            merged[peca.id] = peca

        if not merged:
            raise ValidationDomainError(
                "Nenhuma peça encontrada nos alvos selecionados para atualização em lote."
            )

        return sorted(
            merged.values(),
            key=lambda p: (p.ordem_exibicao, p.rotulo_exibicao, str(p.id)),
        )

    def list_modelo_pecas(
        self,
        modelo_id: uuid.UUID,
        *,
        status: StatusConciliacao | None = None,
        search: str | None = None,
        incluir_ignoradas: bool = True,
        subconjunto_id: uuid.UUID | None = None,
    ) -> PecaListResponse:
        """List parts for a model, verifying model existence and applying filter precedence."""
        self._require_modelo(modelo_id)

        normalized_search = search.strip() if search else None
        if normalized_search == "":
            normalized_search = None

        pecas = self.repo.list_by_modelo(
            modelo_id,
            status=status.value if status is not None else None,
            search=normalized_search,
            incluir_ignoradas=incluir_ignoradas,
            subconjunto_id=subconjunto_id,
        )
        items = [PecaResponse.from_orm_model(peca) for peca in pecas]
        return PecaListResponse(items=items, total=len(items))

    def create_modelo_peca(
        self,
        modelo_id: uuid.UUID,
        payload: PecaCreateRequest,
    ) -> PecaResponse:
        """Create a manual logical part (status='ativa') or link a node from the active .glb."""
        modelo = self._require_modelo(modelo_id)

        if payload.subconjunto_id is not None:
            self._require_subconjunto_in_modelo(modelo_id, payload.subconjunto_id)

        node_path_3d: str | None = None
        tem_material_glb = False
        dim_x = _quantize_dim(payload.dim_x)
        dim_y = _quantize_dim(payload.dim_y)
        dim_z = _quantize_dim(payload.dim_z)

        if payload.node_name_3d is not None:
            if self.repo.get_by_modelo_and_node(modelo_id, payload.node_name_3d) is not None:
                raise ConflictError(
                    f"Já existe uma peça vinculada ao nó '{payload.node_name_3d}' neste modelo.",
                    error_code=ErrorCode.DUPLICATE_NODE_NAME,
                    details=[
                        ErrorDetail(
                            field="node_name_3d",
                            reason="Nó 3D já vinculado a outra peça neste modelo.",
                            error_type="unique_violation",
                        )
                    ],
                )

            active_nodes = self._inspect_active_glb_nodes(modelo)
            matched_node = active_nodes.get(payload.node_name_3d)
            if matched_node is None:
                raise LogicalPartConversionError(
                    f"O nó '{payload.node_name_3d}' não existe no arquivo .glb ativo do modelo.",
                    details=[
                        ErrorDetail(
                            field="node_name_3d",
                            reason="Nó 3D ausente no arquivo .glb ativo.",
                            error_type="node_not_in_active_glb",
                        )
                    ],
                )
            node_path_3d = matched_node.node_path_3d
            tem_material_glb = matched_node.tem_material_glb
            dim_x = matched_node.dim_x
            dim_y = matched_node.dim_y
            dim_z = matched_node.dim_z

        peca = Peca3D(
            modelo_id=modelo_id,
            subconjunto_id=payload.subconjunto_id,
            node_name_3d=payload.node_name_3d,
            node_path_3d=node_path_3d,
            rotulo_exibicao=payload.rotulo_exibicao,
            codigo_peca_externo=payload.codigo_peca_externo,
            dim_x=dim_x,
            dim_y=dim_y,
            dim_z=dim_z,
            tem_material_glb=tem_material_glb,
            visivel_padrao=payload.visivel_padrao,
            status_conciliacao=StatusConciliacao.ATIVA.value,
            observacoes=payload.observacoes,
            ordem_exibicao=self.repo.get_next_ordem_exibicao(modelo_id),
        )

        try:
            self.repo.add_peca(peca)
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise ConflictError(
                f"Já existe uma peça vinculada ao nó '{payload.node_name_3d}' neste modelo.",
                error_code=ErrorCode.DUPLICATE_NODE_NAME,
                details=[
                    ErrorDetail(
                        field="node_name_3d",
                        reason="Nó 3D já vinculado a outra peça neste modelo.",
                        error_type="unique_violation",
                    )
                ],
            ) from exc

        reloaded = self.repo.get_by_id(peca.id)
        assert reloaded is not None
        return PecaResponse.from_orm_model(reloaded)

    def get_peca(self, peca_id: uuid.UUID) -> PecaResponse:
        """Fetch a single part and its finish attributes or raise 404 NOT_FOUND."""
        peca = self.repo.get_by_id(peca_id)
        if peca is None:
            raise NotFoundError(f"Peça '{peca_id}' não encontrada.")
        return PecaResponse.from_orm_model(peca)

    def update_peca(
        self,
        peca_id: uuid.UUID,
        payload: PecaUpdateRequest,
    ) -> PecaResponse:
        """Update part metadata, enforce logical-part dim rules, and execute state transitions."""
        peca = self.repo.get_by_id(peca_id)
        if peca is None:
            raise NotFoundError(f"Peça '{peca_id}' não encontrada.")

        fields_set = payload.model_fields_set

        if "subconjunto_id" in fields_set and payload.subconjunto_id is not None:
            self._require_subconjunto_in_modelo(peca.modelo_id, payload.subconjunto_id)

        # 1. Validate node_name_3d semantics (only null is permitted for logical conversion).
        if "node_name_3d" in fields_set and payload.node_name_3d is not None:
            raise LogicalPartConversionError(
                "Não é permitido definir ou alterar node_name_3d na atualização; apenas null é aceito para converter em peça lógica.",
                details=[
                    ErrorDetail(
                        field="node_name_3d",
                        reason="Somente null é permitido para conversão em peça lógica.",
                        error_type="logical_part_conversion_invalid",
                    )
                ],
            )

        converting_to_logical = (
            "node_name_3d" in fields_set
            and payload.node_name_3d is None
            and peca.node_name_3d is not None
        )
        effective_node_name = (
            None
            if ("node_name_3d" in fields_set and payload.node_name_3d is None)
            else peca.node_name_3d
        )

        # 2. Enforce dim_x/y/z editability exclusively on logical parts (node_name_3d is None).
        if ({"dim_x", "dim_y", "dim_z"} & fields_set) and effective_node_name is not None:
            raise LogicalPartConversionError(
                "As dimensões dim_x, dim_y e dim_z só podem ser editadas em peças lógicas (node_name_3d = null).",
                details=[
                    ErrorDetail(
                        field="dim_x",
                        reason="Peças vinculadas a nó 3D têm dimensões derivadas do arquivo .glb.",
                        error_type="logical_part_conversion_invalid",
                    )
                ],
            )

        # 3. Validate and resolve status_conciliacao transition.
        current_status = peca.status_conciliacao
        requested_status = (
            payload.status_conciliacao.value if payload.status_conciliacao is not None else None
        )
        next_status = current_status

        if requested_status == StatusConciliacao.IGNORADA.value:
            next_status = StatusConciliacao.IGNORADA.value
        elif requested_status == StatusConciliacao.ATIVA.value:
            if (
                current_status == StatusConciliacao.AUSENTE_NO_3D.value
                and effective_node_name is not None
            ):
                raise InvalidStateTransitionError(
                    "Peça com status 'ausente_no_3d' não pode ser ativada sem conversão em peça lógica (node_name_3d = null).",
                    details=[
                        ErrorDetail(
                            field="status_conciliacao",
                            reason="Envie node_name_3d=null para converter em peça lógica ao ativar.",
                            error_type="invalid_state_transition",
                        )
                    ],
                )
            if (
                current_status == StatusConciliacao.IGNORADA.value
                and effective_node_name is not None
            ):
                modelo = self._require_modelo(peca.modelo_id)
                active_nodes = self._inspect_active_glb_nodes(modelo)
                if effective_node_name not in active_nodes:
                    raise InvalidStateTransitionError(
                        f"O nó '{effective_node_name}' está ausente no arquivo .glb ativo; envie node_name_3d=null para converter em peça lógica.",
                        details=[
                            ErrorDetail(
                                field="status_conciliacao",
                                reason="Nó 3D ausente no arquivo .glb ativo.",
                                error_type="invalid_state_transition",
                            )
                        ],
                    )
            next_status = StatusConciliacao.ATIVA.value
        else:
            if (
                converting_to_logical
                and current_status
                in (
                    StatusConciliacao.AUSENTE_NO_3D.value,
                    StatusConciliacao.IGNORADA.value,
                )
            ) or (current_status == StatusConciliacao.PENDENTE_REVISAO.value and fields_set):
                next_status = StatusConciliacao.ATIVA.value

        # 4. Apply mutations.
        if converting_to_logical:
            peca.node_name_3d = None
            peca.node_path_3d = None
            peca.tem_material_glb = False

        if "rotulo_exibicao" in fields_set and payload.rotulo_exibicao is not None:
            peca.rotulo_exibicao = payload.rotulo_exibicao
        if "subconjunto_id" in fields_set:
            peca.subconjunto_id = payload.subconjunto_id
        if "codigo_peca_externo" in fields_set:
            peca.codigo_peca_externo = payload.codigo_peca_externo
        if "dim_x" in fields_set and payload.dim_x is not None:
            peca.dim_x = _quantize_dim(payload.dim_x)
        if "dim_y" in fields_set and payload.dim_y is not None:
            peca.dim_y = _quantize_dim(payload.dim_y)
        if "dim_z" in fields_set and payload.dim_z is not None:
            peca.dim_z = _quantize_dim(payload.dim_z)
        if "visivel_padrao" in fields_set and payload.visivel_padrao is not None:
            peca.visivel_padrao = payload.visivel_padrao
        if "observacoes" in fields_set:
            peca.observacoes = payload.observacoes

        peca.status_conciliacao = next_status
        if fields_set or next_status != current_status:
            peca.updated_at = utc_now()

        self.repo.flush()
        self.db.commit()

        self.db.expire_all()
        reloaded = self.repo.get_by_id(peca_id)
        assert reloaded is not None
        return PecaResponse.from_orm_model(reloaded)

    def delete_peca(self, peca_id: uuid.UUID) -> None:
        """Delete a part and cascade-remove its PecaAtributo3D."""
        peca = self.repo.get_by_id(peca_id)
        if peca is None:
            raise NotFoundError(f"Peça '{peca_id}' não encontrada.")

        self.repo.delete_peca(peca)
        self.db.commit()

    def list_modelo_subconjuntos(self, modelo_id: uuid.UUID) -> SubconjuntoListResponse:
        """List subconjuntos belonging to a model in deterministic order."""
        self._require_modelo(modelo_id)
        subconjuntos = self.repo.list_subconjuntos_by_modelo(modelo_id)
        items = [SubconjuntoResponse.from_orm_model(sub) for sub in subconjuntos]
        return SubconjuntoListResponse(items=items, total=len(items))

    def create_modelo_subconjunto(
        self,
        modelo_id: uuid.UUID,
        payload: SubconjuntoCreateRequest,
    ) -> SubconjuntoResponse:
        """Create a named subconjunto in the model and optionally attach member parts."""
        self._require_modelo(modelo_id)

        if self.repo.get_subconjunto_by_modelo_and_nome_ci(modelo_id, payload.nome) is not None:
            raise ConflictError(
                f"Já existe um subconjunto chamado '{payload.nome}' neste modelo.",
                error_code=ErrorCode.DUPLICATE_SUBCONJUNTO_NOME,
                details=[
                    ErrorDetail(
                        field="nome",
                        reason="Nome de subconjunto já cadastrado neste modelo.",
                        error_type="unique_violation",
                    )
                ],
            )

        member_pecas = self._resolve_modelo_pecas_by_ids(modelo_id, payload.peca_ids)

        regras_json = (
            None
            if payload.regras_acabamento is None or payload.regras_acabamento.is_empty()
            else payload.regras_acabamento.model_dump(mode="json")
        )
        subconjunto = Subconjunto3D(
            modelo_id=modelo_id,
            nome=payload.nome,
            descricao=payload.descricao,
            ordem_exibicao=self.repo.get_next_subconjunto_ordem(modelo_id),
            regras_acabamento=regras_json,
        )

        try:
            self.repo.add_subconjunto(subconjunto)
            now = utc_now()
            for peca in member_pecas:
                peca.subconjunto_id = subconjunto.id
                peca.updated_at = now
            self.repo.flush()
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise ConflictError(
                f"Já existe um subconjunto chamado '{payload.nome}' neste modelo.",
                error_code=ErrorCode.DUPLICATE_SUBCONJUNTO_NOME,
                details=[
                    ErrorDetail(
                        field="nome",
                        reason="Nome de subconjunto já cadastrado neste modelo.",
                        error_type="unique_violation",
                    )
                ],
            ) from exc

        self.db.expire_all()
        reloaded = self.repo.get_subconjunto_by_id(subconjunto.id)
        assert reloaded is not None
        return SubconjuntoResponse.from_orm_model(reloaded)

    def update_subconjunto(
        self,
        subconjunto_id: uuid.UUID,
        payload: SubconjuntoUpdateRequest,
    ) -> SubconjuntoResponse:
        """Rename, edit description, or atomically replace member parts of a subconjunto."""
        subconjunto = self.repo.get_subconjunto_by_id(subconjunto_id)
        if subconjunto is None:
            raise NotFoundError(f"Subconjunto '{subconjunto_id}' não encontrado.")

        fields_set = payload.model_fields_set
        if "nome" in fields_set and payload.nome is not None:
            existing = self.repo.get_subconjunto_by_modelo_and_nome_ci(
                subconjunto.modelo_id, payload.nome
            )
            if existing is not None and existing.id != subconjunto.id:
                raise ConflictError(
                    f"Já existe um subconjunto chamado '{payload.nome}' neste modelo.",
                    error_code=ErrorCode.DUPLICATE_SUBCONJUNTO_NOME,
                    details=[
                        ErrorDetail(
                            field="nome",
                            reason="Nome de subconjunto já cadastrado neste modelo.",
                            error_type="unique_violation",
                        )
                    ],
                )
            subconjunto.nome = payload.nome

        if "descricao" in fields_set:
            subconjunto.descricao = payload.descricao

        if "regras_acabamento" in fields_set:
            if payload.regras_acabamento is None or payload.regras_acabamento.is_empty():
                subconjunto.regras_acabamento = None
            else:
                subconjunto.regras_acabamento = payload.regras_acabamento.model_dump(mode="json")

        now = utc_now()
        if "peca_ids" in fields_set and payload.peca_ids is not None:
            target_pecas = self._resolve_modelo_pecas_by_ids(
                subconjunto.modelo_id, payload.peca_ids
            )
            target_ids = {peca.id for peca in target_pecas}
            for current_member in list(subconjunto.pecas):
                if current_member.id not in target_ids:
                    current_member.subconjunto_id = None
                    current_member.updated_at = now
            for peca in target_pecas:
                if peca.subconjunto_id != subconjunto.id:
                    peca.subconjunto_id = subconjunto.id
                    peca.updated_at = now

        if fields_set:
            subconjunto.updated_at = now

        try:
            self.repo.flush()
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise ConflictError(
                f"Já existe um subconjunto chamado '{payload.nome}' neste modelo.",
                error_code=ErrorCode.DUPLICATE_SUBCONJUNTO_NOME,
                details=[
                    ErrorDetail(
                        field="nome",
                        reason="Nome de subconjunto já cadastrado neste modelo.",
                        error_type="unique_violation",
                    )
                ],
            ) from exc

        self.db.expire_all()
        reloaded = self.repo.get_subconjunto_by_id(subconjunto_id)
        assert reloaded is not None
        return SubconjuntoResponse.from_orm_model(reloaded)

    def delete_subconjunto(self, subconjunto_id: uuid.UUID) -> None:
        """Delete a subconjunto while preserving all member parts (ungrouped)."""
        subconjunto = self.repo.get_subconjunto_by_id(subconjunto_id)
        if subconjunto is None:
            raise NotFoundError(f"Subconjunto '{subconjunto_id}' não encontrado.")

        now = utc_now()
        for peca in list(subconjunto.pecas):
            peca.subconjunto_id = None
            peca.updated_at = now

        self.repo.delete_subconjunto(subconjunto)
        self.db.commit()

    def _validate_atributos_against_categoria(
        self,
        categoria: str,
        payload: _AtributosInput,
    ) -> None:
        """Validate grain/weave fields strictly against acabamentos.categoria."""
        if categoria == CategoriaAcabamento.MADEIRA.value:
            if payload.sentido_veio is None:
                raise InvalidCategoryAttributesError(
                    "Acabamentos da categoria 'madeira' exigem 'sentido_veio'.",
                    details=[
                        ErrorDetail(
                            field="sentido_veio",
                            reason="Campo obrigatório para categoria 'madeira'.",
                            error_type="invalid_category_attributes",
                        )
                    ],
                )
            if payload.sentido_trama is not None:
                raise InvalidCategoryAttributesError(
                    "Acabamentos da categoria 'madeira' não aceitam 'sentido_trama'.",
                    details=[
                        ErrorDetail(
                            field="sentido_trama",
                            reason="sentido_trama deve ser null para categoria 'madeira'.",
                            error_type="invalid_category_attributes",
                        )
                    ],
                )
            if payload.sentido_veio == SentidoVeio.NAO_APLICA and payload.angulo_veio_graus is not None:
                raise InvalidCategoryAttributesError(
                    "Quando 'sentido_veio' é 'nao_aplica', 'angulo_veio_graus' deve ser nulo.",
                    details=[
                        ErrorDetail(
                            field="angulo_veio_graus",
                            reason="Ângulo não permitido quando sentido_veio='nao_aplica'.",
                            error_type="invalid_category_attributes",
                        )
                    ],
                )
            return

        if categoria == CategoriaAcabamento.TECIDO.value:
            if payload.sentido_trama is None:
                raise InvalidCategoryAttributesError(
                    "Acabamentos da categoria 'tecido' exigem 'sentido_trama'.",
                    details=[
                        ErrorDetail(
                            field="sentido_trama",
                            reason="Campo obrigatório para categoria 'tecido'.",
                            error_type="invalid_category_attributes",
                        )
                    ],
                )
            if payload.sentido_veio is not None:
                raise InvalidCategoryAttributesError(
                    "Acabamentos da categoria 'tecido' não aceitam 'sentido_veio'.",
                    details=[
                        ErrorDetail(
                            field="sentido_veio",
                            reason="sentido_veio deve ser null para categoria 'tecido'.",
                            error_type="invalid_category_attributes",
                        )
                    ],
                )
            if payload.angulo_veio_graus is not None:
                raise InvalidCategoryAttributesError(
                    "Acabamentos da categoria 'tecido' não aceitam 'angulo_veio_graus'.",
                    details=[
                        ErrorDetail(
                            field="angulo_veio_graus",
                            reason="angulo_veio_graus deve ser null para categoria 'tecido'.",
                            error_type="invalid_category_attributes",
                        )
                    ],
                )
            return

        # laca / pintura_eletrostatica
        for field_name in ("sentido_veio", "angulo_veio_graus", "sentido_trama"):
            if getattr(payload, field_name) is not None:
                raise InvalidCategoryAttributesError(
                    f"Acabamentos da categoria '{categoria}' não aceitam '{field_name}'.",
                    details=[
                        ErrorDetail(
                            field=field_name,
                            reason=f"{field_name} deve ser null para categoria '{categoria}'.",
                            error_type="invalid_category_attributes",
                        )
                    ],
                )

    def _apply_atributos_to_peca(
        self,
        peca: Peca3D,
        *,
        acabamento_id: uuid.UUID,
        sentido_veio_val: str | None,
        angulo_val: Decimal | None,
        sentido_trama_val: str | None,
        escala_u_val: Decimal,
        escala_v_val: Decimal,
        rotacao_textura_val: Decimal,
        usar_projecao_planar: bool,
        observacao_visual: str | None,
        now: datetime,
    ) -> None:
        """Apply finish attributes and Q4 auto-promotion onto an attached Peca3D."""
        if peca.atributos is None:
            atributos = PecaAtributo3D(
                peca_id=peca.id,
                acabamento_id=acabamento_id,
                sentido_veio=sentido_veio_val,
                angulo_veio_graus=angulo_val,
                sentido_trama=sentido_trama_val,
                escala_textura_u=escala_u_val,
                escala_textura_v=escala_v_val,
                rotacao_textura_graus=rotacao_textura_val,
                usar_projecao_planar=usar_projecao_planar,
                observacao_visual=observacao_visual,
            )
            self.repo.add_atributos(atributos)
        else:
            peca.atributos.acabamento_id = acabamento_id
            peca.atributos.sentido_veio = sentido_veio_val
            peca.atributos.angulo_veio_graus = angulo_val
            peca.atributos.sentido_trama = sentido_trama_val
            peca.atributos.escala_textura_u = escala_u_val
            peca.atributos.escala_textura_v = escala_v_val
            peca.atributos.rotacao_textura_graus = rotacao_textura_val
            peca.atributos.usar_projecao_planar = usar_projecao_planar
            peca.atributos.observacao_visual = observacao_visual
            peca.atributos.updated_at = now

        if peca.status_conciliacao == StatusConciliacao.PENDENTE_REVISAO.value:
            peca.status_conciliacao = StatusConciliacao.ATIVA.value
        peca.updated_at = now

    def upsert_peca_atributos(
        self,
        peca_id: uuid.UUID,
        payload: PecaAtributosUpsertRequest,
    ) -> PecaResponse:
        """Link or update finish attributes, enforcing category validation and Q4 auto-promotion."""
        peca = self.repo.get_by_id(peca_id)
        if peca is None:
            raise NotFoundError(f"Peça '{peca_id}' não encontrada.")

        acabamento = self.repo.get_acabamento(payload.acabamento_id)
        if acabamento is None:
            raise NotFoundError(f"Acabamento '{payload.acabamento_id}' não encontrado.")

        self._validate_atributos_against_categoria(acabamento.categoria, payload)

        sentido_veio_val = _enum_or_raw(payload.sentido_veio)
        sentido_trama_val = _enum_or_raw(payload.sentido_trama)
        angulo_val = (
            _quantize_angle(payload.angulo_veio_graus)
            if payload.angulo_veio_graus is not None
            else None
        )
        escala_u_val = _quantize_scale(payload.escala_textura_u)
        escala_v_val = _quantize_scale(payload.escala_textura_v)
        rotacao_textura_val = _quantize_angle(payload.rotacao_textura_graus)

        self._apply_atributos_to_peca(
            peca,
            acabamento_id=acabamento.id,
            sentido_veio_val=sentido_veio_val,
            angulo_val=angulo_val,
            sentido_trama_val=sentido_trama_val,
            escala_u_val=escala_u_val,
            escala_v_val=escala_v_val,
            rotacao_textura_val=rotacao_textura_val,
            usar_projecao_planar=payload.usar_projecao_planar,
            observacao_visual=payload.observacao_visual,
            now=utc_now(),
        )

        self.repo.flush()
        self.db.commit()

        self.db.expire_all()
        reloaded = self.repo.get_by_id(peca_id)
        assert reloaded is not None
        return PecaResponse.from_orm_model(reloaded)

    def delete_peca_atributos(self, peca_id: uuid.UUID) -> PecaResponse:
        """Remove finish assignment from a part and return updated PecaResponse."""
        peca = self.repo.get_by_id(peca_id)
        if peca is None:
            raise NotFoundError(f"Peça '{peca_id}' não encontrada.")

        if peca.atributos is not None:
            self.repo.delete_atributos(peca.atributos)
            peca.updated_at = utc_now()
            self.repo.flush()
            self.db.commit()

            self.db.expire_all()
            reloaded = self.repo.get_by_id(peca_id)
            assert reloaded is not None
            return PecaResponse.from_orm_model(reloaded)

        return PecaResponse.from_orm_model(peca)

    def batch_upsert_peca_atributos(
        self,
        modelo_id: uuid.UUID,
        payload: PecaAtributosBatchUpsertRequest,
    ) -> PecaAtributosBatchResponse:
        """Atomically apply finish attributes to multiple parts and/or subconjuntos."""
        self._require_modelo(modelo_id)

        acabamento = self.repo.get_acabamento(payload.acabamento_id)
        if acabamento is None:
            raise NotFoundError(f"Acabamento '{payload.acabamento_id}' não encontrado.")

        self._validate_atributos_against_categoria(acabamento.categoria, payload)
        target_pecas = self._resolve_batch_target_pecas(
            modelo_id,
            peca_ids=payload.peca_ids,
            subconjunto_ids=payload.subconjunto_ids,
        )

        sentido_veio_val = _enum_or_raw(payload.sentido_veio)
        sentido_trama_val = _enum_or_raw(payload.sentido_trama)
        angulo_val = (
            _quantize_angle(payload.angulo_veio_graus)
            if payload.angulo_veio_graus is not None
            else None
        )
        escala_u_val = _quantize_scale(payload.escala_textura_u)
        escala_v_val = _quantize_scale(payload.escala_textura_v)
        rotacao_textura_val = _quantize_angle(payload.rotacao_textura_graus)
        now = utc_now()

        for peca in target_pecas:
            self._apply_atributos_to_peca(
                peca,
                acabamento_id=acabamento.id,
                sentido_veio_val=sentido_veio_val,
                angulo_val=angulo_val,
                sentido_trama_val=sentido_trama_val,
                escala_u_val=escala_u_val,
                escala_v_val=escala_v_val,
                rotacao_textura_val=rotacao_textura_val,
                usar_projecao_planar=payload.usar_projecao_planar,
                observacao_visual=payload.observacao_visual,
                now=now,
            )

        self.repo.flush()
        self.db.commit()

        self.db.expire_all()
        target_ids = [peca.id for peca in target_pecas]
        reloaded = self.repo.list_by_modelo_and_ids(modelo_id, target_ids)
        return PecaAtributosBatchResponse(
            total_atualizadas=len(reloaded),
            pecas=[PecaResponse.from_orm_model(peca) for peca in reloaded],
        )

    def batch_delete_peca_atributos(
        self,
        modelo_id: uuid.UUID,
        payload: PecaAtributosBatchDeleteRequest,
    ) -> PecaAtributosBatchResponse:
        """Atomically remove finish assignments from multiple parts and/or subconjuntos."""
        self._require_modelo(modelo_id)
        target_pecas = self._resolve_batch_target_pecas(
            modelo_id,
            peca_ids=payload.peca_ids,
            subconjunto_ids=payload.subconjunto_ids,
        )

        now = utc_now()
        mutated = False
        for peca in target_pecas:
            if peca.atributos is not None:
                self.repo.delete_atributos(peca.atributos)
                peca.updated_at = now
                mutated = True

        if mutated:
            self.repo.flush()
            self.db.commit()
            self.db.expire_all()

        target_ids = [peca.id for peca in target_pecas]
        reloaded = self.repo.list_by_modelo_and_ids(modelo_id, target_ids)
        return PecaAtributosBatchResponse(
            total_atualizadas=len(reloaded),
            pecas=[PecaResponse.from_orm_model(peca) for peca in reloaded],
        )
