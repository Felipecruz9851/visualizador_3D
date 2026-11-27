"""Canonical error catalog, exception hierarchy, and FastAPI global error handlers."""

import logging
from datetime import UTC, datetime
from enum import StrEnum
from typing import Any

from fastapi import FastAPI, Request, status
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from starlette.exceptions import HTTPException as StarletteHTTPException

logger = logging.getLogger("visualizador3d.errors")


class ErrorCode(StrEnum):
    """Canonical API error codes matching contracts/openapi.yaml."""

    VALIDATION_ERROR = "VALIDATION_ERROR"
    NOT_FOUND = "NOT_FOUND"
    DUPLICATE_COD_MODELO = "DUPLICATE_COD_MODELO"
    DUPLICATE_CODIGO_ACABAMENTO = "DUPLICATE_CODIGO_ACABAMENTO"
    DUPLICATE_NODE_NAME = "DUPLICATE_NODE_NAME"
    DUPLICATE_SUBCONJUNTO_NOME = "DUPLICATE_SUBCONJUNTO_NOME"
    ACABAMENTO_IN_USE = "ACABAMENTO_IN_USE"
    INVALID_GLB = "INVALID_GLB"
    GLB_NO_GEOMETRY = "GLB_NO_GEOMETRY"
    GLB_DRACO_UNSUPPORTED = "GLB_DRACO_UNSUPPORTED"
    INVALID_USDZ = "INVALID_USDZ"
    PAYLOAD_TOO_LARGE = "PAYLOAD_TOO_LARGE"
    INVALID_STATE_TRANSITION = "INVALID_STATE_TRANSITION"
    INVALID_CATEGORY_ATTRIBUTES = "INVALID_CATEGORY_ATTRIBUTES"
    LOGICAL_PART_CONVERSION_INVALID = "LOGICAL_PART_CONVERSION_INVALID"
    INTERNAL_SERVER_ERROR = "INTERNAL_SERVER_ERROR"


class ErrorDetail(BaseModel):
    """Structured item inside ErrorResponse.details."""

    model_config = ConfigDict(extra="forbid")

    field: str | None = None
    reason: str | None = None
    error_type: str | None = None
    pecas_vinculadas_count: int | None = Field(default=None, ge=0)


class ErrorResponse(BaseModel):
    """Canonical error envelope returned for all 4xx and 5xx API failures."""

    model_config = ConfigDict(extra="forbid")

    error_code: ErrorCode
    message: str
    details: list[ErrorDetail] | None = None
    timestamp: datetime = Field(default_factory=lambda: datetime.now(UTC))


class AppError(Exception):
    """Base domain/application exception mapped deterministically to ErrorResponse."""

    status_code: int = status.HTTP_400_BAD_REQUEST
    error_code: ErrorCode = ErrorCode.VALIDATION_ERROR

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        error_code: ErrorCode | None = None,
        details: list[ErrorDetail] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        if status_code is not None:
            self.status_code = status_code
        if error_code is not None:
            self.error_code = error_code
        self.details = details


class NotFoundError(AppError):
    """404 Not Found domain exception."""

    status_code = status.HTTP_404_NOT_FOUND
    error_code = ErrorCode.NOT_FOUND


class ConflictError(AppError):
    """409 Conflict domain exception."""

    status_code = status.HTTP_409_CONFLICT
    error_code = ErrorCode.DUPLICATE_COD_MODELO


class AcabamentoInUseError(ConflictError):
    """409 Conflict raised when deleting a finish still referenced by parts."""

    error_code = ErrorCode.ACABAMENTO_IN_USE

    def __init__(self, message: str, *, pecas_vinculadas_count: int) -> None:
        super().__init__(
            message,
            error_code=ErrorCode.ACABAMENTO_IN_USE,
            details=[ErrorDetail(pecas_vinculadas_count=pecas_vinculadas_count)],
        )


class BadRequestError(AppError):
    """400 Bad Request domain exception."""

    status_code = status.HTTP_400_BAD_REQUEST
    error_code = ErrorCode.INVALID_GLB


class InvalidGlbError(BadRequestError):
    """400 INVALID_GLB exception."""

    error_code = ErrorCode.INVALID_GLB


class GlbNoGeometryError(BadRequestError):
    """400 GLB_NO_GEOMETRY exception."""

    error_code = ErrorCode.GLB_NO_GEOMETRY


class GlbDracoUnsupportedError(BadRequestError):
    """400 GLB_DRACO_UNSUPPORTED exception."""

    error_code = ErrorCode.GLB_DRACO_UNSUPPORTED


class InvalidUsdzError(BadRequestError):
    """400 INVALID_USDZ exception."""

    error_code = ErrorCode.INVALID_USDZ


class InvalidStateTransitionError(BadRequestError):
    """400 INVALID_STATE_TRANSITION exception."""

    error_code = ErrorCode.INVALID_STATE_TRANSITION


class LogicalPartConversionError(BadRequestError):
    """400 LOGICAL_PART_CONVERSION_INVALID exception."""

    error_code = ErrorCode.LOGICAL_PART_CONVERSION_INVALID


class PayloadTooLargeError(AppError):
    """413 Payload Too Large exception."""

    status_code = status.HTTP_413_CONTENT_TOO_LARGE
    error_code = ErrorCode.PAYLOAD_TOO_LARGE


class ValidationDomainError(AppError):
    """422 Validation error raised by domain/service checks."""

    status_code = status.HTTP_422_UNPROCESSABLE_CONTENT
    error_code = ErrorCode.VALIDATION_ERROR


class InvalidCategoryAttributesError(ValidationDomainError):
    """422 INVALID_CATEGORY_ATTRIBUTES exception."""

    error_code = ErrorCode.INVALID_CATEGORY_ATTRIBUTES


def build_error_response(
    status_code: int,
    error_code: ErrorCode,
    message: str,
    details: list[ErrorDetail] | None = None,
) -> JSONResponse:
    """Serialize an ErrorResponse envelope into a FastAPI JSONResponse."""
    payload = ErrorResponse(
        error_code=error_code,
        message=message,
        details=details,
    )
    return JSONResponse(
        status_code=status_code,
        content=payload.model_dump(mode="json", exclude_none=True),
    )


def _format_validation_loc(loc: tuple[Any, ...] | list[Any]) -> str | None:
    """Convert Pydantic/FastAPI error location tuple into a dotted field string."""
    if not loc:
        return None
    parts = [str(part) for part in loc]
    if len(parts) > 1 and parts[0] in {"body", "query", "path", "header", "cookie"}:
        parts = parts[1:]
    return ".".join(parts) if parts else None


def _map_http_status_to_error_code(status_code: int) -> ErrorCode:
    """Map generic Starlette/FastAPI HTTP status codes to canonical ErrorCodes."""
    mapping = {
        status.HTTP_404_NOT_FOUND: ErrorCode.NOT_FOUND,
        status.HTTP_413_CONTENT_TOO_LARGE: ErrorCode.PAYLOAD_TOO_LARGE,
        status.HTTP_422_UNPROCESSABLE_CONTENT: ErrorCode.VALIDATION_ERROR,
    }
    if status_code in mapping:
        return mapping[status_code]
    if status_code >= status.HTTP_500_INTERNAL_SERVER_ERROR:
        return ErrorCode.INTERNAL_SERVER_ERROR
    return ErrorCode.VALIDATION_ERROR


def register_exception_handlers(app: FastAPI) -> None:
    """Register global exception handlers enforcing ErrorResponse across all errors."""

    @app.exception_handler(AppError)
    async def handle_app_error(_request: Request, exc: AppError) -> JSONResponse:
        return build_error_response(
            status_code=exc.status_code,
            error_code=exc.error_code,
            message=exc.message,
            details=exc.details,
        )

    @app.exception_handler(RequestValidationError)
    async def handle_request_validation_error(
        _request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        details = [
            ErrorDetail(
                field=_format_validation_loc(err.get("loc", ())),
                reason=str(err.get("msg", "Valor inválido.")),
                error_type=str(err.get("type", "validation_error")),
            )
            for err in exc.errors()
        ]
        return build_error_response(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            error_code=ErrorCode.VALIDATION_ERROR,
            message="Erro de validação nos parâmetros enviados.",
            details=details or None,
        )

    @app.exception_handler(StarletteHTTPException)
    async def handle_http_exception(
        _request: Request,
        exc: StarletteHTTPException,
    ) -> JSONResponse:
        error_code = _map_http_status_to_error_code(exc.status_code)
        if exc.status_code >= status.HTTP_500_INTERNAL_SERVER_ERROR:
            message = "Erro interno inesperado no servidor."
        else:
            message = exc.detail if isinstance(exc.detail, str) else "Requisição inválida."
        return build_error_response(
            status_code=exc.status_code,
            error_code=error_code,
            message=message,
        )

    @app.exception_handler(Exception)
    async def handle_unexpected_exception(request: Request, exc: Exception) -> JSONResponse:
        logger.exception(
            "Unhandled internal server error",
            extra={
                "method": request.method,
                "route": request.url.path,
                "status": status.HTTP_500_INTERNAL_SERVER_ERROR,
            },
            exc_info=exc,
        )
        return build_error_response(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            error_code=ErrorCode.INTERNAL_SERVER_ERROR,
            message="Erro interno inesperado no servidor.",
        )
