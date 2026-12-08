"""Pure 2D polygon geometry validation and canonical winding normalization."""

from __future__ import annotations

import math

MIN_POLYGON_VERTICES = 3
MAX_POLYGON_VERTICES = 64
MIN_COORD_METERS = -100.0
MAX_COORD_METERS = 100.0
MIN_EDGE_LENGTH_METERS = 0.005
MIN_POLYGON_AREA_SQM = 1e-4
_EPS = 1e-9


def signed_area_2d(vertices: list[tuple[float, float]]) -> float:
    """Compute signed area in XZ plane: 0.5 * sum(x_i * z_{i+1} - x_{i+1} * z_i)."""
    n = len(vertices)
    if n < 3:
        return 0.0
    total = 0.0
    for i in range(n):
        x1, z1 = vertices[i]
        x2, z2 = vertices[(i + 1) % n]
        total += x1 * z2 - x2 * z1
    return 0.5 * total


def _orientation(
    a: tuple[float, float],
    b: tuple[float, float],
    c: tuple[float, float],
) -> float:
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def _on_segment(
    a: tuple[float, float],
    b: tuple[float, float],
    p: tuple[float, float],
) -> bool:
    return (
        min(a[0], b[0]) - _EPS <= p[0] <= max(a[0], b[0]) + _EPS
        and min(a[1], b[1]) - _EPS <= p[1] <= max(a[1], b[1]) + _EPS
    )


def segments_intersect(
    a1: tuple[float, float],
    a2: tuple[float, float],
    b1: tuple[float, float],
    b2: tuple[float, float],
) -> bool:
    """Return True if closed segments [a1, a2] and [b1, b2] intersect or overlap."""
    if (
        max(a1[0], a2[0]) + _EPS < min(b1[0], b2[0])
        or max(b1[0], b2[0]) + _EPS < min(a1[0], a2[0])
        or max(a1[1], a2[1]) + _EPS < min(b1[1], b2[1])
        or max(b1[1], b2[1]) + _EPS < min(a1[1], a2[1])
    ):
        return False

    o1 = _orientation(a1, a2, b1)
    o2 = _orientation(a1, a2, b2)
    o3 = _orientation(b1, b2, a1)
    o4 = _orientation(b1, b2, a2)

    if ((o1 > _EPS and o2 < -_EPS) or (o1 < -_EPS and o2 > _EPS)) and (
        (o3 > _EPS and o4 < -_EPS) or (o3 < -_EPS and o4 > _EPS)
    ):
        return True

    if abs(o1) <= _EPS and _on_segment(a1, a2, b1):
        return True
    if abs(o2) <= _EPS and _on_segment(a1, a2, b2):
        return True
    if abs(o3) <= _EPS and _on_segment(b1, b2, a1):
        return True
    if abs(o4) <= _EPS and _on_segment(b1, b2, a2):
        return True
    return False


def _collinear_adjacent_overlap(
    prev_pt: tuple[float, float],
    curr_pt: tuple[float, float],
    next_pt: tuple[float, float],
) -> bool:
    """Detect zero-area 180-degree spike where adjacent edges fold directly back onto each other."""
    cross = _orientation(prev_pt, curr_pt, next_pt)
    if abs(cross) > _EPS:
        return False
    dx1, dz1 = curr_pt[0] - prev_pt[0], curr_pt[1] - prev_pt[1]
    dx2, dz2 = next_pt[0] - curr_pt[0], next_pt[1] - curr_pt[1]
    dot = dx1 * dx2 + dz1 * dz2
    return dot < -_EPS


def validate_and_normalize_polygon(
    vertices: list[tuple[float, float]],
    disabled_edges: list[int] | None = None,
) -> tuple[list[tuple[float, float]], list[int]]:
    """Validate simple 2D polygon and normalize winding to positive signed area.

    Returns normalized (vertices, disabled_edges) preserving the exact geometric
    segments referenced by disabled_edges if the vertex order is reversed.
    """
    n = len(vertices)
    if n < MIN_POLYGON_VERTICES or n > MAX_POLYGON_VERTICES:
        raise ValueError(
            f"O polígono deve possuir entre {MIN_POLYGON_VERTICES} e {MAX_POLYGON_VERTICES} vértices."
        )

    cleaned: list[tuple[float, float]] = []
    for idx, (x, z) in enumerate(vertices):
        if not (math.isfinite(x) and math.isfinite(z)):
            raise ValueError(f"Vértice {idx} possui coordenada não finita.")
        if not (MIN_COORD_METERS <= x <= MAX_COORD_METERS and MIN_COORD_METERS <= z <= MAX_COORD_METERS):
            raise ValueError(
                f"Vértice {idx} fora dos limites permitidos ({MIN_COORD_METERS}m a {MAX_COORD_METERS}m)."
            )
        cleaned.append((round(float(x), 6), round(float(z), 6)))

    for i in range(n):
        x1, z1 = cleaned[i]
        x2, z2 = cleaned[(i + 1) % n]
        edge_len = math.hypot(x2 - x1, z2 - z1)
        if edge_len < MIN_EDGE_LENGTH_METERS:
            raise ValueError(
                f"Aresta {i} possui comprimento menor que o mínimo ({MIN_EDGE_LENGTH_METERS} m)."
            )

    for i in range(n):
        prev_pt = cleaned[(i - 1) % n]
        curr_pt = cleaned[i]
        next_pt = cleaned[(i + 1) % n]
        if _collinear_adjacent_overlap(prev_pt, curr_pt, next_pt):
            raise ValueError(
                f"O polígono possui dobra colinear sobreposta no vértice {i}."
            )

    for i in range(n):
        a1 = cleaned[i]
        a2 = cleaned[(i + 1) % n]
        for j in range(i + 2, n):
            if i == 0 and j == n - 1:
                continue
            b1 = cleaned[j]
            b2 = cleaned[(j + 1) % n]
            if segments_intersect(a1, a2, b1, b2):
                raise ValueError(
                    f"Polígono inválido: auto-interseção detectada entre as arestas {i} e {j}."
                )

    area = signed_area_2d(cleaned)
    if abs(area) < MIN_POLYGON_AREA_SQM:
        raise ValueError(
            f"Área do polígono ({abs(area):.6f} m²) é menor que o mínimo permitido ({MIN_POLYGON_AREA_SQM} m²)."
        )

    raw_disabled = disabled_edges or []
    for edge_idx in raw_disabled:
        if edge_idx < 0 or edge_idx >= n:
            raise ValueError(
                f"Índice de aresta desabilitada inválido ({edge_idx}); deve estar entre 0 e {n - 1}."
            )

    if area < 0:
        cleaned = list(reversed(cleaned))
        mapped_disabled = sorted({(n - 2 - idx) % n for idx in raw_disabled})
    else:
        mapped_disabled = sorted(set(raw_disabled))

    return cleaned, mapped_disabled
