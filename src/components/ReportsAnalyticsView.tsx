import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Download,
  FileText,
  Filter,
  Loader2,
  Printer,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { Disruption, RecoveryPlan } from '../db/models';
import {
  backendApi,
  type AirportOperationalItem,
  type PipelineRunSummary,
  type ReportsAnalyticsResponse,
  type WhatsAppMessageItem,
} from '../lib/backendApi';
import { downloadTextFile, formatUtcShort } from '../lib/format';

interface ReportsAnalyticsViewProps {
  isFlaskConnected: boolean;
  onNavigate?: (tab: 'overview' | 'flights' | 'disruptions' | 'pipeline' | 'comms') => void;
}

type DatePreset = 'ALL' | '24H' | '7D' | '30D';

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function isoDateOffset(daysAgo: number): string {
  const dt = new Date();
  dt.setUTCDate(dt.getUTCDate() - daysAgo);
  return dt.toISOString().slice(0, 10);
}

const HEALTH_TEXT_CLASSES: Record<string, string> = {
  NORMAL: 'text-emerald-700',
  DELAYED: 'text-amber-700',
  DISRUPTED: 'text-orange-700',
  CRITICAL: 'text-red-700',
};

const SEVERITY_BADGES: Record<string, string> = {
  CRITICAL: 'border-red-200 bg-red-50 text-red-700',
  HIGH: 'border-orange-200 bg-orange-50 text-orange-700',
  MEDIUM: 'border-amber-200 bg-amber-50 text-amber-800',
  LOW: 'border-slate-200 bg-slate-50 text-slate-700',
};

const STATUS_BADGES: Record<string, string> = {
  COMPLETED: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  RESOLVED: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  ACTIVE: 'border-red-200 bg-red-50 text-red-700',
  IN_PROGRESS: 'border-blue-200 bg-blue-50 text-blue-700',
  INVESTIGATING: 'border-amber-200 bg-amber-50 text-amber-800',
  DETECTED: 'border-purple-200 bg-purple-50 text-purple-700',
  PENDING: 'border-slate-200 bg-slate-50 text-slate-700',
};

function BreakdownChart({
  title,
  subtitle,
  data,
  colorForKey,
}: {
  title: string;
  subtitle: string;
  data: Record<string, number>;
  colorForKey: (key: string) => string;
}) {
  const entries = useMemo(
    () => Object.entries(data).sort((a, b) => b[1] - a[1]),
    [data]
  );
  const total = entries.reduce((sum, [, v]) => sum + v, 0);

  return (
    <section className="break-inside-avoid rounded-lg border border-slate-200 bg-white p-5">
      <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
      <p className="mt-0.5 text-xs text-slate-500">
        {subtitle} · <span className="font-mono tabular-nums">{total}</span> total
      </p>

      {entries.length === 0 ? (
        <p className="mt-6 text-xs text-slate-500">No records match the current filters.</p>
      ) : (
        <div className="mt-4 space-y-3">
          {entries.map(([key, count]) => {
            const pct = total > 0 ? Math.round((count / total) * 100) : 0;
            return (
              <div key={key}>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">{key.replace(/_/g, ' ')}</span>
                  <span className="font-mono text-slate-600 tabular-nums">
                    {count} ({pct}%)
                  </span>
                </div>
                <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${colorForKey(key)}`}
                    style={{ width: `${Math.max(pct, count > 0 ? 4 : 0)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function ReportsAnalyticsView({
  isFlaskConnected,
  onNavigate,
}: ReportsAnalyticsViewProps) {
  const [airports, setAirports] = useState<AirportOperationalItem[]>([]);
  const [analytics, setAnalytics] = useState<ReportsAnalyticsResponse | null>(null);
  const [pipelineRuns, setPipelineRuns] = useState<PipelineRunSummary[]>([]);
  const [waMessages, setWaMessages] = useState<WhatsAppMessageItem[]>([]);
  const [disruptions, setDisruptions] = useState<Disruption[]>([]);
  const [recoveryPlans, setRecoveryPlans] = useState<RecoveryPlan[]>([]);

  const [airportId, setAirportId] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [activePreset, setActivePreset] = useState<DatePreset>('ALL');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printNotice, setPrintNotice] = useState<string | null>(null);

  const loadAnalytics = useCallback(
    async (
      filters: { airportId: string; dateFrom: string; dateTo: string },
      isRefresh = false
    ) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const [analyticsRes, overviewRes, runsRes, waRes, disRes, plansRes] = await Promise.all([
          backendApi.reports.getAnalytics(
            {
              ...(filters.airportId ? { airportId: filters.airportId } : {}),
              ...(filters.dateFrom ? { dateFrom: filters.dateFrom } : {}),
              ...(filters.dateTo ? { dateTo: filters.dateTo } : {}),
            },
            { preferFlask: isFlaskConnected }
          ),
          backendApi.getDashboardOverview({ preferFlask: isFlaskConnected }),
          backendApi.pipeline.listRuns({ preferFlask: isFlaskConnected }),
          backendApi.whatsapp.listMessages({ preferFlask: isFlaskConnected }),
          backendApi.disruptions.list(),
          backendApi.recoveryPlans.list(),
        ]);

        if (!analyticsRes.ok) {
          setError(analyticsRes.error);
        } else {
          setAnalytics(analyticsRes.data);
        }

        if (overviewRes.ok) {
          setAirports(overviewRes.data.airports);
        }
        if (runsRes.ok) {
          setPipelineRuns(runsRes.data.items);
        }
        if (waRes.ok) {
          setWaMessages(waRes.data.items);
        }
        if (disRes.ok && Array.isArray(disRes.data.items)) {
          setDisruptions(disRes.data.items);
        } else if (overviewRes.ok && Array.isArray(overviewRes.data.disruptions)) {
          setDisruptions(overviewRes.data.disruptions);
        }
        if (plansRes.ok && Array.isArray(plansRes.data.items)) {
          setRecoveryPlans(plansRes.data.items);
        } else if (overviewRes.ok && Array.isArray(overviewRes.data.recoveryPlans)) {
          setRecoveryPlans(overviewRes.data.recoveryPlans);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isFlaskConnected]
  );

  useEffect(() => {
    void loadAnalytics({ airportId, dateFrom, dateTo }, analytics !== null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [airportId, dateFrom, dateTo, loadAnalytics]);

  const applyPreset = (preset: DatePreset) => {
    setActivePreset(preset);
    if (preset === 'ALL') {
      setDateFrom('');
      setDateTo('');
    } else if (preset === '24H') {
      setDateFrom(isoDateOffset(1));
      setDateTo(isoDateOffset(0));
    } else if (preset === '7D') {
      setDateFrom(isoDateOffset(7));
      setDateTo(isoDateOffset(0));
    } else if (preset === '30D') {
      setDateFrom(isoDateOffset(30));
      setDateTo(isoDateOffset(0));
    }
  };

  const clearFilters = () => {
    setAirportId('');
    setDateFrom('');
    setDateTo('');
    setActivePreset('ALL');
  };

  const hasFilters = Boolean(airportId || dateFrom || dateTo);

  const filteredDisruptions = useMemo(() => {
    return disruptions.filter((d) => {
      if (airportId) {
        const matchesAirport =
          d.originAirportId === airportId ||
          d.destinationAirportId === airportId ||
          (d.flightNumber && d.flightNumber.includes(airportId.replace('APT-', '').replace(/-\d+$/, '')));
        if (!matchesAirport && (d.originAirportId || d.destinationAirportId)) {
          return false;
        }
      }
      if (dateFrom) {
        const ms = Date.parse(d.reportedAt);
        const fromMs = Date.parse(dateFrom);
        if (Number.isFinite(ms) && Number.isFinite(fromMs) && ms < fromMs) return false;
      }
      if (dateTo) {
        const ms = Date.parse(d.reportedAt);
        const toMs = Date.parse(`${dateTo}T23:59:59.999Z`);
        if (Number.isFinite(ms) && Number.isFinite(toMs) && ms > toMs) return false;
      }
      return true;
    });
  }, [disruptions, airportId, dateFrom, dateTo]);

  const filteredRecoveryPlans = useMemo(() => {
    const disIds = new Set(filteredDisruptions.map((d) => d.id));
    return recoveryPlans.filter((p) => {
      if (airportId && filteredDisruptions.length > 0 && !disIds.has(p.disruptionId)) {
        return false;
      }
      if (dateFrom) {
        const ms = Date.parse(p.createdAt);
        const fromMs = Date.parse(dateFrom);
        if (Number.isFinite(ms) && Number.isFinite(fromMs) && ms < fromMs) return false;
      }
      if (dateTo) {
        const ms = Date.parse(p.createdAt);
        const toMs = Date.parse(`${dateTo}T23:59:59.999Z`);
        if (Number.isFinite(ms) && Number.isFinite(toMs) && ms > toMs) return false;
      }
      return true;
    });
  }, [recoveryPlans, filteredDisruptions, airportId, dateFrom, dateTo]);

  const handleExportJson = () => {
    if (!analytics) return;
    const payload = {
      ...analytics,
      disruptionsCount: filteredDisruptions.length,
      disruptions: filteredDisruptions,
      recoveryPlansCount: filteredRecoveryPlans.length,
      recoveryPlans: filteredRecoveryPlans,
      pipelineRunsCount: pipelineRuns.length,
      whatsAppMessagesCount: waMessages.length,
    };
    downloadTextFile(
      'aeronexus-operations-report.json',
      JSON.stringify(payload, null, 2),
      'application/json'
    );
  };

  const handleExportCsv = () => {
    if (!analytics) return;
    const lines: string[] = [];
    const pushRow = (cells: Array<string | number | null | undefined>) => {
      lines.push(cells.map(escapeCsvCell).join(','));
    };

    pushRow(['Section', 'Metric', 'Value', 'Notes']);
    pushRow(['Filters', 'Airport', analytics.filters.airportId ?? 'ALL', '']);
    pushRow(['Filters', 'Date From', analytics.filters.dateFrom ?? 'ALL', '']);
    pushRow(['Filters', 'Date To', analytics.filters.dateTo ?? 'ALL', '']);
    pushRow(['FlightPerformance', 'Total Flights', analytics.flightPerformance.total, '']);
    pushRow(['FlightPerformance', 'On-Time Rate %', analytics.flightPerformance.onTimeRatePct, `${analytics.flightPerformance.onTimeCount} on time`]);
    pushRow(['FlightPerformance', 'Delayed', analytics.flightPerformance.delayed, '']);
    pushRow(['FlightPerformance', 'Cancelled', analytics.flightPerformance.cancelled, '']);
    pushRow(['FlightPerformance', 'Diverted', analytics.flightPerformance.diverted, '']);
    pushRow(['FlightPerformance', 'Average Delay (min)', analytics.flightPerformance.avgDelayMinutes, '']);
    pushRow(['RecoveryPerformance', 'Total Plans', analytics.recoveryPerformance.totalPlans, '']);
    pushRow(['RecoveryPerformance', 'Completion Rate %', analytics.recoveryPerformance.completionRatePct, `${analytics.recoveryPerformance.completed} completed`]);
    pushRow(['RecoveryPerformance', 'Pipeline Runs', analytics.recoveryPerformance.pipelineRunsCount, `Avg ${analytics.recoveryPerformance.avgPipelineDurationMs} ms`]);

    for (const apt of analytics.airportPerformance) {
      pushRow([
        'AirportPerformance',
        apt.iataCode,
        apt.totalFlights,
        `Dept:${apt.departures} Arr:${apt.arrivals} Delayed:${apt.delayed} Cancel/Divert:${apt.cancelledOrDiverted} Gates:${apt.availableGates}/${apt.gateCount} ActiveDisruptions:${apt.activeDisruptions} Status:${apt.healthStatus}`,
      ]);
    }

    const pushMap = (section: string, map: Record<string, number> | undefined) => {
      for (const [k, v] of Object.entries(map ?? {})) {
        pushRow([section, k, v, '']);
      }
    };
    pushMap('FlightsByStatus', analytics.breakdowns.flightsByStatus);
    pushMap('GatesByStatus', analytics.breakdowns.gatesByStatus);
    pushMap('BaggageByStatus', analytics.breakdowns.baggageByStatus);
    pushMap('CrewByStatus', analytics.breakdowns.crewByStatus);
    pushMap('DisruptionsByStatus', analytics.breakdowns.disruptionsByStatus);
    pushMap('DisruptionsBySeverity', analytics.breakdowns.disruptionsBySeverity);
    pushMap('DisruptionsByType', analytics.breakdowns.disruptionsByType);
    pushMap('RecoveryPlansByStatus', analytics.breakdowns.recoveryPlansByStatus);

    // Individual Disruption Records (Actual Data)
    pushRow([]);
    pushRow(['--- DISRUPTION RECORDS ---', 'ID', 'Flight / Target', 'Type', 'Severity', 'Status', 'Delay (min)', 'Reported At', 'Root Cause']);
    for (const d of filteredDisruptions) {
      pushRow([
        'DisruptionRecord',
        d.id,
        d.flightNumber ?? (d.affectedFlightIds?.length ? d.affectedFlightIds.join(';') : 'Airport Hub'),
        d.disruptionType,
        d.severity,
        d.status,
        d.delayDurationMinutes ?? 0,
        d.reportedAt,
        d.rootCause ?? d.description ?? '',
      ]);
    }

    // Individual Recovery Action Plans & Outcomes (Actual Data)
    pushRow([]);
    pushRow(['--- RECOVERY ACTION PLANS & OUTCOMES ---', 'ID', 'Disruption ID', 'Strategy', 'Assigned Team', 'Priority', 'Est Recovery Time', 'Status', 'Created At', 'Action Description']);
    for (const p of filteredRecoveryPlans) {
      pushRow([
        'RecoveryOutcome',
        p.id,
        p.disruptionId,
        p.recoveryStrategy,
        p.assignedTeam,
        p.priority,
        p.estimatedRecoveryTime,
        p.status,
        p.createdAt,
        p.actionDescription,
      ]);
    }

    downloadTextFile('aeronexus-operations-report.csv', lines.join('\n'), 'text/csv');
  };

  const selectedAirportLabel = useMemo(() => {
    if (!airportId) return 'All Airports';
    const match = airports.find((apt) => apt.id === airportId);
    return match ? `${match.iataCode} — ${match.name} (${match.city})` : airportId;
  }, [airportId, airports]);

  const handlePrint = () => {
    if (!analytics) {
      setPrintNotice('Report data is still loading. Wait for analytics to finish loading before printing.');
      return;
    }
    if (typeof window === 'undefined' || typeof window.print !== 'function') {
      setPrintNotice(
        'Browser printing is not supported in this environment. Use Export CSV or Export JSON instead.'
      );
      return;
    }

    setPrintNotice(null);
    const previousTitle = document.title;
    const reportDate = new Date().toISOString().slice(0, 10);
    document.title = `AeroNexus-Operations-Report-${reportDate}`;

    let printStarted = false;
    let cleanedUp = false;

    const cleanup = () => {
      if (cleanedUp) return;
      cleanedUp = true;
      document.title = previousTitle;
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
    };

    const handleBeforePrint = () => {
      printStarted = true;
    };

    const handleAfterPrint = () => {
      cleanup();
    };

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);

    try {
      // Must be invoked synchronously inside the click handler so browsers allow the print dialog.
      window.print();
    } catch {
      cleanup();
      setPrintNotice(
        'Unable to open the browser print dialog. Press Ctrl+P (Cmd+P on Mac), open this app in its own browser tab, or use Export CSV / Export JSON.'
      );
      return;
    }

    // Some embedded/sandboxed preview iframes silently ignore window.print() without throwing.
    // Surface a helpful non-blocking message if the print lifecycle never started.
    window.setTimeout(() => {
      if (!printStarted && !cleanedUp) {
        cleanup();
        setPrintNotice(
          'The print dialog did not open — some embedded preview frames block window.print(). Press Ctrl+P (Cmd+P on Mac), open the app in a separate browser tab, or use Export CSV / Export JSON.'
        );
      }
    }, 900);
  };

  const waByStatus = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const m of waMessages) {
      counts[m.deliveryStatus] = (counts[m.deliveryStatus] ?? 0) + 1;
    }
    return counts;
  }, [waMessages]);

  return (
    <div className="space-y-6 print:space-y-4">
      {/* Print-only header */}
      <div className="hidden border-b-2 border-slate-900 pb-3 print:block">
        <div className="flex items-baseline justify-between gap-4">
          <h1 className="text-xl font-bold text-slate-900">
            AeroNexus — Operational Analytics Report
          </h1>
          <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-slate-600">
            Operations Report
          </span>
        </div>
        <p className="mt-1 text-xs text-slate-600">
          Generated {analytics ? formatUtcShort(analytics.generatedAt) : formatUtcShort(new Date().toISOString())} ·
          Airport: {selectedAirportLabel} · Date range: {dateFrom || 'All Time'} to{' '}
          {dateTo || 'Present'}
        </p>
      </div>

      {/* Screen header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between print:hidden">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-blue-700">
            <BarChart3 className="h-4 w-4" />
            <span>Operational Analytics</span>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Reports and Analytics
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Filterable analytics computed from{' '}
            <span className="font-medium text-slate-800">GET /api/reports/analytics</span>
            {analytics?.generatedAt ? ` · Snapshot ${formatUtcShort(analytics.generatedAt)}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadAnalytics({ airportId, dateFrom, dateTo }, true)}
            disabled={loading || refreshing}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={handlePrint}
            disabled={!analytics}
            title="Print report or save as PDF via your browser's print dialog (Ctrl+P / Cmd+P)"
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Printer className="h-3.5 w-3.5" />
            Print / Save PDF
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={!analytics}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleExportJson}
            disabled={!analytics}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export JSON
          </button>
        </div>
      </div>

      {/* Filters bar */}
      <section className="rounded-lg border border-slate-200 bg-white p-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Filter className="h-3.5 w-3.5 text-blue-700" />
            <span>Report Filters</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {([
              ['ALL', 'All Time'],
              ['24H', 'Last 24h'],
              ['7D', 'Last 7d'],
              ['30D', 'Last 30d'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => applyPreset(key)}
                className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                  activePreset === key
                    ? 'border-blue-600 bg-blue-50 text-blue-700'
                    : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="ml-1 text-xs font-medium text-slate-600 hover:text-slate-900 hover:underline"
              >
                Clear
              </button>
            )}
          </div>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <label className="block text-xs font-medium text-slate-700">
            Airport
            <select
              value={airportId}
              onChange={(e) => setAirportId(e.target.value)}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
            >
              <option value="">All Airports</option>
              {airports.map((apt) => (
                <option key={apt.id} value={apt.id}>
                  {apt.iataCode} — {apt.name} ({apt.city})
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Date From
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => {
                setDateFrom(e.target.value);
                setActivePreset('ALL');
              }}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
            />
          </label>
          <label className="block text-xs font-medium text-slate-700">
            Date To
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setActivePreset('ALL');
              }}
              className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
            />
          </label>
        </div>
      </section>

      {printNotice && (
        <div
          role="status"
          className="flex items-start justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950 print:hidden"
        >
          <div className="flex items-start gap-2">
            <Printer className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <span>{printNotice}</span>
          </div>
          <button
            type="button"
            onClick={() => setPrintNotice(null)}
            aria-label="Dismiss print notice"
            className="rounded p-0.5 text-amber-800 hover:bg-amber-100"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 print:hidden"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}

      {loading && !analytics ? (
        <div className="flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white py-16 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
          Loading operational analytics...
        </div>
      ) : analytics ? (
        <>
          {/* Flight Performance KPI Strip */}
          <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
            {[
              {
                label: 'Total Flights',
                value: String(analytics.flightPerformance.total),
                sub: `${analytics.flightPerformance.onTimeCount} on time`,
                tone: 'text-slate-900',
              },
              {
                label: 'On-Time Rate',
                value: `${analytics.flightPerformance.onTimeRatePct}%`,
                sub: 'Schedule adherence',
                tone:
                  analytics.flightPerformance.onTimeRatePct >= 80
                    ? 'text-emerald-700'
                    : 'text-amber-700',
              },
              {
                label: 'Delayed Flights',
                value: String(analytics.flightPerformance.delayed),
                sub: `Avg ${analytics.flightPerformance.avgDelayMinutes} min`,
                tone: analytics.flightPerformance.delayed > 0 ? 'text-amber-700' : 'text-slate-900',
              },
              {
                label: 'Cancelled / Diverted',
                value: String(
                  analytics.flightPerformance.cancelled + analytics.flightPerformance.diverted
                ),
                sub: `${analytics.flightPerformance.cancelled} cxl · ${analytics.flightPerformance.diverted} div`,
                tone:
                  analytics.flightPerformance.cancelled + analytics.flightPerformance.diverted > 0
                    ? 'text-red-700'
                    : 'text-slate-900',
              },
              {
                label: 'Active Disruptions',
                value: String(analytics.disruptionSummary.active),
                sub: `${analytics.disruptionSummary.resolved} resolved`,
                tone: analytics.disruptionSummary.active > 0 ? 'text-orange-700' : 'text-emerald-700',
              },
              {
                label: 'Plan Completion',
                value: `${analytics.recoveryPerformance.completionRatePct}%`,
                sub: `${analytics.recoveryPerformance.completed}/${analytics.recoveryPerformance.totalPlans} plans`,
                tone: 'text-blue-700',
              },
            ].map((card) => (
              <div key={card.label} className="px-4 py-4">
                <p className="text-xs font-medium text-slate-500">{card.label}</p>
                <p className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${card.tone}`}>
                  {card.value}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">{card.sub}</p>
              </div>
            ))}
          </div>

          {/* Empty filtered state hint */}
          {analytics.flightPerformance.total === 0 &&
            analytics.disruptionSummary.total === 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-5 py-4 text-xs text-amber-900">
                No flights or disruption records matched the selected airport/date filter.{' '}
                {hasFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="font-semibold underline hover:text-amber-950"
                  >
                    Reset filters
                  </button>
                )}
              </div>
            )}

          {/* Airport Operational Performance Table */}
          <section className="break-inside-avoid rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Airport Operational Performance
                </h2>
                <p className="text-xs text-slate-500">
                  Departures, arrivals, delays, gate availability, and active disruptions per hub.
                </p>
              </div>
              <span className="text-xs font-medium text-slate-500">
                {analytics.airportPerformance.length} airport(s)
              </span>
            </div>
            <div className="overflow-x-auto print:overflow-visible">
              <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Airport</th>
                    <th className="px-4 py-2.5 font-semibold">Status</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Departures</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Arrivals</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Delayed</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Cxl / Div</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Gates Avail.</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Disruptions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 bg-white">
                  {analytics.airportPerformance.map((apt) => (
                    <tr key={apt.airportId}>
                      <td className="px-4 py-2.5">
                        <span className="font-mono font-semibold text-slate-900">{apt.iataCode}</span>{' '}
                        <span className="text-slate-600">— {apt.city}</span>
                      </td>
                      <td className={`px-4 py-2.5 font-semibold ${HEALTH_TEXT_CLASSES[apt.healthStatus] ?? 'text-slate-700'}`}>
                        {apt.healthStatus}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {apt.departures}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {apt.arrivals}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${apt.delayed > 0 ? 'font-semibold text-amber-700' : 'text-slate-600'}`}>
                        {apt.delayed}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${apt.cancelledOrDiverted > 0 ? 'font-semibold text-red-700' : 'text-slate-600'}`}>
                        {apt.cancelledOrDiverted}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                        {apt.availableGates}/{apt.gateCount}
                      </td>
                      <td className={`px-4 py-2.5 text-right font-mono tabular-nums ${apt.activeDisruptions > 0 ? 'font-semibold text-orange-700' : 'text-slate-600'}`}>
                        {apt.activeDisruptions}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Distribution Charts Grid */}
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            <BreakdownChart
              title="Flight Status Distribution"
              subtitle="Filtered schedule breakdown"
              data={analytics.breakdowns.flightsByStatus}
              colorForKey={(k) =>
                k === 'CANCELLED' || k === 'DIVERTED'
                  ? 'bg-red-600'
                  : k === 'DELAYED'
                  ? 'bg-amber-500'
                  : k === 'ARRIVED'
                  ? 'bg-emerald-600'
                  : 'bg-blue-700'
              }
            />
            <BreakdownChart
              title="Disruptions by Severity"
              subtitle="Filtered disruption events"
              data={analytics.breakdowns.disruptionsBySeverity}
              colorForKey={(k) =>
                k === 'CRITICAL'
                  ? 'bg-red-600'
                  : k === 'HIGH'
                  ? 'bg-orange-500'
                  : k === 'MEDIUM'
                  ? 'bg-amber-500'
                  : 'bg-slate-400'
              }
            />
            <BreakdownChart
              title="Disruptions by Type"
              subtitle="Root-cause category frequency"
              data={analytics.breakdowns.disruptionsByType}
              colorForKey={(k) =>
                k === 'WEATHER'
                  ? 'bg-blue-600'
                  : k === 'TECHNICAL'
                  ? 'bg-orange-500'
                  : k === 'RUNWAY'
                  ? 'bg-red-600'
                  : k === 'SECURITY'
                  ? 'bg-slate-800'
                  : 'bg-amber-500'
              }
            />
            <BreakdownChart
              title="Gate Utilization"
              subtitle="Gate status across scope"
              data={analytics.breakdowns.gatesByStatus}
              colorForKey={(k) =>
                k === 'AVAILABLE'
                  ? 'bg-emerald-600'
                  : k === 'MAINTENANCE' || k === 'CLOSED'
                  ? 'bg-red-600'
                  : 'bg-blue-700'
              }
            />
            <BreakdownChart
              title="Baggage Health"
              subtitle={`${analytics.baggageSummary.delayedOrLost} delayed/lost`}
              data={analytics.breakdowns.baggageByStatus}
              colorForKey={(k) =>
                k === 'LOST'
                  ? 'bg-red-600'
                  : k === 'DELAYED'
                  ? 'bg-amber-500'
                  : k === 'CLAIMED' || k === 'ARRIVED'
                  ? 'bg-emerald-600'
                  : 'bg-blue-700'
              }
            />
            <BreakdownChart
              title="Crew Readiness"
              subtitle={`${analytics.crewSummary.available} available (active/standby)`}
              data={analytics.breakdowns.crewByStatus}
              colorForKey={(k) =>
                k === 'ACTIVE' || k === 'STANDBY'
                  ? 'bg-emerald-600'
                  : k === 'ON_LEAVE'
                  ? 'bg-red-600'
                  : 'bg-blue-700'
              }
            />
          </div>

          {/* Disruption Records & Recovery Action Outcomes */}
          <section className="space-y-5">
            <div className="break-inside-avoid rounded-lg border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-4 w-4 text-orange-600" />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Disruption Records ({filteredDisruptions.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Actual disruption events matching selected airport and date filters.
                    </p>
                  </div>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('disruptions')}
                    className="text-xs font-medium text-blue-700 hover:underline print:hidden"
                  >
                    Open Disruption Manager →
                  </button>
                )}
              </div>
              {filteredDisruptions.length === 0 ? (
                <p className="px-5 py-6 text-xs text-slate-500">
                  No disruption records match the active filter criteria.
                </p>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Disruption ID</th>
                        <th className="px-4 py-2.5 font-semibold">Target / Flight</th>
                        <th className="px-4 py-2.5 font-semibold">Type</th>
                        <th className="px-4 py-2.5 font-semibold">Severity</th>
                        <th className="px-4 py-2.5 font-semibold">Status</th>
                        <th className="px-4 py-2.5 font-semibold text-right">Delay</th>
                        <th className="px-4 py-2.5 font-semibold">Reported At</th>
                        <th className="px-4 py-2.5 font-semibold">Root Cause</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredDisruptions.map((d) => (
                        <tr key={d.id}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{d.id}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-700">
                            {d.flightNumber || (d.affectedFlightIds?.length ? d.affectedFlightIds.join(', ') : 'Airport Hub')}
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">{d.disruptionType}</td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-block rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                SEVERITY_BADGES[d.severity] ?? 'border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              {d.severity}
                            </span>
                          </td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-block rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                STATUS_BADGES[d.status] ?? 'border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              {d.status}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                            {d.delayDurationMinutes ? `${d.delayDurationMinutes} min` : '—'}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-500">{formatUtcShort(d.reportedAt)}</td>
                          <td className="max-w-xs truncate px-4 py-2.5 text-slate-600" title={d.rootCause || d.description}>
                            {d.rootCause || d.description || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="break-inside-avoid rounded-lg border border-slate-200 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-5 py-4">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <div>
                    <h2 className="text-sm font-semibold text-slate-900">
                      Recovery Action Plans &amp; Outcomes ({filteredRecoveryPlans.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Operational recovery outcomes, responsible teams, and execution status.
                    </p>
                  </div>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('pipeline')}
                    className="text-xs font-medium text-blue-700 hover:underline print:hidden"
                  >
                    Open 6-Agent Pipeline →
                  </button>
                )}
              </div>
              {filteredRecoveryPlans.length === 0 ? (
                <p className="px-5 py-6 text-xs text-slate-500">
                  No recovery action plans match the active filter criteria.
                </p>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Plan ID</th>
                        <th className="px-4 py-2.5 font-semibold">Disruption ID</th>
                        <th className="px-4 py-2.5 font-semibold">Strategy</th>
                        <th className="px-4 py-2.5 font-semibold">Assigned Team</th>
                        <th className="px-4 py-2.5 font-semibold">Priority</th>
                        <th className="px-4 py-2.5 font-semibold">Est. Recovery</th>
                        <th className="px-4 py-2.5 font-semibold">Status</th>
                        <th className="px-4 py-2.5 font-semibold">Action Description</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {filteredRecoveryPlans.map((p) => (
                        <tr key={p.id}>
                          <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">{p.id}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-600">{p.disruptionId}</td>
                          <td className="px-4 py-2.5 font-medium text-slate-800">{p.recoveryStrategy}</td>
                          <td className="px-4 py-2.5 text-slate-600">{p.assignedTeam}</td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-block rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                SEVERITY_BADGES[p.priority] ?? 'border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              {p.priority}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-700">{p.estimatedRecoveryTime}</td>
                          <td className="px-4 py-2.5">
                            <span
                              className={`inline-block rounded border px-2 py-0.5 text-[10px] font-semibold uppercase ${
                                STATUS_BADGES[p.status] ?? 'border-slate-200 bg-slate-50 text-slate-700'
                              }`}
                            >
                              {p.status}
                            </span>
                          </td>
                          <td className="max-w-md truncate px-4 py-2.5 text-slate-600" title={p.actionDescription}>
                            {p.actionDescription}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </section>

          {/* Recovery Performance, Pipeline Runs & Notifications */}
          <div className="grid gap-5 lg:grid-cols-2">
            <section className="break-inside-avoid rounded-lg border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Recovery Performance &amp; AI Pipeline Runs
                  </h2>
                  <p className="text-xs text-slate-500">
                    Plan execution progress and 6-agent pipeline turnaround.
                  </p>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('pipeline')}
                    className="text-xs font-medium text-blue-700 hover:underline print:hidden"
                  >
                    Open Pipeline
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3 border-b border-slate-200 bg-slate-50/70 px-5 py-3.5 sm:grid-cols-4">
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Completed</p>
                  <p className="font-mono text-lg font-semibold text-emerald-700 tabular-nums">
                    {analytics.recoveryPerformance.completed}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500">In Progress</p>
                  <p className="font-mono text-lg font-semibold text-blue-700 tabular-nums">
                    {analytics.recoveryPerformance.inProgress}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Pipeline Runs</p>
                  <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {analytics.recoveryPerformance.pipelineRunsCount}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-slate-500">Avg Duration</p>
                  <p className="font-mono text-lg font-semibold text-slate-900 tabular-nums">
                    {analytics.recoveryPerformance.avgPipelineDurationMs > 0
                      ? `${analytics.recoveryPerformance.avgPipelineDurationMs} ms`
                      : '—'}
                  </p>
                </div>
              </div>
              {pipelineRuns.length === 0 ? (
                <p className="px-5 py-6 text-xs text-slate-500">
                  No AI pipeline runs recorded in the current server session.
                </p>
              ) : (
                <div className="overflow-x-auto print:overflow-visible">
                  <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-2 font-semibold">Run ID</th>
                        <th className="px-4 py-2 font-semibold">Status</th>
                        <th className="px-4 py-2 font-semibold">Priority</th>
                        <th className="px-4 py-2 font-semibold text-right">Duration</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pipelineRuns.slice(0, 6).map((r) => (
                        <tr key={r.runId}>
                          <td className="px-4 py-2.5 font-mono text-slate-900">{r.runId}</td>
                          <td className="px-4 py-2.5 text-slate-700">{r.status}</td>
                          <td className="px-4 py-2.5 text-slate-700">{r.overallPriority ?? '—'}</td>
                          <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-600">
                            {r.durationMs} ms
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="break-inside-avoid rounded-lg border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Passenger Notifications Log</h2>
                  <p className="text-xs text-slate-500">
                    WhatsApp delivery statuses reported by Twilio/backend.
                  </p>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('comms')}
                    className="text-xs font-medium text-blue-700 hover:underline print:hidden"
                  >
                    Open Comms
                  </button>
                )}
              </div>
              {waMessages.length === 0 ? (
                <p className="px-5 py-8 text-xs text-slate-500">
                  No WhatsApp notifications dispatched in this server session.
                </p>
              ) : (
                <div className="p-5">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {Object.entries(waByStatus).map(([status, count]) => (
                      <div
                        key={status}
                        className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5"
                      >
                        <p className="text-[11px] font-medium text-slate-500">{status}</p>
                        <p className="mt-0.5 font-mono text-xl font-semibold text-slate-900 tabular-nums">
                          {count}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
          {/* Print-only footer */}
          <footer className="hidden border-t border-slate-300 pt-2 text-[10px] text-slate-500 print:block">
            AeroNexus Intelligent Airport Disruption Management &amp; Recovery System · Report snapshot{' '}
            {formatUtcShort(analytics.generatedAt)} · Source: GET /api/reports/analytics
          </footer>
        </>
      ) : null}
    </div>
  );
}
