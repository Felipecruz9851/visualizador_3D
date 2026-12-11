from app.modules.glb_inspector.extractor import inspect_glb_bytes
from app.modules.modelos.schemas import GlbMetricasSchema, compute_tags_otimizacao


def test_tags_flag_models_above_budget_without_blocking():
    m = GlbMetricasSchema(total_triangulos=150_000, total_primitives=10, total_meshes=3, max_triangulos_mesh=1)
    assert compute_tags_otimizacao(m, max_triangulos=100_000, max_primitives=150) == ["triangulos_altos"]
    m2 = GlbMetricasSchema(total_triangulos=10, total_primitives=200, total_meshes=3, max_triangulos_mesh=1)
    assert compute_tags_otimizacao(m2, max_triangulos=100_000, max_primitives=150) == ["primitives_altas"]
    m3 = GlbMetricasSchema(total_triangulos=10, total_primitives=1, total_meshes=1, max_triangulos_mesh=1)
    assert compute_tags_otimizacao(m3, max_triangulos=100_000, max_primitives=150) == []
    assert compute_tags_otimizacao(None, max_triangulos=1, max_primitives=1) == []
