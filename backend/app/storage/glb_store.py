"""Atomic versioned storage manager for .glb binary files."""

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


class GlbStorage:
    """Manage atomic write, safe path resolution, streaming, and cleanup of .glb files."""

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

    def save_glb(
        self,
        modelo_id: uuid.UUID,
        versao: int,
        sha256: str,
        data: bytes,
    ) -> str:
        """Atomically persist a .glb binary under modelos/<modelo_id>/v<ver>_<sha8>.glb."""
        storage_key = f"modelos/{modelo_id}/v{versao}_{sha256[:8]}.glb"
        target_path = self.resolve_path(storage_key)
        target_path.parent.mkdir(parents=True, exist_ok=True)

        tmp_path = target_path.with_name(f".{target_path.name}.{uuid.uuid4().hex}.tmp")
        try:
            with open(tmp_path, "wb") as handle:
                handle.write(data)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_path, target_path)
        except Exception:
            tmp_path.unlink(missing_ok=True)
            raise

        return storage_key

    def exists(self, storage_key: str) -> bool:
        """Check whether a stored .glb file exists safely within storage_dir."""
        return self.resolve_path(storage_key).is_file()

    def iter_file(self, storage_key: str, chunk_size: int = 65_536) -> Iterator[bytes]:
        """Yield binary chunks from a stored .glb file."""
        file_path = self.resolve_path(storage_key)
        with open(file_path, "rb") as handle:
            while chunk := handle.read(chunk_size):
                yield chunk

    def delete_file(self, storage_key: str) -> None:
        """Safely delete a single superseded .glb file inside storage_dir."""
        target_path = self.resolve_path(storage_key)
        for attempt in range(_DELETE_MAX_ATTEMPTS):
            try:
                target_path.unlink(missing_ok=True)
                return
            except OSError as exc:
                if not _is_retryable_fs_error(exc):
                    raise
                _make_writable(target_path)
                if attempt == 0 and isinstance(exc, PermissionError):
                    try:
                        target_path.unlink(missing_ok=True)
                        return
                    except OSError as retry_exc:
                        if not _is_retryable_fs_error(retry_exc):
                            raise
                if attempt == _DELETE_MAX_ATTEMPTS - 1:
                    raise
                time.sleep(_DELETE_RETRY_DELAY_SECONDS * (attempt + 1))

    def delete_model_dir(self, modelo_id: uuid.UUID) -> None:
        """Safely remove the modelos/<modelo_id>/ directory tree if present."""
        model_dir = self.resolve_path(f"modelos/{modelo_id}")
        if not model_dir.exists():
            return

        def _handle_remove_error(func: Any, path_str: str, exc: BaseException) -> None:
            if isinstance(exc, FileNotFoundError):
                return
            if isinstance(exc, PermissionError):
                target = Path(path_str)
                _make_writable(target)
                if target != model_dir and target.parent.is_relative_to(model_dir):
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
            if not model_dir.exists():
                return
            try:
                shutil.rmtree(model_dir, **rmtree_kwargs)
                return
            except FileNotFoundError:
                return
            except OSError as exc:
                if not _is_retryable_fs_error(exc) or attempt == _DELETE_MAX_ATTEMPTS - 1:
                    raise
                _make_writable(model_dir)
                time.sleep(_DELETE_RETRY_DELAY_SECONDS * (attempt + 1))
