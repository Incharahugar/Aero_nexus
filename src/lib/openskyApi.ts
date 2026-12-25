/**
 * Frontend client for OpenSky OAuth2 backend proxy routes (built-in Express or local Flask).
 * Never handles Client ID, Client Secret, or raw Bearer access tokens in the browser.
 */

import { getAccessToken, getCsrfToken } from './authTokens';

const BACKEND_URL_STORAGE_KEY = 'aeronexus.openskyApiBaseUrl';

export const DEFAULT_LOCAL_FLASK_URL = 'http://127.0.0.1:5000';

function buildOpenSkyHeaders(mutating = false, hasJsonBody = false): Record<string, string> {
  const headers: Record<string, string> = {};
  if (hasJsonBody) {
    headers['Content-Type'] = 'application/json';
  }
  const accessToken = getAccessToken();
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`;
  }
  const csrfToken = getCsrfToken();
  if (mutating && csrfToken) {
    headers['X-CSRF-Token'] = csrfToken;
  }
  return headers;
}

export function getEnvBackendBaseUrl(): string {
  const raw = import.meta.env?.VITE_OPENSKY_API_BASE_URL;
  return typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
}

export function validateBackendBaseUrl(
  rawUrl: string
): { ok: true; normalized: string } | { ok: false; error: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { ok: true, normalized: '' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      error: 'Enter a valid http:// or https:// backend URL (for example http://127.0.0.1:5000).',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: 'Backend API base URL must use http:// or https://.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      ok: false,
      error: 'Do not include credentials in the backend API base URL.',
    };
  }

  if (parsed.search || parsed.hash) {
    return {
      ok: false,
      error: 'Backend API base URL must not contain query parameters or hash fragments.',
    };
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return {
    ok: true,
    normalized: cleanPath && cleanPath !== '/' ? `${parsed.origin}${cleanPath}` : parsed.origin,
  };
}

export function getConfiguredBackendBaseUrl(): string {
  const envVal = getEnvBackendBaseUrl();
  const envValidation = validateBackendBaseUrl(envVal);
  const envNormalized = envValidation.ok ? envValidation.normalized : '';

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const stored = window.localStorage.getItem(BACKEND_URL_STORAGE_KEY);
      if (stored !== null && stored.trim() !== '') {
        const validation = validateBackendBaseUrl(stored);
        if (validation.ok && validation.normalized) {
          const isLocalhostOverride =
            /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(validation.normalized);
          if (!(import.meta.env?.PROD && envNormalized && isLocalhostOverride)) {
            return validation.normalized;
          }
        }
      }
    }
  } catch {
    // Ignore storage access errors and fall back to env/same-origin.
  }

  return envNormalized;
}

export function saveConfiguredBackendBaseUrl(
  rawUrl: string
): { ok: true; normalized: string } | { ok: false; error: string } {
  const validation = validateBackendBaseUrl(rawUrl);
  if (!validation.ok) {
    return validation;
  }

  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      if (validation.normalized) {
        window.localStorage.setItem(BACKEND_URL_STORAGE_KEY, validation.normalized);
      } else {
        window.localStorage.removeItem(BACKEND_URL_STORAGE_KEY);
      }
    }
  } catch {
    // Allow session use even if browser storage is restricted.
  }

  return validation;
}

export function resolveOpenSkyApiUrl(apiPath: string): string {
  const baseUrl = getConfiguredBackendBaseUrl();
  return baseUrl ? `${baseUrl}${apiPath}` : apiPath;
}

export type OpenSkyDiagnosticStageId =
  | 'backend_reached'
  | 'dns_network'
  | 'oauth_contacted'
  | 'oauth_response'
  | 'api_contacted'
  | 'api_response';

export type OpenSkyDiagnosticStageStatus = 'PASS' | 'FAIL' | 'SKIPPED';

export interface OpenSkyDiagnosticStage {
  id: OpenSkyDiagnosticStageId;
  label: string;
  status: OpenSkyDiagnosticStageStatus;
  elapsedMs: number;
  httpStatus: number | null;
  errorCategory: string | null;
  detail: string;
}

export interface OpenSkyDiagnosticsSummary {
  route: string;
  startedAt: string;
  totalElapsedMs: number;
  proxyConfigured: boolean;
  rootCauseCategory:
    | 'NONE'
    | 'NOT_CONFIGURED'
    | 'INVALID_ENDPOINT'
    | 'DNS_FAILURE'
    | 'NETWORK_OR_HOST_UNREACHABLE'
    | 'INVALID_CREDENTIALS'
    | 'FORBIDDEN'
    | 'RATE_LIMITED'
    | 'UPSTREAM_ERROR'
    | 'TIMEOUT';
  stages: OpenSkyDiagnosticStage[];
}

export interface OpenSkyAuthStatus {
  configured: boolean;
  clientIdConfigured: boolean;
  clientSecretConfigured: boolean;
  tokenCached: boolean;
  tokenValid: boolean;
  expiresAt: string | null;
  expiresInSeconds: number | null;
  tokenEndpoint: string;
  apiBaseUrl: string;
  endpointValid: boolean;
  proxyConfigured: boolean;
  hasCachedStatesSnapshot: boolean;
  cachedStatesAtIso: string | null;
}

export interface OpenSkyTokenCheckResponse {
  ok: true;
  tokenType: string;
  expiresAt: string;
  expiresInSeconds: number;
  refreshed: boolean;
  diagnostics: OpenSkyDiagnosticsSummary;
}

export interface OpenSkyAircraftState {
  icao24: string;
  callsign: string | null;
  originCountry: string;
  timePosition: number | null;
  lastContact: number | null;
  longitude: number | null;
  latitude: number | null;
  baroAltitude: number | null;
  onGround: boolean | null;
  velocity: number | null;
  trueTrack: number | null;
  verticalRate: number | null;
  geoAltitude: number | null;
  squawk: string | null;
}

export interface OpenSkyBoundingBox {
  lamin: number;
  lomin: number;
  lamax: number;
  lomax: number;
}

export type OpenSkyDataSource = 'live' | 'cached' | 'demo';

export interface OpenSkyStatesResponse {
  ok: true;
  dataSource: OpenSkyDataSource;
  isFallback: boolean;
  cachedAtIso: string | null;
  fallbackReason: string | null;
  fallbackErrorCode: string | null;
  time: number | null;
  timestampIso: string | null;
  bbox: OpenSkyBoundingBox | null;
  totalStates: number;
  returnedCount: number;
  truncated: boolean;
  states: OpenSkyAircraftState[];
  diagnostics: OpenSkyDiagnosticsSummary | null;
}

export function validateStatesQueryInput(
  query: StatesQueryInput
): { ok: true } | { ok: false; error: string } {
  const parseBound = (
    label: string,
    raw: string | undefined,
    min: number,
    max: number
  ): { ok: true; value: number | null } | { ok: false; error: string } => {
    const trimmed = (raw ?? '').trim();
    if (!trimmed) return { ok: true, value: null };
    const num = Number(trimmed);
    if (!Number.isFinite(num) || num < min || num > max) {
      return {
        ok: false,
        error: `Parameter "${label}" must be a number between ${min} and ${max}.`,
      };
    }
    return { ok: true, value: num };
  };

  const lamin = parseBound('lamin', query.lamin, -90, 90);
  if (!lamin.ok) return lamin;
  const lomin = parseBound('lomin', query.lomin, -180, 180);
  if (!lomin.ok) return lomin;
  const lamax = parseBound('lamax', query.lamax, -90, 90);
  if (!lamax.ok) return lamax;
  const lomax = parseBound('lomax', query.lomax, -180, 180);
  if (!lomax.ok) return lomax;

  const vals = [lamin.value, lomin.value, lamax.value, lomax.value];
  const present = vals.filter((v) => v !== null).length;
  if (present > 0 && present < 4) {
    return {
      ok: false,
      error: 'Provide all four bounding box parameters (lamin, lomin, lamax, lomax) or leave all empty.',
    };
  }
  if (lamin.value !== null && lamax.value !== null && lamin.value >= lamax.value) {
    return { ok: false, error: 'Parameter "lamin" must be strictly less than "lamax".' };
  }
  if (lomin.value !== null && lomax.value !== null && lomin.value >= lomax.value) {
    return { ok: false, error: 'Parameter "lomin" must be strictly less than "lomax".' };
  }

  const rawIcao = (query.icao24 ?? '').trim();
  if (rawIcao) {
    const list = rawIcao
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter((item) => item.length > 0);
    if (list.length > 10) {
      return { ok: false, error: 'Enter at most 10 ICAO24 transponder codes.' };
    }
    for (const code of list) {
      if (!/^[0-9a-f]{6}$/.test(code)) {
        return {
          ok: false,
          error: `Invalid ICAO24 code "${code}". Each code must be 6 hexadecimal characters.`,
        };
      }
    }
  }

  return { ok: true };
}

export interface OpenSkyApiErrorResponse {
  ok: false;
  code?: string;
  error: string;
  retryAfterSeconds?: number | null;
  diagnostics?: OpenSkyDiagnosticsSummary | null;
}

export type OpenSkyResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      code: string;
      error: string;
      status: number;
      retryAfterSeconds: number | null;
      diagnostics: OpenSkyDiagnosticsSummary | null;
    };

async function parseJsonResponse<T>(response: Response): Promise<OpenSkyResult<T>> {
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    return {
      ok: false,
      code: 'INVALID_RESPONSE',
      error: `Server returned a non-JSON response (HTTP ${response.status}).`,
      status: response.status,
      retryAfterSeconds: null,
      diagnostics: null,
    };
  }

  if (!response.ok) {
    const errPayload = payload as Partial<OpenSkyApiErrorResponse>;
    const headerRetryAfter = response.headers.get('Retry-After');
    let retryAfterSeconds: number | null =
      typeof errPayload?.retryAfterSeconds === 'number' &&
      Number.isFinite(errPayload.retryAfterSeconds)
        ? errPayload.retryAfterSeconds
        : null;
    if (retryAfterSeconds === null && headerRetryAfter) {
      const parsed = Number(headerRetryAfter.trim());
      if (Number.isFinite(parsed) && parsed >= 0) {
        retryAfterSeconds = Math.ceil(parsed);
      }
    }
    return {
      ok: false,
      code: errPayload?.code ?? 'REQUEST_FAILED',
      error: errPayload?.error ?? `Request failed (HTTP ${response.status}).`,
      status: response.status,
      retryAfterSeconds,
      diagnostics: errPayload?.diagnostics ?? null,
    };
  }

  return { ok: true, data: payload as T };
}

function buildNetworkErrorMessage(): string {
  const baseUrl = getConfiguredBackendBaseUrl();
  return baseUrl
    ? `Unable to reach the configured OpenSky backend at ${baseUrl}. Confirm Flask is running and CORS_ORIGINS allows this app origin.`
    : 'Unable to reach the AeroNexus backend API.';
}

export async function fetchOpenSkyAuthStatus(): Promise<
  OpenSkyResult<{ ok: true; status: OpenSkyAuthStatus }>
> {
  try {
    const response = await fetch(resolveOpenSkyApiUrl('/api/opensky/status'), {
      method: 'GET',
      headers: buildOpenSkyHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    return parseJsonResponse<{ ok: true; status: OpenSkyAuthStatus }>(response);
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: buildNetworkErrorMessage(),
      status: 0,
      retryAfterSeconds: null,
      diagnostics: null,
    };
  }
}

export type OpenSkyReadinessStatus = 'PASS' | 'WARN' | 'FAIL' | 'PENDING_LOCAL';

export interface OpenSkyReadinessCheck {
  id: string;
  label: string;
  status: OpenSkyReadinessStatus;
  scope: 'implementation' | 'configuration' | 'live' | 'frontend';
  detail: string;
}

export interface OpenSkyReadinessResponse {
  ok: true;
  backend: 'express' | 'flask' | string;
  checks: OpenSkyReadinessCheck[];
}

export async function fetchOpenSkyReadiness(): Promise<
  OpenSkyResult<OpenSkyReadinessResponse>
> {
  try {
    const response = await fetch(resolveOpenSkyApiUrl('/api/opensky/readiness'), {
      method: 'GET',
      headers: buildOpenSkyHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    return parseJsonResponse<OpenSkyReadinessResponse>(response);
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: buildNetworkErrorMessage(),
      status: 0,
      retryAfterSeconds: null,
      diagnostics: null,
    };
  }
}

export function runClientSideSecurityChecks(): OpenSkyReadinessCheck[] {
  const checks: OpenSkyReadinessCheck[] = [];

  const acceptsEmpty = validateBackendBaseUrl('').ok;
  const acceptsFlask = validateBackendBaseUrl('http://127.0.0.1:5000/').ok;
  const blocksJs = !validateBackendBaseUrl('javascript:alert(1)').ok;
  const blocksCreds = !validateBackendBaseUrl('http://user:pass@127.0.0.1:5000').ok;
  const blocksQuery = !validateBackendBaseUrl('http://127.0.0.1:5000?x=1').ok;
  const urlGuardOk = acceptsEmpty && acceptsFlask && blocksJs && blocksCreds && blocksQuery;

  checks.push({
    id: 'frontend_url_validation',
    label: 'Backend URL validator rejects unsafe inputs',
    status: urlGuardOk ? 'PASS' : 'FAIL',
    scope: 'frontend',
    detail: urlGuardOk
      ? 'Allows same-origin or valid http(s) URLs; blocks javascript:, embedded credentials, and query strings.'
      : 'One or more backend URL validation assertions failed.',
  });

  let storageClean = true;
  let storageNote = 'No OpenSky secret or access token keys found in browser storage.';
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i) ?? '';
        const lower = key.toLowerCase();
        if (
          lower.includes('client_secret') ||
          lower.includes('client_id') ||
          lower.includes('access_token') ||
          lower.includes('opensky_token')
        ) {
          storageClean = false;
          storageNote = `Unexpected secret-like key found in localStorage: ${key}`;
          break;
        }
      }
    }
  } catch {
    storageNote = 'Browser storage check skipped (storage access restricted).';
  }

  checks.push({
    id: 'browser_storage_isolation',
    label: 'No credentials or tokens in browser storage',
    status: storageClean ? 'PASS' : 'FAIL',
    scope: 'frontend',
    detail: storageNote,
  });

  return checks;
}

export async function runOpenSkyDiagnostics(): Promise<
  OpenSkyResult<{ ok: true; diagnostics: OpenSkyDiagnosticsSummary }>
> {
  try {
    const response = await fetch(resolveOpenSkyApiUrl('/api/opensky/diagnostics'), {
      method: 'GET',
      headers: buildOpenSkyHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    return parseJsonResponse<{ ok: true; diagnostics: OpenSkyDiagnosticsSummary }>(
      response
    );
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: buildNetworkErrorMessage(),
      status: 0,
      retryAfterSeconds: null,
      diagnostics: null,
    };
  }
}

export async function testOpenSkyToken(
  forceRefresh = false
): Promise<OpenSkyResult<OpenSkyTokenCheckResponse>> {
  try {
    const response = await fetch(resolveOpenSkyApiUrl('/api/opensky/token-check'), {
      method: 'POST',
      headers: buildOpenSkyHeaders(true, true),
      credentials: 'include',
      cache: 'no-store',
      body: JSON.stringify({ forceRefresh }),
    });
    return parseJsonResponse<OpenSkyTokenCheckResponse>(response);
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: buildNetworkErrorMessage(),
      status: 0,
      retryAfterSeconds: null,
      diagnostics: null,
    };
  }
}

export interface StatesQueryInput {
  lamin?: string;
  lomin?: string;
  lamax?: string;
  lomax?: string;
  icao24?: string;
}

export async function fetchOpenSkyStates(
  query: StatesQueryInput = {},
  options: { allowFallback?: boolean } = {}
): Promise<OpenSkyResult<OpenSkyStatesResponse>> {
  const params = new URLSearchParams();
  if (query.lamin?.trim()) params.set('lamin', query.lamin.trim());
  if (query.lomin?.trim()) params.set('lomin', query.lomin.trim());
  if (query.lamax?.trim()) params.set('lamax', query.lamax.trim());
  if (query.lomax?.trim()) params.set('lomax', query.lomax.trim());
  if (query.icao24?.trim()) params.set('icao24', query.icao24.trim());
  if (options.allowFallback) params.set('allowFallback', 'true');

  const qs = params.toString();
  const path = qs ? `/api/opensky/states?${qs}` : '/api/opensky/states';

  try {
    const response = await fetch(resolveOpenSkyApiUrl(path), {
      method: 'GET',
      headers: buildOpenSkyHeaders(),
      credentials: 'include',
      cache: 'no-store',
    });
    return parseJsonResponse<OpenSkyStatesResponse>(response);
  } catch {
    return {
      ok: false,
      code: 'NETWORK_ERROR',
      error: buildNetworkErrorMessage(),
      status: 0,
      retryAfterSeconds: null,
      diagnostics: null,
    };
  }
}

/**
 * Generates clearly labelled static DEMO fallback aircraft state records for
 * UI verification when live OpenSky connectivity is unavailable.
 * Never call this automatically to mask live failures or present it as live telemetry.
 */
export function createDemoFallbackStates(
  reason = 'OpenSky Network is currently unavailable; displaying operator-requested demo fallback records.'
): OpenSkyStatesResponse {
  const sampleEpoch = Math.floor(Date.now() / 1000);
  const sampleIso = new Date(sampleEpoch * 1000).toISOString();
  const states: OpenSkyAircraftState[] = [
    {
      icao24: 'demo01',
      callsign: 'DEMO101',
      originCountry: 'Demo Data (Not Live)',
      timePosition: sampleEpoch,
      lastContact: sampleEpoch,
      longitude: 8.549,
      latitude: 47.464,
      baroAltitude: 3250,
      onGround: false,
      velocity: 185.2,
      trueTrack: 274,
      verticalRate: -4.5,
      geoAltitude: 3320,
      squawk: '0000',
    },
    {
      icao24: 'demo02',
      callsign: 'DEMO202',
      originCountry: 'Demo Data (Not Live)',
      timePosition: sampleEpoch,
      lastContact: sampleEpoch,
      longitude: -0.454,
      latitude: 51.47,
      baroAltitude: 0,
      onGround: true,
      velocity: 8.4,
      trueTrack: 90,
      verticalRate: 0,
      geoAltitude: 0,
      squawk: '0000',
    },
    {
      icao24: 'demo03',
      callsign: 'DEMO303',
      originCountry: 'Demo Data (Not Live)',
      timePosition: sampleEpoch,
      lastContact: sampleEpoch,
      longitude: 72.865,
      latitude: 19.089,
      baroAltitude: 9800,
      onGround: false,
      velocity: 232.0,
      trueTrack: 312,
      verticalRate: 2.1,
      geoAltitude: 10050,
      squawk: '0000',
    },
  ];

  return {
    ok: true,
    dataSource: 'demo',
    isFallback: true,
    cachedAtIso: sampleIso,
    fallbackReason: reason,
    fallbackErrorCode: 'NETWORK_ERROR',
    time: sampleEpoch,
    timestampIso: sampleIso,
    bbox: null,
    totalStates: states.length,
    returnedCount: states.length,
    truncated: false,
    states,
    diagnostics: null,
  };
}
