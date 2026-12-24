import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  DoorOpen,
  Loader2,
  Luggage,
  MessageSquare,
  Plane,
  RefreshCw,
  ShieldAlert,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import {
  RECOVERY_PRIORITY_LABELS,
  RECOVERY_STATUS_LABELS,
  type RecoveryPlan,
} from '../db/models';
import {
  backendApi,
  type PipelinePrioritizedAction,
  type PipelineResolutionOutput,
  type PipelineRunRecord,
} from '../lib/backendApi';
import {
  formatUtcShort,
  getRecoveryPriorityTextClass,
  getRecoveryStatusTextClass,
} from '../lib/format';

interface RecoveryPlanDisplayProps {
  recoveryPlans: RecoveryPlan[];
  isFlaskConnected: boolean;
  canMutate: boolean;
  onOpenPipeline?: () => void;
  onOpenDisruptions?: () => void;
  onSaveRecommendation?: (action: PipelinePrioritizedAction, runId: string) => void;
  /** Optional externally provided latest pipeline run to avoid duplicate fetches. */
  externalRun?: PipelineRunRecord | null;
}

type CategoryKey =
  | 'gate'
  | 'baggage'
  | 'crew'
  | 'communication'
  | 'rebooking'
  | 'flight';

const CATEGORY_META: Record<CategoryKey, { label: string; icon: typeof Plane }> = {
  flight: { label: 'Flight & Disruption', icon: Plane },
  gate: { label: 'Gate Reassignment', icon: DoorOpen },
  baggage: { label: 'Baggage Recovery', icon: Luggage },
  crew: { label: 'Crew Reassignment', icon: UserCog },
  communication: { label: 'Passenger Communication', icon: MessageSquare },
  rebooking: { label: 'Rebooking Recommendations', icon: Users },
};

function categorizeAction(action: PipelinePrioritizedAction): CategoryKey {
  const src = action.sourceAgent.toLowerCase();
  const txt = action.action.toLowerCase();
  if (src.includes('gate') || txt.includes('gate') || txt.includes('stand')) return 'gate';
  if (src.includes('bag') || txt.includes('bag') || txt.includes('luggage')) return 'baggage';
  if (src.includes('crew') || txt.includes('crew') || txt.includes('reserve')) return 'crew';
  if (txt.includes('rebook') || txt.includes('re-book') || txt.includes('alternate flight')) {
    return 'rebooking';
  }
  if (
    src.includes('passenger') ||
    txt.includes('notify') ||
    txt.includes('whatsapp') ||
    txt.includes('message') ||
    txt.includes('passenger')
  ) {
    return 'communication';
  }
  return 'flight';
}

function priorityTextClass(priority?: string | null): string {
  switch ((priority ?? '').toUpperCase()) {
    case 'CRITICAL':
      return 'text-red-700';
    case 'HIGH':
      return 'text-orange-700';
    case 'MEDIUM':
      return 'text-amber-700';
    case 'LOW':
      return 'text-emerald-700';
    default:
      return 'text-slate-600';
  }
}

export function RecoveryPlanDisplay({
  recoveryPlans,
  isFlaskConnected,
  canMutate,
  onOpenPipeline,
  onOpenDisruptions,
  onSaveRecommendation,
  externalRun,
}: RecoveryPlanDisplayProps) {
  const [latestRun, setLatestRun] = useState<PipelineRunRecord | null>(externalRun ?? null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [filterMode, setFilterMode] = useState<'ALL' | 'RECOMMENDED' | 'TRACKED'>('ALL');
  const [savedActionIds, setSavedActionIds] = useState<Set<string>>(new Set());

  const fetchLatestResolution = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const listRes = await backendApi.pipeline.listRuns({ preferFlask: isFlaskConnected });
      if (!listRes.ok) {
        setError(listRes.error);
        return;
      }
      if (listRes.data.items.length === 0) {
        setLatestRun(null);
        return;
      }
      const runId = listRes.data.items[0].runId;
      const runRes = await backendApi.pipeline.getRun(runId, { preferFlask: isFlaskConnected });
      if (!runRes.ok) {
        setError(runRes.error);
        return;
      }
      setLatestRun(runRes.data.run);
    } finally {
      setLoading(false);
    }
  }, [isFlaskConnected]);

  useEffect(() => {
    if (externalRun !== undefined) {
      setLatestRun(externalRun);
      return;
    }
    void fetchLatestResolution();
  }, [externalRun, fetchLatestResolution]);

  const resolution: PipelineResolutionOutput | null = latestRun?.finalRecommendation ?? null;
  const actions = resolution?.prioritizedActions ?? [];

  const groupedActions = useMemo(() => {
    const groups = new Map<CategoryKey, PipelinePrioritizedAction[]>();
    for (const act of actions) {
      const key = categorizeAction(act);
      const list = groups.get(key) ?? [];
      list.push(act);
      groups.set(key, list);
    }
    return groups;
  }, [actions]);

  const executedCount = recoveryPlans.filter((p) => p.status === 'COMPLETED').length;
  const inProgressCount = recoveryPlans.filter((p) => p.status === 'IN_PROGRESS').length;
  const pendingCount = recoveryPlans.filter((p) => p.status === 'PENDING').length;

  const handleSave = (act: PipelinePrioritizedAction) => {
    if (!onSaveRecommendation || !latestRun) return;
    onSaveRecommendation(act, latestRun.runId);
    setSavedActionIds((prev) => new Set(prev).add(act.id));
  };

  return (
    <section
      className="rounded-lg border border-slate-200 bg-white"
      aria-label="Coordinated Recovery Plan"
    >
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <ShieldAlert className="h-4 w-4 shrink-0 text-blue-700" />
            <h2 className="text-sm font-semibold text-slate-900">Coordinated Recovery Plan</h2>
            {resolution?.overallPriority && (
              <>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className={`text-xs font-semibold ${priorityTextClass(resolution.overallPriority)}`}>
                  {resolution.overallPriority} Priority
                </span>
              </>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
            {latestRun
              ? `Resolution run ${latestRun.runId} · Completed ${formatUtcShort(latestRun.completedAt)}`
              : 'Connects to the Resolution Agent output and tracked recovery plans.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center rounded-md bg-slate-100 p-0.5 text-xs">
            {(['ALL', 'RECOMMENDED', 'TRACKED'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilterMode(tab)}
                className={`rounded px-2.5 py-1 font-medium transition-colors whitespace-nowrap ${
                  filterMode === tab
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab === 'ALL' ? 'All' : tab === 'RECOMMENDED' ? 'Recommended' : 'Tracked'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void fetchLatestResolution()}
            disabled={loading}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          {resolution && (
            <button
              type="button"
              onClick={() => setDetailOpen(true)}
              className="min-h-[34px] rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              View Details
            </button>
          )}
        </div>
      </div>

      {/* Explicit Recommendation vs Execution Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-5 py-2.5 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            <strong className="font-semibold text-amber-800">Recommended</strong> — Resolution Agent proposal (not auto-executed)
          </span>
          <span>
            <strong className="font-semibold text-emerald-700">Tracked / Executed</strong> — Saved recovery plan ({executedCount} completed, {inProgressCount} in progress, {pendingCount} pending)
          </span>
        </div>
        {onOpenPipeline && (
          <button
            type="button"
            onClick={onOpenPipeline}
            className="inline-flex items-center gap-1 font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
          >
            Open AI Pipeline
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 border-b border-red-200 bg-red-50 px-5 py-3 text-xs text-red-800">
          <AlertTriangle className="h-4 w-4 shrink-0 text-red-600" />
          <span>Unable to load Resolution Agent plan: {error}</span>
        </div>
      )}

      {loading && !latestRun && (
        <div className="flex items-center justify-center gap-2 px-5 py-10 text-xs text-slate-600">
          <Loader2 className="h-4 w-4 animate-spin text-blue-700" />
          Loading latest coordinated recovery plan...
        </div>
      )}

      <div className="space-y-6 p-5">
        {/* Resolution Agent Recommended Actions */}
        {(filterMode === 'ALL' || filterMode === 'RECOMMENDED') && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-900">
                Resolution Agent Recommendations ({actions.length})
              </h3>
              <span className="text-xs text-amber-800 font-medium">
                {resolution?.executionMode ?? 'RECOMMENDATION_ONLY'} · Not auto-executed
              </span>
            </div>

            {!resolution ? (
              <div className="rounded-md border border-dashed border-slate-300 bg-slate-50/50 px-4 py-6 text-center">
                <p className="text-sm font-medium text-slate-700">No Resolution Agent run found in this session</p>
                <p className="mt-1 text-xs text-slate-500">
                  Execute the six-agent pipeline to generate coordinated recovery recommendations from live operational records.
                </p>
                {onOpenPipeline && (
                  <button
                    type="button"
                    onClick={onOpenPipeline}
                    className="mt-3 rounded-md bg-blue-700 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-800"
                  >
                    Run Six-Agent Pipeline
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Disruption Impact Summary Strip */}
                {resolution.impactSummary && (
                  <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-md border border-slate-200 bg-slate-50/50 sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
                    {[
                      ['Affected Flights', resolution.impactSummary.disruptedFlights],
                      ['Affected Passengers', resolution.impactSummary.impactedBookings],
                      ['Gate Impacts', resolution.impactSummary.affectedGates],
                      ['Baggage Actions', resolution.impactSummary.impactedBaggage],
                      ['Crew Impacts', resolution.impactSummary.affectedCrew],
                      ['Conflicts Detected', resolution.impactSummary.conflictsDetected],
                    ].map(([label, value]) => (
                      <div key={String(label)} className="px-3.5 py-2.5">
                        <p className="text-[11px] text-slate-500">{String(label)}</p>
                        <p className="mt-0.5 font-mono text-lg font-semibold text-slate-900 tabular-nums">
                          {Number(value ?? 0)}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {resolution.summary && (
                  <p className="text-sm leading-relaxed text-slate-700">
                    {resolution.summary}
                  </p>
                )}

                {actions.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No recovery actions were recommended for the scoped run.
                  </p>
                ) : (
                  <div className="grid gap-3 md:grid-cols-2">
                    {Array.from(groupedActions.entries()).map(([key, items]) => {
                      const meta = CATEGORY_META[key];
                      const Icon = meta.icon;
                      return (
                        <div key={key} className="rounded-md border border-slate-200 bg-white">
                          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <Icon className="h-3.5 w-3.5 text-slate-600" />
                              <span className="text-xs font-semibold text-slate-900">
                                {meta.label}
                              </span>
                            </div>
                            <span className="font-mono text-xs text-slate-500 tabular-nums">
                              {items.length}
                            </span>
                          </div>
                          <ul className="divide-y divide-slate-100">
                            {items.map((act) => {
                              const alreadySaved = savedActionIds.has(act.id);
                              return (
                                <li key={act.id} className="px-4 py-3 text-xs">
                                  <div className="flex items-center justify-between gap-2 text-[11px]">
                                    <span className="font-mono text-slate-500">
                                      {act.sourceAgent} · {act.id}
                                    </span>
                                    <span className={`font-semibold ${priorityTextClass(act.priority)}`}>
                                      {act.priority}
                                    </span>
                                  </div>
                                  <p className="mt-1 leading-relaxed text-slate-800">{act.action}</p>
                                  <div className="mt-2 flex items-center justify-between gap-2">
                                    <span className="text-[11px] font-medium text-amber-800">
                                      Status: Recommended (not executed)
                                    </span>
                                    {onSaveRecommendation && canMutate && (
                                      <button
                                        type="button"
                                        onClick={() => handleSave(act)}
                                        disabled={alreadySaved}
                                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline disabled:text-emerald-700 disabled:no-underline"
                                      >
                                        {alreadySaved ? (
                                          <>
                                            <CheckCircle2 className="h-3 w-3" />
                                            Tracked
                                          </>
                                        ) : (
                                          <>
                                            <ClipboardCheck className="h-3 w-3" />
                                            Track Plan
                                          </>
                                        )}
                                      </button>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* Tracked / Executed Recovery Plans from Database */}
        {(filterMode === 'ALL' || filterMode === 'TRACKED') && (
          <div className="space-y-3 border-t border-slate-200 pt-5 first:border-t-0 first:pt-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-900">
                Tracked &amp; Executed Recovery Plans ({recoveryPlans.length})
              </h3>
              {onOpenDisruptions && (
                <button
                  type="button"
                  onClick={onOpenDisruptions}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:text-blue-800"
                >
                  Manage in Disruptions
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {recoveryPlans.length === 0 ? (
              <p className="text-xs text-slate-500">
                No operator-tracked recovery plans are saved yet.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-md border border-slate-200">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Plan</th>
                      <th className="px-4 py-2.5 font-semibold">Disruption</th>
                      <th className="px-4 py-2.5 font-semibold">Assigned Team</th>
                      <th className="px-4 py-2.5 font-semibold">Priority</th>
                      <th className="px-4 py-2.5 font-semibold">ETA</th>
                      <th className="px-4 py-2.5 font-semibold">Execution Status</th>
                      <th className="px-4 py-2.5 font-semibold text-right">Created</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 bg-white">
                    {recoveryPlans.slice(0, 8).map((plan) => (
                      <tr key={plan.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900">{plan.recoveryStrategy}</div>
                          <div className="font-mono text-[11px] text-slate-500">{plan.id}</div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-700 whitespace-nowrap">
                          {plan.disruptionId}
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                          {plan.assignedTeam}
                        </td>
                        <td className={`px-4 py-2.5 font-semibold whitespace-nowrap ${getRecoveryPriorityTextClass(plan.priority)}`}>
                          {RECOVERY_PRIORITY_LABELS[plan.priority]}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600 whitespace-nowrap tabular-nums">
                          {plan.estimatedRecoveryTime}
                        </td>
                        <td className={`px-4 py-2.5 font-semibold whitespace-nowrap ${getRecoveryStatusTextClass(plan.status)}`}>
                          {RECOVERY_STATUS_LABELS[plan.status]}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                          {formatUtcShort(plan.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Detailed Recovery Plan Drawer / Modal */}
      {detailOpen && resolution && latestRun && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setDetailOpen(false);
          }}
        >
          <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-6 py-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Recovery Plan Detail — {latestRun.runId}
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                  {latestRun.engine} · Started {formatUtcShort(latestRun.startedAt)} · Duration {latestRun.durationMs} ms
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOpen(false)}
                aria-label="Close recovery plan details"
                className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-5 overflow-y-auto px-6 py-5 text-sm">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <span className={`font-semibold ${priorityTextClass(resolution.overallPriority)}`}>
                  Overall Priority: {resolution.overallPriority ?? 'LOW'}
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="font-medium text-amber-800">
                  Mode: {resolution.executionMode ?? 'RECOMMENDATION_ONLY'} (Recommended Only)
                </span>
                <span className="text-slate-300" aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-slate-600 tabular-nums">
                  <Clock className="h-3.5 w-3.5" />
                  {formatUtcShort(latestRun.completedAt)}
                </span>
              </div>

              {resolution.affectedFlightIds && resolution.affectedFlightIds.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold text-slate-900">Affected Flights</h4>
                  <p className="mt-1 font-mono text-xs text-slate-700">
                    {resolution.affectedFlightIds.join(', ')}
                  </p>
                </div>
              )}

              {resolution.geminiSynthesis && (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-4 text-xs text-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="font-semibold text-slate-900">AI Executive Synthesis</h4>
                    <span className="font-mono text-[11px] text-slate-500">
                      {resolution.geminiSynthesis.provider ?? 'ai'} · {resolution.geminiSynthesis.model ?? 'model'} · {resolution.geminiSynthesis.mode ?? 'LIVE'}
                    </span>
                  </div>
                  <p className="mt-2 text-sm text-slate-800">{resolution.geminiSynthesis.executiveSummary}</p>
                  <p className="mt-2"><strong className="font-semibold text-slate-900">Operational Impact:</strong> {resolution.geminiSynthesis.operationalImpact}</p>
                  <p className="mt-1"><strong className="font-semibold text-slate-900">Passenger Communication Tip:</strong> {resolution.geminiSynthesis.passengerCommunicationTip}</p>
                </div>
              )}

              {resolution.conflictsDetected && resolution.conflictsDetected.length > 0 && (
                <div>
                  <h4 className="text-xs font-semibold text-red-800">Cross-Agent Conflicts Detected</h4>
                  <ul className="mt-1.5 list-disc space-y-1 pl-5 text-xs text-red-900">
                    {resolution.conflictsDetected.map((c, idx) => (
                      <li key={idx}>{c}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div>
                <h4 className="mb-2 text-xs font-semibold text-slate-900">
                  Full Prioritized Action List ({actions.length})
                </h4>
                <div className="divide-y divide-slate-200 rounded-md border border-slate-200">
                  {actions.map((act) => (
                    <div key={act.id} className="px-4 py-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-slate-500">{act.id} · {act.sourceAgent}</span>
                        <span className={`font-semibold ${priorityTextClass(act.priority)}`}>{act.priority}</span>
                      </div>
                      <p className="mt-1 text-slate-800">{act.action}</p>
                      <p className="mt-1 text-[11px] text-amber-800">Status: {act.status} (Not auto-executed)</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
