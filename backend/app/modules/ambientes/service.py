"""Business logic for 3D configurator environments and scene synchronization."""

import uuid
from decimal import Decimal
from uuid import UUID

from app.core.errors import NotFoundError
from app.modules.ambientes.models import Ambiente3D, AmbienteItem3D
from app.modules.ambientes.repository import AmbienteRepository
from app.modules.ambientes.schemas import (
    AmbienteCenaSyncRequest,
    AmbienteCreateRequest,
    AmbienteDetailResponse,
    AmbienteItemResponse,
    AmbienteItemUpsertInput,
    AmbienteListResponse,
    AmbienteResponse,
    AmbienteUpdateRequest,
    build_ambiente_response,
)
from sqlalchemy.orm import Session


def _to_decimal(value: float, quant: str) -> Decimal:
    return Decimal(str(value)).quantize(Decimal(quant))


def _build_item_row(
    ambiente_id: UUID,
    item_input: AmbienteItemUpsertInput,
    fallback_order: int,
) -> AmbienteItem3D:
    return AmbienteItem3D(
        id=item_input.id or uuid.uuid4(),
        ambiente_id=ambiente_id,
        modelo_id=item_input.modelo_id,
        rotulo=item_input.rotulo,
        pos_x=_to_decimal(item_input.pos_x, "0.0001"),
        pos_y=_to_decimal(item_input.pos_y, "0.0001"),
        pos_z=_to_decimal(item_input.pos_z, "0.0001"),
        rot_y_graus=_to_decimal(item_input.rot_y_graus, "0.001"),
        travado=item_input.travado,
        ordem_exibicao=item_input.ordem_exibicao if item_input.ordem_exibicao >= 0 else fallback_order,
    )


class AmbienteService:
    """Application service for Ambiente3D CRUD and atomic scene synchronization."""

    def __init__(self, db: Session) -> None:
        self.db = db
        self.repo = AmbienteRepository(db)

    def _require_ambiente(self, ambiente_id: UUID, *, load_items: bool = False) -> Ambiente3D:
        ambiente = self.repo.get_by_id(ambiente_id, load_items=load_items)
        if ambiente is None:
            raise NotFoundError(f"Ambiente 3D '{ambiente_id}' não encontrado.")
        return ambiente

    def _validate_referenced_models(self, itens: list[AmbienteItemUpsertInput]) -> None:
        if not itens:
            return
        requested_ids = {item.modelo_id for item in itens}
        existing_ids = self.repo.find_existing_modelo_ids(requested_ids)
        missing = sorted(str(mid) for mid in requested_ids - existing_ids)
        if missing:
            raise NotFoundError(
                f"Modelo(s) 3D referenciado(s) na cena não encontrado(s): {', '.join(missing)}."
            )

    def list_ambientes(
        self,
        *,
        search: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> AmbienteListResponse:
        ambientes, total = self.repo.list_ambientes(search=search, limit=limit, offset=offset)
        counts_map = self.repo.get_item_counts_map([a.id for a in ambientes])
        items = [
            build_ambiente_response(a, total_itens=counts_map.get(a.id, 0))
            for a in ambientes
        ]
        return AmbienteListResponse(items=items, total=total, limit=limit, offset=offset)

    def create_ambiente(self, payload: AmbienteCreateRequest) -> AmbienteDetailResponse:
        self._validate_referenced_models(payload.itens)
        ambiente_id = uuid.uuid4()
        ambiente = Ambiente3D(
            id=ambiente_id,
            nome=payload.nome,
            descricao=payload.descricao,
            unidade_exibicao=payload.unidade_exibicao.value,
            sala_config=payload.sala_config.model_dump(mode="json"),
            snap_config=payload.snap_config.model_dump(mode="json"),
        )
        ambiente.itens = [
            _build_item_row(ambiente_id, item, idx)
            for idx, item in enumerate(payload.itens)
        ]
        self.repo.add_ambiente(ambiente)
        self.db.commit()
        loaded = self._require_ambiente(ambiente_id, load_items=True)
        return AmbienteDetailResponse(
            ambiente=build_ambiente_response(loaded, total_itens=len(loaded.itens)),
            itens=[AmbienteItemResponse.model_validate(item) for item in loaded.itens],
        )

    def get_ambiente(self, ambiente_id: UUID) -> AmbienteDetailResponse:
        ambiente = self._require_ambiente(ambiente_id, load_items=True)
        return AmbienteDetailResponse(
            ambiente=build_ambiente_response(ambiente, total_itens=len(ambiente.itens)),
            itens=[AmbienteItemResponse.model_validate(item) for item in ambiente.itens],
        )

    def update_ambiente(
        self,
        ambiente_id: UUID,
        payload: AmbienteUpdateRequest,
    ) -> AmbienteResponse:
        ambiente = self._require_ambiente(ambiente_id, load_items=False)
        fields_set = payload.model_fields_set
        if "nome" in fields_set and payload.nome is not None:
            ambiente.nome = payload.nome
        if "descricao" in fields_set:
            ambiente.descricao = payload.descricao
        if "unidade_exibicao" in fields_set and payload.unidade_exibicao is not None:
            ambiente.unidade_exibicao = payload.unidade_exibicao.value

        self.db.commit()
        self.db.refresh(ambiente)
        counts_map = self.repo.get_item_counts_map([ambiente.id])
        return build_ambiente_response(ambiente, total_itens=counts_map.get(ambiente.id, 0))

    def save_cena(
        self,
        ambiente_id: UUID,
        payload: AmbienteCenaSyncRequest,
    ) -> AmbienteDetailResponse:
        ambiente = self._require_ambiente(ambiente_id, load_items=True)
        self._validate_referenced_models(payload.itens)

        if payload.unidade_exibicao is not None:
            ambiente.unidade_exibicao = payload.unidade_exibicao.value
        ambiente.sala_config = payload.sala_config.model_dump(mode="json")
        ambiente.snap_config = payload.snap_config.model_dump(mode="json")

        ambiente.itens.clear()
        self.db.flush()
        for idx, item_input in enumerate(payload.itens):
            ambiente.itens.append(_build_item_row(ambiente.id, item_input, idx))

        self.db.commit()
        loaded = self._require_ambiente(ambiente_id, load_items=True)
        return AmbienteDetailResponse(
            ambiente=build_ambiente_response(loaded, total_itens=len(loaded.itens)),
            itens=[AmbienteItemResponse.model_validate(item) for item in loaded.itens],
        )

    def delete_ambiente(self, ambiente_id: UUID) -> None:
        ambiente = self._require_ambiente(ambiente_id, load_items=False)
        self.repo.delete_ambiente(ambiente)
        self.db.commit()
