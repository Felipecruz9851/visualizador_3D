"""ORM- and HTTP-agnostic DTOs and domain exceptions for .glb inspection."""

from dataclasses import dataclass
from decimal import Decimal
from typing import Any


class GlbInspectorError(Exception):
    """Domain error raised when .glb validation or geometry extraction fails."""

    def __init__(
        self,
        status_code: int,
        error_code: str,
        message: str,
        details: list[dict[str, Any]] | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.error_code = error_code
        self.message = message
        self.details = details


@dataclass
class ExtractedNode:
    """Single geometric scene node extracted from a validated .glb binary."""

    node_name_3d: str
    node_path_3d: str | None
    dim_x: Decimal
    dim_y: Decimal
    dim_z: Decimal
    tem_material_glb: bool
    ordem_exibicao: int


@dataclass
class GlbInspectionResult:
    """Complete deterministic inspection result for a .glb binary payload."""

    sha256: str
    tamanho_bytes: int
    nodes: list[ExtractedNode]
    total_triangulos: int = 0
    total_primitives: int = 0
    total_meshes: int = 0
    max_triangulos_mesh: int = 0
