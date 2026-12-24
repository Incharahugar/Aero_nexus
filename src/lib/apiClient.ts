/**
 * Shared API client for the local AeroNexus Flask backend.
 *
 * Security notes:
 * - Always uses `credentials: 'include'` so Flask HttpOnly session cookies work.
 * - Keeps the CSRF token strictly in JS memory (never in localStorage/sessionStorage).
 * - Attaches `X-CSRF-Token` on all mutating requests when available.
 * - Reuses the non-secret backend URL configured in OpenSky settings.
 */

import {
  clearAccessToken,
  clearAuthTokens,
  clearCsrfToken,
  getAccessToken,
  getCsrfToken,
  setAccessToken,
  setCsrfToken,
} from './authTokens';
import { getConfiguredBackendBaseUrl } from './openskyApi';

export {
  clearAccessToken,
  clearAuthTokens,
  clearCsrfToken,
  getAccessToken,
  getCsrfToken,
  setAccessToken,
  setCsrfToken,
};

const DEFAULT_TIMEOUT_MS = 8000;
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function resolveBackendApiUrl(apiPath: string): string {
  const baseUrl = getConfiguredBackendBaseUrl();
  const normalizedPath = apiPath.startsWith('/') ? apiPath : `/${apiPath}`;
  return baseUrl ? `${baseUrl}${normalizedPath}` : normalizedPath;
}

export interface ApiSuccessResult<T> {
  ok: true;
  status: number;
  data: T;
}

export interface ApiErrorResult {
  ok: false;
  status: number;
  code: string;
  error: string;
  backendUnavailable?: boolean;
  retryAfterSeconds?: number;
}

export type ApiResult<T> = ApiSuccessResult<T> | ApiErrorResult;

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  timeoutMs?: number;
}

function parseRetryAfter(headerValue: string | null, payload: unknown): number | undefined {
  if (
    payload &&
    typeof payload === 'object' &&
    'retryAfterSeconds' in payload &&
    typeof (payload as { retryAfterSeconds?: unknown }).retryAfterSeconds === 'number'
  ) {
    return (payload as { retryAfterSeconds: number }).retryAfterSeconds;
  }
  if (!headerValue) return undefined;
  const parsed = Number.parseInt(headerValue, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

export async function apiRequest<T>(
  apiPath: string,
  options: ApiRequestOptions = {}
): Promise<ApiResult<T>> {
  const method = options.method ?? 'GET';
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const accessToken = getAccessToken();
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }

  const csrfToken = getCsrfToken();
  if (MUTATING_METHODS.has(method) && csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }

  try {
    const response = await fetch(resolveBackendApiUrl(apiPath), {
      method,
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    const contentType = response.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return {
        ok: false,
        status: response.status,
        code: 'BACKEND_UNAVAILABLE',
        error:
          'Local Flask authentication backend is not connected. AeroNexus remains available in local mode.',
        backendUnavailable: true,
      };
    }

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return {
        ok: false,
        status: response.status,
        code: 'INVALID_RESPONSE',
        error: 'Received an unexpected response from the backend server.',
        backendUnavailable: response.status === 404,
      };
    }

    if (!response.ok) {
      const errObj =
        payload && typeof payload === 'object'
          ? (payload as { code?: unknown; error?: unknown })
          : {};
      const code =
        typeof errObj.code === 'string' ? errObj.code : `HTTP_${response.status}`;
      const message =
        typeof errObj.error === 'string'
          ? errObj.error
          : `Request failed with HTTP ${response.status}.`;

      // Express preview returns generic 404 JSON without /api/auth routes.
      const isMissingAuthRoute =
        response.status === 404 &&
        apiPath.startsWith('/api/auth') &&
        (code === 'NOT_FOUND' || code === 'HTTP_404');

      if (isMissingAuthRoute) {
        return {
          ok: false,
          status: response.status,
          code: 'BACKEND_UNAVAILABLE',
          error:
            'Authentication endpoints are not running on this server. Connect a local Flask backend to sign in.',
          backendUnavailable: true,
        };
      }

      return {
        ok: false,
        status: response.status,
        code,
        error: message,
        retryAfterSeconds: parseRetryAfter(response.headers.get('retry-after'), payload),
      };
    }

    return {
      ok: true,
      status: response.status,
      data: payload as T,
    };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      code: isAbort ? 'TIMEOUT' : 'BACKEND_UNAVAILABLE',
      error: isAbort
        ? 'Timed out reaching the local Flask backend.'
        : 'Local Flask backend is unreachable. AeroNexus continues working in local mode.',
      backendUnavailable: true,
    };
  } finally {
    window.clearTimeout(timer);
  }
}
