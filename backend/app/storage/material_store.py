"""Atomic versioned storage manager for .usdz material packages and extracted PBR textures."""

import os
import shutil
import stat
import sys
import time
import uuid
from collections.abc import Iterator
from pathlib import Path, PurePosixPath
from typing import Any

_RETRYABLE_WINERRORS = frozenset({5, 32, 145})
_DELETE_MAX_ATTEMPTS = 4
_DELETE_RETRY_DELAY_SECONDS = 0.05


def _is_retryable_fs_error(exc: OSError) -> bool:
    """Return True for permission errors or transient Windows sharing/delete locks."""
    return isinstance(exc, PermissionError) or getattr(exc, "winerror", None) in _RETRYABLE_WINERRORS


def _make_writable(path: Path) -> None:
    """Clear read-only attributes on a file or directory while preserving traversal bits."""
    try:
        mode = path.stat().st_mode
    except FileNotFoundError:
        return
    if stat.S_ISDIR(mode):
        os.chmod(path, mode | stat.S_IRWXU)
    else:
        os.chmod(path, mode | stat.S_IWUSR | stat.S_IRUSR)


def _safe_rmtree(target_dir: Path, root_guard: Path) -> None:
    """Remove a directory tree safely with Windows read-only and lock retry handling."""
    if not target_dir.exists():
        return

    def _handle_remove_error(func: Any, path_str: str, exc: BaseException) -> None:
        if isinstance(exc, FileNotFoundError):
            return
        if isinstance(exc, PermissionError):
            target = Path(path_str)
            _make_writable(target)
            if target != target_dir and target.parent.is_relative_to(root_guard):
                _make_writable(target.parent)
            func(path_str)
            return
        raise exc

    if sys.version_info >= (3, 12):
        rmtree_kwargs: dict[str, Any] = {"onexc": _handle_remove_error}
    else:
        rmtree_kwargs = {
            "onerror": lambda func, path_str, exc_info: _handle_remove_error(
                func, path_str, exc_info[1]
            )
        }

    for attempt in range(_DELETE_MAX_ATTEMPTS):
        if not target_dir.exists():
            return
        try:
            shutil.rmtree(target_dir, **rmtree_kwargs)
            return
        except FileNotFoundError:
            return
        except OSError as exc:
            if not _is_retryable_fs_error(exc) or attempt == _DELETE_MAX_ATTEMPTS - 1:
                raise
            _make_writable(target_dir)
            time.sleep(_DELETE_RETRY_DELAY_SECONDS * (attempt + 1))


class MaterialAssetStorage:
    """Manage atomic write, safe path resolution, streaming, and cleanup of .usdz packages."""

    def __init__(self, storage_dir: Path) -> None:
        self.storage_dir = Path(storage_dir).resolve()

    def resolve_path(self, storage_key: str) -> Path:
        """Resolve a relative POSIX storage_key safely inside storage_dir."""
        if not storage_key or "\x00" in storage_key or "\\" in storage_key:
            raise ValueError("Invalid storage key.")

        posix_key = PurePosixPath(storage_key)
        if posix_key.is_absolute() or Path(storage_key).is_absolute():
            raise ValueError("Storage key must be a relative POSIX path.")

        parts = posix_key.parts
        if not parts or any(part in ("", ".", "..") or ":" in part for part in parts):
            raise ValueError("Storage key contains invalid path traversal segments.")

        resolved = (self.storage_dir / Path(*parts)).resolve()
        if resolved == self.storage_dir or not resolved.is_relative_to(self.storage_dir):
            raise ValueError("Resolved storage path escapes storage_dir.")
        return resolved

    def save_material_package(
        self,
        acabamento_id: uuid.UUID,
        versao: int,
        sha256: str,
        usdz_bytes: bytes,
        extracted_files: dict[str, bytes],
    ) -> tuple[str, dict[str, str]]:
        """Atomically persist source.usdz and extracted textures under acabamentos/<id>/v<ver>_<sha8>/."""
        version_prefix = f"acabamentos/{acabamento_id}/v{versao}_{sha256[:8]}"
        target_dir = self.resolve_path(version_prefix)
        target_dir.parent.mkdir(parents=True, exist_ok=True)

        tmp_dir = target_dir.with_name(f".{target_dir.name}.{uuid.uuid4().hex}.tmp")
        tmp_dir.mkdir(parents=True, exist_ok=True)

        written_keys: dict[str, str] = {}
        try:
            all_files: dict[str, bytes] = {"source.usdz": usdz_bytes, **extracted_files}
            for filename, content in all_files.items():
                if not filename or "/" in filename or "\\" in filename or filename in (".", ".."):
                    raise ValueError(f"Invalid extracted asset filename: {filename!r}")
                file_path = tmp_dir / filename
                with open(file_path, "wb") as handle:
                    handle.write(content)
                    handle.flush()
                    os.fsync(handle.fileno())
                if filename != "source.usdz":
                    written_keys[filename] = f"{version_prefix}/{filename}"

            if target_dir.exists():
                _safe_rmtree(target_dir, self.storage_dir)
            os.replace(tmp_dir, target_dir)
        except Exception:
            if tmp_dir.exists():
                _safe_rmtree(tmp_dir, self.storage_dir)
            raise

        source_storage_key = f"{version_prefix}/source.usdz"
        return source_storage_key, written_keys

    def exists(self, storage_key: str) -> bool:
        """Check whether a stored material asset exists safely within storage_dir."""
        return self.resolve_path(storage_key).is_file()

    def iter_file(self, storage_key: str, chunk_size: int = 65_536) -> Iterator[bytes]:
        """Yield binary chunks from a stored material asset."""
        file_path = self.resolve_path(storage_key)
        with open(file_path, "rb") as handle:
            while chunk := handle.read(chunk_size):
                yield chunk

    def delete_version_dir(self, source_storage_key: str) -> None:
        """Safely remove the version directory containing source_storage_key."""
        source_path = self.resolve_path(source_storage_key)
        version_dir = source_path.parent
        if not version_dir.is_relative_to(self.storage_dir) or version_dir == self.storage_dir:
            raise ValueError("Invalid version directory for deletion.")
        _safe_rmtree(version_dir, self.storage_dir)

    def delete_acabamento_dir(self, acabamento_id: uuid.UUID) -> None:
        """Safely remove the acabamentos/<acabamento_id>/ directory tree if present."""
        acab_dir = self.resolve_path(f"acabamentos/{acabamento_id}")
        _safe_rmtree(acab_dir, self.storage_dir)
