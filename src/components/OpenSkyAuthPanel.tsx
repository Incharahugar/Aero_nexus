import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  MinusCircle,
  RefreshCw,
  Server,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import {
  DEFAULT_LOCAL_FLASK_URL,
  type OpenSkyAuthStatus,
  type OpenSkyDiagnosticStageStatus,
  type OpenSkyDiagnosticsSummary,
  type OpenSkyReadinessCheck,
  type OpenSkyReadinessStatus,
  type OpenSkyTokenCheckResponse,
  fetchOpenSkyAuthStatus,
  fetchOpenSkyReadiness,
  getConfiguredBackendBaseUrl,
  runClientSideSecurityChecks,
  runOpenSkyDiagnostics,
  saveConfiguredBackendBaseUrl,
  testOpenSkyToken,
} from '../lib/openskyApi';
import {
  OpenSkyStatesPanel,
  type OpenSkyConnectionState,
} from './OpenSkyStatesPanel';
import { formatUtcTimestamp } from '../lib/format';

function getStageStatusClass(status: OpenSkyDiagnosticStageStatus): string {
  switch (status) {
    case 'PASS':
      return 'text-emerald-700';
    case 'FAIL':
      return 'text-red-700';
    case 'SKIPPED':
    default:
      return 'text-slate-500';
  }
}

function getStageIcon(status: OpenSkyDiagnosticStageStatus) {
  switch (status) {
    case 'PASS':
      return <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />;
    case 'FAIL':
      return <XCircle className="h-3.5 w-3.5 text-red-600 shrink-0" />;
    case 'SKIPPED':
    default:
      return <MinusCircle className="h-3.5 w-3.5 text-slate-400 shrink-0" />;
  }
}

function formatRootCauseLabel(
  category: OpenSkyDiagnosticsSummary['rootCauseCategory']
): string {
  switch (category) {
    case 'NONE':
      return 'All executed stages passed';
    case 'NOT_CONFIGURED':
      return 'Credentials missing on server';
    case 'INVALID_ENDPOINT':
      return 'Endpoint allowlist rejected override';
    case 'DNS_FAILURE':
      return 'DNS lookup failed';
    case 'NETWORK_OR_HOST_UNREACHABLE':
      return 'OpenSky host unreachable from runtime network';
    case 'INVALID_CREDENTIALS':
      return 'OpenSky rejected OAuth2 credentials';
    case 'FORBIDDEN':
      return 'OpenSky denied access (HTTP 403 Forbidden)';
    case 'RATE_LIMITED':
      return 'OpenSky rate limit reached';
    case 'TIMEOUT':
      return 'Upstream request timed out';
    case 'UPSTREAM_ERROR':
    default:
      return 'OpenSky upstream HTTP error';
  }
}

export function OpenSkyAuthPanel() {
  const [status, setStatus] = useState<OpenSkyAuthStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [checkingToken, setCheckingToken] = useState(false);
  const [tokenResult, setTokenResult] = useState<OpenSkyTokenCheckResponse | null>(null);
  const [tokenError, setTokenError] = useState<string | null>(null);

  const [runningDiagnostics, setRunningDiagnostics] = useState(false);
  const [diagnostics, setDiagnostics] = useState<OpenSkyDiagnosticsSummary | null>(null);
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);

  const [loadingReadiness, setLoadingReadiness] = useState(false);
  const [readinessBackend, setReadinessBackend] = useState<string | null>(null);
  const [readinessChecks, setReadinessChecks] = useState<OpenSkyReadinessCheck[]>([]);
  const [readinessError, setReadinessError] = useState<string | null>(null);

  const [connectionState, setConnectionState] = useState<OpenSkyConnectionState>({
    state: 'idle',
  });

  // Configurable backend API base URL (empty = same-origin Express; e.g. http://127.0.0.1:5000 for local Flask)
  const [activeBackendUrl, setActiveBackendUrl] = useState<string>(() =>
    getConfiguredBackendBaseUrl()
  );
  const [backendUrlInput, setBackendUrlInput] = useState<string>(() =>
    getConfiguredBackendBaseUrl()
  );
  const [backendUrlError, setBackendUrlError] = useState<string | null>(null);
  const [backendUrlNotice, setBackendUrlNotice] = useState<string | null>(null);

  const loadReadiness = useCallback(async () => {
    setLoadingReadiness(true);
    setReadinessError(null);
    const clientChecks = runClientSideSecurityChecks();
    const result = await fetchOpenSkyReadiness();
    if (!result.ok) {
      setReadinessBackend(null);
      setReadinessChecks(clientChecks);
      setReadinessError(result.error);
    } else {
      setReadinessBackend(result.data.backend);
      setReadinessChecks([...result.data.checks, ...clientChecks]);
    }
    setLoadingReadiness(false);
  }, []);

  const loadStatus = useCallback(async () => {
    setLoadingStatus(true);
    setStatusError(null);
    const result = await fetchOpenSkyAuthStatus();
    if (!result.ok) {
      setStatus(null);
      setStatusError(result.error);
    } else {
      setStatus(result.data.status);
    }
    setLoadingStatus(false);
  }, []);

  useEffect(() => {
    void loadStatus();
    void loadReadiness();
  }, [loadStatus, loadReadiness]);

  const handleRunDiagnostics = async () => {
    setRunningDiagnostics(true);
    setDiagnosticsError(null);
    const result = await runOpenSkyDiagnostics();
    if (!result.ok) {
      setDiagnosticsError(`${result.error}${result.code ? ` [${result.code}]` : ''}`);
      if (result.diagnostics) setDiagnostics(result.diagnostics);
    } else {
      setDiagnostics(result.data.diagnostics);
    }
    setRunningDiagnostics(false);
    await loadStatus();
  };

  const handleTokenCheck = async (forceRefresh: boolean) => {
    setCheckingToken(true);
    setTokenError(null);
    setTokenResult(null);
    const result = await testOpenSkyToken(forceRefresh);
    if (!result.ok) {
      setTokenError(`${result.error}${result.code ? ` [${result.code}]` : ''}`);
      if (result.diagnostics) setDiagnostics(result.diagnostics);
      setConnectionState({
        state: 'unavailable',
        code: result.code,
        message: result.error,
      });
    } else {
      setTokenResult(result.data);
      setDiagnostics(result.data.diagnostics);
      setConnectionState({
        state: 'connected',
        dataSource: 'live',
        timestampIso: result.data.expiresAt,
      });
    }
    setCheckingToken(false);
    await loadStatus();
  };

  const applyBackendUrl = async (rawValue: string) => {
    setBackendUrlError(null);
    setBackendUrlNotice(null);
    const result = saveConfiguredBackendBaseUrl(rawValue);
    if (!result.ok) {
      setBackendUrlError(result.error);
      return;
    }
    setActiveBackendUrl(result.normalized);
    setBackendUrlInput(result.normalized);
    setTokenResult(null);
    setTokenError(null);
    setDiagnostics(null);
    setDiagnosticsError(null);
    setBackendUrlNotice(
      result.normalized
        ? `Now targeting backend: ${result.normalized}`
        : 'Now targeting same-origin backend (/api/opensky).'
    );
    await loadStatus();
    await loadReadiness();
  };

  const getReadinessBadge = (value: OpenSkyReadinessStatus) => {
    switch (value) {
      case 'PASS':
        return (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            PASS
          </span>
        );
      case 'WARN':
        return (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-amber-700">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
            WARN
          </span>
        );
      case 'PENDING_LOCAL':
        return (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-blue-700">
            <MinusCircle className="h-3.5 w-3.5 text-blue-600" />
            PENDING LOCAL
          </span>
        );
      case 'FAIL':
      default:
        return (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-red-700">
            <XCircle className="h-3.5 w-3.5 text-red-600" />
            FAIL
          </span>
        );
    }
  };

  const getConnectionBanner = () => {
    if (statusError) {
      return {
        containerClass: 'border-red-200 bg-red-50 text-red-900',
        label: 'Status: Unavailable (Backend Unreachable)',
        detail:
          'Unable to reach the configured OpenSky backend. All other AeroNexus modules continue operating normally.',
        icon: <XCircle className="h-4 w-4 shrink-0 text-red-600" />,
      };
    }
    if (connectionState.state === 'connected') {
      return {
        containerClass: 'border-emerald-200 bg-emerald-50 text-emerald-900',
        label: 'Status: Connected (Live OpenSky API)',
        detail: 'Authenticated live response received from OpenSky Network.',
        icon: <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />,
      };
    }
    if (connectionState.state === 'fallback') {
      return {
        containerClass: 'border-amber-300 bg-amber-50 text-amber-950',
        label:
          connectionState.dataSource === 'cached'
            ? 'Status: Using Cached Fallback Data (Not Live)'
            : 'Status: Using Demo Fallback Data (Not Live)',
        detail:
          connectionState.reason ??
          'Fallback records are displayed strictly for reference and are not live aircraft telemetry.',
        icon: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />,
      };
    }
    if (connectionState.state === 'unavailable') {
      return {
        containerClass: 'border-red-200 bg-red-50 text-red-900',
        label: `Status: Unavailable (${connectionState.code})`,
        detail:
          'OpenSky failed to respond. Retry live connectivity, load a cached snapshot if available, or preview clearly labelled demo fallback data.',
        icon: <XCircle className="h-4 w-4 shrink-0 text-red-600" />,
      };
    }
    if (status && !status.configured) {
      return {
        containerClass: 'border-amber-200 bg-amber-50 text-amber-900',
        label: 'Status: Not Configured (Missing Server Credentials)',
        detail:
          'Set OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET on the backend. Unrelated AeroNexus features remain fully usable.',
        icon: <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />,
      };
    }
    return {
      containerClass: 'border-slate-200 bg-slate-50 text-slate-800',
      label: 'Status: Idle (Live Connectivity Not Verified)',
      detail:
        'Run Diagnostics, Verify Token, or Fetch Aircraft States to verify live OpenSky connectivity.',
      icon: <MinusCircle className="h-4 w-4 shrink-0 text-slate-500" />,
    };
  };

  const connectionBanner = getConnectionBanner();

  return (
    <div className="space-y-5">
      {/* Status Summary Card */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-slate-500" />
              <h3 className="text-sm font-semibold text-slate-900">
                OpenSky Network OAuth2 Authentication
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Server-side Client Credentials flow using your existing Milestone 1 environment secrets. No credentials or tokens are sent to the browser.
            </p>
          </div>
          <div className="flex flex-wrap gap-2 shrink-0 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => void handleRunDiagnostics()}
              disabled={runningDiagnostics}
              className="inline-flex items-center gap-1.5 rounded-md border border-blue-700 bg-white px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50"
            >
              <Activity className={`h-3.5 w-3.5 ${runningDiagnostics ? 'animate-pulse' : ''}`} />
              {runningDiagnostics ? 'Probing Stages...' : 'Run Diagnostics'}
            </button>
            <button
              type="button"
              onClick={() => void loadStatus()}
              disabled={loadingStatus}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
              Refresh Status
            </button>
          </div>
        </div>

        <div className="p-5">
          {/* Connection Status Summary Banner (Subtask 2.3.3) */}
          <div
            role="status"
            aria-live="polite"
            className={`mb-4 flex items-start gap-2.5 rounded-md border px-3.5 py-2.5 text-xs ${connectionBanner.containerClass}`}
          >
            <div className="mt-0.5">{connectionBanner.icon}</div>
            <div>
              <p className="font-semibold">{connectionBanner.label}</p>
              <p className="mt-0.5 opacity-90">{connectionBanner.detail}</p>
            </div>
          </div>

          {/* Configurable Backend API Base URL */}
          <div className="mb-4 rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-3">
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Server className="h-3.5 w-3.5 text-slate-500" />
                  <span>Backend API Base URL</span>
                </div>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  Active target:{' '}
                  <code className="font-mono text-slate-700">
                    {activeBackendUrl || 'Same-origin Express (/api/opensky)'}
                  </code>
                </p>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void applyBackendUrl(backendUrlInput);
                }}
                className="flex flex-wrap items-center gap-2"
              >
                <input
                  type="text"
                  value={backendUrlInput}
                  onChange={(e) => setBackendUrlInput(e.target.value)}
                  placeholder={DEFAULT_LOCAL_FLASK_URL}
                  aria-label="OpenSky Backend API Base URL"
                  className="w-60 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800"
                >
                  Save URL
                </button>
                <button
                  type="button"
                  onClick={() => void applyBackendUrl(DEFAULT_LOCAL_FLASK_URL)}
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Use Local Flask
                </button>
                {activeBackendUrl && (
                  <button
                    type="button"
                    onClick={() => void applyBackendUrl('')}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    Reset
                  </button>
                )}
              </form>
            </div>
            {backendUrlError && (
              <p className="mt-2 text-[11px] font-medium text-red-700">{backendUrlError}</p>
            )}
            {backendUrlNotice && !backendUrlError && (
              <p className="mt-2 text-[11px] font-medium text-emerald-700">{backendUrlNotice}</p>
            )}
          </div>

          {statusError && (
            <div className="mb-4 flex items-start gap-2.5 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{statusError}</span>
            </div>
          )}

          {loadingStatus && !status ? (
            <p className="text-xs text-slate-500">Checking server-side OAuth2 configuration...</p>
          ) : status ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Credentials
                </p>
                <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold">
                  {status.configured ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                      <span className="text-emerald-700">Configured</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-4 w-4 text-amber-600" />
                      <span className="text-amber-700">Not Configured</span>
                    </>
                  )}
                </div>
                <p className="mt-1 font-mono text-[11px] text-slate-500">
                  ID: {status.clientIdConfigured ? 'set' : 'missing'} · Secret:{' '}
                  {status.clientSecretConfigured ? 'set' : 'missing'}
                </p>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-3">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Token Cache
                </p>
                <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold">
                  {status.tokenValid ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-blue-600" />
                      <span className="text-blue-700">Active (Server)</span>
                    </>
                  ) : (
                    <span className="text-slate-700">
                      {status.tokenCached ? 'Expired / Refresh Due' : 'None Cached'}
                    </span>
                  )}
                </div>
                <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                  {status.expiresAt
                    ? `Expires ${formatUtcTimestamp(status.expiresAt)}`
                    : 'Token fetched on demand'}
                </p>
              </div>

              <div className="rounded-md border border-slate-200 bg-slate-50/70 px-3.5 py-3 sm:col-span-2">
                <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  Official Endpoints
                </p>
                <p className="mt-1.5 truncate font-mono text-[11px] text-slate-700">
                  Token: {status.tokenEndpoint}
                </p>
                <p className="mt-1 truncate font-mono text-[11px] text-slate-700">
                  API: {status.apiBaseUrl}
                </p>
                <p className="mt-1 font-mono text-[11px] text-slate-500">
                  Runtime egress proxy: {status.proxyConfigured ? 'active' : 'direct'}
                </p>
                {!status.endpointValid && (
                  <p className="mt-1 text-[11px] font-medium text-red-700">
                    Endpoint override rejected by host allowlist.
                  </p>
                )}
              </div>
            </div>
          ) : null}

          {status && !status.configured && (
            <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <p className="font-semibold">Server-side credentials required</p>
              <p className="mt-1 leading-relaxed text-amber-800">
                Add your existing Milestone 1 OpenSky credentials as server environment variables{' '}
                <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">
                  OPENSKY_CLIENT_ID
                </code>{' '}
                and{' '}
                <code className="rounded bg-amber-100 px-1 py-0.5 font-mono text-[11px]">
                  OPENSKY_CLIENT_SECRET
                </code>{' '}
                (in Settings → Secrets or a local <code className="font-mono text-[11px]">.env</code> file). Do not prefix them with{' '}
                <code className="font-mono text-[11px]">VITE_</code>.
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Token Acquisition Check (Subtask 2.3.1) */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-slate-500" />
            <h4 className="text-sm font-semibold text-slate-900">
              OAuth2 Token Acquisition
            </h4>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Requests an access token on the backend via <code className="font-mono text-[11px]">POST /api/opensky/token-check</code>. Raw token values are never returned.
          </p>
        </div>
        <div className="space-y-3 p-5">
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleTokenCheck(false)}
              disabled={checkingToken}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
            >
              <KeyRound className="h-3.5 w-3.5" />
              {checkingToken ? 'Requesting Token...' : 'Verify Token'}
            </button>
            <button
              type="button"
              onClick={() => void handleTokenCheck(true)}
              disabled={checkingToken}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${checkingToken ? 'animate-spin' : ''}`} />
              Force Re-Authenticate
            </button>
          </div>

          {tokenError && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{tokenError}</span>
            </div>
          )}

          {tokenResult && (
            <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900">
              <div className="flex items-center gap-1.5 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span>
                  {tokenResult.refreshed
                    ? 'New OAuth2 access token acquired'
                    : 'Reused valid cached OAuth2 token'}
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-emerald-800 tabular-nums">
                Type: {tokenResult.tokenType} · Expires: {formatUtcTimestamp(tokenResult.expiresAt)} ({tokenResult.expiresInSeconds}s)
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Aircraft State Vectors Table (Subtask 2.3.2 & 2.3.3) */}
      <OpenSkyStatesPanel
        hasCachedStatesSnapshot={Boolean(status?.hasCachedStatesSnapshot)}
        cachedStatesAtIso={status?.cachedStatesAtIso ?? null}
        onDiagnostics={(summary) => setDiagnostics(summary)}
        onAfterRequest={loadStatus}
        onConnectionStateChange={setConnectionState}
      />

      {/* Stage-by-Stage Connectivity Diagnostics */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Activity className="h-4 w-4 text-slate-500" />
              <h4 className="text-sm font-semibold text-slate-900">
                Staged Connection Diagnostics
              </h4>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Safe timing, HTTP status, and error category breakdown from the latest server execution (secrets and tokens are never recorded).
            </p>
          </div>
          {diagnostics && (
            <span className="font-mono text-[11px] text-slate-500 tabular-nums shrink-0">
              {diagnostics.route} · {diagnostics.totalElapsedMs}ms total
            </span>
          )}
        </div>

        <div className="p-5">
          {diagnosticsError && (
            <div className="mb-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{diagnosticsError}</span>
            </div>
          )}

          {!diagnostics ? (
            <p className="text-xs text-slate-500">
              Click <span className="font-medium text-slate-700">Run Diagnostics</span>,{' '}
              <span className="font-medium text-slate-700">Verify Token</span>, or{' '}
              <span className="font-medium text-slate-700">Test /states/all Request</span> to inspect each backend and network stage.
            </p>
          ) : (
            <div className="space-y-3">
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded-md border px-3.5 py-2 text-xs ${
                  diagnostics.rootCauseCategory === 'NONE'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <span className="font-semibold">
                  Summary: {formatRootCauseLabel(diagnostics.rootCauseCategory)}
                </span>
                <span className="font-mono text-[11px] tabular-nums">
                  {diagnostics.rootCauseCategory} · proxy:{' '}
                  {diagnostics.proxyConfigured ? 'active' : 'none'} ·{' '}
                  {formatUtcTimestamp(diagnostics.startedAt)}
                </span>
              </div>

              <div className="overflow-x-auto rounded-md border border-slate-200">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-3.5 py-2">Stage</th>
                      <th className="px-3 py-2">Result</th>
                      <th className="px-3 py-2">Elapsed</th>
                      <th className="px-3 py-2">HTTP</th>
                      <th className="px-3 py-2">Category</th>
                      <th className="px-3.5 py-2">Safe Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {diagnostics.stages.map((stage) => (
                      <tr key={stage.id} className="align-top">
                        <td className="px-3.5 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                          {stage.label}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${getStageStatusClass(
                              stage.status
                            )}`}
                          >
                            {getStageIcon(stage.status)}
                            {stage.status}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                          {stage.elapsedMs}ms
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                          {stage.httpStatus ?? '—'}
                        </td>
                        <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          {stage.errorCategory ?? '—'}
                        </td>
                        <td className="px-3.5 py-2.5 text-slate-600 leading-relaxed">
                          {stage.detail}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Prototype Implementation & Configuration Checks (safe in Google AI Studio) */}
      <div className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-slate-500" />
              <h4 className="text-sm font-semibold text-slate-900">
                Prototype Implementation &amp; Configuration Checks
              </h4>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Safe offline verification runnable inside Google AI Studio without localhost or fake credentials. Live OpenSky responses remain marked <span className="font-mono text-[11px] text-blue-700">PENDING LOCAL</span> until tested after export.
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {readinessBackend && (
              <span className="font-mono text-[11px] text-slate-500">
                Backend: {readinessBackend}
              </span>
            )}
            <button
              type="button"
              onClick={() => void loadReadiness()}
              disabled={loadingReadiness}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingReadiness ? 'animate-spin' : ''}`} />
              Re-run Checks
            </button>
          </div>
        </div>

        <div className="p-5">
          {readinessError && (
            <div className="mb-3 flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{readinessError} Showing client-side security checks only.</span>
            </div>
          )}

          {readinessChecks.length === 0 ? (
            <p className="text-xs text-slate-500">Running prototype readiness checks...</p>
          ) : (
            <div className="overflow-x-auto rounded-md border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3.5 py-2">Check</th>
                    <th className="px-3 py-2">Scope</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3.5 py-2">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {readinessChecks.map((check) => (
                    <tr key={check.id} className="align-top">
                      <td className="px-3.5 py-2.5 font-medium text-slate-900 whitespace-nowrap">
                        {check.label}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] uppercase text-slate-500 whitespace-nowrap">
                        {check.scope}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {getReadinessBadge(check.status)}
                      </td>
                      <td className="px-3.5 py-2.5 text-slate-600 leading-relaxed">
                        {check.detail}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
