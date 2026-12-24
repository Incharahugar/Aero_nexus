import { useEffect, useState } from 'react';
import { Loader2, Plus, RefreshCw, Sparkles, AlertCircle, MessageSquare } from 'lucide-react';
import {
  type DisruptionWithRelations,
  type RecoveryPriority,
} from '../db/models';
import {
  backendApi,
  type AiRecommendedAction,
  type DisruptionAiAnalysis,
} from '../lib/backendApi';

interface DisruptionAiPanelProps {
  disruption: DisruptionWithRelations;
  preferFlask: boolean;
  canSavePlan: boolean;
  onSaveRecommendation: (
    disruptionId: string,
    action: AiRecommendedAction
  ) => void;
}

const RISK_TEXT_CLASS: Record<string, string> = {
  LOW: 'text-emerald-700',
  MEDIUM: 'text-amber-700',
  HIGH: 'text-orange-700',
  CRITICAL: 'text-red-700',
};

const RISK_DOT_CLASS: Record<string, string> = {
  LOW: 'bg-emerald-600',
  MEDIUM: 'bg-amber-500',
  HIGH: 'bg-orange-600',
  CRITICAL: 'bg-red-600',
};

const PRIORITY_TEXT_CLASS: Record<RecoveryPriority, string> = {
  LOW: 'text-slate-600',
  MEDIUM: 'text-amber-700',
  HIGH: 'text-orange-700',
  CRITICAL: 'text-red-700',
};

export function DisruptionAiPanel({
  disruption,
  preferFlask,
  canSavePlan,
  onSaveRecommendation,
}: DisruptionAiPanelProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<DisruptionAiAnalysis | null>(null);
  const [meta, setMeta] = useState<{
    provider?: string;
    model: string;
    backend: string;
    mode?: 'LIVE' | 'SIMULATED';
    fallbackUsed?: boolean;
    fallbackReason?: string | null;
  } | null>(null);
  const [simulateFailure, setSimulateFailure] = useState(false);
  const [savedIndices, setSavedIndices] = useState<number[]>([]);

  useEffect(() => {
    setAnalysis(null);
    setError(null);
    setMeta(null);
    setSavedIndices([]);
  }, [disruption.id]);

  const handleAnalyze = async () => {
    setLoading(true);
    setError(null);
    setSavedIndices([]);

    const affectedFlights = disruption.affectedFlights.map(
      (f) => `${f.flightNumber} (${f.originAirport.iataCode} -> ${f.destinationAirport.iataCode}, ${f.status})`
    );

    const result = await backendApi.ai.analyzeDisruption(
      {
        disruptionId: disruption.id,
        disruptionType: disruption.disruptionType,
        severity: disruption.severity,
        rootCause: disruption.rootCause,
        description: disruption.description,
        delayDurationMinutes: disruption.delayDurationMinutes ?? null,
        affectedFlights,
        simulatePrimaryFailure: simulateFailure,
        allowSimulatedFallback: true,
      },
      { preferFlask }
    );

    setLoading(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setAnalysis(result.data.analysis);
    setMeta({
      provider: result.data.provider,
      model: result.data.model,
      backend: result.data.backend,
      mode: result.data.mode,
      fallbackUsed: result.data.fallbackUsed,
      fallbackReason: result.data.fallbackReason,
    });
  };

  const handleSave = (action: AiRecommendedAction, index: number) => {
    onSaveRecommendation(disruption.id, action);
    setSavedIndices((prev) => (prev.includes(index) ? prev : [...prev, index]));
  };

  return (
    <div className="rounded-md border border-slate-200 bg-slate-50/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-blue-700" aria-hidden="true" />
          <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
            AI Disruption Analysis &amp; Recovery Advisor
          </h3>
        </div>
        <button
          type="button"
          onClick={() => void handleAnalyze()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap"
        >
          {loading ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              Analyzing...
            </>
          ) : analysis ? (
            <>
              <RefreshCw className="h-3.5 w-3.5" />
              Re-analyze
            </>
          ) : (
            <>
              <Sparkles className="h-3.5 w-3.5" />
              Analyze with AI
            </>
          )}
        </button>
      </div>

      <label className="mt-2.5 flex items-center gap-2 text-[11px] text-slate-600">
        <input
          type="checkbox"
          checked={simulateFailure}
          onChange={(e) => setSimulateFailure(e.target.checked)}
          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
        />
        <span>Test Groq fallback (simulate primary Gemini failure)</span>
      </label>

      {!analysis && !loading && !error && (
        <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
          Generate a structured operational risk summary and prioritized recovery actions for{' '}
          <span className="font-mono font-medium text-slate-800">{disruption.id}</span> based on its
          severity, affected flights, and root cause.
        </p>
      )}

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-800">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
          <p>{error}</p>
        </div>
      )}

      {analysis && (
        <div className="mt-4 space-y-4">
          <div className="rounded-md border border-slate-200 bg-white p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                <span
                  className={`h-2 w-2 rounded-full ${RISK_DOT_CLASS[analysis.riskLevel] ?? 'bg-slate-500'}`}
                  aria-hidden="true"
                />
                <span className={RISK_TEXT_CLASS[analysis.riskLevel] ?? 'text-slate-700'}>
                  Assessed Risk: {analysis.riskLevel}
                </span>
              </span>
              {meta && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                      meta.mode === 'SIMULATED'
                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    }`}
                  >
                    {meta.mode ?? 'LIVE'}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {meta.provider ? `${meta.provider} · ` : ''}
                    {meta.model} · {meta.backend}
                  </span>
                </div>
              )}
            </div>
            {meta?.fallbackUsed && (
              <div className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-800">
                <span className="font-semibold">Fallback Engaged:</span>{' '}
                {meta.fallbackReason ?? 'Primary provider failed; switched automatically.'}
              </div>
            )}
            <p className="text-xs leading-relaxed text-slate-800">{analysis.executiveSummary}</p>
            <div className="border-t border-slate-100 pt-2">
              <p className="text-[11px] font-medium text-slate-500">Operational Impact</p>
              <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
                {analysis.operationalImpact}
              </p>
            </div>
            <div className="flex items-start gap-2 border-t border-slate-100 pt-2">
              <MessageSquare className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
              <div>
                <p className="text-[11px] font-medium text-slate-500">
                  Passenger Communication Tip
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-700">
                  {analysis.passengerCommunicationTip}
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Recommended Recovery Actions ({analysis.recommendedActions.length})
            </h4>
            <div className="divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
              {analysis.recommendedActions.map((action, idx) => {
                const isSaved = savedIndices.includes(idx);
                return (
                  <div
                    key={`${action.recoveryStrategy}-${idx}`}
                    className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-start sm:justify-between"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold text-slate-900">
                          {action.recoveryStrategy}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            PRIORITY_TEXT_CLASS[action.priority as RecoveryPriority] ??
                            'text-slate-600'
                          }`}
                        >
                          {action.priority}
                        </span>
                      </div>
                      <p className="text-xs leading-relaxed text-slate-700">
                        {action.actionDescription}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {action.assignedTeam} · Est. {action.estimatedRecoveryTime}
                      </p>
                    </div>
                    {canSavePlan && (
                      <button
                        type="button"
                        disabled={isSaved}
                        onClick={() => handleSave(action, idx)}
                        className="inline-flex shrink-0 items-center justify-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-default disabled:border-emerald-200 disabled:bg-emerald-50 disabled:text-emerald-700 whitespace-nowrap"
                      >
                        <Plus className="h-3 w-3" />
                        {isSaved ? 'Saved' : 'Save as Plan'}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
