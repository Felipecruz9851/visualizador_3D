"""SQLAlchemy 2.0 repository for ambientes_3d and ambiente_itens_3d."""

from uuid import UUID

from app.modules.ambientes.models import Ambiente3D, AmbienteItem3D
from app.modules.modelos.models import Modelo3D
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload


def _escape_like(term: str) -> str:
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class AmbienteRepository:
    """Database access methods for Ambiente3D without implicit commits."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get_by_id(self, ambiente_id: UUID, *, load_items: bool = False) -> Ambiente3D | None:
        """Fetch an Ambiente3D by ID, optionally eager-loading ordered items."""
        stmt = select(Ambiente3D).where(Ambiente3D.id == ambiente_id)
        if load_items:
            stmt = stmt.options(selectinload(Ambiente3D.itens))
        return self.db.execute(stmt).scalar_one_or_none()

    def list_ambientes(
        self,
        *,
        search: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[Ambiente3D], int]:
        """Return paginated environments sorted by most recently updated."""
        filters = []
        if search is not None:
            cleaned = search.strip()
            if cleaned:
                pattern = f"%{_escape_like(cleaned)}%"
                filters.append(
                    or_(
                        Ambiente3D.nome.ilike(pattern, escape="\\"),
                        Ambiente3D.descricao.ilike(pattern, escape="\\"),
                    )
                )

        count_stmt = select(func.count(Ambiente3D.id))
        items_stmt = select(Ambiente3D)
        for criterion in filters:
            count_stmt = count_stmt.where(criterion)
            items_stmt = items_stmt.where(criterion)

        total = int(self.db.execute(count_stmt).scalar_one())
        items_stmt = (
            items_stmt.order_by(
                Ambiente3D.updated_at.desc(),
                Ambiente3D.nome.asc(),
                Ambiente3D.id.asc(),
            )
            .limit(limit)
            .offset(offset)
        )
        items = list(self.db.execute(items_stmt).scalars().all())
        return items, total

    def get_item_counts_map(self, ambiente_ids: list[UUID]) -> dict[UUID, int]:
        """Return item counts grouped by ambiente_id."""
        if not ambiente_ids:
            return {}
        stmt = (
            select(AmbienteItem3D.ambiente_id, func.count(AmbienteItem3D.id))
            .where(AmbienteItem3D.ambiente_id.in_(ambiente_ids))
            .group_by(AmbienteItem3D.ambiente_id)
        )
        return {row[0]: int(row[1] or 0) for row in self.db.execute(stmt)}

    def find_existing_modelo_ids(self, modelo_ids: set[UUID]) -> set[UUID]:
        """Return subset of modelo_ids that exist in modelos_3d."""
        if not modelo_ids:
            return set()
        stmt = select(Modelo3D.id).where(Modelo3D.id.in_(modelo_ids))
        return set(self.db.execute(stmt).scalars().all())

    def add_ambiente(self, ambiente: Ambiente3D) -> Ambiente3D:
        """Stage a new Ambiente3D row."""
        self.db.add(ambiente)
        return ambiente

    def delete_ambiente(self, ambiente: Ambiente3D) -> None:
        """Stage deletion of an Ambiente3D (cascading to ambiente_itens_3d)."""
        self.db.delete(ambiente)
