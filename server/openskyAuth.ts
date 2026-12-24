/**
 * Server-side OpenSky Network OAuth2 Client Credentials manager.
 *
 * Security invariants:
 * - Reads OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET strictly from server env.
 * - Never returns, logs, or includes credentials or raw access tokens in errors/status/diagnostics.
 * - Enforces HTTPS and official OpenSky host allowlists to prevent SSRF / token leakage.
 * - Caches access tokens in memory only, refreshes proactively before expiry,
 *   deduplicates concurrent refreshes, and retries once after HTTP 401.
 */

import dns from 'node:dns/promises';
import net from 'node:net';

export const OFFICIAL_OPENSKY_TOKEN_URL =
  'https://auth.opensky-network.org/auth/realms/opensky-network/protocol/openid-connect/token';

export const OFFICIAL_OPENSKY_API_BASE_URL = 'https://opensky-network.org/api';

const ALLOWED_TOKEN_HOSTS = new Set<string>(['auth.opensky-network.org']);
const ALLOWED_API_HOSTS = new Set<string>(['opensky-network.org']);

const DEFAULT_EXPIRY_SKEW_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 10_000;
const TCP_PROBE_TIMEOUT_MS = 4_000;
const MAX_STATE_ROWS_RETURNED = 50;

const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 250;
const TRANSIENT_HTTP_STATUSES = new Set<number>([500, 502, 503, 504]);
const PLACEHOLDER_VALUES = new Set<string>([
  'your_opensky_client_id_here',
  'your_opensky_client_secret_here',
  'my_opensky_client_id',
  'my_opensky_client_secret',
  'replace_me',
  'changeme',
]);

export type OpenSkyAuthErrorCode =
  | 'NOT_CONFIGURED'
  | 'INVALID_ENDPOINT'
  | 'INVALID_CREDENTIALS'
  | 'FORBIDDEN'
  | 'INVALID_QUERY'
  | 'TOKEN_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'API_ERROR';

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

export class OpenSkyAuthError extends Error {
  public readonly code: OpenSkyAuthErrorCode;
  public readonly statusCode: number;
  public readonly diagnostics: OpenSkyDiagnosticsSummary | null;
  public readonly retryAfterSeconds: number | null;

  constructor(
    code: OpenSkyAuthErrorCode,
    message: string,
    statusCode: number,
    diagnostics: OpenSkyDiagnosticsSummary | null = null,
    retryAfterSeconds: number | null = null
  ) {
    super(message);
    this.name = 'OpenSkyAuthError';
    this.code = code;
    this.statusCode = statusCode;
    this.diagnostics = diagnostics;
    this.retryAfterSeconds = retryAfterSeconds;
  }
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

export interface OpenSkyTokenCheckResult {
  ok: true;
  tokenType: string;
  expiresAt: string;
  expiresInSeconds: number;
  refreshed: boolean;
  diagnostics: OpenSkyDiagnosticsSummary;
}

export interface OpenSkyStatesQuery {
  icao24?: string[];
  lamin?: number;
  lomin?: number;
  lamax?: number;
  lomax?: number;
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
  dataSource: 'live' | 'cached';
  isFallback: boolean;
  cachedAtIso: string | null;
  fallbackReason: string | null;
  fallbackErrorCode: OpenSkyAuthErrorCode | null;
  time: number | null;
  timestampIso: string | null;
  bbox: OpenSkyBoundingBox | null;
  totalStates: number;
  returnedCount: number;
  truncated: boolean;
  states: OpenSkyAircraftState[];
  diagnostics: OpenSkyDiagnosticsSummary;
}

interface CachedToken {
  accessToken: string;
  tokenType: string;
  expiresAtMs: number;
  refreshAtMs: number;
}

interface CachedStatesSnapshot {
  cachedAtIso: string;
  time: number | null;
  timestampIso: string | null;
  bbox: OpenSkyBoundingBox | null;
  totalStates: number;
  returnedCount: number;
  truncated: boolean;
  states: OpenSkyAircraftState[];
}

export interface OpenSkyOAuthClientOptions {
  clientId?: string;
  clientSecret?: string;
  tokenUrl?: string;
  apiBaseUrl?: string;
  expirySkewMs?: number;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  fetchImpl?: typeof fetch;
  nowFn?: () => number;
  skipNetworkProbes?: boolean;
}

interface ValidatedEndpoints {
  tokenUrl: string;
  apiBaseUrl: string;
  endpointValid: boolean;
}

function isProxyConfigured(): boolean {
  return Boolean(
    process.env.HTTPS_PROXY?.trim() ||
      process.env.https_proxy?.trim() ||
      process.env.HTTP_PROXY?.trim() ||
      process.env.http_proxy?.trim()
  );
}

function validateAllowedUrl(
  rawUrl: string,
  allowedHosts: Set<string>,
  label: string
): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new OpenSkyAuthError(
      'INVALID_ENDPOINT',
      `Invalid ${label} configuration.`,
      500
    );
  }

  if (parsed.protocol !== 'https:' || !allowedHosts.has(parsed.hostname)) {
    throw new OpenSkyAuthError(
      'INVALID_ENDPOINT',
      `${label} must use HTTPS on an official OpenSky host.`,
      500
    );
  }

  if (parsed.username || parsed.password) {
    throw new OpenSkyAuthError(
      'INVALID_ENDPOINT',
      `${label} must not embed credentials in the URL.`,
      500
    );
  }

  return parsed;
}

function redactPotentialSecrets(message: string, secrets: string[]): string {
  let safe = message;
  for (const secret of secrets) {
    if (secret && secret.length >= 4) {
      safe = safe.split(secret).join('[REDACTED]');
    }
  }
  return safe;
}

function mapCauseCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const errObj = error as { code?: unknown; cause?: unknown };
  if (typeof errObj.code === 'string' && errObj.code) return errObj.code;
  if (errObj.cause && typeof errObj.cause === 'object') {
    const causeCode = (errObj.cause as { code?: unknown }).code;
    if (typeof causeCode === 'string' && causeCode) return causeCode;
  }
  return null;
}

function createBaseStages(route: string): OpenSkyDiagnosticStage[] {
  return [
    {
      id: 'backend_reached',
      label: 'Backend endpoint reached',
      status: 'PASS',
      elapsedMs: 0,
      httpStatus: null,
      errorCategory: null,
      detail: `Server route ${route} executed.`,
    },
    {
      id: 'dns_network',
      label: 'DNS / network connection established',
      status: 'SKIPPED',
      elapsedMs: 0,
      httpStatus: null,
      errorCategory: null,
      detail: 'Not executed.',
    },
    {
      id: 'oauth_contacted',
      label: 'OAuth2 token endpoint contacted',
      status: 'SKIPPED',
      elapsedMs: 0,
      httpStatus: null,
      errorCategory: null,
      detail: 'Not executed.',
    },
    {
      id: 'oauth_response',
      label: 'OAuth2 response received',
      status: 'SKIPPED',
      elapsedMs: 0,
      httpStatus: null,
      errorCategory: null,
      detail: 'Not executed.',
    },
    {
      id: 'api_contacted',
      label: 'OpenSky API endpoint contacted',
      status: 'SKIPPED',
      elapsedMs: 0,
      httpStatus: null,
      errorCategory: null,
      detail: 'Not executed.',
    },
    {
      id: 'api_response',
      label: 'OpenSky API response received',
      status: 'SKIPPED',
      elapsedMs: 0,
      httpStatus: null,
      errorCategory: null,
      detail: 'Not executed.',
    },
  ];
}

function updateStage(
  stages: OpenSkyDiagnosticStage[],
  id: OpenSkyDiagnosticStageId,
  patch: Partial<Omit<OpenSkyDiagnosticStage, 'id' | 'label'>>
): void {
  const stage = stages.find((s) => s.id === id);
  if (!stage) return;
  Object.assign(stage, patch);
}

function buildDiagnosticsSummary(
  route: string,
  startedAtIso: string,
  startedAtMs: number,
  nowFn: () => number,
  stages: OpenSkyDiagnosticStage[],
  rootCauseCategory: OpenSkyDiagnosticsSummary['rootCauseCategory']
): OpenSkyDiagnosticsSummary {
  return {
    route,
    startedAt: startedAtIso,
    totalElapsedMs: Math.max(0, nowFn() - startedAtMs),
    proxyConfigured: isProxyConfigured(),
    rootCauseCategory,
    stages,
  };
}

function mapErrorCodeToRootCause(
  code: OpenSkyAuthErrorCode
): OpenSkyDiagnosticsSummary['rootCauseCategory'] {
  switch (code) {
    case 'NOT_CONFIGURED':
      return 'NOT_CONFIGURED';
    case 'INVALID_ENDPOINT':
      return 'INVALID_ENDPOINT';
    case 'INVALID_CREDENTIALS':
      return 'INVALID_CREDENTIALS';
    case 'FORBIDDEN':
      return 'FORBIDDEN';
    case 'RATE_LIMITED':
      return 'RATE_LIMITED';
    case 'TIMEOUT':
      return 'TIMEOUT';
    case 'NETWORK_ERROR':
      return 'NETWORK_OR_HOST_UNREACHABLE';
    default:
      return 'UPSTREAM_ERROR';
  }
}

function parseRetryAfterSeconds(response: Response): number | null {
  const raw = response.headers.get('retry-after');
  if (!raw) return null;
  const parsed = Number(raw.trim());
  if (Number.isFinite(parsed) && parsed > 0) {
    return Math.min(3600, Math.ceil(parsed));
  }
  return null;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function probeDns(hostname: string): Promise<{
  ok: boolean;
  elapsedMs: number;
  families: string[];
  errorCode: string | null;
  detail: string;
}> {
  const t0 = Date.now();
  try {
    const records = await dns.lookup(hostname, { all: true });
    const elapsedMs = Date.now() - t0;
    const families = Array.from(
      new Set(records.map((r) => (r.family === 6 ? 'IPv6' : 'IPv4')))
    );
    return {
      ok: true,
      elapsedMs,
      families,
      errorCode: null,
      detail: `Resolved ${hostname} (${records.length} record${records.length === 1 ? '' : 's'}: ${families.join(', ')}).`,
    };
  } catch (error) {
    const elapsedMs = Date.now() - t0;
    const code = mapCauseCode(error) ?? 'DNS_ERROR';
    return {
      ok: false,
      elapsedMs,
      families: [],
      errorCode: code,
      detail: `DNS lookup failed for ${hostname} (${code}).`,
    };
  }
}

function probeTcpPort(host: string, port: number, timeoutMs: number): Promise<{
  ok: boolean;
  elapsedMs: number;
  errorCode: string | null;
  detail: string;
}> {
  return new Promise((resolve) => {
    const t0 = Date.now();
    let settled = false;
    const socket = net.createConnection({ host, port });

    const finish = (
      ok: boolean,
      errorCode: string | null,
      detail: string
    ) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve({ ok, elapsedMs: Date.now() - t0, errorCode, detail });
    };

    socket.setTimeout(timeoutMs);
    socket.on('connect', () => {
      finish(true, null, `Direct TCP connection to ${host}:${port} succeeded.`);
    });
    socket.on('timeout', () => {
      finish(
        false,
        'TCP_TIMEOUT',
        `Direct TCP connection to ${host}:${port} timed out after ${timeoutMs}ms.`
      );
    });
    socket.on('error', (error) => {
      const code = mapCauseCode(error) ?? 'TCP_ERROR';
      finish(false, code, `Direct TCP connection to ${host}:${port} failed (${code}).`);
    });
  });
}

function logSafeSummary(summary: OpenSkyDiagnosticsSummary, httpStatus: number): void {
  const stageSummary = summary.stages
    .map((s) => `${s.id}=${s.status}(${s.elapsedMs}ms${s.httpStatus ? `,${s.httpStatus}` : ''}${s.errorCategory ? `,${s.errorCategory}` : ''})`)
    .join(' ');
  console.log(
    `[opensky] ${summary.route} status=${httpStatus} cause=${summary.rootCauseCategory} total=${summary.totalElapsedMs}ms proxy=${summary.proxyConfigured} ${stageSummary}`
  );
}

export function validateStatesQuery(
  rawQuery: Record<string, unknown>
): OpenSkyStatesQuery {
  const result: OpenSkyStatesQuery = {};

  const parseBoundedNumber = (
    key: 'lamin' | 'lomin' | 'lamax' | 'lomax',
    min: number,
    max: number
  ): number | undefined => {
    const raw = rawQuery[key];
    if (raw === undefined || raw === null || raw === '') {
      return undefined;
    }
    if (typeof raw !== 'string' && typeof raw !== 'number') {
      throw new OpenSkyAuthError(
        'INVALID_QUERY',
        `Query parameter "${key}" must be a valid number.`,
        400
      );
    }
    const text = String(raw).trim();
    if (!text) return undefined;
    const num = Number(text);
    if (!Number.isFinite(num) || num < min || num > max) {
      throw new OpenSkyAuthError(
        'INVALID_QUERY',
        `Query parameter "${key}" must be between ${min} and ${max}.`,
        400
      );
    }
    return num;
  };

  result.lamin = parseBoundedNumber('lamin', -90, 90);
  result.lamax = parseBoundedNumber('lamax', -90, 90);
  result.lomin = parseBoundedNumber('lomin', -180, 180);
  result.lomax = parseBoundedNumber('lomax', -180, 180);

  const bboxFields = [result.lamin, result.lomin, result.lamax, result.lomax];
  const presentBboxCount = bboxFields.filter((v) => v !== undefined).length;
  if (presentBboxCount > 0 && presentBboxCount < 4) {
    throw new OpenSkyAuthError(
      'INVALID_QUERY',
      'Provide all four bounding box parameters (lamin, lomin, lamax, lomax) or none.',
      400
    );
  }
  if (
    result.lamin !== undefined &&
    result.lamax !== undefined &&
    result.lamin >= result.lamax
  ) {
    throw new OpenSkyAuthError(
      'INVALID_QUERY',
      'Parameter "lamin" must be strictly less than "lamax".',
      400
    );
  }
  if (
    result.lomin !== undefined &&
    result.lomax !== undefined &&
    result.lomin >= result.lomax
  ) {
    throw new OpenSkyAuthError(
      'INVALID_QUERY',
      'Parameter "lomin" must be strictly less than "lomax".',
      400
    );
  }

  const rawIcao = rawQuery.icao24;
  if (rawIcao !== undefined && rawIcao !== null && rawIcao !== '') {
    const rawList = Array.isArray(rawIcao)
      ? rawIcao
      : String(rawIcao)
          .split(',')
          .map((item) => item.trim());
    const cleaned = rawList
      .map((item) => String(item).trim().toLowerCase())
      .filter((item) => item.length > 0);
    if (cleaned.length > 10) {
      throw new OpenSkyAuthError(
        'INVALID_QUERY',
        'A maximum of 10 ICAO24 transponder codes can be requested at once.',
        400
      );
    }
    for (const code of cleaned) {
      if (!/^[0-9a-f]{6}$/.test(code)) {
        throw new OpenSkyAuthError(
          'INVALID_QUERY',
          'Each ICAO24 code must be a 6-character hexadecimal string.',
          400
        );
      }
    }
    if (cleaned.length > 0) {
      result.icao24 = cleaned;
    }
  }

  return result;
}

export function mapStateRow(row: unknown): OpenSkyAircraftState | null {
  if (!Array.isArray(row) || row.length < 11) {
    return null;
  }
  const asNullableNumber = (v: unknown): number | null =>
    typeof v === 'number' && Number.isFinite(v) ? v : null;
  const asNullableString = (v: unknown): string | null => {
    if (typeof v !== 'string') return null;
    const trimmed = v.trim();
    return trimmed.length > 0 ? trimmed : null;
  };
  const icao24 = typeof row[0] === 'string' ? row[0].trim().toLowerCase() : '';
  const originCountry = asNullableString(row[2]) ?? 'Unknown';

  return {
    icao24,
    callsign: asNullableString(row[1]),
    originCountry,
    timePosition: asNullableNumber(row[3]),
    lastContact: asNullableNumber(row[4]),
    longitude: asNullableNumber(row[5]),
    latitude: asNullableNumber(row[6]),
    baroAltitude: asNullableNumber(row[7]),
    onGround: typeof row[8] === 'boolean' ? row[8] : null,
    velocity: asNullableNumber(row[9]),
    trueTrack: asNullableNumber(row[10]),
    verticalRate: asNullableNumber(row[11]),
    geoAltitude: asNullableNumber(row[13]),
    squawk: asNullableString(row[14]),
  };
}

export class OpenSkyOAuthClient {
  private readonly explicitClientId: string | undefined;
  private readonly explicitClientSecret: string | undefined;
  private readonly explicitTokenUrl: string | undefined;
  private readonly explicitApiBaseUrl: string | undefined;
  private readonly expirySkewMs: number;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly sleepFn: (ms: number) => Promise<void>;
  private readonly fetchImpl: typeof fetch;
  private readonly nowFn: () => number;
  private readonly skipNetworkProbes: boolean;

  private cachedToken: CachedToken | null = null;
  private lastLiveStatesSnapshot: CachedStatesSnapshot | null = null;
  private inFlightTokenPromise: Promise<{
    token: CachedToken;
    refreshed: boolean;
    elapsedMs: number;
    httpStatus: number;
  }> | null = null;

  constructor(options: OpenSkyOAuthClientOptions = {}) {
    this.explicitClientId = options.clientId;
    this.explicitClientSecret = options.clientSecret;
    this.explicitTokenUrl = options.tokenUrl;
    this.explicitApiBaseUrl = options.apiBaseUrl;
    this.expirySkewMs = options.expirySkewMs ?? DEFAULT_EXPIRY_SKEW_MS;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = Math.max(0, Math.min(3, options.maxRetries ?? DEFAULT_MAX_RETRIES));
    this.retryDelayMs = Math.max(0, options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS);
    this.sleepFn = options.sleepFn ?? defaultSleep;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.nowFn = options.nowFn ?? (() => Date.now());
    // Skip real DNS/TCP probes automatically when unit tests inject a mock fetchImpl.
    this.skipNetworkProbes = options.skipNetworkProbes ?? Boolean(options.fetchImpl);
  }

  private async executeWithRetry(
    operation: () => Promise<{ response: Response; elapsedMs: number }>
  ): Promise<{ response: Response; elapsedMs: number; attempts: number }> {
    let totalElapsedMs = 0;
    let attempt = 0;

    while (true) {
      attempt += 1;
      try {
        const result = await operation();
        totalElapsedMs += result.elapsedMs;
        if (
          TRANSIENT_HTTP_STATUSES.has(result.response.status) &&
          attempt <= this.maxRetries
        ) {
          const delay = this.retryDelayMs * 2 ** (attempt - 1);
          if (delay > 0) await this.sleepFn(delay);
          continue;
        }
        return {
          response: result.response,
          elapsedMs: totalElapsedMs,
          attempts: attempt,
        };
      } catch (error) {
        const isTransientNetwork =
          error instanceof OpenSkyAuthError && error.code === 'NETWORK_ERROR';
        if (isTransientNetwork && attempt <= this.maxRetries) {
          const delay = this.retryDelayMs * 2 ** (attempt - 1);
          if (delay > 0) await this.sleepFn(delay);
          continue;
        }
        throw error;
      }
    }
  }

  private getCredentials(): { clientId: string; clientSecret: string } {
    const rawId = (this.explicitClientId ?? process.env.OPENSKY_CLIENT_ID ?? '').trim();
    const rawSecret = (
      this.explicitClientSecret ??
      process.env.OPENSKY_CLIENT_SECRET ??
      ''
    ).trim();
    const clientId = PLACEHOLDER_VALUES.has(rawId.toLowerCase()) ? '' : rawId;
    const clientSecret = PLACEHOLDER_VALUES.has(rawSecret.toLowerCase()) ? '' : rawSecret;
    return { clientId, clientSecret };
  }

  private getEndpoints(): ValidatedEndpoints {
    const tokenUrl = (
      this.explicitTokenUrl ??
      process.env.OPENSKY_TOKEN_URL ??
      OFFICIAL_OPENSKY_TOKEN_URL
    ).trim();
    const apiBaseUrl = (
      this.explicitApiBaseUrl ??
      process.env.OPENSKY_API_BASE_URL ??
      OFFICIAL_OPENSKY_API_BASE_URL
    )
      .trim()
      .replace(/\/+$/, '');

    try {
      validateAllowedUrl(tokenUrl, ALLOWED_TOKEN_HOSTS, 'OpenSky token endpoint');
      validateAllowedUrl(apiBaseUrl, ALLOWED_API_HOSTS, 'OpenSky API base URL');
      return { tokenUrl, apiBaseUrl, endpointValid: true };
    } catch {
      return {
        tokenUrl: OFFICIAL_OPENSKY_TOKEN_URL,
        apiBaseUrl: OFFICIAL_OPENSKY_API_BASE_URL,
        endpointValid: false,
      };
    }
  }

  private isTokenUsable(token: CachedToken | null): token is CachedToken {
    if (!token) return false;
    return this.nowFn() < token.refreshAtMs;
  }

  public invalidateToken(): void {
    this.cachedToken = null;
  }

  public getAuthStatus(): OpenSkyAuthStatus {
    const { clientId, clientSecret } = this.getCredentials();
    const endpoints = this.getEndpoints();
    const token = this.cachedToken;
    const now = this.nowFn();
    const tokenValid = this.isTokenUsable(token);

    return {
      configured: clientId.length > 0 && clientSecret.length > 0,
      clientIdConfigured: clientId.length > 0,
      clientSecretConfigured: clientSecret.length > 0,
      tokenCached: token !== null,
      tokenValid,
      expiresAt: token ? new Date(token.expiresAtMs).toISOString() : null,
      expiresInSeconds: token ? Math.max(0, Math.floor((token.expiresAtMs - now) / 1000)) : null,
      tokenEndpoint: endpoints.tokenUrl,
      apiBaseUrl: endpoints.apiBaseUrl,
      endpointValid: endpoints.endpointValid,
      proxyConfigured: isProxyConfigured(),
      hasCachedStatesSnapshot: this.lastLiveStatesSnapshot !== null,
      cachedStatesAtIso: this.lastLiveStatesSnapshot?.cachedAtIso ?? null,
    };
  }

  private async fetchWithTimeout(
    url: string,
    init: RequestInit,
    secretsToRedact: string[],
    timeoutMs: number = this.timeoutMs
  ): Promise<{ response: Response; elapsedMs: number }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const t0 = this.nowFn();

    try {
      const response = await this.fetchImpl(url, {
        ...init,
        signal: controller.signal,
      });
      return { response, elapsedMs: Math.max(0, this.nowFn() - t0) };
    } catch (error) {
      const elapsedMs = Math.max(0, this.nowFn() - t0);
      if (error instanceof Error && error.name === 'AbortError') {
        throw new OpenSkyAuthError(
          'TIMEOUT',
          `OpenSky request timed out after ${elapsedMs}ms before receiving a response.`,
          504
        );
      }
      const causeCode = mapCauseCode(error);
      const rawMessage = error instanceof Error ? error.message : 'Network error';
      const safeDetail = redactPotentialSecrets(rawMessage, secretsToRedact);
      const suffix = causeCode ? ` [${causeCode}]` : '';
      throw new OpenSkyAuthError(
        'NETWORK_ERROR',
        `Unable to reach OpenSky Network service (${safeDetail})${suffix}.`,
        502
      );
    } finally {
      clearTimeout(timer);
    }
  }

  private async requestNewToken(): Promise<{
    token: CachedToken;
    refreshed: boolean;
    elapsedMs: number;
    httpStatus: number;
  }> {
    const { clientId, clientSecret } = this.getCredentials();
    if (!clientId || !clientSecret) {
      throw new OpenSkyAuthError(
        'NOT_CONFIGURED',
        'OpenSky OAuth2 credentials are not configured on the server. Set OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET.',
        503
      );
    }

    const tokenUrlRaw = (
      this.explicitTokenUrl ??
      process.env.OPENSKY_TOKEN_URL ??
      OFFICIAL_OPENSKY_TOKEN_URL
    ).trim();
    const tokenUrl = validateAllowedUrl(
      tokenUrlRaw,
      ALLOWED_TOKEN_HOSTS,
      'OpenSky token endpoint'
    );

    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    });

    const { response, elapsedMs } = await this.executeWithRetry(() =>
      this.fetchWithTimeout(
        tokenUrl.toString(),
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Accept: 'application/json',
          },
          body: body.toString(),
        },
        [clientId, clientSecret]
      )
    );

    let payload: Record<string, unknown> | null = null;
    try {
      const parsed: unknown = await response.json();
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      payload = null;
    }

    if (!response.ok) {
      this.cachedToken = null;
      const oauthError =
        typeof payload?.error === 'string' ? payload.error.toLowerCase() : '';

      if (
        response.status === 401 ||
        oauthError === 'invalid_client' ||
        oauthError === 'unauthorized_client'
      ) {
        throw new OpenSkyAuthError(
          'INVALID_CREDENTIALS',
          'OpenSky rejected the configured OAuth2 client credentials. Verify OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET.',
          401
        );
      }

      if (response.status === 403) {
        throw new OpenSkyAuthError(
          'FORBIDDEN',
          'OpenSky denied access to the OAuth2 token endpoint (HTTP 403). Check your OpenSky client permissions.',
          403
        );
      }

      if (response.status === 429) {
        const retryAfter = parseRetryAfterSeconds(response);
        const hint = retryAfter ? ` Retry after ${retryAfter}s.` : ' Retry after a short wait.';
        throw new OpenSkyAuthError(
          'RATE_LIMITED',
          `OpenSky token endpoint rate limit reached.${hint}`,
          429,
          null,
          retryAfter
        );
      }

      throw new OpenSkyAuthError(
        'TOKEN_ERROR',
        `OpenSky OAuth2 token request failed (HTTP ${response.status}).`,
        502
      );
    }

    const accessToken =
      typeof payload?.access_token === 'string' ? payload.access_token.trim() : '';
    const tokenType =
      typeof payload?.token_type === 'string' && payload.token_type.trim()
        ? payload.token_type.trim()
        : 'Bearer';
    const rawExpiresIn = Number(payload?.expires_in);
    const expiresInSeconds =
      Number.isFinite(rawExpiresIn) && rawExpiresIn > 0 ? rawExpiresIn : 1800;

    if (!accessToken) {
      this.cachedToken = null;
      throw new OpenSkyAuthError(
        'TOKEN_ERROR',
        'OpenSky token endpoint returned a response without a valid access token.',
        502
      );
    }

    const now = this.nowFn();
    const ttlMs = expiresInSeconds * 1000;
    const effectiveSkewMs = Math.min(this.expirySkewMs, Math.floor(ttlMs / 2));

    const token: CachedToken = {
      accessToken,
      tokenType,
      expiresAtMs: now + ttlMs,
      refreshAtMs: now + Math.max(1_000, ttlMs - effectiveSkewMs),
    };

    this.cachedToken = token;
    return { token, refreshed: true, elapsedMs, httpStatus: response.status };
  }

  private async getTokenEntry(options: { forceRefresh?: boolean } = {}): Promise<{
    token: CachedToken;
    refreshed: boolean;
    elapsedMs: number;
    httpStatus: number;
  }> {
    if (!options.forceRefresh && this.isTokenUsable(this.cachedToken)) {
      return {
        token: this.cachedToken,
        refreshed: false,
        elapsedMs: 0,
        httpStatus: 200,
      };
    }

    if (this.inFlightTokenPromise) {
      return this.inFlightTokenPromise;
    }

    this.inFlightTokenPromise = this.requestNewToken().finally(() => {
      this.inFlightTokenPromise = null;
    });

    return this.inFlightTokenPromise;
  }

  public async getAccessToken(options: { forceRefresh?: boolean } = {}): Promise<string> {
    const entry = await this.getTokenEntry(options);
    return entry.token.accessToken;
  }

  private async recordDnsStage(
    stages: OpenSkyDiagnosticStage[],
    hostname: string
  ): Promise<boolean> {
    if (this.skipNetworkProbes) {
      updateStage(stages, 'dns_network', {
        status: 'PASS',
        elapsedMs: 0,
        detail: `Network probe bypassed for mocked fetch (${hostname}).`,
      });
      return true;
    }

    const dnsResult = await probeDns(hostname);
    if (!dnsResult.ok) {
      updateStage(stages, 'dns_network', {
        status: 'FAIL',
        elapsedMs: dnsResult.elapsedMs,
        errorCategory: dnsResult.errorCode,
        detail: dnsResult.detail,
      });
      return false;
    }

    const proxyNote = isProxyConfigured() ? ' Outbound HTTP/HTTPS proxy detected.' : ' Direct egress mode.';
    updateStage(stages, 'dns_network', {
      status: 'PASS',
      elapsedMs: dnsResult.elapsedMs,
      errorCategory: null,
      detail: `${dnsResult.detail}${proxyNote}`,
    });
    return true;
  }

  public async checkTokenAcquisition(
    options: { forceRefresh?: boolean } = {}
  ): Promise<OpenSkyTokenCheckResult> {
    const route = 'POST /api/opensky/token-check';
    const startedAtMs = this.nowFn();
    const startedAtIso = new Date(startedAtMs).toISOString();
    const stages = createBaseStages(route);

    const endpoints = this.getEndpoints();
    if (!endpoints.endpointValid) {
      updateStage(stages, 'dns_network', {
        status: 'FAIL',
        errorCategory: 'INVALID_ENDPOINT',
        detail: 'Configured OpenSky endpoint failed HTTPS host allowlist validation.',
      });
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        'INVALID_ENDPOINT'
      );
      logSafeSummary(summary, 500);
      throw new OpenSkyAuthError(
        'INVALID_ENDPOINT',
        'OpenSky token endpoint must use HTTPS on an official OpenSky host.',
        500,
        summary
      );
    }

    const { clientId, clientSecret } = this.getCredentials();
    if (!clientId || !clientSecret) {
      updateStage(stages, 'oauth_contacted', {
        status: 'SKIPPED',
        errorCategory: 'NOT_CONFIGURED',
        detail: 'Skipped because OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET are not set.',
      });
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        'NOT_CONFIGURED'
      );
      logSafeSummary(summary, 503);
      throw new OpenSkyAuthError(
        'NOT_CONFIGURED',
        'OpenSky OAuth2 credentials are not configured on the server. Set OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET.',
        503,
        summary
      );
    }

    const tokenHost = new URL(endpoints.tokenUrl).hostname;
    const dnsOk = await this.recordDnsStage(stages, tokenHost);
    if (!dnsOk) {
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        'DNS_FAILURE'
      );
      logSafeSummary(summary, 502);
      throw new OpenSkyAuthError(
        'NETWORK_ERROR',
        `Unable to resolve ${tokenHost} via DNS.`,
        502,
        summary
      );
    }

    const usingCached = !options.forceRefresh && this.isTokenUsable(this.cachedToken);
    updateStage(stages, 'oauth_contacted', {
      status: usingCached ? 'SKIPPED' : 'PASS',
      elapsedMs: 0,
      detail: usingCached
        ? 'Skipped outbound POST; valid token already cached in server memory.'
        : `Initiated OAuth2 client_credentials POST to ${tokenHost}.`,
    });

    const tokenStartMs = this.nowFn();
    try {
      const { token, refreshed, elapsedMs, httpStatus } = await this.getTokenEntry(options);
      updateStage(stages, 'oauth_response', {
        status: 'PASS',
        elapsedMs,
        httpStatus: refreshed ? httpStatus : null,
        errorCategory: null,
        detail: refreshed
          ? `Received valid ${token.tokenType} access token from OpenSky.`
          : 'Reused valid cached OAuth2 access token.',
      });
      updateStage(stages, 'api_contacted', {
        status: 'SKIPPED',
        detail: 'Not invoked by token-check endpoint.',
      });
      updateStage(stages, 'api_response', {
        status: 'SKIPPED',
        detail: 'Not invoked by token-check endpoint.',
      });

      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        'NONE'
      );
      logSafeSummary(summary, 200);

      const now = this.nowFn();
      return {
        ok: true,
        tokenType: token.tokenType,
        expiresAt: new Date(token.expiresAtMs).toISOString(),
        expiresInSeconds: Math.max(0, Math.floor((token.expiresAtMs - now) / 1000)),
        refreshed,
        diagnostics: summary,
      };
    } catch (error) {
      const elapsedMs = Math.max(0, this.nowFn() - tokenStartMs);
      const authErr =
        error instanceof OpenSkyAuthError
          ? error
          : new OpenSkyAuthError(
              'TOKEN_ERROR',
              'Unexpected failure during OpenSky OAuth2 token exchange.',
              502
            );
      updateStage(stages, 'oauth_response', {
        status: 'FAIL',
        elapsedMs,
        httpStatus: authErr.statusCode === 401 ? 401 : authErr.statusCode === 429 ? 429 : null,
        errorCategory: authErr.code,
        detail: authErr.message,
      });
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        mapErrorCodeToRootCause(authErr.code)
      );
      logSafeSummary(summary, authErr.statusCode);
      throw new OpenSkyAuthError(
        authErr.code,
        authErr.message,
        authErr.statusCode,
        summary
      );
    }
  }

  public async requestJson<T>(
    apiPath: string,
    query?: URLSearchParams,
    stages?: OpenSkyDiagnosticStage[]
  ): Promise<{ data: T; httpStatus: number; apiElapsedMs: number }> {
    if (!apiPath.startsWith('/') || apiPath.startsWith('//') || apiPath.includes('..')) {
      throw new OpenSkyAuthError(
        'INVALID_ENDPOINT',
        'OpenSky API path must be a safe relative path.',
        400
      );
    }

    const baseRaw = (
      this.explicitApiBaseUrl ??
      process.env.OPENSKY_API_BASE_URL ??
      OFFICIAL_OPENSKY_API_BASE_URL
    )
      .trim()
      .replace(/\/+$/, '');
    const baseUrl = validateAllowedUrl(
      baseRaw,
      ALLOWED_API_HOSTS,
      'OpenSky API base URL'
    );

    const targetUrl = new URL(`${baseUrl.pathname}${apiPath}`, baseUrl.origin);
    if (query) {
      targetUrl.search = query.toString();
    }
    validateAllowedUrl(targetUrl.toString(), ALLOWED_API_HOSTS, 'OpenSky API URL');

    const { clientId, clientSecret } = this.getCredentials();

    const executeRequest = async (accessToken: string) =>
      this.fetchWithTimeout(
        targetUrl.toString(),
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            Accept: 'application/json',
          },
        },
        [clientId, clientSecret, accessToken]
      );

    const usingCached = this.isTokenUsable(this.cachedToken);
    if (stages) {
      const tokenHost = new URL(this.getEndpoints().tokenUrl).hostname;
      updateStage(stages, 'oauth_contacted', {
        status: usingCached ? 'SKIPPED' : 'PASS',
        detail: usingCached
          ? 'Reused valid cached OAuth2 token from server memory.'
          : `Initiated OAuth2 client_credentials POST to ${tokenHost}.`,
      });
    }

    const tokenT0 = this.nowFn();
    let accessToken: string;
    try {
      const entry = await this.getTokenEntry();
      accessToken = entry.token.accessToken;
      if (stages) {
        updateStage(stages, 'oauth_response', {
          status: 'PASS',
          elapsedMs: entry.elapsedMs,
          httpStatus: entry.refreshed ? entry.httpStatus : null,
          detail: entry.refreshed
            ? 'Received valid Bearer access token from OpenSky.'
            : 'Reused valid cached OAuth2 access token.',
        });
      }
    } catch (error) {
      if (stages) {
        const authErr =
          error instanceof OpenSkyAuthError
            ? error
            : new OpenSkyAuthError('TOKEN_ERROR', 'OAuth2 token request failed.', 502);
        updateStage(stages, 'oauth_response', {
          status: 'FAIL',
          elapsedMs: Math.max(0, this.nowFn() - tokenT0),
          httpStatus: authErr.statusCode === 401 ? 401 : authErr.statusCode === 429 ? 429 : null,
          errorCategory: authErr.code,
          detail: authErr.message,
        });
      }
      throw error;
    }

    if (stages) {
      updateStage(stages, 'api_contacted', {
        status: 'PASS',
        elapsedMs: 0,
        detail: `Initiated authenticated GET ${apiPath} on ${targetUrl.hostname}.`,
      });
    }

    const apiT0 = this.nowFn();
    let result: { response: Response; elapsedMs: number; attempts: number };
    try {
      result = await this.executeWithRetry(() => executeRequest(accessToken));
    } catch (error) {
      if (stages) {
        const authErr =
          error instanceof OpenSkyAuthError
            ? error
            : new OpenSkyAuthError('NETWORK_ERROR', 'OpenSky API request failed.', 502);
        updateStage(stages, 'api_response', {
          status: 'FAIL',
          elapsedMs: Math.max(0, this.nowFn() - apiT0),
          errorCategory: authErr.code,
          detail: authErr.message,
        });
      }
      throw error;
    }

    let { response } = result;
    let totalApiElapsedMs = result.elapsedMs;

    // Retry once on 401 by invalidating the cached token and re-authenticating.
    if (response.status === 401) {
      this.invalidateToken();
      accessToken = await this.getAccessToken({ forceRefresh: true });
      const retryResult = await executeRequest(accessToken);
      response = retryResult.response;
      totalApiElapsedMs += retryResult.elapsedMs;
    }

    if (!response.ok) {
      let err: OpenSkyAuthError;
      if (response.status === 401) {
        this.invalidateToken();
        err = new OpenSkyAuthError(
          'INVALID_CREDENTIALS',
          'OpenSky API rejected the Bearer access token after re-authentication.',
          401
        );
      } else if (response.status === 403) {
        err = new OpenSkyAuthError(
          'FORBIDDEN',
          'OpenSky API denied access (HTTP 403). Verify account permissions or API credit status.',
          403
        );
      } else if (response.status === 429) {
        const retryAfter = parseRetryAfterSeconds(response);
        const hint = retryAfter ? ` Retry after ${retryAfter}s.` : ' Wait before retrying.';
        err = new OpenSkyAuthError(
          'RATE_LIMITED',
          `OpenSky API rate limit exceeded (HTTP 429).${hint}`,
          429,
          null,
          retryAfter
        );
      } else if (response.status >= 500) {
        err = new OpenSkyAuthError(
          'API_ERROR',
          `OpenSky API service is temporarily unavailable (HTTP ${response.status}) after ${result.attempts} attempt(s).`,
          502
        );
      } else {
        err = new OpenSkyAuthError(
          'API_ERROR',
          `OpenSky API request failed (HTTP ${response.status}).`,
          502
        );
      }

      if (stages) {
        updateStage(stages, 'api_response', {
          status: 'FAIL',
          elapsedMs: totalApiElapsedMs,
          httpStatus: response.status,
          errorCategory: err.code,
          detail: err.message,
        });
      }
      throw err;
    }

    try {
      const data = (await response.json()) as T;
      if (stages) {
        updateStage(stages, 'api_response', {
          status: 'PASS',
          elapsedMs: totalApiElapsedMs,
          httpStatus: response.status,
          errorCategory: null,
          detail: `Received valid JSON response from OpenSky ${apiPath}.`,
        });
      }
      return { data, httpStatus: response.status, apiElapsedMs: totalApiElapsedMs };
    } catch {
      const err = new OpenSkyAuthError(
        'API_ERROR',
        'OpenSky API returned an invalid JSON payload.',
        502
      );
      if (stages) {
        updateStage(stages, 'api_response', {
          status: 'FAIL',
          elapsedMs: totalApiElapsedMs,
          httpStatus: response.status,
          errorCategory: err.code,
          detail: err.message,
        });
      }
      throw err;
    }
  }

  public async fetchStates(
    query: OpenSkyStatesQuery = {},
    options: { allowFallback?: boolean } = {}
  ): Promise<OpenSkyStatesResponse> {
    const route = 'GET /api/opensky/states';
    const startedAtMs = this.nowFn();
    const startedAtIso = new Date(startedAtMs).toISOString();
    const stages = createBaseStages(route);

    const endpoints = this.getEndpoints();
    if (!endpoints.endpointValid) {
      updateStage(stages, 'dns_network', {
        status: 'FAIL',
        errorCategory: 'INVALID_ENDPOINT',
        detail: 'Configured OpenSky endpoint failed HTTPS host allowlist validation.',
      });
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        'INVALID_ENDPOINT'
      );
      logSafeSummary(summary, 500);
      throw new OpenSkyAuthError(
        'INVALID_ENDPOINT',
        'OpenSky API base URL must use HTTPS on an official OpenSky host.',
        500,
        summary
      );
    }

    const { clientId, clientSecret } = this.getCredentials();
    if (!clientId || !clientSecret) {
      updateStage(stages, 'oauth_contacted', {
        status: 'SKIPPED',
        errorCategory: 'NOT_CONFIGURED',
        detail: 'Skipped because OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET are not set.',
      });
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        'NOT_CONFIGURED'
      );
      logSafeSummary(summary, 503);
      throw new OpenSkyAuthError(
        'NOT_CONFIGURED',
        'OpenSky OAuth2 credentials are not configured on the server. Set OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET.',
        503,
        summary
      );
    }

    const apiHost = new URL(endpoints.apiBaseUrl).hostname;
    const dnsOk = await this.recordDnsStage(stages, apiHost);
    if (!dnsOk) {
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        'DNS_FAILURE'
      );
      logSafeSummary(summary, 502);
      throw new OpenSkyAuthError(
        'NETWORK_ERROR',
        `Unable to resolve ${apiHost} via DNS.`,
        502,
        summary
      );
    }

    const params = new URLSearchParams();
    if (query.lamin !== undefined && query.lamax !== undefined) {
      params.set('lamin', String(query.lamin));
      params.set('lamax', String(query.lamax));
    }
    if (query.lomin !== undefined && query.lomax !== undefined) {
      params.set('lomin', String(query.lomin));
      params.set('lomax', String(query.lomax));
    }
    if (query.icao24) {
      for (const code of query.icao24) {
        params.append('icao24', code);
      }
    }

    try {
      const { data: raw } = await this.requestJson<{ time?: unknown; states?: unknown }>(
        '/states/all',
        params,
        stages
      );

      const rawStates = Array.isArray(raw?.states) ? raw.states : [];
      const mapped = rawStates
        .slice(0, MAX_STATE_ROWS_RETURNED)
        .map(mapStateRow)
        .filter((item): item is OpenSkyAircraftState => item !== null);

      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        'NONE'
      );
      logSafeSummary(summary, 200);

      const rawTime =
        typeof raw?.time === 'number' && Number.isFinite(raw.time) ? raw.time : null;
      const timestampIso = rawTime !== null ? new Date(rawTime * 1000).toISOString() : null;
      const bbox: OpenSkyBoundingBox | null =
        query.lamin !== undefined &&
        query.lomin !== undefined &&
        query.lamax !== undefined &&
        query.lomax !== undefined
          ? {
              lamin: query.lamin,
              lomin: query.lomin,
              lamax: query.lamax,
              lomax: query.lomax,
            }
          : null;

      this.lastLiveStatesSnapshot = {
        cachedAtIso: new Date(this.nowFn()).toISOString(),
        time: rawTime,
        timestampIso,
        bbox,
        totalStates: rawStates.length,
        returnedCount: mapped.length,
        truncated: rawStates.length > MAX_STATE_ROWS_RETURNED,
        states: mapped,
      };

      return {
        ok: true,
        dataSource: 'live',
        isFallback: false,
        cachedAtIso: null,
        fallbackReason: null,
        fallbackErrorCode: null,
        time: rawTime,
        timestampIso,
        bbox,
        totalStates: rawStates.length,
        returnedCount: mapped.length,
        truncated: rawStates.length > MAX_STATE_ROWS_RETURNED,
        states: mapped,
        diagnostics: summary,
      };
    } catch (error) {
      const authErr =
        error instanceof OpenSkyAuthError
          ? error
          : new OpenSkyAuthError('API_ERROR', 'OpenSky API request failed.', 502);
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        mapErrorCodeToRootCause(authErr.code)
      );
      logSafeSummary(summary, authErr.statusCode);

      if (options.allowFallback && this.lastLiveStatesSnapshot) {
        const snap = this.lastLiveStatesSnapshot;
        return {
          ok: true,
          dataSource: 'cached',
          isFallback: true,
          cachedAtIso: snap.cachedAtIso,
          fallbackReason: authErr.message,
          fallbackErrorCode: authErr.code,
          time: snap.time,
          timestampIso: snap.timestampIso,
          bbox: snap.bbox,
          totalStates: snap.totalStates,
          returnedCount: snap.returnedCount,
          truncated: snap.truncated,
          states: snap.states,
          diagnostics: summary,
        };
      }

      throw new OpenSkyAuthError(
        authErr.code,
        authErr.message,
        authErr.statusCode,
        summary,
        authErr.retryAfterSeconds
      );
    }
  }

  /**
   * Runs a safe, end-to-end staged connectivity diagnostic without exposing any secrets or tokens.
   * Uses a direct TCP probe to port 443 and an unauthenticated OpenID discovery check before
   * attempting real OAuth2 / API calls (only if TCP/HTTPS reachability works).
   */
  public async runDiagnostics(): Promise<OpenSkyDiagnosticsSummary> {
    const route = 'GET /api/opensky/diagnostics';
    const startedAtMs = this.nowFn();
    const startedAtIso = new Date(startedAtMs).toISOString();
    const stages = createBaseStages(route);

    const endpoints = this.getEndpoints();
    if (!endpoints.endpointValid) {
      updateStage(stages, 'dns_network', {
        status: 'FAIL',
        errorCategory: 'INVALID_ENDPOINT',
        detail: 'Endpoint override rejected by HTTPS OpenSky host allowlist.',
      });
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        'INVALID_ENDPOINT'
      );
      logSafeSummary(summary, 200);
      return summary;
    }

    const tokenHost = new URL(endpoints.tokenUrl).hostname;
    const apiHost = new URL(endpoints.apiBaseUrl).hostname;

    if (this.skipNetworkProbes) {
      updateStage(stages, 'dns_network', {
        status: 'PASS',
        detail: `Network probe bypassed for mocked fetch (${tokenHost}).`,
      });
    } else {
      const dnsToken = await probeDns(tokenHost);
      const dnsApi = await probeDns(apiHost);
      if (!dnsToken.ok || !dnsApi.ok) {
        updateStage(stages, 'dns_network', {
          status: 'FAIL',
          elapsedMs: dnsToken.elapsedMs + dnsApi.elapsedMs,
          errorCategory: dnsToken.errorCode ?? dnsApi.errorCode ?? 'DNS_ERROR',
          detail: `${dnsToken.detail} ${dnsApi.detail}`.trim(),
        });
        const summary = buildDiagnosticsSummary(
          route,
          startedAtIso,
          startedAtMs,
          this.nowFn,
          stages,
          'DNS_FAILURE'
        );
        logSafeSummary(summary, 200);
        return summary;
      }

      const tcpProbe = await probeTcpPort(tokenHost, 443, TCP_PROBE_TIMEOUT_MS);
      const proxyNote = isProxyConfigured()
        ? 'HTTP/HTTPS egress proxy is active in this runtime.'
        : 'No egress proxy configured.';
      updateStage(stages, 'dns_network', {
        status: tcpProbe.ok ? 'PASS' : 'FAIL',
        elapsedMs: dnsToken.elapsedMs + tcpProbe.elapsedMs,
        errorCategory: tcpProbe.ok ? null : tcpProbe.errorCode,
        detail: `${dnsToken.detail} ${tcpProbe.detail} ${proxyNote}`,
      });

      if (!tcpProbe.ok) {
        // Still test the actual HTTPS proxy path briefly (4s) to verify whether proxy can reach OpenSky.
        const discoveryUrl =
          'https://auth.opensky-network.org/auth/realms/opensky-network/.well-known/openid-configuration';
        updateStage(stages, 'oauth_contacted', {
          status: 'PASS',
          elapsedMs: 0,
          detail: `Sent HTTPS probe through runtime fetch/proxy to ${tokenHost}.`,
        });
        const probeStartMs = this.nowFn();
        try {
          const { response, elapsedMs } = await this.fetchWithTimeout(
            discoveryUrl,
            { method: 'GET', headers: { Accept: 'application/json' } },
            [],
            5_000
          );
          if (response.ok) {
            updateStage(stages, 'dns_network', {
              status: 'PASS',
              elapsedMs: dnsToken.elapsedMs + tcpProbe.elapsedMs,
              errorCategory: null,
              detail: `${dnsToken.detail} Direct TCP timed out, but outbound HTTPS proxy reached ${tokenHost}.`,
            });
          }
          updateStage(stages, 'oauth_response', {
            status: response.ok ? 'PASS' : 'FAIL',
            elapsedMs,
            httpStatus: response.status,
            errorCategory: response.ok ? null : 'UPSTREAM_ERROR',
            detail: response.ok
              ? 'OpenSky OAuth2 discovery responded through runtime proxy.'
              : `OpenSky OAuth2 discovery returned HTTP ${response.status}.`,
          });
        } catch (error) {
          const probeElapsedMs = Math.max(0, this.nowFn() - probeStartMs);
          const err =
            error instanceof OpenSkyAuthError
              ? error
              : new OpenSkyAuthError('NETWORK_ERROR', 'HTTPS probe failed.', 502);
          updateStage(stages, 'oauth_response', {
            status: 'FAIL',
            elapsedMs: probeElapsedMs,
            httpStatus: null,
            errorCategory: err.code,
            detail: `OpenSky HTTPS endpoint unreachable via both direct TCP and runtime proxy (${err.code}).`,
          });
          updateStage(stages, 'api_contacted', {
            status: 'SKIPPED',
            detail: `Skipped OpenSky API call because ${tokenHost}:443 is unreachable from this runtime.`,
          });
          updateStage(stages, 'api_response', {
            status: 'SKIPPED',
            detail: 'Skipped because OAuth2 endpoint did not respond.',
          });
          const summary = buildDiagnosticsSummary(
            route,
            startedAtIso,
            startedAtMs,
            this.nowFn,
            stages,
            'NETWORK_OR_HOST_UNREACHABLE'
          );
          logSafeSummary(summary, 200);
          return summary;
        }
      }
    }

    // If we get here, the runtime can reach OpenSky — run real OAuth2 + API checks if configured.
    const { clientId, clientSecret } = this.getCredentials();
    if (!clientId || !clientSecret) {
      updateStage(stages, 'oauth_contacted', {
        status: 'SKIPPED',
        errorCategory: 'NOT_CONFIGURED',
        detail: 'Skipped token exchange because OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET are unset.',
      });
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        'NOT_CONFIGURED'
      );
      logSafeSummary(summary, 200);
      return summary;
    }

    try {
      const { data: raw } = await this.requestJson<{ states?: unknown }>(
        '/states/all',
        new URLSearchParams({
          lamin: '45.8389',
          lomin: '5.9962',
          lamax: '47.8229',
          lomax: '10.5226',
        }),
        stages
      );
      const count = Array.isArray(raw?.states) ? raw.states.length : 0;
      const apiStage = stages.find((s) => s.id === 'api_response');
      if (apiStage) {
        apiStage.detail = `Authenticated OpenSky /states/all succeeded (${count} aircraft in test bbox).`;
      }
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        'NONE'
      );
      logSafeSummary(summary, 200);
      return summary;
    } catch (error) {
      const err =
        error instanceof OpenSkyAuthError
          ? error
          : new OpenSkyAuthError('API_ERROR', 'OpenSky diagnostic request failed.', 502);
      const summary = buildDiagnosticsSummary(
        route,
        startedAtIso,
        startedAtMs,
        this.nowFn,
        stages,
        mapErrorCodeToRootCause(err.code)
      );
      logSafeSummary(summary, 200);
      return summary;
    }
  }
}

export const openSkyOAuthClient = new OpenSkyOAuthClient();
