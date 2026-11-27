"""Binary glTF 2.0 (.glb) header, chunk alignment, SHA-256, and Draco validation."""

import hashlib
import json
import struct

from app.modules.glb_inspector.schemas import GlbInspectorError
from pygltflib import GLTF2

DEFAULT_MAX_GLB_SIZE_BYTES = 104_857_600
_GLB_MAGIC = b"glTF"
_GLB_VERSION = 2
_CHUNK_TYPE_JSON = 0x4E4F534A  # "JSON" in little-endian uint32
_CHUNK_TYPE_BIN = 0x004E4942  # "BIN\x00" in little-endian uint32
_DRACO_EXTENSION = "KHR_draco_mesh_compression"


def _has_draco_extension(gltf: GLTF2) -> bool:
    """Return True when KHR_draco_mesh_compression is declared in scene or primitives."""
    if _DRACO_EXTENSION in (gltf.extensionsRequired or ()):
        return True
    if _DRACO_EXTENSION in (gltf.extensionsUsed or ()):
        return True
    for mesh in gltf.meshes or ():
        for primitive in mesh.primitives or ():
            extensions = getattr(primitive, "extensions", None)
            if isinstance(extensions, dict) and _DRACO_EXTENSION in extensions:
                return True
    return False


def _validate_glb_chunks(data: bytes) -> None:
    """Validate 12-byte GLB header, JSON chunk header, and 4-byte chunk alignment."""
    total_len = len(data)
    if total_len < 12:
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message="Arquivo .glb vazio ou menor que o cabeçalho glTF 2.0 de 12 bytes.",
        )

    if data.lstrip().startswith(b"{"):
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message="Arquivo .gltf JSON não é aceito; envie um arquivo glTF 2.0 binário (.glb).",
        )

    magic, version, declared_length = struct.unpack_from("<4sII", data, 0)
    if magic != _GLB_MAGIC:
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message="Assinatura mágica inválida; o arquivo não corresponde ao formato binário .glb.",
        )

    if version != _GLB_VERSION:
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message=f"Versão glTF binária não suportada ({version}); apenas glTF 2.0 é aceito.",
        )

    if declared_length != total_len or declared_length < 20:
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message="Tamanho declarado no cabeçalho .glb diverge do tamanho real do arquivo.",
        )

    json_chunk_len, json_chunk_type = struct.unpack_from("<II", data, 12)
    if json_chunk_type != _CHUNK_TYPE_JSON:
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message="O primeiro chunk do arquivo .glb deve ser do tipo JSON (0x4E4F534A).",
        )

    if json_chunk_len == 0 or json_chunk_len % 4 != 0 or 20 + json_chunk_len > total_len:
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message="Chunk JSON do arquivo .glb está desalinhado, vazio ou truncado.",
        )

    raw_json_bytes = data[20 : 20 + json_chunk_len]
    try:
        parsed_json = json.loads(raw_json_bytes.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message="Conteúdo JSON interno do arquivo .glb é inválido ou corrompido.",
        ) from exc

    if not isinstance(parsed_json, dict):
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message="Cabeçalho JSON do arquivo .glb deve representar um objeto válido.",
        )

    offset = 20 + json_chunk_len
    seen_bin_chunk = False
    while offset < total_len:
        if offset + 8 > total_len or offset % 4 != 0:
            raise GlbInspectorError(
                status_code=400,
                error_code="INVALID_GLB",
                message="Chunk subsequente no arquivo .glb possui cabeçalho truncado ou desalinhado.",
            )

        chunk_len, chunk_type = struct.unpack_from("<II", data, offset)
        offset += 8
        if chunk_len % 4 != 0 or offset + chunk_len > total_len:
            raise GlbInspectorError(
                status_code=400,
                error_code="INVALID_GLB",
                message="Chunk binário do arquivo .glb não respeita alinhamento de 4 bytes ou está truncado.",
            )

        if chunk_type == _CHUNK_TYPE_JSON:
            raise GlbInspectorError(
                status_code=400,
                error_code="INVALID_GLB",
                message="Arquivo .glb contém múltiplos chunks JSON.",
            )

        if chunk_type == _CHUNK_TYPE_BIN:
            if seen_bin_chunk:
                raise GlbInspectorError(
                    status_code=400,
                    error_code="INVALID_GLB",
                    message="Arquivo .glb contém múltiplos chunks BIN.",
                )
            seen_bin_chunk = True

        offset += chunk_len


def validate_glb_bytes(
    data: bytes,
    max_size_bytes: int = DEFAULT_MAX_GLB_SIZE_BYTES,
) -> tuple[str, int, GLTF2]:
    """Validate raw .glb bytes, check size & Draco policy, and parse via pygltflib."""
    if not isinstance(data, (bytes, bytearray, memoryview)):
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message="Conteúdo do arquivo .glb deve ser binário.",
        )

    raw_bytes = data if isinstance(data, bytes) else bytes(data)
    size_bytes = len(raw_bytes)

    if size_bytes > max_size_bytes:
        raise GlbInspectorError(
            status_code=413,
            error_code="PAYLOAD_TOO_LARGE",
            message=(
                f"Arquivo .glb excede o limite máximo permitido de {max_size_bytes} bytes "
                f"(recebido: {size_bytes} bytes)."
            ),
        )

    _validate_glb_chunks(raw_bytes)

    try:
        gltf = GLTF2.load_from_bytes(raw_bytes)
    except Exception as exc:
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message="Não foi possível interpretar a estrutura glTF 2.0 do arquivo .glb.",
        ) from exc

    if gltf is None:
        raise GlbInspectorError(
            status_code=400,
            error_code="INVALID_GLB",
            message="Estrutura glTF 2.0 ausente no arquivo .glb.",
        )

    if _has_draco_extension(gltf):
        raise GlbInspectorError(
            status_code=400,
            error_code="GLB_DRACO_UNSUPPORTED",
            message=(
                "Arquivos .glb com compressão KHR_draco_mesh_compression não são "
                "suportados na v1; exporte a geometria sem compressão Draco."
            ),
        )

    sha256 = hashlib.sha256(raw_bytes).hexdigest()
    return sha256, size_bytes, gltf
