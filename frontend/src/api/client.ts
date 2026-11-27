import type { ErrorCode, ErrorDetail, ErrorResponse } from "./types";

const rawBaseUrl = (
  import.meta as unknown as { env?: { VITE_API_BASE_URL?: string } }
).env?.VITE_API_BASE_URL;

export const API_BASE_URL: string = (rawBaseUrl ?? "").replace(/\/+$/, "");

const KNOWN_ERROR_CODES = new Set<ErrorCode>([
  "VALIDATION_ERROR",
  "NOT_FOUND",
  "DUPLICATE_COD_MODELO",
  "DUPLICATE_CODIGO_ACABAMENTO",
  "DUPLICATE_NODE_NAME",
  "DUPLICATE_SUBCONJUNTO_NOME",
  "ACABAMENTO_IN_USE",
  "INVALID_GLB",
  "GLB_NO_GEOMETRY",
  "GLB_DRACO_UNSUPPORTED",
  "INVALID_USDZ",
  "PAYLOAD_TOO_LARGE",
  "INVALID_STATE_TRANSITION",
  "INVALID_CATEGORY_ATTRIBUTES",
  "LOGICAL_PART_CONVERSION_INVALID",
  "INTERNAL_SERVER_ERROR",
]);

function inferFallbackErrorCode(status: number): ErrorCode {
  switch (status) {
    case 404:
      return "NOT_FOUND";
    case 413:
      return "PAYLOAD_TOO_LARGE";
    case 422:
      return "VALIDATION_ERROR";
    default:
      return "INTERNAL_SERVER_ERROR";
  }
}

function normalizeErrorResponse(
  status: number,
  statusText: string,
  parsed: unknown,
): ErrorResponse {
  const fallbackTimestamp = new Date().toISOString();

  if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
    const record = parsed as Record<string, unknown>;
    const rawCode = record.error_code;
    const rawMessage = record.message;

    if (
      typeof rawCode === "string" &&
      KNOWN_ERROR_CODES.has(rawCode as ErrorCode) &&
      typeof rawMessage === "string"
    ) {
      const details: ErrorDetail[] = Array.isArray(record.details)
        ? (record.details as ErrorDetail[])
        : [];
      return {
        error_code: rawCode as ErrorCode,
        message: rawMessage,
        details,
        timestamp:
          typeof record.timestamp === "string"
            ? record.timestamp
            : fallbackTimestamp,
      };
    }

    if (typeof record.detail === "string") {
      return {
        error_code: inferFallbackErrorCode(status),
        message: record.detail,
        details: [],
        timestamp: fallbackTimestamp,
      };
    }
  }

  return {
    error_code: inferFallbackErrorCode(status),
    message: statusText || `HTTP ${status}`,
    details: [],
    timestamp: fallbackTimestamp,
  };
}

/**
 * Structured HTTP error wrapping the backend canonical `ErrorResponse` envelope.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly error_code: ErrorCode;
  readonly details: ErrorDetail[];
  readonly timestamp: string;
  readonly response: ErrorResponse;

  constructor(status: number, errorResponse: ErrorResponse) {
    super(errorResponse.message);
    this.name = "ApiError";
    this.status = status;
    this.error_code = errorResponse.error_code;
    this.details = errorResponse.details ?? [];
    this.timestamp = errorResponse.timestamp;
    this.response = errorResponse;
  }
}

function resolveRequestUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) {
    return path;
  }
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export function resolveApiUrl(path: string): string {
  return resolveRequestUrl(path);
}

/**
 * Builds query string omitting undefined, null, or empty-string values.
 */
export function buildQueryString(
  params?: Record<string, string | number | boolean | undefined | null>,
): string {
  if (!params) {
    return "";
  }
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") {
      continue;
    }
    searchParams.set(key, String(value));
  }
  const serialized = searchParams.toString();
  return serialized ? `?${serialized}` : "";
}

/**
 * Executes a typed HTTP request against the REST API, automatically handling JSON bodies,
 * `FormData` multipart payloads, `204 No Content`, and canonical `ErrorResponse` envelopes.
 */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const url = resolveRequestUrl(path);
  const headers = new Headers(init?.headers);

  if (!headers.has("Accept")) {
    headers.set("Accept", "application/json");
  }

  const body = init?.body;
  const isFormData =
    typeof FormData !== "undefined" && body instanceof FormData;
  const isBinaryOrEncoded =
    isFormData ||
    (typeof Blob !== "undefined" && body instanceof Blob) ||
    body instanceof ArrayBuffer ||
    body instanceof URLSearchParams;

  if (body !== undefined && !isBinaryOrEncoded && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(url, {
    ...init,
    headers,
  });

  if (!res.ok) {
    const rawText = await res.text();
    let parsed: unknown = null;
    if (rawText) {
      try {
        parsed = JSON.parse(rawText);
      } catch {
        parsed = null;
      }
    }
    throw new ApiError(
      res.status,
      normalizeErrorResponse(res.status, res.statusText, parsed),
    );
  }

  if (res.status === 204 || res.headers.get("content-length") === "0") {
    return undefined as T;
  }

  const text = await res.text();
  if (!text) {
    return undefined as T;
  }
  return JSON.parse(text) as T;
}

/**
 * Builds a deterministic cache-busted `.glb` download URL from `glb_download_url`,
 * `glb_versao`, and the first 8 hex characters of `glb_sha256`.
 */
export function buildGlbUrl(
  downloadPath: string,
  versao: number,
  sha256: string,
): string {
  const baseUrl = resolveRequestUrl(downloadPath);
  const hashPrefix = sha256.slice(0, 8);
  let separator = "?";
  if (baseUrl.includes("?")) {
    separator = baseUrl.endsWith("?") || baseUrl.endsWith("&") ? "" : "&";
  }
  return `${baseUrl}${separator}v=${encodeURIComponent(String(versao))}&h=${encodeURIComponent(hashPrefix)}`;
}
