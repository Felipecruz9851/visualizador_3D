"""Preenche `modelos_3d.glb_metricas` para modelos cadastrados antes da migration 0007.

Uso (a partir de ./backend): python scripts/backfill_glb_metricas.py
Idempotente: so processa modelos com glb_metricas nulo. Nao bloqueia nem altera pecas.
"""

import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

from app.core.config import get_settings  # noqa: E402
from app.db.session import SessionLocal  # noqa: E402
from app.modules.glb_inspector.extractor import inspect_glb_bytes  # noqa: E402
from app.modules.ambientes import models as _ambientes_models  # noqa: E402,F401
from app.modules.acabamentos import models as _acabamentos_models  # noqa: E402,F401
from app.modules.pecas import models as _pecas_models  # noqa: E402,F401
from app.modules.modelos.models import Modelo3D  # noqa: E402
from app.modules.modelos.service import build_glb_metricas  # noqa: E402
from app.storage.glb_store import GlbStorage  # noqa: E402


def main() -> int:
    settings = get_settings()
    storage = GlbStorage(settings.STORAGE_DIR)
    updated = failed = 0
    with SessionLocal() as db:
        for modelo in db.query(Modelo3D).filter(Modelo3D.glb_metricas.is_(None)).all():
            try:
                data = storage.resolve_path(modelo.glb_storage_key).read_bytes()
                modelo.glb_metricas = build_glb_metricas(
                    inspect_glb_bytes(data, max_size_bytes=settings.MAX_GLB_SIZE_BYTES)
                )
                updated += 1
            except Exception as exc:  # noqa: BLE001
                failed += 1
                print(f"FALHA {modelo.cod_modelo}: {exc}")
        db.commit()
    print(f"Atualizados: {updated} | Falhas: {failed}")
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
