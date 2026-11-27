"""Binary .usdz (ZIP container) validation, zip-bomb protection, and USD layer discovery."""

import hashlib
import io
import zipfile
from pathlib import PurePosixPath

from app.modules.usdz_inspector.schemas import UsdzInspectorError

DEFAULT_MAX_USDZ_SIZE_BYTES = 52_428_800
DEFAULT_MAX_USDZ_UNCOMPRESSED_BYTES = 262_144_000
_ZIP_SIGNATURES = (b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")
_USD_EXTENSIONS = (".usd", ".usda", ".usdc")


def _validate_zip_entry_name(name: str) -> None:
    """Reject empty names, absolute paths, Windows drives, backslashes, or traversal."""
    if not name or "\x00" in name or "\\" in name:
        raise UsdzInspectorError(
            status_code=400,
            error_code="INVALID_USDZ",
            message=f"Entrada inválida no pacote .usdz: {name!r}.",
        )
    if name.startswith("/") or ":" in name:
        raise UsdzInspectorError(
            status_code=400,
            error_code="INVALID_USDZ",
            message=f"Caminho absoluto ou inválido dentro do pacote .usdz: {name!r}.",
        )
    parts = PurePosixPath(name).parts
    if any(part in ("", ".", "..") for part in parts):
        raise UsdzInspectorError(
            status_code=400,
            error_code="INVALID_USDZ",
            message=f"Tentativa de traversal detectada no pacote .usdz: {name!r}.",
        )


def validate_usdz_bytes(
    data: bytes,
    *,
    max_size_bytes: int = DEFAULT_MAX_USDZ_SIZE_BYTES,
    max_uncompressed_bytes: int = DEFAULT_MAX_USDZ_UNCOMPRESSED_BYTES,
) -> tuple[str, int, dict[str, bytes]]:
    """Validate raw .usdz bytes and extract safe ZIP entries into memory."""
    if not isinstance(data, (bytes, bytearray, memoryview)):
        raise UsdzInspectorError(
            status_code=400,
            error_code="INVALID_USDZ",
            message="Conteúdo do arquivo .usdz deve ser binário.",
        )

    raw_bytes = data if isinstance(data, bytes) else bytes(data)
    size_bytes = len(raw_bytes)
    if size_bytes == 0:
        raise UsdzInspectorError(
            status_code=400,
            error_code="INVALID_USDZ",
            message="Arquivo .usdz está vazio.",
        )

    if size_bytes > max_size_bytes:
        raise UsdzInspectorError(
            status_code=413,
            error_code="PAYLOAD_TOO_LARGE",
            message=(
                f"Arquivo .usdz excede o limite máximo permitido de {max_size_bytes} bytes "
                f"(recebido: {size_bytes} bytes)."
            ),
        )

    if len(raw_bytes) < 4 or not raw_bytes.startswith(_ZIP_SIGNATURES):
        raise UsdzInspectorError(
            status_code=400,
            error_code="INVALID_USDZ",
            message="Arquivo inválido; o formato .usdz deve ser um container ZIP válido.",
        )

    entries: dict[str, bytes] = {}
    has_usd_or_mtlx = False

    try:
        with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as zf:
            infos = zf.infolist()
            if not infos:
                raise UsdzInspectorError(
                    status_code=400,
                    error_code="INVALID_USDZ",
                    message="Pacote .usdz não contém arquivos.",
                )

            total_declared_uncompressed = 0
            for info in infos:
                if info.is_dir():
                    continue
                _validate_zip_entry_name(info.filename)
                total_declared_uncompressed += max(0, info.file_size)
                if total_declared_uncompressed > max_uncompressed_bytes:
                    raise UsdzInspectorError(
                        status_code=413,
                        error_code="PAYLOAD_TOO_LARGE",
                        message=(
                            "Conteúdo descompactado do pacote .usdz excede o limite de segurança "
                            f"de {max_uncompressed_bytes} bytes."
                        ),
                    )

            total_actual_uncompressed = 0
            for info in infos:
                if info.is_dir():
                    continue
                payload = zf.read(info.filename)
                total_actual_uncompressed += len(payload)
                if total_actual_uncompressed > max_uncompressed_bytes:
                    raise UsdzInspectorError(
                        status_code=413,
                        error_code="PAYLOAD_TOO_LARGE",
                        message=(
                            "Conteúdo descompactado do pacote .usdz excede o limite de segurança "
                            f"de {max_uncompressed_bytes} bytes."
                        ),
                    )
                entries[info.filename] = payload
                lower_name = info.filename.lower()
                if lower_name.endswith(_USD_EXTENSIONS) or lower_name.endswith(".mtlx"):
                    has_usd_or_mtlx = True
    except UsdzInspectorError:
        raise
    except zipfile.BadZipFile as exc:
        raise UsdzInspectorError(
            status_code=400,
            error_code="INVALID_USDZ",
            message="Pacote .usdz corrompido ou incompatível com especificação ZIP.",
        ) from exc
    except Exception as exc:
        raise UsdzInspectorError(
            status_code=400,
            error_code="INVALID_USDZ",
            message="Falha ao ler estrutura interna do arquivo .usdz.",
        ) from exc

    if not has_usd_or_mtlx:
        raise UsdzInspectorError(
            status_code=400,
            error_code="INVALID_USDZ",
            message="Pacote .usdz não contém nenhuma camada OpenUSD (.usd/.usda/.usdc) ou MaterialX.",
        )

    sha256 = hashlib.sha256(raw_bytes).hexdigest()
    return sha256, size_bytes, entries
