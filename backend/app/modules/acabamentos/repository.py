"""SQLAlchemy 2.0 repository for acabamentos catalog queries and persistence."""

import uuid

from app.modules.acabamentos.models import Acabamento
from app.modules.pecas.models import PecaAtributo3D
from sqlalchemy import Select, func, or_, select
from sqlalchemy.orm import Session


class AcabamentoRepository:
    """Data-access layer for acabamentos without calling commit()."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def _linked_count_subquery(self):
        return (
            select(func.count(PecaAtributo3D.id))
            .where(PecaAtributo3D.acabamento_id == Acabamento.id)
            .correlate(Acabamento)
            .scalar_subquery()
        )

    def _apply_filters(
        self,
        stmt: Select,
        *,
        categoria: str | None = None,
        search: str | None = None,
    ) -> Select:
        if categoria is not None:
            stmt = stmt.where(Acabamento.categoria == categoria)
        if search:
            pattern = f"%{search}%"
            stmt = stmt.where(
                or_(
                    Acabamento.codigo_acabamento.ilike(pattern),
                    Acabamento.descricao.ilike(pattern),
                    Acabamento.codigo_lamina.ilike(pattern),
                    Acabamento.cor_codigo.ilike(pattern),
                    Acabamento.codigo_tecido.ilike(pattern),
                )
            )
        return stmt

    def list_paginated(
        self,
        *,
        categoria: str | None = None,
        search: str | None = None,
        limit: int = 100,
        offset: int = 0,
    ) -> tuple[list[tuple[Acabamento, int]], int]:
        """List finishes deterministically with linked parts counts and total count."""
        count_stmt = self._apply_filters(
            select(func.count(Acabamento.id)),
            categoria=categoria,
            search=search,
        )
        total = int(self.db.execute(count_stmt).scalar_one())

        linked_count = self._linked_count_subquery().label("pecas_vinculadas_count")
        rows_stmt = self._apply_filters(
            select(Acabamento, linked_count),
            categoria=categoria,
            search=search,
        ).order_by(
            Acabamento.categoria.asc(),
            Acabamento.codigo_acabamento.asc(),
            Acabamento.id.asc(),
        ).limit(limit).offset(offset)

        rows = [(acabamento, int(count or 0)) for acabamento, count in self.db.execute(rows_stmt).all()]
        return rows, total

    def get_by_id(self, acabamento_id: uuid.UUID) -> Acabamento | None:
        """Fetch an Acabamento ORM instance by primary key."""
        return self.db.get(Acabamento, acabamento_id)

    def get_by_id_with_count(self, acabamento_id: uuid.UUID) -> tuple[Acabamento, int] | None:
        """Fetch an Acabamento ORM instance together with its pecas_vinculadas_count."""
        linked_count = self._linked_count_subquery().label("pecas_vinculadas_count")
        stmt = select(Acabamento, linked_count).where(Acabamento.id == acabamento_id)
        row = self.db.execute(stmt).one_or_none()
        if row is None:
            return None
        acabamento, count = row
        return acabamento, int(count or 0)

    def get_by_codigo(self, codigo_acabamento: str) -> Acabamento | None:
        """Fetch an Acabamento by its unique codigo_acabamento."""
        stmt = select(Acabamento).where(Acabamento.codigo_acabamento == codigo_acabamento)
        return self.db.execute(stmt).scalar_one_or_none()

    def count_linked_parts(self, acabamento_id: uuid.UUID) -> int:
        """Count how many peca_atributos_3d rows currently reference acabamento_id."""
        stmt = select(func.count(PecaAtributo3D.id)).where(
            PecaAtributo3D.acabamento_id == acabamento_id
        )
        return int(self.db.execute(stmt).scalar_one())

    def add(self, acabamento: Acabamento) -> Acabamento:
        """Stage a new Acabamento and flush to populate DB-side defaults."""
        self.db.add(acabamento)
        self.db.flush()
        return acabamento

    def flush(self) -> None:
        """Flush pending ORM mutations to the active transaction."""
        self.db.flush()

    def delete(self, acabamento: Acabamento) -> None:
        """Stage deletion of an Acabamento and flush to enforce FK RESTRICT."""
        self.db.delete(acabamento)
        self.db.flush()
