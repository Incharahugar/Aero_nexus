import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  Bot,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  FlaskConical,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import {
  type Airport,
  BOOKING_STATUS_LABELS,
  type BookingWithRelations,
  DISRUPTION_SEVERITY_LABELS,
  DISRUPTION_STATUS_LABELS,
  FLIGHT_STATUS_LABELS,
  type FlightWithAirports,
  GATE_STATUS_LABELS,
  RECOVERY_STATUS_LABELS,
  TRAVEL_STATUS_LABELS,
} from '../db/models';
import {
  type AgentDescriptor,
  type AgentExecutionResponse,
  type DashboardOverviewResponse,
  type DisruptionAiAnalysis,
  type NotificationItem,
  type NotificationSeverity,
  type OperationalHealthStatus,
  type PipelinePrioritizedAction,
  type PipelineRunRecord,
  type SimulationScenario,
  type SimulationTriggerResponse,
  backendApi,
} from '../lib/backendApi';
import type { DetectionHistoryEntry } from '../engine/detectionTypes';
import {
  formatUtcShort,
  getBookingStatusTextClass,
  getDisruptionSeverityDotClass,
  getDisruptionSeverityTextClass,
  getDisruptionStatusTextClass,
  getFlightStatusTextClass,
  getGateStatusTextClass,
  getRecoveryStatusTextClass,
  getTravelStatusTextClass,
} from '../lib/format';
import { LiveFlightMap } from './LiveFlightMap';
import { RecoveryPlanDisplay } from './RecoveryPlanDisplay';
import { RelationshipDiagram } from './RelationshipDiagram';

interface OverviewViewProps {
  airports: Airport[];
  flights: FlightWithAirports[];
  passengerCount: number;
  bookings: BookingWithRelations[];
  gateCount: number;
  baggageCount: number;
  crewCount: number;
  disruptionCount: number;
  isFlaskConnected?: boolean;
  canMutate?: boolean;
  canAdmin?: boolean;
  onBackendMutated?: () => void;
  onSavePipelineRecommendation?: (action: PipelinePrioritizedAction, runId: string) => void;
  onNotificationsCountChange?: (unreadCount: number) => void;
  onNavigate: (
    tab:
      | 'overview'
      | 'airports'
      | 'flights'
      | 'passengers'
      | 'bookings'
      | 'gates'
      | 'baggage'
      | 'crew'
      | 'disruptions'
      | 'engine'
      | 'pipeline'
      | 'comms'
      | 'reports'
      | 'schema'
  ) => void;
  onAddAirport: () => void;
  onAddFlight: () => void;
  onAddBooking: () => void;
}

const HEALTH_STYLES: Record<
  OperationalHealthStatus,
  { label: string; dot: string; text: string; border: string; bg: string }
> = {
  NORMAL: {
    label: 'Normal',
    dot: 'bg-emerald-500',
    text: 'text-emerald-800',
    border: 'border-emerald-200',
    bg: 'bg-emerald-50',
  },
  DELAYED: {
    label: 'Delayed',
    dot: 'bg-amber-500',
    text: 'text-amber-800',
    border: 'border-amber-200',
    bg: 'bg-amber-50',
  },
  DISRUPTED: {
    label: 'Disrupted',
    dot: 'bg-orange-500',
    text: 'text-orange-800',
    border: 'border-orange-200',
    bg: 'bg-orange-50',
  },
  CRITICAL: {
    label: 'Critical',
    dot: 'bg-red-600',
    text: 'text-red-800',
    border: 'border-red-200',
    bg: 'bg-red-50',
  },
};

const NOTIFICATION_DOT: Record<NotificationSeverity, string> = {
  CRITICAL: 'bg-red-600',
  HIGH: 'bg-orange-500',
  WARNING: 'bg-amber-500',
  INFO: 'bg-blue-600',
};

const SCENARIO_OPTIONS: Array<{ value: SimulationScenario; label: string; defaultDelay: string }> = [
  { value: 'DELAY_SPIKE', label: 'Delay Spike (+90m)', defaultDelay: '90' },
  { value: 'WEATHER_HOLD', label: 'Weather Hold (+75m)', defaultDelay: '75' },
  { value: 'GATE_OUTAGE', label: 'Gate Outage (Maintenance)', defaultDelay: '45' },
  { value: 'CANCEL_FLIGHT', label: 'Flight Cancellation', defaultDelay: '0' },
  { value: 'DIVERT_FLIGHT', label: 'Flight Diversion', defaultDelay: '120' },
  { value: 'AIRPORT_DISRUPTION', label: 'Airport-Wide Disruption', defaultDelay: '60' },
];

const REFRESH_INTERVAL_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0, label: 'Off' },
  { value: 10000, label: '10s' },
  { value: 30000, label: '30s' },
  { value: 60000, label: '60s' },
];

export function OverviewView({
  airports,
  flights,
  passengerCount,
  bookings,
  gateCount,
  baggageCount,
  crewCount,
  disruptionCount,
  isFlaskConnected = false,
  canMutate = true,
  canAdmin = true,
  onBackendMutated,
  onSavePipelineRecommendation,
  onNotificationsCountChange,
  onNavigate,
  onAddAirport,
  onAddFlight,
  onAddBooking,
}: OverviewViewProps) {
  const [overview, setOverview] = useState<DashboardOverviewResponse | null>(null);
  const [latestPipelineRun, setLatestPipelineRun] = useState<PipelineRunRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshIntervalMs, setRefreshIntervalMs] = useState<number>(0);
  const [syncNotice, setSyncNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(null);
  const inFlightRef = useRef(false);

  // Agents state
  const [agents, setAgents] = useState<AgentDescriptor[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState('disruption-detection-agent');
  const [agentDisruptionId, setAgentDisruptionId] = useState('');
  const [agentRunning, setAgentRunning] = useState(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [agentResult, setAgentResult] = useState<AgentExecutionResponse | null>(null);

  // Simulation state
  const [simScenario, setSimScenario] = useState<SimulationScenario>('WEATHER_HOLD');
  const [simAirportId, setSimAirportId] = useState('');
  const [simFlightId, setSimFlightId] = useState('');
  const [simGateId, setSimGateId] = useState('');
  const [simSeverity, setSimSeverity] = useState<'AUTO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('AUTO');
  const [simDelayMinutes, setSimDelayMinutes] = useState('75');
  const [simReason, setSimReason] = useState('');
  const [simAutoRunPipeline, setSimAutoRunPipeline] = useState(false);
  const [simRunning, setSimRunning] = useState(false);
  const [simStage, setSimStage] = useState<string | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<SimulationTriggerResponse | null>(null);
  const [simPipelineRun, setSimPipelineRun] = useState<PipelineRunRecord | null>(null);
  const [simPipelineError, setSimPipelineError] = useState<string | null>(null);
  const [simHistory, setSimHistory] = useState<DetectionHistoryEntry[]>([]);

  // Notifications state
  const [notifFilter, setNotifFilter] = useState<'ALL' | 'UNREAD'>('ALL');
  const [notifBusyId, setNotifBusyId] = useState<string | null>(null);
  const [notifError, setNotifError] = useState<string | null>(null);
  const [showNewNotifForm, setShowNewNotifForm] = useState(false);
  const [newNotifTitle, setNewNotifTitle] = useState('');
  const [newNotifMessage, setNewNotifMessage] = useState('');
  const [newNotifSeverity, setNewNotifSeverity] = useState<NotificationSeverity>('WARNING');

  const loadCommandCentre = useCallback(
    async (isRefresh = false) => {
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setError(null);

      try {
        const [overviewRes, agentsRes, runsRes, simsRes] = await Promise.all([
          backendApi.getDashboardOverview({ preferFlask: isFlaskConnected }),
          backendApi.agents.list({ preferFlask: isFlaskConnected }),
          backendApi.pipeline.listRuns({ preferFlask: isFlaskConnected }),
          backendApi.simulations.list({ preferFlask: isFlaskConnected }),
        ]);

        if (!overviewRes.ok) {
          setError(overviewRes.error);
          if (isRefresh) {
            setSyncNotice({ kind: 'error', text: `Refresh failed: ${overviewRes.error}` });
          }
        } else {
          setOverview(overviewRes.data);
          onNotificationsCountChange?.(overviewRes.data.unreadNotificationsCount);
          setSimFlightId((prev) =>
            prev || overviewRes.data.flights[0]?.id || ''
          );
          setAgentDisruptionId((prev) => {
            if (prev) return prev;
            const active = overviewRes.data.disruptions.find((d) => d.status !== 'RESOLVED');
            return active?.id || overviewRes.data.disruptions[0]?.id || '';
          });
          if (isRefresh) {
            setSyncNotice({
              kind: 'success',
              text: `Synced ${formatUtcShort(overviewRes.data.generatedAt)}`,
            });
          }
        }

        if (agentsRes.ok) {
          setAgents(agentsRes.data.agents);
        }

        if (simsRes.ok) {
          setSimHistory(simsRes.data.items);
        }

        if (runsRes.ok && runsRes.data.items.length > 0) {
          const detail = await backendApi.pipeline.getRun(runsRes.data.items[0].runId, {
            preferFlask: isFlaskConnected,
          });
          if (detail.ok) {
            setLatestPipelineRun(detail.data.run);
          }
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
        inFlightRef.current = false;
      }
    },
    [isFlaskConnected, onNotificationsCountChange]
  );

  useEffect(() => {
    void loadCommandCentre(false);
  }, [loadCommandCentre]);

  useEffect(() => {
    if (refreshIntervalMs <= 0) return;
    const timer = window.setInterval(() => {
      void loadCommandCentre(true);
    }, refreshIntervalMs);
    return () => window.clearInterval(timer);
  }, [refreshIntervalMs, loadCommandCentre]);

  const airportMap = useMemo(() => {
    const map = new Map<string, { iataCode: string; city: string }>();
    const source = overview?.airports ?? airports;
    for (const apt of source) {
      map.set(apt.id, { iataCode: apt.iataCode, city: apt.city });
    }
    return map;
  }, [overview, airports]);

  const visibleNotifications = useMemo(() => {
    const list = overview?.notifications ?? [];
    return notifFilter === 'UNREAD' ? list.filter((n) => n.status === 'UNREAD') : list;
  }, [overview, notifFilter]);

  const activeDisruptions = useMemo(
    () => (overview?.disruptions ?? []).filter((d) => d.status !== 'RESOLVED'),
    [overview]
  );

  const filteredSimFlights = useMemo(() => {
    const allFlights = overview?.flights ?? [];
    if (!simAirportId) return allFlights;
    return allFlights.filter(
      (f) => f.originAirportId === simAirportId || f.destinationAirportId === simAirportId
    );
  }, [overview, simAirportId]);

  const availableSimGates = useMemo(() => {
    const allGates = overview?.gates ?? [];
    if (simAirportId) return allGates.filter((g) => g.airportId === simAirportId);
    const flightObj = (overview?.flights ?? []).find((f) => f.id === simFlightId);
    if (flightObj) return allGates.filter((g) => g.airportId === flightObj.originAirportId);
    return allGates;
  }, [overview, simAirportId, simFlightId]);

  const handleTriggerSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    const isAirportWide = simScenario === 'AIRPORT_DISRUPTION';
    if (isAirportWide && !simAirportId && !simFlightId) {
      setSimError('Select an airport to run an airport-wide disruption simulation.');
      return;
    }
    if (!isAirportWide && !simFlightId) {
      setSimError('Select a flight to run the simulation.');
      return;
    }

    setSimRunning(true);
    setSimError(null);
    setSimResult(null);
    setSimPipelineRun(null);
    setSimPipelineError(null);
    setSimStage('1/3 Dispatching simulation request to backend API...');

    const delayNum = simDelayMinutes.trim() ? Number(simDelayMinutes) : undefined;
    const res = await backendApi.simulations.trigger(
      {
        scenario: simScenario,
        ...(isAirportWide && simAirportId ? { airportId: simAirportId } : {}),
        ...(!isAirportWide || !simAirportId ? { flightId: simFlightId } : {}),
        ...(delayNum !== undefined && Number.isFinite(delayNum) ? { delayMinutes: delayNum } : {}),
        ...(simSeverity !== 'AUTO' ? { severity: simSeverity } : {}),
        ...(simScenario === 'GATE_OUTAGE' && simGateId ? { gateId: simGateId } : {}),
        ...(simReason.trim() ? { reason: simReason.trim() } : {}),
      },
      { preferFlask: isFlaskConnected }
    );

    if (!res.ok) {
      setSimRunning(false);
      setSimStage(null);
      setSimError(res.error);
      return;
    }
    setSimResult(res.data);
    setSimReason('');

    if (simAutoRunPipeline) {
      setSimStage('2/3 Running 6-agent AI recovery pipeline for simulated disruption...');
      const pipelineRes = await backendApi.pipeline.run(
        {
          flightId: res.data.affectedFlight.id,
          disruptionId: res.data.disruption.id,
          useGeminiSummary: true,
        },
        { preferFlask: isFlaskConnected }
      );
      if (pipelineRes.ok) {
        setSimPipelineRun(pipelineRes.data.run);
        setLatestPipelineRun(pipelineRes.data.run);
      } else {
        setSimPipelineError(pipelineRes.error);
      }
    }

    setSimStage(simAutoRunPipeline ? '3/3 Synchronizing dashboard metrics & history...' : '2/2 Synchronizing dashboard metrics & history...');
    onBackendMutated?.();
    await loadCommandCentre(true);
    setSimStage(null);
    setSimRunning(false);
  };

  const handleExecuteAgent = async () => {
    setAgentRunning(true);
    setAgentError(null);
    setAgentResult(null);

    const params: Record<string, unknown> =
      selectedAgentId === 'gemini-recovery-advisor' && agentDisruptionId
        ? { disruptionId: agentDisruptionId }
        : {};

    const res = await backendApi.agents.execute(selectedAgentId, params, {
      preferFlask: isFlaskConnected,
    });

    setAgentRunning(false);
    if (!res.ok) {
      setAgentError(res.error);
      return;
    }
    setAgentResult(res.data);
    onBackendMutated?.();
    await loadCommandCentre(true);
  };

  const handleNotificationStatus = async (item: NotificationItem, status: 'READ' | 'ACKNOWLEDGED') => {
    setNotifBusyId(item.id);
    setNotifError(null);
    const res = await backendApi.notifications.updateStatus(item.id, status, {
      preferFlask: isFlaskConnected,
    });
    setNotifBusyId(null);
    if (!res.ok) {
      setNotifError(res.error);
      return;
    }
    await loadCommandCentre(true);
  };

  const handleMarkAllRead = async () => {
    setNotifBusyId('__all__');
    setNotifError(null);
    const res = await backendApi.notifications.markAllRead({ preferFlask: isFlaskConnected });
    setNotifBusyId(null);
    if (!res.ok) {
      setNotifError(res.error);
      return;
    }
    await loadCommandCentre(true);
  };

  const handleDeleteNotification = async (id: string) => {
    setNotifBusyId(id);
    setNotifError(null);
    const res = await backendApi.notifications.remove(id, { preferFlask: isFlaskConnected });
    setNotifBusyId(null);
    if (!res.ok) {
      setNotifError(res.error);
      return;
    }
    await loadCommandCentre(true);
  };

  const handleCreateNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotifBusyId('__create__');
    setNotifError(null);
    const res = await backendApi.notifications.create(
      {
        title: newNotifTitle.trim(),
        message: newNotifMessage.trim(),
        severity: newNotifSeverity,
        category: 'SYSTEM',
      },
      { preferFlask: isFlaskConnected }
    );
    setNotifBusyId(null);
    if (!res.ok) {
      setNotifError(res.error);
      return;
    }
    setNewNotifTitle('');
    setNewNotifMessage('');
    setShowNewNotifForm(false);
    await loadCommandCentre(true);
  };

  const healthMeta = HEALTH_STYLES[overview?.overallStatus ?? 'NORMAL'];
  const counts = overview?.counts;
  const recentFlights = (overview?.flights ?? []).slice(0, 6);
  const recentBookings = bookings.slice(0, 5);
  const geminiResult =
    agentResult?.agentId === 'gemini-recovery-advisor'
      ? (agentResult.result as DisruptionAiAnalysis)
      : null;

  return (
    <div className="space-y-6">
      {/* Command Centre Header */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900 text-balance">
              Airport Command Centre
            </h1>
            {overview && (
              <span
                className={`inline-flex items-center gap-1.5 rounded border px-2.5 py-0.5 text-xs font-semibold ${healthMeta.bg} ${healthMeta.border} ${healthMeta.text}`}
              >
                <span className={`h-2 w-2 rounded-full ${healthMeta.dot}`} />
                {healthMeta.label}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-slate-600">
            Live operational snapshot from{' '}
            <span className="font-medium text-slate-800">
              {overview
                ? overview.dataSource === 'flask-sqlite'
                  ? 'Flask SQLite API'
                  : 'Express Runtime API'
                : 'Backend REST API'}
            </span>
            {overview?.generatedAt && (
              <> · Updated {formatUtcShort(overview.generatedAt)}</>
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0">
            <Clock className="h-3.5 w-3.5 text-slate-500" />
            <span>Auto-refresh:</span>
            <select
              aria-label="Auto-refresh interval"
              value={refreshIntervalMs}
              onChange={(e) => setRefreshIntervalMs(Number(e.target.value))}
              className="bg-transparent text-xs font-semibold text-blue-700 focus:outline-none"
            >
              {REFRESH_INTERVAL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          {syncNotice && (
            <span
              className={`text-xs font-medium whitespace-nowrap ${
                syncNotice.kind === 'error' ? 'text-red-700' : 'text-emerald-700'
              }`}
            >
              {syncNotice.text}
            </span>
          )}
          <button
            type="button"
            onClick={() => void loadCommandCentre(true)}
            disabled={loading || refreshing}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={onAddAirport}
            className="min-h-[38px] rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Add Airport
          </button>
          <button
            type="button"
            onClick={onAddFlight}
            className="min-h-[38px] rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Add Flight
          </button>
          <button
            type="button"
            onClick={onAddBooking}
            disabled={passengerCount === 0 || flights.length === 0}
            className="min-h-[38px] rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            Add Booking
          </button>
        </div>
      </div>

      {/* Loading & Error states */}
      {loading && !overview && (
        <div className="flex items-center justify-center gap-2.5 rounded-lg border border-slate-200 bg-white px-5 py-12 text-sm text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
          Loading operational data from backend API...
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-5 py-4 text-sm text-red-800 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            <div>
              <p className="font-semibold">Unable to load dashboard data from API</p>
              <p className="mt-0.5 text-xs text-red-700">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadCommandCentre(false)}
            className="self-start rounded-md border border-red-300 bg-white px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-100 sm:self-auto"
          >
            Retry
          </button>
        </div>
      )}

      {/* Required 6 Primary Airport Operations KPI Summary Cards (Real Backend Data) */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <button
          type="button"
          onClick={() => onNavigate('flights')}
          className="rounded-lg border border-slate-200 bg-white px-4 py-4 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Total Flights</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {counts?.flights ?? flights.length}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {overview?.counts.airports ?? airports.length} airports tracked
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('flights')}
          className="rounded-lg border border-slate-200 bg-white px-4 py-4 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Delayed Flights</p>
          <p className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
            (counts?.delayedFlights ?? overview?.breakdowns.flightsByStatus.DELAYED ?? 0) > 0
              ? 'text-amber-700'
              : 'text-emerald-700'
          }`}>
            {counts?.delayedFlights ?? overview?.breakdowns.flightsByStatus.DELAYED ?? flights.filter((f) => f.status === 'DELAYED').length}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {overview?.breakdowns.flightsByStatus.CANCELLED ?? 0} cancelled · {overview?.breakdowns.flightsByStatus.DIVERTED ?? 0} diverted
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('disruptions')}
          className="rounded-lg border border-slate-200 bg-white px-4 py-4 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Active Disruptions</p>
          <p className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
            (counts?.activeDisruptions ?? disruptionCount) > 0 ? 'text-red-700' : 'text-emerald-700'
          }`}>
            {counts?.activeDisruptions ?? disruptionCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {counts?.recoveryPlans ?? 0} recovery plans
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('gates')}
          className="rounded-lg border border-slate-200 bg-white px-4 py-4 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Available Gates</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-emerald-700 tabular-nums">
            {counts?.availableGates ?? overview?.breakdowns.gatesByStatus.AVAILABLE ?? 0}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            of {counts?.gates ?? gateCount} total gates
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('baggage')}
          className="rounded-lg border border-slate-200 bg-white px-4 py-4 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Baggage Status</p>
          <p className={`mt-1 font-mono text-2xl font-semibold tabular-nums ${
            (counts?.delayedOrLostBaggage ?? 0) > 0 ? 'text-amber-700' : 'text-slate-900'
          }`}>
            {counts?.baggage ?? baggageCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            {(counts?.delayedOrLostBaggage ?? 0) > 0
              ? `${counts?.delayedOrLostBaggage} delayed / lost`
              : 'All bags nominal'}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('crew')}
          className="rounded-lg border border-slate-200 bg-white px-4 py-4 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Available Crew</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-blue-700 tabular-nums">
            {counts?.availableCrew ??
              ((overview?.breakdowns.crewByStatus?.ACTIVE ?? 0) +
                (overview?.breakdowns.crewByStatus?.STANDBY ?? 0))}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            of {counts?.crew ?? crewCount} crew members
          </p>
        </button>
      </div>

      {/* Subtask 4.1.3: Interactive Live Flight Map */}
      <LiveFlightMap
        airports={overview?.airports ?? airports}
        flights={overview?.flights ?? flights}
      />

      {/* Subtask 4.1.5: Dedicated Coordinated Recovery Plan Display */}
      <RecoveryPlanDisplay
        recoveryPlans={overview?.recoveryPlans ?? []}
        isFlaskConnected={isFlaskConnected}
        canMutate={canMutate}
        externalRun={latestPipelineRun}
        onOpenPipeline={() => onNavigate('pipeline')}
        onOpenDisruptions={() => onNavigate('disruptions')}
        onSaveRecommendation={onSavePipelineRecommendation}
      />

      {/* Airport Operational Status Grid */}
      {overview && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Airport Operational Status
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Live health rollup per airport combining flights, gates, and unresolved disruptions.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('airports')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              Manage airports
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {overview.airports.length === 0 ? (
            <div className="px-5 py-8 text-center text-sm text-slate-500">
              No airport records returned by the API.
            </div>
          ) : (
            <div className="grid gap-3 p-5 sm:grid-cols-2 lg:grid-cols-3">
              {overview.airports.map((apt) => {
                const st = HEALTH_STYLES[apt.healthStatus];
                return (
                  <div
                    key={apt.id}
                    className={`rounded-md border p-4 ${st.border} ${st.bg}/40`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-base font-bold text-slate-900">
                          {apt.iataCode}
                        </p>
                        <p className="text-xs text-slate-600">
                          {apt.city}, {apt.country}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-semibold ${st.text}`}
                      >
                        <span className={`h-2 w-2 rounded-full ${st.dot}`} />
                        {st.label}
                      </span>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-200/80 pt-3 text-xs">
                      <div>
                        <p className="text-slate-500">Flights</p>
                        <p className="font-mono font-semibold text-slate-900">
                          {apt.flightCount}
                          {apt.delayedFlights > 0 && (
                            <span className="ml-1 text-amber-700">({apt.delayedFlights} del)</span>
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Gates Avail.</p>
                        <p className="font-mono font-semibold text-slate-900">
                          {apt.availableGates}/{apt.gateCount}
                        </p>
                      </div>
                      <div>
                        <p className="text-slate-500">Disruptions</p>
                        <p
                          className={`font-mono font-semibold ${
                            apt.activeDisruptions > 0 ? 'text-red-700' : 'text-slate-900'
                          }`}
                        >
                          {apt.activeDisruptions}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Simulation & AI Agent Execution Controls */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Simulation Trigger */}
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <FlaskConical className="h-4 w-4 text-blue-700" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Disruption Simulation
                </h2>
                <p className="text-xs text-slate-500">
                  POST /api/simulations/trigger — updates operational state &amp; raises an alert.
                </p>
              </div>
            </div>
          </div>
          <form onSubmit={handleTriggerSimulation} className="space-y-3 p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-xs font-medium text-slate-700">
                Scenario
                <select
                  value={simScenario}
                  onChange={(e) => {
                    const next = e.target.value as SimulationScenario;
                    setSimScenario(next);
                    const meta = SCENARIO_OPTIONS.find((o) => o.value === next);
                    if (meta) setSimDelayMinutes(meta.defaultDelay);
                    if (next === 'AIRPORT_DISRUPTION' && !simAirportId && (overview?.airports ?? []).length > 0) {
                      setSimAirportId(overview!.airports[0].id);
                    }
                    setSimError(null);
                  }}
                  disabled={!canMutate || simRunning}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                >
                  {SCENARIO_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs font-medium text-slate-700">
                {simScenario === 'AIRPORT_DISRUPTION' ? 'Target Airport' : 'Filter by Airport'}
                <select
                  value={simAirportId}
                  onChange={(e) => {
                    const nextApt = e.target.value;
                    setSimAirportId(nextApt);
                    setSimGateId('');
                    if (nextApt) {
                      const match = (overview?.flights ?? []).find(
                        (f) => f.originAirportId === nextApt || f.destinationAirportId === nextApt
                      );
                      if (match) setSimFlightId(match.id);
                    }
                  }}
                  disabled={!canMutate || simRunning}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                >
                  <option value="">All Airports</option>
                  {(overview?.airports ?? []).map((apt) => (
                    <option key={apt.id} value={apt.id}>
                      {apt.iataCode} — {apt.city} ({apt.flightCount} flights)
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              {simScenario !== 'AIRPORT_DISRUPTION' ? (
                <label className="block text-xs font-medium text-slate-700">
                  Target Flight
                  <select
                    value={simFlightId}
                    onChange={(e) => {
                      setSimFlightId(e.target.value);
                      setSimGateId('');
                    }}
                    disabled={!canMutate || simRunning || filteredSimFlights.length === 0}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                  >
                    {filteredSimFlights.length === 0 ? (
                      <option value="">No flights at selected airport</option>
                    ) : (
                      filteredSimFlights.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.flightNumber} ({f.id}) — {f.status}
                        </option>
                      ))
                    )}
                  </select>
                </label>
              ) : (
                <div className="flex items-end rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  Applies to all {filteredSimFlights.length} flight(s) arriving or departing the selected hub.
                </div>
              )}

              <label className="block text-xs font-medium text-slate-700">
                Severity Override
                <select
                  value={simSeverity}
                  onChange={(e) =>
                    setSimSeverity(e.target.value as 'AUTO' | 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL')
                  }
                  disabled={!canMutate || simRunning}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                >
                  <option value="AUTO">Auto-classify by impact</option>
                  <option value="LOW">LOW</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="HIGH">HIGH</option>
                  <option value="CRITICAL">CRITICAL</option>
                </select>
              </label>
            </div>

            {simScenario === 'GATE_OUTAGE' && (
              <label className="block text-xs font-medium text-slate-700">
                Affected Gate (optional)
                <select
                  value={simGateId}
                  onChange={(e) => setSimGateId(e.target.value)}
                  disabled={!canMutate || simRunning}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                >
                  <option value="">Auto-select origin gate</option>
                  {availableSimGates.map((g) => (
                    <option key={g.id} value={g.id}>
                      Gate {g.gateCode} ({g.status})
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs font-medium text-slate-700">
                Delay (min)
                <input
                  type="number"
                  min={0}
                  max={1440}
                  value={simDelayMinutes}
                  onChange={(e) => setSimDelayMinutes(e.target.value)}
                  disabled={!canMutate || simRunning}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
              <label className="block text-xs font-medium text-slate-700 sm:col-span-2">
                Operational Reason (optional)
                <input
                  type="text"
                  value={simReason}
                  onChange={(e) => setSimReason(e.target.value)}
                  placeholder="e.g. Crosswind gusts exceeding limits"
                  disabled={!canMutate || simRunning}
                  className="mt-1 w-full rounded-md border border-slate-300 px-2.5 py-1.5 text-sm text-slate-900"
                />
              </label>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={simAutoRunPipeline}
                onChange={(e) => setSimAutoRunPipeline(e.target.checked)}
                disabled={!canMutate || simRunning}
                className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <span>Auto-run 6-agent AI recovery pipeline after simulation</span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs text-slate-500">
                {canMutate ? 'Runs asynchronously & updates dashboard KPIs.' : 'OPERATOR or ADMIN role required.'}
              </span>
              <button
                type="submit"
                disabled={
                  !canMutate ||
                  simRunning ||
                  (simScenario === 'AIRPORT_DISRUPTION' ? !simAirportId && !simFlightId : !simFlightId)
                }
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {simRunning && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {simRunning ? 'Running...' : 'Trigger Simulation'}
              </button>
            </div>

            {simStage && (
              <div className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-medium text-blue-800">
                <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                <span>{simStage}</span>
              </div>
            )}

            {simError && (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {simError}
              </p>
            )}

            {simResult && (
              <div className="space-y-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs text-emerald-900">
                <div className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                  <span>
                    {simResult.simulationId} · {simResult.status} ({simResult.backend})
                  </span>
                </div>
                <p>{simResult.summary}</p>
                <p className="font-mono text-[11px] text-emerald-800">
                  Disruption: {simResult.disruption.id} · Alert: {simResult.notification.id}
                  {simResult.affectedFlights && simResult.affectedFlights.length > 1
                    ? ` · ${simResult.affectedFlights.length} flights impacted`
                    : ''}
                  {simResult.affectedGate ? ` · Gate ${simResult.affectedGate.gateCode} -> ${simResult.affectedGate.status}` : ''}
                </p>
                {simPipelineError && (
                  <p className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                    Simulation completed, but AI pipeline follow-up failed: {simPipelineError}
                  </p>
                )}
                {simPipelineRun && (
                  <div className="rounded border border-emerald-200 bg-white p-2.5 text-[11px] text-slate-700">
                    <p className="font-semibold text-slate-900">
                      AI Pipeline {simPipelineRun.runId} · {simPipelineRun.status} ({simPipelineRun.durationMs} ms)
                      {simPipelineRun.finalRecommendation?.overallPriority
                        ? ` · Priority: ${simPipelineRun.finalRecommendation.overallPriority}`
                        : ''}
                    </p>
                    {simPipelineRun.finalRecommendation?.impactSummary && (
                      <p className="mt-1 text-slate-600">
                        Impacted: {simPipelineRun.finalRecommendation.impactSummary.disruptedFlights} flight(s),{' '}
                        {simPipelineRun.finalRecommendation.impactSummary.impactedBookings} booking(s),{' '}
                        {simPipelineRun.finalRecommendation.impactSummary.affectedGates} gate(s).
                      </p>
                    )}
                    {(simPipelineRun.finalRecommendation?.prioritizedActions ?? []).length > 0 && (
                      <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
                        {(simPipelineRun.finalRecommendation?.prioritizedActions ?? [])
                          .slice(0, 3)
                          .map((act) => (
                            <li key={act.id}>
                              <span className="font-medium text-slate-900">{act.action}</span>{' '}
                              ({act.priority} · {act.sourceAgent})
                            </li>
                          ))}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            )}
          </form>

          {/* Simulation History & Results */}
          <div className="border-t border-slate-200 px-5 py-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-800">
                Recent Simulation History ({simHistory.length})
              </h3>
              {simHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => onNavigate('disruptions')}
                  className="text-[11px] font-medium text-blue-700 hover:underline"
                >
                  View disruptions
                </button>
              )}
            </div>
            {simHistory.length === 0 ? (
              <p className="mt-2 text-xs text-slate-500">
                No simulations triggered yet in this session.
              </p>
            ) : (
              <div className="mt-2 max-h-44 overflow-auto rounded-md border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-[11px]">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-2.5 py-1.5 font-semibold">Target</th>
                      <th className="px-2.5 py-1.5 font-semibold">Scenario</th>
                      <th className="px-2.5 py-1.5 font-semibold">Delay</th>
                      <th className="px-2.5 py-1.5 font-semibold">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {simHistory.slice(0, 6).map((item) => (
                      <tr key={item.id}>
                        <td className="px-2.5 py-1.5 font-mono font-medium text-slate-900">
                          {item.flightNumber}
                        </td>
                        <td className="px-2.5 py-1.5 text-slate-700">
                          {item.ruleLabel.replace(/^Simulation:\s*/, '')}
                        </td>
                        <td className="px-2.5 py-1.5 font-mono text-slate-600 tabular-nums">
                          {item.delayMinutes}m
                        </td>
                        <td className="px-2.5 py-1.5 text-slate-500 whitespace-nowrap">
                          {formatUtcShort(item.timestamp)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        {/* AI Agent Execution */}
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-blue-700" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  AI Agent Execution
                </h2>
                <p className="text-xs text-slate-500">
                  POST /api/agents/execute — runs live detection, Gemini advisor, or alert dispatch.
                </p>
              </div>
            </div>
          </div>
          <div className="space-y-3 p-5">
            <label className="block text-xs font-medium text-slate-700">
              Select Agent
              <select
                value={selectedAgentId}
                onChange={(e) => {
                  setSelectedAgentId(e.target.value);
                  setAgentError(null);
                  setAgentResult(null);
                }}
                disabled={!canMutate || agentRunning}
                className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
              >
                {(agents.length > 0
                  ? agents
                  : [
                      {
                        id: 'disruption-detection-agent',
                        name: 'Disruption Detection Agent',
                        description: 'Evaluates flights against active thresholds.',
                        configured: true,
                        requiresParameters: false,
                        sampleParameters: {},
                      },
                      {
                        id: 'gemini-recovery-advisor',
                        name: 'Gemini Recovery Advisor Agent',
                        description: 'Analyzes a disruption using Gemini AI.',
                        configured: true,
                        requiresParameters: true,
                        sampleParameters: {},
                      },
                      {
                        id: 'notification-dispatch-agent',
                        name: 'Notification Dispatch Agent',
                        description: 'Dispatches alerts for critical/high disruptions.',
                        configured: true,
                        requiresParameters: false,
                        sampleParameters: {},
                      },
                    ]
                ).map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name} ({agent.configured ? 'Ready' : 'Not configured'})
                  </option>
                ))}
              </select>
            </label>

            {selectedAgentId === 'gemini-recovery-advisor' && (
              <label className="block text-xs font-medium text-slate-700">
                Disruption to Analyze
                <select
                  value={agentDisruptionId}
                  onChange={(e) => setAgentDisruptionId(e.target.value)}
                  disabled={!canMutate || agentRunning}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900"
                >
                  {(overview?.disruptions ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.id} — {d.severity} · {d.rootCause.slice(0, 48)}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs text-slate-500">
                {agents.find((a) => a.id === selectedAgentId)?.description ??
                  'Connects directly to AeroNexus agent services.'}
              </span>
              <button
                type="button"
                onClick={() => void handleExecuteAgent()}
                disabled={!canMutate || agentRunning}
                className="ml-3 inline-flex shrink-0 items-center gap-1.5 rounded-md bg-blue-700 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {agentRunning && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Execute Agent
              </button>
            </div>

            {agentError && (
              <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {agentError}
              </p>
            )}

            {agentResult && (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs text-slate-800">
                <p className="font-semibold text-slate-900">
                  {agentResult.executionId} · {agentResult.status} ({agentResult.backend}
                  {agentResult.model ? ` · ${agentResult.model}` : ''})
                </p>
                {geminiResult ? (
                  <div className="mt-2 space-y-1.5">
                    <p>
                      <span className="font-semibold">Risk:</span> {geminiResult.riskLevel}
                    </p>
                    <p>{geminiResult.executiveSummary}</p>
                    <ul className="list-disc space-y-1 pl-4 pt-1 text-slate-700">
                      {geminiResult.recommendedActions.map((act, idx) => (
                        <li key={idx}>
                          <span className="font-medium text-slate-900">
                            {act.recoveryStrategy}
                          </span>{' '}
                          ({act.priority}, {act.estimatedRecoveryTime}) — {act.assignedTeam}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <pre className="mt-2 max-h-40 overflow-auto rounded border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-700">
                    {JSON.stringify(agentResult.result, null, 2)}
                  </pre>
                )}
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Active Disruptions, Recovery Plans & Notifications */}
      <div className="grid gap-6 lg:grid-cols-5">
        {/* Disruptions & Recovery Plans */}
        <section className="rounded-lg border border-slate-200 bg-white lg:col-span-3">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Active Disruptions &amp; Recovery Plans
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {activeDisruptions.length} unresolved disruption(s) ·{' '}
                {overview?.recoveryPlans.length ?? 0} recovery plan(s) tracked.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('disruptions')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              Open disruptions
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          {activeDisruptions.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-emerald-700">
              No active disruptions — all flights are operating normally.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {activeDisruptions.slice(0, 6).map((dis) => {
                const plans = (overview?.recoveryPlans ?? []).filter(
                  (p) => p.disruptionId === dis.id
                );
                return (
                  <div key={dis.id} className="px-5 py-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 rounded-full ${getDisruptionSeverityDotClass(
                            dis.severity
                          )}`}
                        />
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {dis.id}
                        </span>
                        <span
                          className={`text-xs font-semibold ${getDisruptionSeverityTextClass(
                            dis.severity
                          )}`}
                        >
                          {DISRUPTION_SEVERITY_LABELS[dis.severity]}
                        </span>
                      </div>
                      <span
                        className={`text-xs font-medium ${getDisruptionStatusTextClass(
                          dis.status
                        )}`}
                      >
                        {DISRUPTION_STATUS_LABELS[dis.status]}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-slate-900">{dis.rootCause}</p>
                    <p className="mt-0.5 text-xs text-slate-600">
                      Flights: {dis.affectedFlightIds.join(', ') || 'None'}
                      {dis.delayDurationMinutes ? ` · Delay: ${dis.delayDurationMinutes}m` : ''}
                    </p>
                    {plans.length > 0 && (
                      <div className="mt-2 space-y-1 rounded-md bg-slate-50 px-3 py-2">
                        {plans.slice(0, 2).map((plan) => (
                          <p key={plan.id} className="text-xs text-slate-700">
                            <span className="font-medium text-slate-900">
                              {plan.recoveryStrategy}
                            </span>{' '}
                            — {plan.assignedTeam}{' '}
                            <span className={getRecoveryStatusTextClass(plan.status)}>
                              ({RECOVERY_STATUS_LABELS[plan.status]})
                            </span>
                          </p>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Notifications Panel */}
        <section className="rounded-lg border border-slate-200 bg-white lg:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <Bell className="h-4 w-4 text-blue-700" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Notifications ({overview?.unreadNotificationsCount ?? 0} unread)
                </h2>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              {canMutate && (
                <>
                  <button
                    type="button"
                    onClick={() => setShowNewNotifForm((prev) => !prev)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Plus className="h-3 w-3" />
                    New
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleMarkAllRead()}
                    disabled={
                      notifBusyId === '__all__' || (overview?.unreadNotificationsCount ?? 0) === 0
                    }
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    title="Mark all notifications as read"
                  >
                    <CheckCheck className="h-3 w-3" />
                    Read all
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-3 border-b border-slate-200 bg-slate-50/75 px-5 py-2 text-xs">
            <button
              type="button"
              onClick={() => setNotifFilter('ALL')}
              className={`font-medium ${
                notifFilter === 'ALL' ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              All ({overview?.notifications.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setNotifFilter('UNREAD')}
              className={`font-medium ${
                notifFilter === 'UNREAD' ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Unread ({overview?.unreadNotificationsCount ?? 0})
            </button>
          </div>

          {showNewNotifForm && (
            <form
              onSubmit={handleCreateNotification}
              className="space-y-2 border-b border-slate-200 bg-slate-50 px-5 py-3"
            >
              <input
                type="text"
                required
                minLength={3}
                placeholder="Alert title"
                value={newNotifTitle}
                onChange={(e) => setNewNotifTitle(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <textarea
                required
                minLength={5}
                rows={2}
                placeholder="Alert message..."
                value={newNotifMessage}
                onChange={(e) => setNewNotifMessage(e.target.value)}
                className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
              />
              <div className="flex items-center justify-between gap-2">
                <select
                  value={newNotifSeverity}
                  onChange={(e) => setNewNotifSeverity(e.target.value as NotificationSeverity)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                >
                  <option value="INFO">Info</option>
                  <option value="WARNING">Warning</option>
                  <option value="HIGH">High</option>
                  <option value="CRITICAL">Critical</option>
                </select>
                <button
                  type="submit"
                  disabled={notifBusyId === '__create__'}
                  className="rounded bg-blue-700 px-3 py-1 text-xs font-medium text-white hover:bg-blue-800 disabled:opacity-50"
                >
                  Create Alert
                </button>
              </div>
            </form>
          )}

          {notifError && (
            <p className="border-b border-red-200 bg-red-50 px-5 py-2 text-xs text-red-700">
              {notifError}
            </p>
          )}

          {visibleNotifications.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500">
              No {notifFilter === 'UNREAD' ? 'unread ' : ''}notifications.
            </div>
          ) : (
            <div className="max-h-[420px] divide-y divide-slate-200 overflow-y-auto">
              {visibleNotifications.map((item) => (
                <div
                  key={item.id}
                  className={`px-5 py-3 ${item.status === 'UNREAD' ? 'bg-blue-50/30' : 'bg-white'}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2">
                      <span
                        className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                          NOTIFICATION_DOT[item.severity]
                        }`}
                      />
                      <div>
                        <p className="text-xs font-semibold text-slate-900">{item.title}</p>
                        <p className="mt-0.5 text-xs text-slate-600">{item.message}</p>
                        <p className="mt-1 font-mono text-[10px] text-slate-400">
                          {item.category} · {item.status} · {formatUtcShort(item.createdAt)}
                        </p>
                      </div>
                    </div>
                  </div>
                  {canMutate && (
                    <div className="mt-2 flex items-center gap-2 pl-4">
                      {item.status === 'UNREAD' && (
                        <button
                          type="button"
                          onClick={() => void handleNotificationStatus(item, 'READ')}
                          disabled={notifBusyId === item.id}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline disabled:opacity-50"
                        >
                          <Check className="h-3 w-3" />
                          Mark read
                        </button>
                      )}
                      {item.status !== 'ACKNOWLEDGED' && (
                        <button
                          type="button"
                          onClick={() => void handleNotificationStatus(item, 'ACKNOWLEDGED')}
                          disabled={notifBusyId === item.id}
                          className="text-[11px] font-medium text-emerald-700 hover:underline disabled:opacity-50"
                        >
                          Acknowledge
                        </button>
                      )}
                      {canAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteNotification(item.id)}
                          disabled={notifBusyId === item.id}
                          className="ml-auto inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-red-700 disabled:opacity-50"
                          aria-label={`Delete notification ${item.id}`}
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Live Gate Status Summary */}
      {overview && overview.gates.length > 0 && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Gate Status Overview</h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Current gate assignments and availability from backend API.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('gates')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              View all gates
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3 lg:grid-cols-6">
            {overview.gates.map((gate) => (
              <div key={gate.id} className="rounded-md border border-slate-200 px-3 py-2.5">
                <p className="font-mono text-sm font-semibold text-slate-900">{gate.gateCode}</p>
                <p className="text-xs text-slate-500">
                  {airportMap.get(gate.airportId)?.iataCode ?? gate.airportId} · {gate.terminal}
                </p>
                <p className={`mt-1 text-xs font-medium ${getGateStatusTextClass(gate.status)}`}>
                  {GATE_STATUS_LABELS[gate.status]}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Live Flight Schedule */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Flight Operations</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Showing {recentFlights.length} of {overview?.flights.length ?? 0} flights returned by the backend API.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('flights')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 transition-colors hover:text-blue-800 whitespace-nowrap shrink-0"
          >
            View all flights
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {recentFlights.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm text-slate-600">No flight records returned yet.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-5 py-2.5">Flight</th>
                  <th className="px-5 py-2.5">Route</th>
                  <th className="px-5 py-2.5">Scheduled Dep</th>
                  <th className="px-5 py-2.5">Estimated Arr</th>
                  <th className="px-5 py-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {recentFlights.map((flight) => {
                  const orig = airportMap.get(flight.originAirportId);
                  const dest = airportMap.get(flight.destinationAirportId);
                  return (
                    <tr key={flight.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3">
                        <div className="font-mono text-sm font-medium text-slate-900">
                          {flight.flightNumber}
                        </div>
                        <div className="font-mono text-xs text-slate-500">{flight.id}</div>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-1.5 font-mono text-sm text-slate-900">
                          <span>{orig?.iataCode ?? flight.originAirportId}</span>
                          <span className="text-slate-400">→</span>
                          <span>{dest?.iataCode ?? flight.destinationAirportId}</span>
                        </div>
                        <div className="text-xs text-slate-500">
                          {orig?.city ?? ''} {orig && dest ? 'to' : ''} {dest?.city ?? ''}
                        </div>
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatUtcShort(flight.scheduledDepartureTime)}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatUtcShort(flight.estimatedArrivalTime)}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`text-xs font-medium ${getFlightStatusTextClass(
                            flight.status
                          )}`}
                        >
                          {FLIGHT_STATUS_LABELS[flight.status]}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Recent Bookings preview */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Recent Booking Records</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Showing {recentBookings.length} of {bookings.length} bookings linking passengers to flights.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('bookings')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 transition-colors hover:text-blue-800 whitespace-nowrap shrink-0"
          >
            View all bookings
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {recentBookings.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm text-slate-600">No booking records stored yet.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-5 py-2.5">Reference</th>
                  <th className="px-5 py-2.5">Passenger</th>
                  <th className="px-5 py-2.5">Flight</th>
                  <th className="px-5 py-2.5">Seat</th>
                  <th className="px-5 py-2.5">Booking</th>
                  <th className="px-5 py-2.5">Travel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {recentBookings.map((booking) => (
                  <tr key={booking.id} className="hover:bg-slate-50/80">
                    <td className="px-5 py-3">
                      <div className="font-mono text-sm font-semibold text-blue-700">
                        {booking.bookingReference}
                      </div>
                      <div className="font-mono text-xs text-slate-500">{booking.id}</div>
                    </td>
                    <td className="px-5 py-3 text-slate-900 whitespace-nowrap">
                      {booking.passenger.fullName}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                      {booking.flight.flightNumber} ·{' '}
                      {booking.flight.originAirport.iataCode} →{' '}
                      {booking.flight.destinationAirport.iataCode}
                    </td>
                    <td className="px-5 py-3 font-mono text-xs text-slate-700">
                      {booking.seatNumber}
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${getBookingStatusTextClass(
                          booking.bookingStatus
                        )}`}
                      >
                        {BOOKING_STATUS_LABELS[booking.bookingStatus]}
                      </span>
                    </td>
                    <td className="px-5 py-3 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium ${getTravelStatusTextClass(
                          booking.travelStatus
                        )}`}
                      >
                        {TRAVEL_STATUS_LABELS[booking.travelStatus]}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Entity Relationship preview */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Entity Relationship Model</h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Core tables connected via foreign keys with delete restriction; inspect Schema &amp; SQL for all tables.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('schema')}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 transition-colors hover:text-blue-800 whitespace-nowrap shrink-0"
          >
            Inspect schema &amp; SQL
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="p-5">
          <RelationshipDiagram
            airportCount={airports.length}
            flightCount={flights.length}
            passengerCount={passengerCount}
            bookingCount={bookings.length}
            compact
          />
        </div>
      </section>
    </div>
  );
}
