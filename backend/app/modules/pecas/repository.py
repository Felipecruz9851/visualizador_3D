"""SQLAlchemy 2.0 repository for subconjuntos_3d, pecas_3d, and peca_atributos_3d."""

import uuid

from app.modules.acabamentos.models import Acabamento
from app.modules.modelos.models import Modelo3D
from app.modules.pecas.models import Peca3D, PecaAtributo3D, Subconjunto3D
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload


class PecaRepository:
    """Data-access layer for subconjuntos, parts, and finish attributes without calling commit()."""

    def __init__(self, db: Session) -> None:
        self.db = db

    def get_modelo(self, modelo_id: uuid.UUID) -> Modelo3D | None:
        """Fetch parent Modelo3D by primary key."""
        return self.db.get(Modelo3D, modelo_id)

    def get_acabamento(self, acabamento_id: uuid.UUID) -> Acabamento | None:
        """Fetch catalog Acabamento by primary key."""
        return self.db.get(Acabamento, acabamento_id)

    def list_by_modelo(
        self,
        modelo_id: uuid.UUID,
        *,
        status: str | None = None,
        search: str | None = None,
        incluir_ignoradas: bool = True,
        subconjunto_id: uuid.UUID | None = None,
    ) -> list[Peca3D]:
        """List model parts with deterministic sorting and status-over-incluir_ignoradas precedence."""
        stmt = (
            select(Peca3D)
            .options(
                selectinload(Peca3D.atributos).selectinload(PecaAtributo3D.acabamento),
                selectinload(Peca3D.subconjunto),
            )
            .where(Peca3D.modelo_id == modelo_id)
        )

        if status is not None:
            stmt = stmt.where(Peca3D.status_conciliacao == status)
        elif not incluir_ignoradas:
            stmt = stmt.where(Peca3D.status_conciliacao != "ignorada")

        if subconjunto_id is not None:
            stmt = stmt.where(Peca3D.subconjunto_id == subconjunto_id)

        if search:
            pattern = f"%{search}%"
            stmt = stmt.where(
                or_(
                    Peca3D.rotulo_exibicao.ilike(pattern),
                    Peca3D.node_name_3d.ilike(pattern),
                    Peca3D.codigo_peca_externo.ilike(pattern),
                )
            )

        stmt = stmt.order_by(
            Peca3D.ordem_exibicao.asc(),
            Peca3D.rotulo_exibicao.asc(),
            Peca3D.id.asc(),
        )
        return list(self.db.execute(stmt).scalars().all())

    def get_by_id(self, peca_id: uuid.UUID) -> Peca3D | None:
        """Fetch a Peca3D by ID eagerly loading atributos, acabamento, and subconjunto."""
        stmt = (
            select(Peca3D)
            .options(
                selectinload(Peca3D.atributos).selectinload(PecaAtributo3D.acabamento),
                selectinload(Peca3D.subconjunto),
            )
            .where(Peca3D.id == peca_id)
        )
        return self.db.execute(stmt).scalar_one_or_none()

    def list_by_modelo_and_ids(
        self,
        modelo_id: uuid.UUID,
        peca_ids: list[uuid.UUID],
    ) -> list[Peca3D]:
        """Fetch model parts matching explicit UUIDs in deterministic order."""
        if not peca_ids:
            return []
        stmt = (
            select(Peca3D)
            .options(
                selectinload(Peca3D.atributos).selectinload(PecaAtributo3D.acabamento),
                selectinload(Peca3D.subconjunto),
            )
            .where(Peca3D.modelo_id == modelo_id, Peca3D.id.in_(peca_ids))
            .order_by(
                Peca3D.ordem_exibicao.asc(),
                Peca3D.rotulo_exibicao.asc(),
                Peca3D.id.asc(),
            )
        )
        return list(self.db.execute(stmt).scalars().all())

    def list_by_modelo_and_subconjunto_ids(
        self,
        modelo_id: uuid.UUID,
        subconjunto_ids: list[uuid.UUID],
    ) -> list[Peca3D]:
        """Fetch model parts belonging to any of the provided subconjuntos."""
        if not subconjunto_ids:
            return []
        stmt = (
            select(Peca3D)
            .options(
                selectinload(Peca3D.atributos).selectinload(PecaAtributo3D.acabamento),
                selectinload(Peca3D.subconjunto),
            )
            .where(
                Peca3D.modelo_id == modelo_id,
                Peca3D.subconjunto_id.in_(subconjunto_ids),
            )
            .order_by(
                Peca3D.ordem_exibicao.asc(),
                Peca3D.rotulo_exibicao.asc(),
                Peca3D.id.asc(),
            )
        )
        return list(self.db.execute(stmt).scalars().all())

    def get_by_modelo_and_node(self, modelo_id: uuid.UUID, node_name_3d: str) -> Peca3D | None:
        """Check whether a non-null node_name_3d already exists in the model."""
        stmt = select(Peca3D).where(
            Peca3D.modelo_id == modelo_id,
            Peca3D.node_name_3d == node_name_3d,
        )
        return self.db.execute(stmt).scalar_one_or_none()

    def get_next_ordem_exibicao(self, modelo_id: uuid.UUID) -> int:
        """Return next sequential ordem_exibicao (>= 0) for newly created parts."""
        stmt = select(func.max(Peca3D.ordem_exibicao)).where(Peca3D.modelo_id == modelo_id)
        current_max = self.db.execute(stmt).scalar_one_or_none()
        return 0 if current_max is None else int(current_max) + 1

    def list_subconjuntos_by_modelo(self, modelo_id: uuid.UUID) -> list[Subconjunto3D]:
        """List subconjuntos for a model ordered deterministically with member parts loaded."""
        stmt = (
            select(Subconjunto3D)
            .options(selectinload(Subconjunto3D.pecas))
            .where(Subconjunto3D.modelo_id == modelo_id)
            .order_by(
                Subconjunto3D.ordem_exibicao.asc(),
                Subconjunto3D.nome.asc(),
                Subconjunto3D.id.asc(),
            )
        )
        return list(self.db.execute(stmt).scalars().all())

    def list_subconjuntos_by_modelo_and_ids(
        self,
        modelo_id: uuid.UUID,
        subconjunto_ids: list[uuid.UUID],
    ) -> list[Subconjunto3D]:
        """Fetch subconjuntos belonging to modelo_id matching the given UUIDs."""
        if not subconjunto_ids:
            return []
        stmt = (
            select(Subconjunto3D)
            .options(selectinload(Subconjunto3D.pecas))
            .where(
                Subconjunto3D.modelo_id == modelo_id,
                Subconjunto3D.id.in_(subconjunto_ids),
            )
        )
        return list(self.db.execute(stmt).scalars().all())

    def get_subconjunto_by_id(self, subconjunto_id: uuid.UUID) -> Subconjunto3D | None:
        """Fetch a Subconjunto3D by ID eagerly loading its member parts."""
        stmt = (
            select(Subconjunto3D)
            .options(selectinload(Subconjunto3D.pecas))
            .where(Subconjunto3D.id == subconjunto_id)
        )
        return self.db.execute(stmt).scalar_one_or_none()

    def get_subconjunto_by_modelo_and_nome_ci(
        self,
        modelo_id: uuid.UUID,
        nome: str,
    ) -> Subconjunto3D | None:
        """Find a subconjunto in the model matching nome case-insensitively."""
        stmt = select(Subconjunto3D).where(
            Subconjunto3D.modelo_id == modelo_id,
            func.lower(Subconjunto3D.nome) == nome.lower(),
        )
        return self.db.execute(stmt).scalar_one_or_none()

    def get_next_subconjunto_ordem(self, modelo_id: uuid.UUID) -> int:
        """Return next sequential ordem_exibicao (>= 0) for newly created subconjuntos."""
        stmt = select(func.max(Subconjunto3D.ordem_exibicao)).where(
            Subconjunto3D.modelo_id == modelo_id
        )
        current_max = self.db.execute(stmt).scalar_one_or_none()
        return 0 if current_max is None else int(current_max) + 1

    def add_subconjunto(self, subconjunto: Subconjunto3D) -> Subconjunto3D:
        """Stage a new Subconjunto3D and flush."""
        self.db.add(subconjunto)
        self.db.flush()
        return subconjunto

    def delete_subconjunto(self, subconjunto: Subconjunto3D) -> None:
        """Stage deletion of a Subconjunto3D and flush."""
        self.db.delete(subconjunto)
        self.db.flush()

    def add_peca(self, peca: Peca3D) -> Peca3D:
        """Stage a new Peca3D and flush."""
        self.db.add(peca)
        self.db.flush()
        return peca

    def add_atributos(self, atributos: PecaAtributo3D) -> PecaAtributo3D:
        """Stage a new PecaAtributo3D and flush."""
        self.db.add(atributos)
        self.db.flush()
        return atributos

    def delete_peca(self, peca: Peca3D) -> None:
        """Stage deletion of a Peca3D and flush."""
        self.db.delete(peca)
        self.db.flush()

    def delete_atributos(self, atributos: PecaAtributo3D) -> None:
        """Stage deletion of a PecaAtributo3D and flush."""
        self.db.delete(atributos)
        self.db.flush()

    def flush(self) -> None:
        """Flush pending ORM changes to the active transaction."""
        self.db.flush()
