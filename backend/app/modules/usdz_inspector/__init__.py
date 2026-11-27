"""USDZ material inspection package."""

from app.modules.usdz_inspector.extractor import inspect_usdz_bytes
from app.modules.usdz_inspector.schemas import (
    ExtractedPbrScalars,
    ExtractedTextureAsset,
    UsdzInspectionResult,
    UsdzInspectorError,
)
from app.modules.usdz_inspector.validator import validate_usdz_bytes

__all__ = [
    "ExtractedPbrScalars",
    "ExtractedTextureAsset",
    "UsdzInspectionResult",
    "UsdzInspectorError",
    "inspect_usdz_bytes",
    "validate_usdz_bytes",
]
