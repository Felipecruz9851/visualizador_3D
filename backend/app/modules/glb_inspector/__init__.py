"""Pure glTF 2.0 binary (.glb) validation and geometry inspection module."""

from app.modules.glb_inspector.extractor import GLTF_METERS_TO_MM, inspect_glb_bytes
from app.modules.glb_inspector.schemas import (
    ExtractedNode,
    GlbInspectionResult,
    GlbInspectorError,
)
from app.modules.glb_inspector.validator import (
    DEFAULT_MAX_GLB_SIZE_BYTES,
    validate_glb_bytes,
)

__all__ = [
    "DEFAULT_MAX_GLB_SIZE_BYTES",
    "ExtractedNode",
    "GLTF_METERS_TO_MM",
    "GlbInspectionResult",
    "GlbInspectorError",
    "inspect_glb_bytes",
    "validate_glb_bytes",
]
