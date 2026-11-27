"""ASGI middlewares for X-Request-ID tracing, request logging, and GLB Content-Length guards."""

import logging
import re
import time
import uuid

from app.core.errors import ErrorCode, build_error_response
from fastapi import status
from starlette.types import ASGIApp, Message, Receive, Scope, Send

logger = logging.getLogger("visualizador3d.http")

_REPLACE_GLB_PATH_RE = re.compile(r"^/api/v1/modelos/[^/]+/glb/?$")
_UPLOAD_USDZ_PATH_RE = re.compile(r"^/api/v1/acabamentos/[^/]+/material-usdz/?$")


def _is_glb_upload_route(method: str, path: str) -> bool:
    """Return True when the request targets a binary .glb upload route."""
    normalized_method = method.upper()
    if normalized_method == "POST" and path.rstrip("/") == "/api/v1/modelos":
        return True
    return normalized_method == "PUT" and bool(_REPLACE_GLB_PATH_RE.match(path))


def _is_usdz_upload_route(method: str, path: str) -> bool:
    """Return True when the request targets a .usdz material upload route."""
    return method.upper() == "PUT" and bool(_UPLOAD_USDZ_PATH_RE.match(path))


def _extract_header(scope: Scope, target_name: bytes) -> str | None:
    """Extract first matching HTTP header value from ASGI scope headers."""
    for name, value in scope.get("headers", []):
        if name.lower() == target_name:
            return value.decode("latin-1").strip()
    return None


class RequestIdMiddleware:
    """Pure ASGI middleware attaching X-Request-ID and logging structured request metrics."""

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        from app.core.logging import request_id_var

        incoming_id = _extract_header(scope, b"x-request-id")
        request_id = incoming_id if incoming_id else str(uuid.uuid4())
        token = request_id_var.set(request_id)

        start = time.perf_counter()
        response_status = status.HTTP_500_INTERNAL_SERVER_ERROR
        method = scope.get("method", "GET")
        path = scope.get("path", "/")

        async def send_wrapper(message: Message) -> None:
            nonlocal response_status
            if message["type"] == "http.response.start":
                response_status = int(message["status"])
                headers = list(message.get("headers", []))
                headers = [
                    (k, v) for k, v in headers if k.lower() != b"x-request-id"
                ]
                headers.append((b"x-request-id", request_id.encode("latin-1")))
                message["headers"] = headers
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            latency_ms = round((time.perf_counter() - start) * 1000, 2)
            logger.info(
                "HTTP request completed",
                extra={
                    "request_id": request_id,
                    "method": method,
                    "route": path,
                    "status": response_status,
                    "latency_ms": latency_ms,
                },
            )
            request_id_var.reset(token)


class ContentLengthGuardMiddleware:
    """Early Content-Length check returning 413 PAYLOAD_TOO_LARGE on oversized binary uploads."""

    def __init__(
        self,
        app: ASGIApp,
        max_glb_size_bytes: int,
        max_usdz_size_bytes: int = 52_428_800,
    ) -> None:
        self.app = app
        self.max_glb_size_bytes = max_glb_size_bytes
        self.max_usdz_size_bytes = max_usdz_size_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        method = scope.get("method", "")
        path = scope.get("path", "")
        max_allowed: int | None = None
        label = ""
        if _is_glb_upload_route(method, path):
            max_allowed = self.max_glb_size_bytes
            label = "Arquivo .glb"
        elif _is_usdz_upload_route(method, path):
            max_allowed = self.max_usdz_size_bytes
            label = "Arquivo .usdz"

        if max_allowed is not None:
            raw_length = _extract_header(scope, b"content-length")
            if raw_length is not None:
                try:
                    content_length = int(raw_length)
                except ValueError:
                    content_length = -1

                if content_length > max_allowed:
                    response = build_error_response(
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        error_code=ErrorCode.PAYLOAD_TOO_LARGE,
                        message=(
                            f"{label} excede o limite máximo permitido de "
                            f"{max_allowed} bytes."
                        ),
                    )
                    await response(scope, receive, send)
                    return

        await self.app(scope, receive, send)
