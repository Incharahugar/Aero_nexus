import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Loader2,
  Plane,
  Radar,
  RefreshCw,
  Search,
  XCircle,
} from 'lucide-react';
import {
  type OpenSkyAircraftState,
  type OpenSkyDataSource,
  type OpenSkyDiagnosticsSummary,
  type OpenSkyStatesResponse,
  createDemoFallbackStates,
  fetchOpenSkyStates,
  validateStatesQueryInput,
} from '../lib/openskyApi';
import { formatUtcShort, formatUtcTimestamp } from '../lib/format';

export type OpenSkyConnectionState =
  | { state: 'idle' }
  | { state: 'connected'; dataSource: 'live'; timestampIso: string | null }
  | { state: 'fallback'; dataSource: 'cached' | 'demo'; reason: string | null }
  | { state: 'unavailable'; code: string; message: string };

interface OpenSkyStatesPanelProps {
  hasCachedStatesSnapshot?: boolean;
  cachedStatesAtIso?: string | null;
  onDiagnostics?: (summary: OpenSkyDiagnosticsSummary) => void;
  onAfterRequest?: () => Promise<void> | void;
  onConnectionStateChange?: (next: OpenSkyConnectionState) => void;
}

interface BboxPreset {
  id: string;
  label: string;
  lamin: string;
  lomin: string;
  lamax: string;
  lomax: string;
}

const BBOX_PRESETS: BboxPreset[] = [
  {
    id: 'zurich',
    label: 'Zurich Corridor',
    lamin: '45.8389',
    lomin: '5.9962',
    lamax: '47.8229',
    lomax: '10.5226',
  },
  {
    id: 'london',
    label: 'London (LHR)',
    lamin: '51.0000',
    lomin: '-1.2000',
    lamax: '52.0000',
    lomax: '0.6000',
  },
  {
    id: 'mumbai',
    label: 'Mumbai (BOM)',
    lamin: '18.5000',
    lomin: '72.3000',
    lamax: '19.7000',
    lomax: '73.5000',
  },
];

function formatUnixUtcShort(epochSeconds: number | null): string {
  if (epochSeconds === null || !Number.isFinite(epochSeconds)) return '—';
  return formatUtcShort(new Date(epochSeconds * 1000).toISOString());
}

function formatNumber(value: number | null, digits = 0): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

function formatVerticalRate(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 10) / 10;
  return rounded > 0 ? `+${rounded.toFixed(1)}` : rounded.toFixed(1);
}

function formatPosition(state: OpenSkyAircraftState): string {
  if (
    state.latitude === null ||
    state.longitude === null ||
    !Number.isFinite(state.latitude) ||
    !Number.isFinite(state.longitude)
  ) {
    return '—';
  }
  return `${state.latitude.toFixed(3)}, ${state.longitude.toFixed(3)}`;
}

function formatGroundStatus(onGround: boolean | null): {
  label: string;
  className: string;
} {
  if (onGround === true) {
    return { label: 'On Ground', className: 'text-amber-700' };
  }
  if (onGround === false) {
    return { label: 'Airborne', className: 'text-blue-700' };
  }
  return { label: 'Unknown', className: 'text-slate-500' };
}

export function OpenSkyStatesPanel({
  hasCachedStatesSnapshot = false,
  cachedStatesAtIso = null,
  onDiagnostics,
  onAfterRequest,
  onConnectionStateChange,
}: OpenSkyStatesPanelProps) {
  const [lamin, setLamin] = useState('45.8389');
  const [lomin, setLomin] = useState('5.9962');
  const [lamax, setLamax] = useState('47.8229');
  const [lomax, setLomax] = useState('10.5226');
  const [icao24, setIcao24] = useState('');

  const [loading, setLoading] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [requestError, setRequestError] = useState<{
    code: string;
    message: string;
    status: number;
    retryAfterSeconds: number | null;
  } | null>(null);
  const [result, setResult] = useState<OpenSkyStatesResponse | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const filteredStates = useMemo(() => {
    if (!result) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return result.states;
    return result.states.filter(
      (ac) =>
        ac.icao24.toLowerCase().includes(q) ||
        (ac.callsign ?? '').toLowerCase().includes(q) ||
        ac.originCountry.toLowerCase().includes(q)
    );
  }, [result, searchQuery]);

  const activeDataSource: OpenSkyDataSource | null = result ? result.dataSource : null;

  const applyPreset = (preset: BboxPreset) => {
    setLamin(preset.lamin);
    setLomin(preset.lomin);
    setLamax(preset.lamax);
    setLomax(preset.lomax);
    setValidationError(null);
  };

  const clearBbox = () => {
    setLamin('');
    setLomin('');
    setLamax('');
    setLomax('');
    setIcao24('');
    setValidationError(null);
  };

  const handleRetrieve = async (
    event?: React.FormEvent,
    options: { allowFallback?: boolean } = {}
  ) => {
    if (event) event.preventDefault();
    setValidationError(null);
    setRequestError(null);

    const validation = validateStatesQueryInput({
      lamin,
      lomin,
      lamax,
      lomax,
      icao24,
    });
    if (!validation.ok) {
      setValidationError(validation.error);
      return;
    }

    setLoading(true);
    const response = await fetchOpenSkyStates(
      {
        lamin,
        lomin,
        lamax,
        lomax,
        icao24,
      },
      options
    );
    setLoading(false);

    if (!response.ok) {
      setResult(null);
      setRequestError({
        code: response.code,
        message: response.error,
        status: response.status,
        retryAfterSeconds: response.retryAfterSeconds,
      });
      if (response.diagnostics && onDiagnostics) {
        onDiagnostics(response.diagnostics);
      }
      onConnectionStateChange?.({
        state: 'unavailable',
        code: response.code,
        message: response.error,
      });
    } else {
      setResult(response.data);
      if (response.data.diagnostics && onDiagnostics) {
        onDiagnostics(response.data.diagnostics);
      }
      if (response.data.dataSource === 'live') {
        onConnectionStateChange?.({
          state: 'connected',
          dataSource: 'live',
          timestampIso: response.data.timestampIso,
        });
      } else {
        onConnectionStateChange?.({
          state: 'fallback',
          dataSource: response.data.dataSource === 'cached' ? 'cached' : 'demo',
          reason: response.data.fallbackReason,
        });
      }
    }

    if (onAfterRequest) {
      await onAfterRequest();
    }
  };

  const handleLoadDemoFallback = () => {
    const reason = requestError
      ? `Live OpenSky unavailable (${requestError.code}). Displaying static demo fallback records — not live aircraft data.`
      : 'Operator selected static demo fallback records for offline preview — not live aircraft data.';
    const demo = createDemoFallbackStates(reason);
    setRequestError(null);
    setValidationError(null);
    setResult(demo);
    onConnectionStateChange?.({
      state: 'fallback',
      dataSource: 'demo',
      reason: demo.fallbackReason,
    });
  };

  const handleClearFallback = () => {
    setResult(null);
    setRequestError(null);
    setSearchQuery('');
    onConnectionStateChange?.({ state: 'idle' });
  };

  return (
    <div className="rounded-lg border border-slate-200 bg-white">
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Radar className="h-4 w-4 text-slate-500" />
            <h4 className="text-sm font-semibold text-slate-900">
              Aircraft State Vectors (<code className="font-mono text-xs">/states/all</code>)
            </h4>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Retrieves live telemetry through the authenticated backend proxy using server-managed OAuth2 Bearer tokens and automatic 401 refresh.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {BBOX_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset)}
              className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
            >
              {preset.label}
            </button>
          ))}
          <button
            type="button"
            onClick={clearBbox}
            className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-500 hover:bg-slate-50"
          >
            Clear
          </button>
        </div>
      </div>

      <div className="space-y-4 p-5">
        <form onSubmit={(e) => void handleRetrieve(e)} className="space-y-3">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <label className="block">
              <span className="text-[11px] font-medium text-slate-600">
                Lat Min (<code className="font-mono">lamin</code>)
              </span>
              <input
                type="text"
                value={lamin}
                onChange={(e) => setLamin(e.target.value)}
                placeholder="-90 to 90"
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-slate-600">
                Lon Min (<code className="font-mono">lomin</code>)
              </span>
              <input
                type="text"
                value={lomin}
                onChange={(e) => setLomin(e.target.value)}
                placeholder="-180 to 180"
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-slate-600">
                Lat Max (<code className="font-mono">lamax</code>)
              </span>
              <input
                type="text"
                value={lamax}
                onChange={(e) => setLamax(e.target.value)}
                placeholder="-90 to 90"
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-slate-600">
                Lon Max (<code className="font-mono">lomax</code>)
              </span>
              <input
                type="text"
                value={lomax}
                onChange={(e) => setLomax(e.target.value)}
                placeholder="-180 to 180"
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-medium text-slate-600">
                ICAO24 (optional)
              </span>
              <input
                type="text"
                value={icao24}
                onChange={(e) => setIcao24(e.target.value)}
                placeholder="e.g. 3c675a"
                className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </label>
            <div className="flex items-end">
              <button
                type="submit"
                disabled={loading}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    Retrieving...
                  </>
                ) : (
                  <>
                    <Radar className="h-3.5 w-3.5" />
                    Fetch Aircraft States
                  </>
                )}
              </button>
            </div>
          </div>

          {validationError && (
            <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>{validationError}</span>
            </div>
          )}
        </form>

        {/* Loading state */}
        {loading && (
          <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-4 py-6 text-xs text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
            <span>Querying authenticated OpenSky /states/all endpoint through backend proxy...</span>
          </div>
        )}

        {/* Error state */}
        {!loading && requestError && (
          <div className="space-y-3 rounded-md border border-red-200 bg-red-50 px-4 py-3.5 text-xs text-red-900">
            <div className="flex items-start gap-2.5">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <div className="min-w-0">
                <p className="font-semibold">
                  OpenSky unavailable — live aircraft state retrieval failed{' '}
                  <span className="font-mono text-[11px] font-normal">
                    [{requestError.code}
                    {requestError.status ? ` · HTTP ${requestError.status}` : ''}]
                  </span>
                </p>
                <p className="mt-0.5 leading-relaxed text-red-800">{requestError.message}</p>
                {requestError.retryAfterSeconds !== null && (
                  <p className="mt-1 font-mono text-[11px] font-medium text-red-800">
                    Upstream requested Retry-After: {requestError.retryAfterSeconds}s before retrying.
                  </p>
                )}
                <p className="mt-1 text-[11px] text-red-700">
                  Dashboard, Flight Management, Disruption Engine, and all other AeroNexus modules continue operating normally.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pl-6">
              <button
                type="button"
                onClick={() => void handleRetrieve()}
                className="inline-flex items-center gap-1.5 rounded-md border border-red-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-red-800 hover:bg-red-100"
              >
                <RefreshCw className="h-3 w-3" />
                Retry Live Request
              </button>
              {hasCachedStatesSnapshot && (
                <button
                  type="button"
                  onClick={() => void handleRetrieve(undefined, { allowFallback: true })}
                  className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                >
                  <Database className="h-3 w-3" />
                  Load Cached Snapshot
                  {cachedStatesAtIso ? ` (${formatUtcShort(cachedStatesAtIso)})` : ''}
                </button>
              )}
              <button
                type="button"
                onClick={handleLoadDemoFallback}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
              >
                <AlertTriangle className="h-3 w-3 text-amber-600" />
                View Demo Fallback (Not Live)
              </button>
            </div>
          </div>
        )}

        {/* Idle state */}
        {!loading && !requestError && !result && (
          <div className="rounded-md border border-dashed border-slate-300 bg-slate-50/50 px-4 py-6 text-center">
            <Plane className="mx-auto h-5 w-5 text-slate-400" />
            <p className="mt-2 text-xs font-medium text-slate-700">
              No aircraft state vectors loaded yet.
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Enter valid bounding-box coordinates (or leave empty for global query) and click{' '}
              <span className="font-medium text-slate-700">Fetch Aircraft States</span>. Fallback demo or cached records are never presented as live data.
            </p>
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
              {hasCachedStatesSnapshot && (
                <button
                  type="button"
                  onClick={() => void handleRetrieve(undefined, { allowFallback: true })}
                  className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                >
                  <Database className="h-3 w-3" />
                  Load Cached Snapshot
                </button>
              )}
              <button
                type="button"
                onClick={handleLoadDemoFallback}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
              >
                <AlertTriangle className="h-3 w-3 text-amber-600" />
                Preview Demo Fallback (Not Live)
              </button>
            </div>
          </div>
        )}

        {/* Success or clearly labelled fallback state */}
        {!loading && result && (
          <div className="space-y-3">
            {activeDataSource === 'live' ? (
              <div className="flex flex-col gap-2.5 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
                  <span className="font-semibold">
                    LIVE OpenSky Data —{' '}
                    {result.totalStates === 0
                      ? '0 aircraft in this area'
                      : `${result.totalStates} aircraft state vector${result.totalStates === 1 ? '' : 's'}`}
                  </span>
                  {result.truncated && (
                    <span className="font-mono text-[11px] text-emerald-800">
                      (showing first {result.returnedCount})
                    </span>
                  )}
                </div>
                <span className="font-mono text-[11px] text-emerald-800 tabular-nums">
                  Snapshot: {result.timestampIso ? formatUtcTimestamp(result.timestampIso) : '—'}
                </span>
              </div>
            ) : (
              <div className="flex flex-col gap-2 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-3 text-xs text-amber-950 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <p className="font-semibold">
                      {activeDataSource === 'cached'
                        ? 'CACHED SNAPSHOT — NOT LIVE OPENSKY DATA'
                        : 'DEMO FALLBACK DATA — NOT LIVE OPENSKY DATA'}
                    </p>
                    <p className="mt-0.5 text-[11px] text-amber-900">
                      {result.fallbackReason ??
                        'Displaying fallback aircraft records while live OpenSky data is unavailable.'}
                    </p>
                    {result.cachedAtIso && (
                      <p className="mt-0.5 font-mono text-[11px] text-amber-800 tabular-nums">
                        {activeDataSource === 'cached' ? 'Cached at' : 'Generated at'}:{' '}
                        {formatUtcTimestamp(result.cachedAtIso)}
                        {result.fallbackErrorCode ? ` · Trigger: ${result.fallbackErrorCode}` : ''}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 pl-6 sm:pl-0">
                  <button
                    type="button"
                    onClick={() => void handleRetrieve()}
                    className="rounded-md border border-amber-300 bg-white px-2.5 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
                  >
                    Retry Live
                  </button>
                  <button
                    type="button"
                    onClick={handleClearFallback}
                    className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Clear {activeDataSource === 'demo' ? 'Demo' : 'Fallback'}
                  </button>
                </div>
              </div>
            )}

            {result.states.length === 0 ? (
              <div className="rounded-md border border-slate-200 bg-slate-50 px-4 py-6 text-center text-xs text-slate-600">
                No aircraft state vectors were reported by OpenSky for the selected bounding box and filters.
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div className="relative w-full max-w-xs">
                    <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Filter by ICAO24, callsign, or country..."
                      className="w-full rounded-md border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                  <span className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                    {filteredStates.length} / {result.states.length} rows
                  </span>
                </div>

                <div className="overflow-x-auto rounded-md border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-medium uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-3 py-2 whitespace-nowrap">ICAO24</th>
                        <th className="px-3 py-2 whitespace-nowrap">Callsign</th>
                        <th className="px-3 py-2 whitespace-nowrap">Origin Country</th>
                        <th className="px-3 py-2 whitespace-nowrap">Lat / Lon</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">Baro Alt (m)</th>
                        <th className="px-3 py-2 whitespace-nowrap">Status</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">Vel (m/s)</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">Track (°)</th>
                        <th className="px-3 py-2 text-right whitespace-nowrap">Vert (m/s)</th>
                        <th className="px-3 py-2 whitespace-nowrap">Pos Update</th>
                        <th className="px-3 py-2 whitespace-nowrap">Last Contact</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {filteredStates.length === 0 ? (
                        <tr>
                          <td
                            colSpan={11}
                            className="px-4 py-6 text-center text-xs text-slate-500"
                          >
                            No aircraft match "{searchQuery}".
                          </td>
                        </tr>
                      ) : (
                        filteredStates.map((ac, idx) => {
                          const status = formatGroundStatus(ac.onGround);
                          return (
                            <tr
                              key={`${ac.icao24 || 'unknown'}-${ac.lastContact ?? idx}`}
                              className="hover:bg-slate-50/70"
                            >
                              <td className="px-3 py-2 font-mono font-medium text-slate-900 whitespace-nowrap">
                                {ac.icao24 || '—'}
                              </td>
                              <td className="px-3 py-2 font-mono text-slate-800 whitespace-nowrap">
                                {ac.callsign ?? '—'}
                              </td>
                              <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                                {ac.originCountry || 'Unknown'}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-600 tabular-nums whitespace-nowrap">
                                {formatPosition(ac)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                                {formatNumber(ac.baroAltitude, 0)}
                              </td>
                              <td className={`px-3 py-2 font-medium whitespace-nowrap ${status.className}`}>
                                {status.label}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                                {formatNumber(ac.velocity, 1)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                                {formatNumber(ac.trueTrack, 0)}
                              </td>
                              <td className="px-3 py-2 text-right font-mono text-[11px] text-slate-700 tabular-nums whitespace-nowrap">
                                {formatVerticalRate(ac.verticalRate)}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                                {formatUnixUtcShort(ac.timePosition)}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                                {formatUnixUtcShort(ac.lastContact)}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
