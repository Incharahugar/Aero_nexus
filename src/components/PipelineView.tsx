import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  DoorOpen,
  Luggage,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  UserCog,
  Users,
  Workflow,
  XCircle,
  Plane,
} from 'lucide-react';
import type { Disruption, Flight } from '../db';
import {
  backendApi,
  type PipelineAgentId,
  type PipelineResolutionOutput,
  type PipelineRunRecord,
  type PipelineRunSummary,
} from '../lib/backendApi';

interface PipelineViewProps {
  flights: Flight[];
  disruptions: Disruption[];
  isFlaskConnected: boolean;
  canMutate: boolean;
}

type ScopeMode = 'ALL' | 'FLIGHT' | 'DISRUPTION';

const PIPELINE_STAGES: Array<{
  id: PipelineAgentId;
  step: number;
  label: string;
  shortLabel: string;
  role: string;
  icon: typeof Plane;
}> = [
  {
    id: 'flight_delay_agent',
    step: 1,
    label: 'Flight Delay Agent',
    shortLabel: 'Flight Delay',
    role: 'Schedules, delays, cancellations, diversions',
    icon: Plane,
  },
  {
    id: 'passenger_agent',
    step: 2,
    label: 'Passenger Agent',
    shortLabel: 'Passenger',
    role: 'Impacted bookings & protection guidance',
    icon: Users,
  },
  {
    id: 'gate_agent',
    step: 3,
    label: 'Gate Agent',
    shortLabel: 'Gate',
    role: 'Gate conflicts & available alternates',
    icon: DoorOpen,
  },
  {
    id: 'baggage_agent',
    step: 4,
    label: 'Baggage Agent',
    shortLabel: 'Baggage',
    role: 'Impacted bags, weights, delayed/lost tags',
    icon: Luggage,
  },
  {
    id: 'crew_agent',
    step: 5,
    label: 'Crew Agent',
    shortLabel: 'Crew',
    role: 'Affected crew, conflicts, reserve pool',
    icon: UserCog,
  },
  {
    id: 'resolution_agent',
    step: 6,
    label: 'Resolution Agent',
    shortLabel: 'Resolution',
    role: 'Cross-agent synthesis & prioritized plan',
    icon: ShieldAlert,
  },
];

function priorityClasses(priority?: string | null): string {
  switch ((priority ?? '').toUpperCase()) {
    case 'CRITICAL':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'HIGH':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'MEDIUM':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'LOW':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

function statusBadgeClasses(status?: string | null): string {
  switch ((status ?? '').toUpperCase()) {
    case 'COMPLETED':
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'RUNNING':
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case 'PARTIAL_FAILURE':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'FAILED':
      return 'bg-rose-50 text-rose-700 border-rose-200';
    case 'PENDING':
    default:
      return 'bg-slate-100 text-slate-600 border-slate-200';
  }
}

type StageVisualStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';

function resolveStageStatus(
  stageId: PipelineAgentId,
  runningPipeline: boolean,
  activeRun: PipelineRunRecord | null
): StageVisualStatus {
  if (runningPipeline) return 'RUNNING';
  const raw = activeRun?.agentStatuses[stageId]?.status;
  if (raw === 'COMPLETED') return 'COMPLETED';
  if (raw === 'FAILED') return 'FAILED';
  return 'PENDING';
}

function stageMetric(agentId: PipelineAgentId, output: Record<string, unknown> | null | undefined): string {
  if (!output) return 'No output';
  switch (agentId) {
    case 'flight_delay_agent':
      return `${Number(output.disruptedCount ?? 0)} disrupted`;
    case 'passenger_agent':
      return `${Number(output.impactedBookingsCount ?? 0)} bookings`;
    case 'gate_agent':
      return `${Number(output.affectedGatesCount ?? 0)} gates`;
    case 'baggage_agent':
      return `${Number(output.impactedCount ?? 0)} bags`;
    case 'crew_agent':
      return `${Number(output.affectedCrewCount ?? 0)} crew`;
    case 'resolution_agent': {
      const actions = Array.isArray(output.prioritizedActions) ? output.prioritizedActions.length : 0;
      return `${actions} actions`;
    }
    default:
      return '';
  }
}

function formatTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function asArray(val: unknown): Array<Record<string, unknown>> {
  return Array.isArray(val) ? (val as Array<Record<string, unknown>>) : [];
}

function asStringArray(val: unknown): string[] {
  return Array.isArray(val) ? val.map((item) => String(item)) : [];
}

export function PipelineView({
  flights,
  disruptions,
  isFlaskConnected,
  canMutate,
}: PipelineViewProps) {
  const [scopeMode, setScopeMode] = useState<ScopeMode>('ALL');
  const [selectedFlightId, setSelectedFlightId] = useState<string>('');
  const [selectedDisruptionId, setSelectedDisruptionId] = useState<string>('');
  const [useGeminiSummary, setUseGeminiSummary] = useState(false);
  const [simulatePrimaryFailure, setSimulatePrimaryFailure] = useState(false);

  const [runs, setRuns] = useState<PipelineRunSummary[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(false);
  const [runningPipeline, setRunningPipeline] = useState(false);
  const [loadingRunId, setLoadingRunId] = useState<string | null>(null);
  const [loadingAgentId, setLoadingAgentId] = useState<PipelineAgentId | null>(null);

  const [activeRun, setActiveRun] = useState<PipelineRunRecord | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<PipelineAgentId>('flight_delay_agent');
  const [showRawJson, setShowRawJson] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasAutoSelectedRef = useRef(false);

  const loadRuns = useCallback(async () => {
    setLoadingRuns(true);
    try {
      const res = await backendApi.pipeline.listRuns({ preferFlask: isFlaskConnected });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setRuns(res.data.items);
      if (!hasAutoSelectedRef.current && res.data.items.length > 0) {
        hasAutoSelectedRef.current = true;
        const latestId = res.data.items[0].runId;
        const detail = await backendApi.pipeline.getRun(latestId, { preferFlask: isFlaskConnected });
        if (detail.ok) {
          setActiveRun(detail.data.run);
        }
      }
    } finally {
      setLoadingRuns(false);
    }
  }, [isFlaskConnected]);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

  const handleRunPipeline = async () => {
    setError(null);
    if (scopeMode === 'FLIGHT' && !selectedFlightId) {
      setError('Select a flight before running a flight-scoped pipeline.');
      return;
    }
    if (scopeMode === 'DISRUPTION' && !selectedDisruptionId) {
      setError('Select a disruption before running a disruption-scoped pipeline.');
      return;
    }

    setRunningPipeline(true);
    try {
      const res = await backendApi.pipeline.run(
        {
          flightId: scopeMode === 'FLIGHT' ? selectedFlightId : null,
          disruptionId: scopeMode === 'DISRUPTION' ? selectedDisruptionId : null,
          useGeminiSummary,
          simulatePrimaryFailure,
        },
        { preferFlask: isFlaskConnected }
      );
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setActiveRun(res.data.run);
      setSelectedAgentId('flight_delay_agent');
      setShowRawJson(false);
      await loadRuns();
    } finally {
      setRunningPipeline(false);
    }
  };

  const handleSelectRun = async (runId: string) => {
    setError(null);
    setLoadingRunId(runId);
    try {
      const res = await backendApi.pipeline.getRun(runId, { preferFlask: isFlaskConnected });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setActiveRun(res.data.run);
      setSelectedAgentId('flight_delay_agent');
      setShowRawJson(false);
    } finally {
      setLoadingRunId(null);
    }
  };

  const handleRefreshAgentOutput = async (agentId: PipelineAgentId) => {
    if (!activeRun) return;
    setError(null);
    setLoadingAgentId(agentId);
    try {
      const res = await backendApi.pipeline.getAgentOutput(activeRun.runId, agentId, {
        preferFlask: isFlaskConnected,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setActiveRun((prev) =>
        prev && prev.runId === res.data.runId
          ? {
              ...prev,
              agentStatuses: res.data.executionStatus
                ? { ...prev.agentStatuses, [agentId]: res.data.executionStatus }
                : prev.agentStatuses,
              agentOutputs: { ...prev.agentOutputs, [agentId]: res.data.output },
            }
          : prev
      );
    } finally {
      setLoadingAgentId(null);
    }
  };

  const orderMatches = Boolean(
    activeRun &&
      activeRun.expectedOrder.length === activeRun.executionOrder.length &&
      activeRun.expectedOrder.every((id, idx) => activeRun.executionOrder[idx] === id)
  );

  const completedStagesCount = activeRun
    ? PIPELINE_STAGES.filter((s) => activeRun.agentStatuses[s.id]?.status === 'COMPLETED').length
    : 0;
  const failedStagesCount = activeRun
    ? PIPELINE_STAGES.filter((s) => activeRun.agentStatuses[s.id]?.status === 'FAILED').length
    : 0;
  const progressPercent = activeRun
    ? Math.round(((completedStagesCount + failedStagesCount) / PIPELINE_STAGES.length) * 100)
    : 0;

  const selectedStageMeta =
    PIPELINE_STAGES.find((stage) => stage.id === selectedAgentId) ?? PIPELINE_STAGES[0];
  const selectedAgentStatus = activeRun?.agentStatuses[selectedAgentId] ?? null;
  const selectedAgentOutput = (activeRun?.agentOutputs[selectedAgentId] ?? null) as Record<
    string,
    unknown
  > | null;
  const resolution = (activeRun?.finalRecommendation ?? null) as PipelineResolutionOutput | null;

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-blue-700">
            <Workflow className="h-3.5 w-3.5" />
            <span>Milestone 3.2 • LangGraph Sequential Orchestration</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Six-Agent AI Pipeline
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Executes Flight Delay, Passenger, Gate, Baggage, Crew, and Resolution agents in strict
            sequential order using shared LangGraph state.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadRuns()}
          disabled={loadingRuns}
          className="inline-flex items-center justify-center gap-2 rounded-md border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${loadingRuns ? 'animate-spin' : ''}`} />
          <span>Refresh Runs</span>
        </button>
      </div>

      {/* Trigger & Scope Card */}
      <section className="rounded-lg border border-slate-200 bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Pipeline Scope
            </p>
            <div className="flex flex-wrap gap-2">
              {(['ALL', 'FLIGHT', 'DISRUPTION'] as ScopeMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setScopeMode(mode)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                    scopeMode === mode
                      ? 'border-blue-600 bg-blue-50 text-blue-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {mode === 'ALL'
                    ? 'All Flights & Active Disruptions'
                    : mode === 'FLIGHT'
                    ? 'Specific Flight'
                    : 'Specific Disruption'}
                </button>
              ))}
            </div>

            {scopeMode === 'FLIGHT' && (
              <div className="max-w-sm">
                <label
                  htmlFor="pipeline-flight-select"
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Target Flight
                </label>
                <select
                  id="pipeline-flight-select"
                  value={selectedFlightId}
                  onChange={(e) => setSelectedFlightId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  <option value="">Select a flight…</option>
                  {flights.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.flightNumber} ({f.id}) — {f.status}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {scopeMode === 'DISRUPTION' && (
              <div className="max-w-md">
                <label
                  htmlFor="pipeline-disruption-select"
                  className="mb-1 block text-xs font-medium text-slate-600"
                >
                  Target Disruption
                </label>
                <select
                  id="pipeline-disruption-select"
                  value={selectedDisruptionId}
                  onChange={(e) => setSelectedDisruptionId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                >
                  <option value="">Select a disruption…</option>
                  {disruptions.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.id} — {d.disruptionType} ({d.severity} / {d.status})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <label className="flex items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={useGeminiSummary}
                onChange={(e) => setUseGeminiSummary(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <Sparkles className="h-3.5 w-3.5 text-blue-600" />
              <span>Include AI executive synthesis (Gemini primary with Groq fallback)</span>
            </label>
            {useGeminiSummary && (
              <label className="ml-6 flex items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  checked={simulatePrimaryFailure}
                  onChange={(e) => setSimulatePrimaryFailure(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-amber-600 focus:ring-amber-500"
                />
                <span>Simulate primary Gemini failure to test Groq fallback path</span>
              </label>
            )}
          </div>

          <div className="flex flex-col items-start gap-2 lg:items-end">
            <button
              type="button"
              onClick={() => void handleRunPipeline()}
              disabled={runningPipeline || !canMutate}
              className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {runningPipeline ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              <span>
                {runningPipeline ? 'Executing Six-Agent Pipeline…' : 'Run Six-Agent Pipeline'}
              </span>
            </button>
            {isFlaskConnected && !canMutate && (
              <p className="text-xs text-amber-700">
                Operator or Admin role required to start a pipeline run.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div className="flex-1">{error}</div>
          <button
            type="button"
            onClick={() => setError(null)}
            className="text-xs font-medium text-rose-700 underline hover:text-rose-900"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Live Sequential Workflow Preview (Pending / Running states before first run completes) */}
      {(runningPipeline || !activeRun) && (
        <section className="rounded-lg border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              {runningPipeline
                ? 'Executing Six-Agent Pipeline...'
                : 'Sequential Six-Agent Workflow (Pending)'}
            </h2>
            <p className="text-xs text-slate-500">
              {runningPipeline
                ? 'Waiting for backend LangGraph run response — results are never fabricated.'
                : 'Click Run Six-Agent Pipeline to execute all six stages on real records.'}
            </p>
          </div>
          <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                runningPipeline ? 'w-1/3 bg-blue-600 animate-pulse' : 'w-0 bg-slate-300'
              }`}
            />
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
            {PIPELINE_STAGES.map((stage) => {
              const Icon = stage.icon;
              const st = resolveStageStatus(stage.id, runningPipeline, null);
              return (
                <div
                  key={stage.id}
                  className={`rounded-md border p-3 ${
                    st === 'RUNNING'
                      ? 'border-blue-300 bg-blue-50/40'
                      : 'border-dashed border-slate-300 bg-slate-50/60'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono font-semibold text-slate-500">Stage {stage.step}</span>
                    <span className={`font-semibold ${st === 'RUNNING' ? 'text-blue-700' : 'text-slate-500'}`}>
                      {st === 'RUNNING' ? 'Running' : 'Pending'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <Icon className={`h-4 w-4 shrink-0 ${st === 'RUNNING' ? 'text-blue-700' : 'text-slate-500'}`} />
                    <span className="truncate text-xs font-semibold text-slate-900">{stage.shortLabel}</span>
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500">{stage.role}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Active Run Workspace */}
      {activeRun && !runningPipeline && (
        <>
          {/* Overall Success / Failure Summary Banner */}
          <section
            role="status"
            className={`flex flex-col gap-2 rounded-lg border px-5 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between ${
              activeRun.status === 'COMPLETED' && failedStagesCount === 0
                ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                : activeRun.status === 'PARTIAL_FAILURE'
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-rose-200 bg-rose-50 text-rose-900'
            }`}
          >
            <div className="flex items-start gap-2.5">
              {activeRun.status === 'COMPLETED' && failedStagesCount === 0 ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              ) : activeRun.status === 'PARTIAL_FAILURE' ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
              )}
              <div>
                <p className="font-semibold">
                  {activeRun.status === 'COMPLETED' && failedStagesCount === 0
                    ? `Pipeline completed: ${completedStagesCount}/6 agents succeeded`
                    : activeRun.status === 'PARTIAL_FAILURE'
                    ? `Pipeline finished with partial errors: ${completedStagesCount} completed, ${failedStagesCount} failed`
                    : `Pipeline failed: ${failedStagesCount} stage(s) reported errors`}
                </p>
                <p className="mt-0.5 text-xs opacity-85 tabular-nums">
                  Started {formatTimestamp(activeRun.startedAt)} · Completed {formatTimestamp(activeRun.completedAt)} · {activeRun.durationMs} ms total
                </p>
              </div>
            </div>
            <span className="font-mono text-xs font-semibold tabular-nums">
              {progressPercent}% executed
            </span>
          </section>
          {/* Run Metadata Strip */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Run ID
              </p>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-900">
                {activeRun.runId}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Status
              </p>
              <span
                className={`mt-1 inline-flex items-center rounded border px-2 py-0.5 text-xs font-semibold ${statusBadgeClasses(
                  activeRun.status
                )}`}
              >
                {activeRun.status}
              </span>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Engine
              </p>
              <p className="mt-1 font-mono text-xs font-medium text-slate-800">
                {activeRun.engine}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Duration
              </p>
              <p className="mt-1 flex items-center gap-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                <Clock className="h-3.5 w-3.5 text-slate-400" />
                {activeRun.durationMs} ms
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Sequence
              </p>
              <p
                className={`mt-1 flex items-center gap-1 text-xs font-semibold ${
                  orderMatches ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {orderMatches ? (
                  <>
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    6/6 Exact Order
                  </>
                ) : (
                  <>
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Order Mismatch
                  </>
                )}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-white px-3.5 py-3">
              <p className="text-[11px] font-medium uppercase tracking-wide text-slate-500">
                Scope
              </p>
              <p className="mt-1 truncate font-mono text-xs font-medium text-slate-800">
                {activeRun.input.flightId
                  ? `Flight ${activeRun.input.flightId}`
                  : activeRun.input.disruptionId
                  ? `Disr. ${activeRun.input.disruptionId}`
                  : 'All Active'}
              </p>
            </div>
          </section>

          {/* 6-Stage Sequential Execution Bar */}
          <section className="rounded-lg border border-slate-200 bg-white p-5">
            <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Sequential Execution Flow
              </h2>
              <p className="text-xs text-slate-500 tabular-nums">
                {completedStagesCount}/6 completed · Click any agent to inspect findings
              </p>
            </div>
            <div className="mb-4 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  failedStagesCount > 0 ? 'bg-amber-500' : 'bg-emerald-600'
                }`}
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <div className="flex flex-col gap-2 xl:flex-row xl:items-stretch">
              {PIPELINE_STAGES.map((stage, index) => {
                const Icon = stage.icon;
                const stMeta = activeRun.agentStatuses[stage.id];
                const visualStatus = resolveStageStatus(stage.id, false, activeRun);
                const out = activeRun.agentOutputs[stage.id];
                const isSelected = selectedAgentId === stage.id;
                const execIndex = activeRun.executionOrder.indexOf(stage.id);
                return (
                  <div key={stage.id} className="flex flex-1 items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAgentId(stage.id);
                        setShowRawJson(false);
                      }}
                      className={`w-full rounded-lg border p-3 text-left transition-colors ${
                        isSelected
                          ? 'border-blue-600 bg-blue-50/70 ring-1 ring-blue-600/20'
                          : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-mono text-[11px] font-semibold text-slate-500">
                          {execIndex >= 0 ? `Stage ${execIndex + 1}` : `Stage ${stage.step}`}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                            visualStatus === 'COMPLETED'
                              ? 'text-emerald-700'
                              : visualStatus === 'FAILED'
                              ? 'text-rose-700'
                              : 'text-slate-500'
                          }`}
                        >
                          {visualStatus === 'COMPLETED' ? (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          ) : visualStatus === 'FAILED' ? (
                            <XCircle className="h-3.5 w-3.5" />
                          ) : (
                            <Clock className="h-3.5 w-3.5" />
                          )}
                          {visualStatus === 'COMPLETED'
                            ? 'Done'
                            : visualStatus === 'FAILED'
                            ? 'Failed'
                            : 'Pending'}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            isSelected ? 'text-blue-700' : 'text-slate-600'
                          }`}
                        />
                        <span className="truncate text-xs font-semibold text-slate-900">
                          {stage.shortLabel}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="truncate">{stageMetric(stage.id, out)}</span>
                        <span className="font-mono tabular-nums">{stMeta?.durationMs ?? 0}ms</span>
                      </div>
                      <p className="mt-1 truncate font-mono text-[10px] text-slate-400 tabular-nums">
                        {stMeta?.completedAt ? formatTimestamp(stMeta.completedAt) : 'Not executed'}
                      </p>
                    </button>
                    {index < PIPELINE_STAGES.length - 1 && (
                      <ArrowRight className="hidden h-4 w-4 shrink-0 text-slate-300 xl:block" />
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Selected Agent Output Inspector */}
          <section className="rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <selectedStageMeta.icon className="h-4 w-4 text-blue-700" />
                  <h2 className="text-base font-semibold text-slate-900">
                    Stage {selectedStageMeta.step}: {selectedStageMeta.label}
                  </h2>
                  {selectedAgentStatus && (
                    <span
                      className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${statusBadgeClasses(
                        selectedAgentStatus.status
                      )}`}
                    >
                      {selectedAgentStatus.status}
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500">{selectedStageMeta.role}</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleRefreshAgentOutput(selectedAgentId)}
                  disabled={loadingAgentId === selectedAgentId}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${
                      loadingAgentId === selectedAgentId ? 'animate-spin' : ''
                    }`}
                  />
                  <span>Refetch Agent</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowRawJson((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <span>Raw JSON</span>
                  {showRawJson ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-5 p-5">
              <p className="text-sm text-slate-700">
                {String(selectedAgentOutput?.summary ?? 'No summary available for this agent.')}
              </p>

              {/* Agent-specific structured table */}
              {selectedAgentId === 'flight_delay_agent' &&
                asArray(selectedAgentOutput?.findings).length > 0 && (
                  <div className="overflow-x-auto rounded-md border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Flight</th>
                          <th className="px-3 py-2 font-semibold">Route</th>
                          <th className="px-3 py-2 font-semibold">Status</th>
                          <th className="px-3 py-2 font-semibold">Dep. Delay</th>
                          <th className="px-3 py-2 font-semibold">Severity</th>
                          <th className="px-3 py-2 font-semibold">Linked Disruptions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {asArray(selectedAgentOutput?.findings).map((row) => (
                          <tr key={String(row.flightId)}>
                            <td className="px-3 py-2 font-mono font-medium text-slate-900">
                              {String(row.flightNumber)}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600">
                              {String(row.route)}
                            </td>
                            <td className="px-3 py-2 text-slate-700">{String(row.status)}</td>
                            <td className="px-3 py-2 font-mono tabular-nums text-slate-800">
                              {Number(row.departureDelayMinutes ?? 0)} min
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${priorityClasses(
                                  String(row.severity)
                                )}`}
                              >
                                {String(row.severity)}
                              </span>
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600">
                              {asStringArray(row.linkedDisruptionIds).join(', ') || '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

              {selectedAgentId === 'passenger_agent' &&
                asArray(selectedAgentOutput?.impactedPassengers).length > 0 && (
                  <div className="overflow-x-auto rounded-md border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Booking Ref</th>
                          <th className="px-3 py-2 font-semibold">Passenger</th>
                          <th className="px-3 py-2 font-semibold">Flight</th>
                          <th className="px-3 py-2 font-semibold">Seat</th>
                          <th className="px-3 py-2 font-semibold">Travel Status</th>
                          <th className="px-3 py-2 font-semibold">Impact</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {asArray(selectedAgentOutput?.impactedPassengers).map((row) => (
                          <tr key={String(row.bookingId)}>
                            <td className="px-3 py-2 font-mono font-medium text-slate-900">
                              {String(row.bookingReference)}
                            </td>
                            <td className="px-3 py-2 text-slate-800">
                              {String(row.passengerName)}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600">
                              {String(row.flightNumber)}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600">
                              {String(row.seatNumber ?? '—')}
                            </td>
                            <td className="px-3 py-2 text-slate-700">
                              {String(row.travelStatus)}
                            </td>
                            <td className="px-3 py-2">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${priorityClasses(
                                  String(row.impactLevel)
                                )}`}
                              >
                                {String(row.impactLevel)}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

              {selectedAgentId === 'gate_agent' &&
                asArray(selectedAgentOutput?.affectedGates).length > 0 && (
                  <div className="overflow-x-auto rounded-md border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Gate</th>
                          <th className="px-3 py-2 font-semibold">Terminal</th>
                          <th className="px-3 py-2 font-semibold">Status</th>
                          <th className="px-3 py-2 font-semibold">Assigned Flight</th>
                          <th className="px-3 py-2 font-semibold">Issue</th>
                          <th className="px-3 py-2 font-semibold">Alternatives</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {asArray(selectedAgentOutput?.affectedGates).map((row) => {
                          const alts = asArray(row.alternativeGates);
                          return (
                            <tr key={String(row.gateId)}>
                              <td className="px-3 py-2 font-mono font-medium text-slate-900">
                                {String(row.gateCode)}
                              </td>
                              <td className="px-3 py-2 text-slate-600">
                                {String(row.terminal)}
                              </td>
                              <td className="px-3 py-2 text-slate-700">{String(row.status)}</td>
                              <td className="px-3 py-2 font-mono text-slate-700">
                                {String(row.assignedFlightNumber ?? '—')}
                              </td>
                              <td className="px-3 py-2 font-mono text-[11px] text-amber-700">
                                {String(row.issue)}
                              </td>
                              <td className="px-3 py-2 text-slate-600">
                                {alts.length > 0
                                  ? alts.map((a) => String(a.gateCode)).join(', ')
                                  : 'None available'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

              {selectedAgentId === 'baggage_agent' &&
                asArray(selectedAgentOutput?.impactedBaggage).length > 0 && (
                  <div className="overflow-x-auto rounded-md border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Tag Number</th>
                          <th className="px-3 py-2 font-semibold">Flight</th>
                          <th className="px-3 py-2 font-semibold">Type</th>
                          <th className="px-3 py-2 font-semibold">Weight</th>
                          <th className="px-3 py-2 font-semibold">Bag Status</th>
                          <th className="px-3 py-2 font-semibold">Flight Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {asArray(selectedAgentOutput?.impactedBaggage).map((row) => (
                          <tr key={String(row.baggageId)}>
                            <td className="px-3 py-2 font-mono font-medium text-slate-900">
                              {String(row.tagNumber)}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-700">
                              {String(row.flightNumber)}
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              {String(row.baggageType)}
                            </td>
                            <td className="px-3 py-2 font-mono tabular-nums text-slate-700">
                              {Number(row.weightKg ?? 0)} kg
                            </td>
                            <td className="px-3 py-2 text-slate-700">{String(row.status)}</td>
                            <td className="px-3 py-2 text-slate-600">
                              {String(row.flightStatus ?? '—')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

              {selectedAgentId === 'crew_agent' &&
                asArray(selectedAgentOutput?.affectedCrew).length > 0 && (
                  <div className="overflow-x-auto rounded-md border border-slate-200">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Employee</th>
                          <th className="px-3 py-2 font-semibold">Role</th>
                          <th className="px-3 py-2 font-semibold">Status</th>
                          <th className="px-3 py-2 font-semibold">Flight</th>
                          <th className="px-3 py-2 font-semibold">Issue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {asArray(selectedAgentOutput?.affectedCrew).map((row) => (
                          <tr key={String(row.crewId)}>
                            <td className="px-3 py-2 font-medium text-slate-900">
                              {String(row.fullName)}{' '}
                              <span className="font-mono text-slate-500">
                                ({String(row.employeeCode)})
                              </span>
                            </td>
                            <td className="px-3 py-2 text-slate-600">{String(row.role)}</td>
                            <td className="px-3 py-2 text-slate-700">{String(row.status)}</td>
                            <td className="px-3 py-2 font-mono text-slate-700">
                              {String(row.assignedFlightNumber ?? '—')}
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-amber-700">
                              {String(row.issue)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

              {/* Agent Recommendations */}
              {selectedAgentId !== 'resolution_agent' && (
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Agent Recommendations
                  </h3>
                  <ul className="mt-2 space-y-1.5 text-sm text-slate-700">
                    {asStringArray(selectedAgentOutput?.recommendations).map((rec, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 rounded-md border border-slate-100 bg-slate-50 px-3 py-2"
                      >
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                        <span>{rec}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {showRawJson && (
                <pre className="max-h-96 overflow-auto rounded-md border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
                  {JSON.stringify(selectedAgentOutput, null, 2)}
                </pre>
              )}
            </div>
          </section>

          {/* Final Resolution Agent Card */}
          {resolution && (
            <section className="rounded-lg border border-slate-200 bg-white">
              <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-blue-700" />
                  <h2 className="text-base font-semibold text-slate-900">
                    Final Resolution Recommendation
                  </h2>
                  <span
                    className={`rounded border px-2 py-0.5 text-xs font-semibold ${priorityClasses(
                      resolution.overallPriority
                    )}`}
                  >
                    Priority: {resolution.overallPriority ?? 'LOW'}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded border border-amber-200 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-800">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {resolution.executionMode ?? 'RECOMMENDATION_ONLY'} — not auto-executed
                </span>
              </div>

              <div className="space-y-5 p-5">
                {resolution.impactSummary && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    {[
                      ['Disrupted Flights', resolution.impactSummary.disruptedFlights],
                      ['Impacted Bookings', resolution.impactSummary.impactedBookings],
                      ['Affected Gates', resolution.impactSummary.affectedGates],
                      ['Impacted Baggage', resolution.impactSummary.impactedBaggage],
                      ['Affected Crew', resolution.impactSummary.affectedCrew],
                      ['Conflicts Found', resolution.impactSummary.conflictsDetected],
                    ].map(([label, val]) => (
                      <div
                        key={String(label)}
                        className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2.5"
                      >
                        <p className="text-[11px] text-slate-500">{String(label)}</p>
                        <p className="mt-0.5 font-mono text-lg font-bold text-slate-900 tabular-nums">
                          {Number(val ?? 0)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {resolution.conflictsDetected && resolution.conflictsDetected.length > 0 && (
                  <div className="rounded-md border border-rose-200 bg-rose-50/60 p-4">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-rose-800">
                      Cross-Agent Conflicts Detected ({resolution.conflictsDetected.length})
                    </h3>
                    <ul className="mt-2 space-y-1 text-sm text-rose-900">
                      {resolution.conflictsDetected.map((conflict, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                          <span>{conflict}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <div>
                  <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Prioritized Recovery Actions (Recommended Only)
                  </h3>
                  {resolution.prioritizedActions && resolution.prioritizedActions.length > 0 ? (
                    <div className="overflow-x-auto rounded-md border border-slate-200">
                      <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-semibold">ID</th>
                            <th className="px-3 py-2 font-semibold">Priority</th>
                            <th className="px-3 py-2 font-semibold">Source Agent</th>
                            <th className="px-3 py-2 font-semibold">Recommended Action</th>
                            <th className="px-3 py-2 font-semibold">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 bg-white">
                          {resolution.prioritizedActions.map((act) => (
                            <tr key={act.id}>
                              <td className="px-3 py-2 font-mono text-slate-500 whitespace-nowrap">
                                {act.id}
                              </td>
                              <td className="px-3 py-2 whitespace-nowrap">
                                <span
                                  className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${priorityClasses(
                                    act.priority
                                  )}`}
                                >
                                  {act.priority}
                                </span>
                              </td>
                              <td className="px-3 py-2 font-medium text-slate-700 whitespace-nowrap">
                                {act.sourceAgent}
                              </td>
                              <td className="px-3 py-2 text-slate-800">{act.action}</td>
                              <td className="px-3 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                                {act.status}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="text-sm text-slate-500">
                      No prioritized recovery actions required for the selected scope.
                    </p>
                  )}
                </div>

                {/* Optional Gemini Synthesis */}
                <div className="rounded-md border border-blue-200 bg-blue-50/50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-blue-800">
                      <Sparkles className="h-4 w-4 text-blue-600" />
                      <span>Gemini AI Executive Synthesis</span>
                    </div>
                    <span className="rounded border border-blue-200 bg-white px-2 py-0.5 font-mono text-[11px] font-medium text-blue-700">
                      {resolution.geminiSynthesisStatus ?? 'SKIPPED'}
                    </span>
                  </div>
                  {resolution.geminiSynthesis ? (
                    <div className="mt-3 space-y-2 text-sm text-slate-800">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-slate-600">
                        {resolution.geminiSynthesis.mode && (
                          <span
                            className={`rounded border px-1.5 py-0.5 font-semibold ${
                              resolution.geminiSynthesis.mode === 'SIMULATED'
                                ? 'border-amber-200 bg-amber-50 text-amber-800'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                            }`}
                          >
                            {resolution.geminiSynthesis.mode}
                          </span>
                        )}
                        {resolution.geminiSynthesis.provider && (
                          <span>Provider: {resolution.geminiSynthesis.provider}</span>
                        )}
                        {resolution.geminiSynthesis.model && (
                          <span>Model: {resolution.geminiSynthesis.model}</span>
                        )}
                        {resolution.geminiSynthesis.fallbackUsed && (
                          <span className="font-semibold text-amber-700">Fallback Used</span>
                        )}
                      </div>
                      {resolution.geminiSynthesis.fallbackReason && (
                        <p className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
                          {resolution.geminiSynthesis.fallbackReason}
                        </p>
                      )}
                      <p className="font-medium text-slate-900">
                        {resolution.geminiSynthesis.executiveSummary}
                      </p>
                      <p className="text-xs text-slate-700">
                        <span className="font-semibold">Operational Impact:</span>{' '}
                        {resolution.geminiSynthesis.operationalImpact}
                      </p>
                      <p className="text-xs text-slate-700">
                        <span className="font-semibold">Passenger Communication:</span>{' '}
                        {resolution.geminiSynthesis.passengerCommunicationTip}
                      </p>
                    </div>
                  ) : (
                    <p className="mt-2 text-xs text-slate-600">
                      {resolution.geminiSynthesisStatus === 'NOT_CONFIGURED'
                        ? 'GEMINI_API_KEY is not configured on the backend; deterministic six-agent synthesis completed.'
                        : resolution.geminiSynthesisStatus === 'UNAVAILABLE'
                        ? 'Gemini AI synthesis could not be reached for this run; deterministic recommendations are shown above.'
                        : 'Enable "Include Gemini AI executive synthesis" above to request an LLM summary on the next run.'}
                    </p>
                  )}
                </div>
              </div>
            </section>
          )}
        </>
      )}

      {/* Recent Runs Table */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Recent Pipeline Runs ({runs.length})
          </h2>
          <p className="text-xs text-slate-500">
            Stored in server memory (last 25 executions for the active server session).
          </p>
        </div>
        {runs.length === 0 ? (
          <p className="px-5 py-6 text-sm text-slate-500">No runs recorded in this session yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-2.5 font-semibold">Run ID</th>
                  <th className="px-4 py-2.5 font-semibold">Scope</th>
                  <th className="px-4 py-2.5 font-semibold">Priority</th>
                  <th className="px-4 py-2.5 font-semibold">Status</th>
                  <th className="px-4 py-2.5 font-semibold">Duration</th>
                  <th className="px-4 py-2.5 font-semibold">Executed</th>
                  <th className="px-4 py-2.5 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 bg-white">
                {runs.map((r) => {
                  const isCurrent = activeRun?.runId === r.runId;
                  return (
                    <tr key={r.runId} className={isCurrent ? 'bg-blue-50/40' : ''}>
                      <td className="px-4 py-2.5 font-mono font-medium text-slate-900">
                        {r.runId}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600">
                        {r.input.flightId
                          ? `Flight ${r.input.flightId}`
                          : r.input.disruptionId
                          ? `Disruption ${r.input.disruptionId}`
                          : 'All Active'}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${priorityClasses(
                            r.overallPriority
                          )}`}
                        >
                          {r.overallPriority ?? '—'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${statusBadgeClasses(
                            r.status
                          )}`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600">
                        {r.durationMs} ms
                      </td>
                      <td className="px-4 py-2.5 text-slate-500">
                        {formatTimestamp(r.completedAt)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void handleSelectRun(r.runId)}
                          disabled={loadingRunId === r.runId}
                          className="font-medium text-blue-700 hover:underline disabled:opacity-50"
                        >
                          {isCurrent ? 'Viewing' : loadingRunId === r.runId ? 'Loading…' : 'Open'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
