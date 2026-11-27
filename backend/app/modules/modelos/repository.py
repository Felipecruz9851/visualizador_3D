"""SQLAlchemy repository for modelos_3d persistence and part aggregations."""

from dataclasses import dataclass
from uuid import UUID

from app.modules.modelos.models import Modelo3D
from app.modules.pecas.models import Peca3D, PecaAtributo3D
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session, selectinload


@dataclass(frozen=True)
class ModeloPartCounts:
    """SQL-aggregated part status counters for a Modelo3D."""

    total_pecas: int = 0
    pecas_pendentes_revisao: int = 0
    pecas_ausentes_no_3d: int = 0


def _escape_like(term: str) -> str:
    """Escape SQL LIKE wildcard characters for literal substring matching."""
    return term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class ModeloRepository:
    """Database access methods for Modelo3D without implicit commits."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get_by_id(self, modelo_id: UUID) -> Modelo3D | None:
        """Fetch a single Modelo3D by primary key."""
        stmt = select(Modelo3D).where(Modelo3D.id == modelo_id)
        return self.db.execute(stmt).scalar_one_or_none()

    def get_by_cod_modelo(self, cod_modelo: str) -> Modelo3D | None:
        """Fetch a single Modelo3D by unique cod_modelo."""
        stmt = select(Modelo3D).where(Modelo3D.cod_modelo == cod_modelo)
        return self.db.execute(stmt).scalar_one_or_none()

    def list_modelos(
        self,
        *,
        search: str | None = None,
        limit: int = 50,
        offset: int = 0,
    ) -> tuple[list[Modelo3D], int]:
        """Return paginated models ordered deterministically and total matching count."""
        filters = []
        if search is not None:
            cleaned = search.strip()
            if cleaned:
                pattern = f"%{_escape_like(cleaned)}%"
                filters.append(
                    or_(
                        Modelo3D.cod_modelo.ilike(pattern, escape="\\"),
                        Modelo3D.nome.ilike(pattern, escape="\\"),
                        Modelo3D.codigo_produto_externo.ilike(pattern, escape="\\"),
                    )
                )

        count_stmt = select(func.count(Modelo3D.id))
        items_stmt = select(Modelo3D)
        for criterion in filters:
            count_stmt = count_stmt.where(criterion)
            items_stmt = items_stmt.where(criterion)

        total = int(self.db.execute(count_stmt).scalar_one())
        items_stmt = (
            items_stmt.order_by(
                Modelo3D.created_at.desc(),
                Modelo3D.cod_modelo.asc(),
                Modelo3D.id.asc(),
            )
            .limit(limit)
            .offset(offset)
        )
        items = list(self.db.execute(items_stmt).scalars().all())
        return items, total

    def get_part_counts_map(self, modelo_ids: list[UUID]) -> dict[UUID, ModeloPartCounts]:
        """Compute total, pendente_revisao, and ausente_no_3d counts grouped by modelo_id."""
        if not modelo_ids:
            return {}

        stmt = (
            select(
                Peca3D.modelo_id,
                func.count(Peca3D.id).label("total_pecas"),
                func.coalesce(
                    func.sum(case((Peca3D.status_conciliacao == "pendente_revisao", 1), else_=0)),
                    0,
                ).label("pecas_pendentes_revisao"),
                func.coalesce(
                    func.sum(case((Peca3D.status_conciliacao == "ausente_no_3d", 1), else_=0)),
                    0,
                ).label("pecas_ausentes_no_3d"),
            )
            .where(Peca3D.modelo_id.in_(modelo_ids))
            .group_by(Peca3D.modelo_id)
        )

        counts_map: dict[UUID, ModeloPartCounts] = {}
        for row in self.db.execute(stmt):
            counts_map[row.modelo_id] = ModeloPartCounts(
                total_pecas=int(row.total_pecas or 0),
                pecas_pendentes_revisao=int(row.pecas_pendentes_revisao or 0),
                pecas_ausentes_no_3d=int(row.pecas_ausentes_no_3d or 0),
            )
        return counts_map

    def list_pecas_for_modelo(
        self,
        modelo_id: UUID,
        *,
        incluir_ignoradas: bool = True,
    ) -> list[Peca3D]:
        """List model parts ordered deterministically with eager-loaded finish attributes."""
        stmt = (
            select(Peca3D)
            .where(Peca3D.modelo_id == modelo_id)
            .options(
                selectinload(Peca3D.atributos).selectinload(PecaAtributo3D.acabamento),
                selectinload(Peca3D.subconjunto),
            )
            .order_by(
                Peca3D.ordem_exibicao.asc(),
                Peca3D.rotulo_exibicao.asc(),
                Peca3D.id.asc(),
            )
        )
        if not incluir_ignoradas:
            stmt = stmt.where(Peca3D.status_conciliacao != "ignorada")
        return list(self.db.execute(stmt).scalars().all())

    def add_modelo(self, modelo: Modelo3D) -> Modelo3D:
        """Stage a new Modelo3D row in the active session."""
        self.db.add(modelo)
        return modelo

    def add_pecas(self, pecas: list[Peca3D]) -> None:
        """Stage bulk Peca3D rows in the active session."""
        if pecas:
            self.db.add_all(pecas)

    def delete_modelo(self, modelo: Modelo3D) -> None:
        """Stage deletion of a Modelo3D (cascading to pecas_3d and peca_atributos_3d)."""
        self.db.delete(modelo)
