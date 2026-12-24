import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  History,
  Info,
  Play,
  RotateCcw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { OpenSkyAuthPanel } from './OpenSkyAuthPanel';
import { OpenSkyErrorBoundary } from './OpenSkyErrorBoundary';
import {
  type Disruption,
  DISRUPTION_SEVERITY_LABELS,
  DISRUPTION_STATUS_LABELS,
  DISRUPTION_TYPE_LABELS,
  DisruptionSeverity,
  DisruptionStatus,
  DisruptionType,
  FLIGHT_STATUS_LABELS,
  FlightStatus,
  type FlightWithAirports,
  type ValidationIssue,
} from '../db/models';
import {
  DEFAULT_DETECTION_THRESHOLDS,
  DETECTION_RULE_LABELS,
  type DetectionFinding,
  type DetectionHistoryAction,
  type DetectionHistoryEntry,
  DetectionRuleCode,
  type DetectionTestResult,
  type DetectionThresholds,
  type ManualDisruptionInput,
  type ManualDisruptionResult,
  SEVERITY_CLASSIFICATION_RULES,
  computeFlightDelayMinutes,
  describeSeverityBasis,
  resolveBaselineSeverity,
  runDetectionTestSuite,
  validateThresholds,
} from '../engine';
import {
  formatUtcShort,
  formatUtcTimestamp,
  getDisruptionSeverityDotClass,
  getDisruptionSeverityTextClass,
  getDisruptionStatusTextClass,
  getFlightStatusTextClass,
} from '../lib/format';

export type EngineSection =
  | 'evaluation'
  | 'simulate'
  | 'rules'
  | 'history'
  | 'testing'
  | 'opensky';

interface DetectionEngineViewProps {
  flights: FlightWithAirports[];
  disruptions: Disruption[];
  findings: DetectionFinding[];
  thresholds: DetectionThresholds;
  detectionHistory: DetectionHistoryEntry[];
  autoScanEnabled: boolean;
  lastScanAt: string | null;
  onToggleAutoScan: () => void;
  onRunScan: () => void;
  onSaveThresholds: (
    next: DetectionThresholds
  ) => { ok: true } | { ok: false; issues: ValidationIssue[] };
  onResetThresholds: () => void;
  onClearHistory: () => void;
  onCreateManualDisruption: (input: ManualDisruptionInput) => ManualDisruptionResult;
  onOpenDisruptions: () => void;
}

function getHistoryActionLabel(action: DetectionHistoryAction): string {
  switch (action) {
    case 'CREATED':
      return 'Created';
    case 'UPDATED':
      return 'Updated';
    case 'RESOLVED':
      return 'Resolved';
    case 'MANUAL_SIMULATED':
      return 'Manual Simulation';
    case 'SKIPPED_DUPLICATE':
    default:
      return 'Duplicate Skipped';
  }
}

function getHistoryActionTextClass(action: DetectionHistoryAction): string {
  switch (action) {
    case 'CREATED':
      return 'text-blue-700';
    case 'UPDATED':
      return 'text-amber-700';
    case 'RESOLVED':
      return 'text-emerald-700';
    case 'MANUAL_SIMULATED':
      return 'text-purple-700';
    case 'SKIPPED_DUPLICATE':
    default:
      return 'text-slate-500';
  }
}

function getRuleTriggerText(
  ruleCode: DetectionRuleCode,
  thresholds: DetectionThresholds
): string {
  switch (ruleCode) {
    case DetectionRuleCode.DELAY_MINOR:
      return `Delay > ${thresholds.delayThresholdMinutes} min`;
    case DetectionRuleCode.DELAY_SIGNIFICANT:
      return `Delay > ${thresholds.significantDelayThresholdMinutes} min`;
    case DetectionRuleCode.DELAY_MAJOR:
      return `Delay > ${thresholds.majorDelayThresholdMinutes} min`;
    case DetectionRuleCode.FLIGHT_CANCELLED:
      return 'Flight status = CANCELLED';
    case DetectionRuleCode.FLIGHT_DIVERTED:
      return 'Flight status = DIVERTED';
    case DetectionRuleCode.MANUAL_SIMULATION:
    default:
      return 'Manual operator entry';
  }
}

function getRuleDisruptionType(ruleCode: DetectionRuleCode): string {
  switch (ruleCode) {
    case DetectionRuleCode.FLIGHT_CANCELLED:
      return 'Other';
    case DetectionRuleCode.FLIGHT_DIVERTED:
    case DetectionRuleCode.DELAY_MAJOR:
    case DetectionRuleCode.DELAY_SIGNIFICANT:
    case DetectionRuleCode.DELAY_MINOR:
    default:
      return 'Air Traffic';
  }
}

export function DetectionEngineView({
  flights,
  disruptions,
  findings,
  thresholds,
  detectionHistory,
  autoScanEnabled,
  lastScanAt,
  onToggleAutoScan,
  onRunScan,
  onSaveThresholds,
  onResetThresholds,
  onClearHistory,
  onCreateManualDisruption,
  onOpenDisruptions,
}: DetectionEngineViewProps) {
  const [section, setSection] = useState<EngineSection>('evaluation');

  // Evaluation filter
  const [evalRuleFilter, setEvalRuleFilter] = useState<'ALL' | DetectionRuleCode>('ALL');

  // Threshold form state
  const [delayInput, setDelayInput] = useState(String(thresholds.delayThresholdMinutes));
  const [sigDelayInput, setSigDelayInput] = useState(
    String(thresholds.significantDelayThresholdMinutes)
  );
  const [majorDelayInput, setMajorDelayInput] = useState(
    String(thresholds.majorDelayThresholdMinutes)
  );
  const [thresholdIssues, setThresholdIssues] = useState<ValidationIssue[]>([]);
  const [thresholdSavedMsg, setThresholdSavedMsg] = useState<string | null>(null);

  // Manual simulation form state (Subtask 2.2.3)
  const [simFlightId, setSimFlightId] = useState<string>(() => flights[0]?.id ?? '');
  const [simType, setSimType] = useState<DisruptionType>(DisruptionType.WEATHER);
  const [simSeverity, setSimSeverity] = useState<DisruptionSeverity>(
    DisruptionSeverity.MEDIUM
  );
  const [simReason, setSimReason] = useState('');
  const [simDelayInput, setSimDelayInput] = useState('');
  const [simIssues, setSimIssues] = useState<ValidationIssue[]>([]);
  const [simCreated, setSimCreated] = useState<Disruption | null>(null);

  // History filters
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyActionFilter, setHistoryActionFilter] = useState<
    'ALL' | DetectionHistoryAction
  >('ALL');

  // Test suite state
  const [testResults, setTestResults] = useState<DetectionTestResult[] | null>(null);

  const selectedSimFlight = useMemo(
    () => flights.find((f) => f.id === simFlightId) ?? null,
    [flights, simFlightId]
  );

  const recentManualSimulations = useMemo(
    () =>
      detectionHistory
        .filter((entry) => entry.action === 'MANUAL_SIMULATED')
        .slice(0, 8),
    [detectionHistory]
  );

  const getSimFieldIssue = (field: string): string | undefined =>
    simIssues.find((issue) => issue.field === field)?.message;

  const handleSimSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setSimCreated(null);

    const payload: ManualDisruptionInput = {
      flightId: simFlightId,
      disruptionType: simType,
      severity: simSeverity,
      reason: simReason,
      ...(simDelayInput.trim() !== ''
        ? { delayMinutes: Number(simDelayInput.trim()) }
        : {}),
    };

    const result = onCreateManualDisruption(payload);
    if (!result.ok) {
      setSimIssues(result.issues);
      return;
    }

    setSimIssues([]);
    setSimCreated(result.disruption);
    setSimReason('');
    setSimDelayInput('');
  };

  const handleResetSimForm = () => {
    setSimFlightId(flights[0]?.id ?? '');
    setSimType(DisruptionType.WEATHER);
    setSimSeverity(DisruptionSeverity.MEDIUM);
    setSimReason('');
    setSimDelayInput('');
    setSimIssues([]);
    setSimCreated(null);
  };

  // Sync draft form values when parent resets/changes saved thresholds externally
  const draftMatchesSaved =
    Number(delayInput) === thresholds.delayThresholdMinutes &&
    Number(sigDelayInput) === thresholds.significantDelayThresholdMinutes &&
    Number(majorDelayInput) === thresholds.majorDelayThresholdMinutes;

  const airportsById = useMemo(() => {
    const map = new Map<string, FlightWithAirports['originAirport']>();
    for (const flight of flights) {
      map.set(flight.originAirport.id, flight.originAirport);
      map.set(flight.destinationAirport.id, flight.destinationAirport);
    }
    return map;
  }, [flights]);

  const activeDisruptionsCount = useMemo(
    () => disruptions.filter((d) => d.status !== DisruptionStatus.RESOLVED).length,
    [disruptions]
  );

  const delayedFlightsCount = useMemo(
    () =>
      flights.filter((flight) => {
        if (
          flight.status === FlightStatus.CANCELLED ||
          flight.status === FlightStatus.DIVERTED
        ) {
          return false;
        }
        const { effectiveDelayMinutes } = computeFlightDelayMinutes(flight);
        return (
          flight.status === FlightStatus.DELAYED ||
          effectiveDelayMinutes > thresholds.delayThresholdMinutes
        );
      }).length,
    [flights, thresholds.delayThresholdMinutes]
  );

  const cancelledFlightsCount = useMemo(
    () => flights.filter((f) => f.status === FlightStatus.CANCELLED).length,
    [flights]
  );

  const divertedFlightsCount = useMemo(
    () => flights.filter((f) => f.status === FlightStatus.DIVERTED).length,
    [flights]
  );

  // Map each flight ID to its highest-priority active disruption record
  const activeDisruptionByFlightId = useMemo(() => {
    const rank: Record<string, number> = {
      CRITICAL: 4,
      HIGH: 3,
      MEDIUM: 2,
      LOW: 1,
    };
    const map = new Map<string, Disruption>();
    for (const d of disruptions) {
      if (d.status === DisruptionStatus.RESOLVED) continue;
      for (const flightId of d.affectedFlightIds) {
        const prev = map.get(flightId);
        if (!prev || (rank[d.severity] ?? 0) > (rank[prev.severity] ?? 0)) {
          map.set(flightId, d);
        }
      }
    }
    return map;
  }, [disruptions]);

  const filteredFindings = useMemo(() => {
    if (evalRuleFilter === 'ALL') return findings;
    return findings.filter((item) => item.ruleCode === evalRuleFilter);
  }, [findings, evalRuleFilter]);

  const severityCounts = useMemo(() => {
    let critical = 0;
    let high = 0;
    let medium = 0;
    for (const item of findings) {
      const effective =
        activeDisruptionByFlightId.get(item.flightId)?.severity ?? item.severity;
      if (effective === DisruptionSeverity.CRITICAL) critical += 1;
      else if (effective === DisruptionSeverity.HIGH) high += 1;
      else if (effective === DisruptionSeverity.MEDIUM) medium += 1;
    }
    return { critical, high, medium };
  }, [findings, activeDisruptionByFlightId]);

  const normalFlights = useMemo(() => {
    const triggeredIds = new Set(findings.map((f) => f.flightId));
    return flights
      .filter((flight) => !triggeredIds.has(flight.id))
      .map((flight) => ({
        flight,
        delay: computeFlightDelayMinutes(flight).effectiveDelayMinutes,
      }));
  }, [flights, findings]);

  const filteredHistory = useMemo(() => {
    const term = historyQuery.trim().toLowerCase();
    return detectionHistory.filter((entry) => {
      if (historyActionFilter !== 'ALL' && entry.action !== historyActionFilter) {
        return false;
      }
      if (!term) return true;
      return (
        entry.id.toLowerCase().includes(term) ||
        entry.ruleCode.toLowerCase().includes(term) ||
        entry.ruleLabel.toLowerCase().includes(term) ||
        entry.flightNumber.toLowerCase().includes(term) ||
        entry.flightId.toLowerCase().includes(term) ||
        entry.disruptionId.toLowerCase().includes(term) ||
        entry.detectionReason.toLowerCase().includes(term)
      );
    });
  }, [detectionHistory, historyQuery, historyActionFilter]);

  const activeTestResults = useMemo(
    () => testResults ?? runDetectionTestSuite(thresholds, airportsById),
    [testResults, thresholds, airportsById]
  );

  const testPassedCount = useMemo(
    () => activeTestResults.filter((item) => item.passed).length,
    [activeTestResults]
  );

  const isCustomThresholds =
    thresholds.delayThresholdMinutes !== DEFAULT_DETECTION_THRESHOLDS.delayThresholdMinutes ||
    thresholds.significantDelayThresholdMinutes !==
      DEFAULT_DETECTION_THRESHOLDS.significantDelayThresholdMinutes ||
    thresholds.majorDelayThresholdMinutes !==
      DEFAULT_DETECTION_THRESHOLDS.majorDelayThresholdMinutes;

  const getFieldIssue = (field: keyof DetectionThresholds): string | undefined =>
    thresholdIssues.find((issue) => issue.field === field)?.message;

  const handleThresholdSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    setThresholdSavedMsg(null);

    const validation = validateThresholds({
      delayThresholdMinutes: Number(delayInput),
      significantDelayThresholdMinutes: Number(sigDelayInput),
      majorDelayThresholdMinutes: Number(majorDelayInput),
    });

    if (!validation.ok || !validation.value) {
      setThresholdIssues(validation.issues);
      return;
    }

    const result = onSaveThresholds(validation.value);
    if (!result.ok) {
      setThresholdIssues(result.issues);
      return;
    }

    setThresholdIssues([]);
    setTestResults(runDetectionTestSuite(validation.value, airportsById));
    setThresholdSavedMsg('Thresholds saved and flights re-evaluated.');
  };

  const handleResetDefaultThresholds = () => {
    setDelayInput(String(DEFAULT_DETECTION_THRESHOLDS.delayThresholdMinutes));
    setSigDelayInput(
      String(DEFAULT_DETECTION_THRESHOLDS.significantDelayThresholdMinutes)
    );
    setMajorDelayInput(String(DEFAULT_DETECTION_THRESHOLDS.majorDelayThresholdMinutes));
    setThresholdIssues([]);
    onResetThresholds();
    setTestResults(runDetectionTestSuite(DEFAULT_DETECTION_THRESHOLDS, airportsById));
    setThresholdSavedMsg('Default thresholds restored (15 / 30 / 60 min).');
  };

  const handleRunTests = () => {
    setTestResults(runDetectionTestSuite(thresholds, airportsById));
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Airport Disruption Engine
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Rule-based monitoring of flight schedules and statuses to detect, deduplicate, and log disruption records.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleAutoScan}
            aria-pressed={autoScanEnabled}
            className={`inline-flex items-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              autoScanEnabled
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                autoScanEnabled ? 'bg-emerald-600' : 'bg-slate-400'
              }`}
              aria-hidden="true"
            />
            Auto-Scan: {autoScanEnabled ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            onClick={onRunScan}
            className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
          >
            <Play className="h-4 w-4" />
            Run Detection Scan
          </button>
        </div>
      </div>

      {/* Honest Demo Storage & Data Notice */}
      <div className="flex flex-col gap-2 rounded-md border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
          <p>
            <span className="font-medium text-slate-800">
              Browser Demo Storage &amp; Sample Data:
            </span>{' '}
            Evaluations run locally against stored sample and user-edited flight records (no live flight telemetry feed). Thresholds and detection logs persist in this browser only.
          </p>
        </div>
        {lastScanAt && (
          <span className="pl-6 font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap sm:pl-0 shrink-0">
            Last scan: {formatUtcShort(lastScanAt)}
          </span>
        )}
      </div>

      {/* 6-metric KPI strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-3 lg:grid-cols-6 lg:divide-x lg:divide-y-0">
        <button
          type="button"
          onClick={() => {
            setSection('evaluation');
            setEvalRuleFilter('ALL');
          }}
          className="px-4 py-3.5 text-left transition-colors hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Monitored Flights</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {flights.length}
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenDisruptions}
          className="border-l border-slate-200 px-4 py-3.5 text-left transition-colors hover:bg-slate-50 sm:border-l lg:border-l-0"
        >
          <p className="text-xs font-medium text-slate-500">Detected Disruptions</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {disruptions.length}
          </p>
        </button>

        <button
          type="button"
          onClick={onOpenDisruptions}
          className="px-4 py-3.5 text-left transition-colors hover:bg-slate-50 sm:border-l sm:border-slate-200 lg:border-l-0"
        >
          <p className="text-xs font-medium text-slate-500">Active Disruptions</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-red-700 tabular-nums">
            {activeDisruptionsCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setSection('evaluation');
            setEvalRuleFilter(DetectionRuleCode.DELAY_SIGNIFICANT);
          }}
          className="border-l border-slate-200 px-4 py-3.5 text-left transition-colors hover:bg-slate-50 sm:border-l-0"
        >
          <p className="text-xs font-medium text-slate-500">Delayed Flights</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-amber-700 tabular-nums">
            {delayedFlightsCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setSection('evaluation');
            setEvalRuleFilter(DetectionRuleCode.FLIGHT_CANCELLED);
          }}
          className="px-4 py-3.5 text-left transition-colors hover:bg-slate-50 sm:border-l sm:border-slate-200 lg:border-l-0"
        >
          <p className="text-xs font-medium text-slate-500">Cancelled Flights</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-red-700 tabular-nums">
            {cancelledFlightsCount}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            setSection('evaluation');
            setEvalRuleFilter(DetectionRuleCode.FLIGHT_DIVERTED);
          }}
          className="border-l border-slate-200 px-4 py-3.5 text-left transition-colors hover:bg-slate-50 sm:border-l lg:border-l-0"
        >
          <p className="text-xs font-medium text-slate-500">Diverted Flights</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-purple-700 tabular-nums">
            {divertedFlightsCount}
          </p>
        </button>
      </div>

      {/* Internal section tabs */}
      <div className="border-b border-slate-200">
        <div
          className="flex items-center gap-1 overflow-x-auto"
          role="tablist"
          aria-label="Disruption engine sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={section === 'evaluation'}
            onClick={() => setSection('evaluation')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'evaluation'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Live Evaluation
            <span className="ml-1 font-mono text-xs text-slate-400 tabular-nums">
              {findings.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={section === 'simulate'}
            onClick={() => {
              if (!simFlightId && flights[0]) setSimFlightId(flights[0].id);
              setSection('simulate');
            }}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'simulate'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" />
            Simulate Disruption
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={section === 'rules'}
            onClick={() => setSection('rules')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'rules'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Threshold Rules
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={section === 'history'}
            onClick={() => setSection('history')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'history'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            <History className="h-3.5 w-3.5" />
            Detection History
            <span className="ml-1 font-mono text-xs text-slate-400 tabular-nums">
              {detectionHistory.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={section === 'testing'}
            onClick={() => setSection('testing')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'testing'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            <FlaskConical className="h-3.5 w-3.5" />
            Test Suite
            <span className="ml-1 font-mono text-xs text-slate-400 tabular-nums">
              {testPassedCount}/{activeTestResults.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={section === 'opensky'}
            onClick={() => setSection('opensky')}
            className={`inline-flex items-center gap-1.5 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'opensky'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            OpenSky Auth
          </button>
        </div>
      </div>

      {/* SECTION 1: LIVE EVALUATION */}
      {section === 'evaluation' && (
        <div className="space-y-5">
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <h2 className="text-sm font-semibold text-slate-900">
                    Triggered Disruption Findings
                  </h2>
                  {findings.length > 0 && (
                    <div className="flex items-center gap-2.5 text-xs font-medium tabular-nums">
                      <span className="inline-flex items-center gap-1 text-red-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-red-600" aria-hidden="true" />
                        {severityCounts.critical} Critical
                      </span>
                      <span className="inline-flex items-center gap-1 text-orange-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-orange-500" aria-hidden="true" />
                        {severityCounts.high} High
                      </span>
                      <span className="inline-flex items-center gap-1 text-amber-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
                        {severityCounts.medium} Medium
                      </span>
                    </div>
                  )}
                </div>
                <p className="mt-0.5 text-xs text-slate-500">
                  Active thresholds: Delay &gt;{thresholds.delayThresholdMinutes}m · Significant &gt;{thresholds.significantDelayThresholdMinutes}m · Major &gt;{thresholds.majorDelayThresholdMinutes}m · Cancelled · Diverted
                </p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={evalRuleFilter}
                  onChange={(e) =>
                    setEvalRuleFilter(e.target.value as 'ALL' | DetectionRuleCode)
                  }
                  aria-label="Filter findings by detection rule"
                  className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
                >
                  <option value="ALL">All Triggered Rules</option>
                  {Object.values(DetectionRuleCode)
                    .filter((code) => code !== DetectionRuleCode.MANUAL_SIMULATION)
                    .map((code) => (
                      <option key={code} value={code}>
                        {DETECTION_RULE_LABELS[code]}
                      </option>
                    ))}
                </select>
                {evalRuleFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setEvalRuleFilter('ALL')}
                    className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                  >
                    Clear
                  </button>
                )}
              </div>
            </div>

            {filteredFindings.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <p className="text-sm font-medium text-slate-800">
                  {findings.length === 0
                    ? 'No flights currently exceed configured thresholds.'
                    : 'No triggered findings match the selected rule filter.'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Update flight times or adjust thresholds under Threshold Rules to test detection.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                    <tr>
                      <th className="px-5 py-2.5">Flight &amp; Route</th>
                      <th className="px-5 py-2.5">Disruption Type</th>
                      <th className="px-5 py-2.5">Detection Reason</th>
                      <th className="px-5 py-2.5">Delay</th>
                      <th className="px-5 py-2.5">Severity</th>
                      <th className="px-5 py-2.5">Detected (UTC)</th>
                      <th className="px-5 py-2.5">Current Status</th>
                      <th className="px-5 py-2.5">Linked Record</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredFindings.map((finding) => {
                      const linked = activeDisruptionByFlightId.get(finding.flightId);
                      const detectedTimestamp = linked?.reportedAt ?? finding.detectedAt;
                      return (
                        <tr key={finding.flightId} className="hover:bg-slate-50/80">
                          <td className="px-5 py-3 whitespace-nowrap">
                            <div className="font-mono text-xs font-semibold text-slate-900">
                              {finding.flightNumber}{' '}
                              <span className="font-normal text-slate-400">
                                ({finding.flightId})
                              </span>
                            </div>
                            <div className="font-mono text-[11px] text-slate-500">
                              {finding.routeLabel}
                            </div>
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap">
                            <div className="text-xs font-medium text-slate-800">
                              {DISRUPTION_TYPE_LABELS[finding.disruptionType]}
                            </div>
                            <div className="font-mono text-[11px] text-slate-400">
                              {finding.ruleCode}
                            </div>
                          </td>
                          <td className="max-w-xs px-5 py-3 text-xs leading-relaxed text-slate-700">
                            {finding.detectionReason}
                          </td>
                          <td className="px-5 py-3 font-mono text-xs font-medium text-slate-800 tabular-nums whitespace-nowrap">
                            {finding.delayMinutes > 0 ? `+${finding.delayMinutes} min` : '0 min'}
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap">
                            {(() => {
                              const effectiveSeverity = linked?.severity ?? finding.severity;
                              const basis = describeSeverityBasis({
                                flightStatus: finding.flightStatus,
                                ruleCode: finding.ruleCode,
                                delayMinutes: finding.delayMinutes,
                              });
                              const overridden =
                                linked !== undefined && linked.severity !== finding.severity;
                              return (
                                <div>
                                  <span
                                    className={`inline-flex items-center gap-1.5 text-xs font-semibold ${getDisruptionSeverityTextClass(
                                      effectiveSeverity
                                    )}`}
                                  >
                                    <span
                                      className={`h-2 w-2 rounded-full ${getDisruptionSeverityDotClass(
                                        effectiveSeverity
                                      )}`}
                                      aria-hidden="true"
                                    />
                                    {DISRUPTION_SEVERITY_LABELS[effectiveSeverity]}
                                  </span>
                                  <div className="mt-0.5 text-[11px] text-slate-500">
                                    {overridden
                                      ? `Rule: ${DISRUPTION_SEVERITY_LABELS[finding.severity]} (${basis})`
                                      : basis}
                                  </div>
                                </div>
                              );
                            })()}
                          </td>
                          <td
                            className="px-5 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap"
                            title={formatUtcTimestamp(detectedTimestamp)}
                          >
                            {formatUtcShort(detectedTimestamp)}
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap">
                            {linked ? (
                              <span
                                className={`text-xs font-medium ${getDisruptionStatusTextClass(
                                  linked.status
                                )}`}
                              >
                                {DISRUPTION_STATUS_LABELS[linked.status]}
                              </span>
                            ) : (
                              <span className="text-xs font-medium text-amber-700">
                                Pending Sync
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap">
                            {linked ? (
                              <button
                                type="button"
                                onClick={onOpenDisruptions}
                                className="font-mono text-xs font-semibold text-blue-700 hover:text-blue-800 hover:underline"
                              >
                                {linked.id}
                              </button>
                            ) : (
                              <span className="text-xs text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Untriggered / Normal monitored flights */}
          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-3.5">
              <h2 className="text-sm font-semibold text-slate-900">
                Monitored Flights Within Threshold ({normalFlights.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Flights currently operating normally or with delay at or below {thresholds.delayThresholdMinutes} min.
              </p>
            </div>
            {normalFlights.length === 0 ? (
              <div className="px-6 py-8 text-center text-xs text-slate-500">
                All monitored flights currently trigger a detection rule.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                    <tr>
                      <th className="px-5 py-2.5">Flight</th>
                      <th className="px-5 py-2.5">Route</th>
                      <th className="px-5 py-2.5">Scheduled Dep</th>
                      <th className="px-5 py-2.5">Estimated Dep</th>
                      <th className="px-5 py-2.5">Delay</th>
                      <th className="px-5 py-2.5">Flight Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {normalFlights.map(({ flight, delay }) => (
                      <tr key={flight.id} className="hover:bg-slate-50/80">
                        <td className="px-5 py-2.5 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {flight.flightNumber}{' '}
                          <span className="font-normal text-slate-400">({flight.id})</span>
                        </td>
                        <td className="px-5 py-2.5 font-mono text-xs text-slate-600 whitespace-nowrap">
                          {flight.originAirport.iataCode} → {flight.destinationAirport.iataCode}
                        </td>
                        <td className="px-5 py-2.5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {formatUtcShort(flight.scheduledDepartureTime)}
                        </td>
                        <td className="px-5 py-2.5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {formatUtcShort(flight.estimatedDepartureTime)}
                        </td>
                        <td className="px-5 py-2.5 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                          {delay > 0 ? `+${delay} min` : '0 min'}
                        </td>
                        <td className="px-5 py-2.5 whitespace-nowrap">
                          <span
                            className={`text-xs font-medium ${getFlightStatusTextClass(
                              flight.status
                            )}`}
                          >
                            {FLIGHT_STATUS_LABELS[flight.status]}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 2: THRESHOLD RULES */}
      {section === 'rules' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
          <form
            onSubmit={handleThresholdSubmit}
            className="rounded-lg border border-slate-200 bg-white lg:col-span-2"
            noValidate
          >
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Configurable Delay Thresholds
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Values must be whole minutes in strict ascending order (1–1440 min).
              </p>
            </div>

            <div className="space-y-4 p-5">
              <div>
                <label
                  htmlFor="threshold-minor"
                  className="block text-xs font-medium text-slate-700"
                >
                  Initial Delay Threshold (minutes)
                </label>
                <input
                  id="threshold-minor"
                  type="number"
                  min={1}
                  max={1440}
                  step={1}
                  value={delayInput}
                  onChange={(e) => {
                    setDelayInput(e.target.value);
                    setThresholdSavedMsg(null);
                  }}
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
                {getFieldIssue('delayThresholdMinutes') && (
                  <p className="mt-1 text-xs text-red-700">
                    {getFieldIssue('delayThresholdMinutes')}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="threshold-significant"
                  className="block text-xs font-medium text-slate-700"
                >
                  Significant Delay Threshold (minutes)
                </label>
                <input
                  id="threshold-significant"
                  type="number"
                  min={2}
                  max={1440}
                  step={1}
                  value={sigDelayInput}
                  onChange={(e) => {
                    setSigDelayInput(e.target.value);
                    setThresholdSavedMsg(null);
                  }}
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
                {getFieldIssue('significantDelayThresholdMinutes') && (
                  <p className="mt-1 text-xs text-red-700">
                    {getFieldIssue('significantDelayThresholdMinutes')}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="threshold-major"
                  className="block text-xs font-medium text-slate-700"
                >
                  Major Delay Threshold (minutes)
                </label>
                <input
                  id="threshold-major"
                  type="number"
                  min={3}
                  max={1440}
                  step={1}
                  value={majorDelayInput}
                  onChange={(e) => {
                    setMajorDelayInput(e.target.value);
                    setThresholdSavedMsg(null);
                  }}
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
                {getFieldIssue('majorDelayThresholdMinutes') && (
                  <p className="mt-1 text-xs text-red-700">
                    {getFieldIssue('majorDelayThresholdMinutes')}
                  </p>
                )}
              </div>

              {thresholdSavedMsg && (
                <p className="text-xs font-medium text-emerald-700">{thresholdSavedMsg}</p>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="submit"
                  className="rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap"
                >
                  Save &amp; Re-evaluate
                </button>
                <button
                  type="button"
                  onClick={handleResetDefaultThresholds}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Reset Defaults
                </button>
              </div>

              {!draftMatchesSaved && (
                <p className="text-[11px] text-amber-700">
                  Unsaved edits — click &ldquo;Save &amp; Re-evaluate&rdquo; to apply.
                </p>
              )}
            </div>
          </form>

          <div className="rounded-lg border border-slate-200 bg-white lg:col-span-3">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Active Rule Matrix
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Evaluated by <span className="font-mono text-slate-700">scan_and_detect_disruptions()</span> in priority order: Cancellation → Diversion → Major Delay → Significant Delay → Minor Delay. Departure delay &le; {thresholds.delayThresholdMinutes} min is treated as Normal.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-5 py-2.5">Rule Code</th>
                    <th className="px-5 py-2.5">Condition</th>
                    <th className="px-5 py-2.5">Type</th>
                    <th className="px-5 py-2.5">Default Severity</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {[
                    DetectionRuleCode.FLIGHT_CANCELLED,
                    DetectionRuleCode.FLIGHT_DIVERTED,
                    DetectionRuleCode.DELAY_MAJOR,
                    DetectionRuleCode.DELAY_SIGNIFICANT,
                    DetectionRuleCode.DELAY_MINOR,
                  ].map((code) => {
                    const severity = resolveBaselineSeverity(code);
                    return (
                      <tr key={code} className="hover:bg-slate-50/80">
                        <td className="px-5 py-3 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-slate-900">
                            {code}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {DETECTION_RULE_LABELS[code]}
                          </div>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                          {getRuleTriggerText(code, thresholds)}
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-700 whitespace-nowrap">
                          {getRuleDisruptionType(code)}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${getDisruptionSeverityTextClass(
                              severity
                            )}`}
                          >
                            <span
                              className={`h-2 w-2 rounded-full ${getDisruptionSeverityDotClass(
                                severity
                              )}`}
                              aria-hidden="true"
                            />
                            {DISRUPTION_SEVERITY_LABELS[severity]}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Severity Classification Rules (Subtask 2.2.2) */}
          <div className="rounded-lg border border-slate-200 bg-white lg:col-span-5">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Severity Classification Rules
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Applied by{' '}
                <span className="font-mono text-slate-700">
                  classifyDisruptionSeverity()
                </span>{' '}
                to every newly detected and updated disruption record.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-5 py-2.5">Rule ID</th>
                    <th className="px-5 py-2.5">Condition</th>
                    <th className="px-5 py-2.5">Classified Severity</th>
                    <th className="px-5 py-2.5">Rationale</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {SEVERITY_CLASSIFICATION_RULES.map((rule) => (
                    <tr key={rule.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-2.5 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {rule.id}
                      </td>
                      <td className="px-5 py-2.5 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {rule.condition}
                      </td>
                      <td className="px-5 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${getDisruptionSeverityTextClass(
                            rule.severity
                          )}`}
                        >
                          <span
                            className={`h-2 w-2 rounded-full ${getDisruptionSeverityDotClass(
                              rule.severity
                            )}`}
                            aria-hidden="true"
                          />
                          {DISRUPTION_SEVERITY_LABELS[rule.severity]}
                        </span>
                      </td>
                      <td className="px-5 py-2.5 text-xs text-slate-600">
                        {rule.rationale}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 3: DETECTION HISTORY */}
      {section === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search log ID, rule, flight, or disruption..."
                className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={historyActionFilter}
                onChange={(e) =>
                  setHistoryActionFilter(e.target.value as 'ALL' | DetectionHistoryAction)
                }
                aria-label="Filter detection history by action"
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">All Actions</option>
                <option value="CREATED">Created</option>
                <option value="UPDATED">Updated</option>
                <option value="MANUAL_SIMULATED">Manual Simulation</option>
                <option value="SKIPPED_DUPLICATE">Duplicate Skipped</option>
                <option value="RESOLVED">Resolved</option>
              </select>

              <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                {filteredHistory.length} of {detectionHistory.length}
              </span>

              <button
                type="button"
                onClick={onClearHistory}
                disabled={detectionHistory.length === 0}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Log
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white">
            {filteredHistory.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-800">
                  {detectionHistory.length === 0
                    ? 'No detection events logged yet.'
                    : 'No detection log entries match your filters.'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Click &ldquo;Run Detection Scan&rdquo; to evaluate flights and record events.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                    <tr>
                      <th className="px-5 py-2.5">Log ID</th>
                      <th className="px-5 py-2.5">Timestamp (UTC)</th>
                      <th className="px-5 py-2.5">Rule</th>
                      <th className="px-5 py-2.5">Flight</th>
                      <th className="px-5 py-2.5">Action</th>
                      <th className="px-5 py-2.5">Delay</th>
                      <th className="px-5 py-2.5">Disruption</th>
                      <th className="px-5 py-2.5">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredHistory.map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-50/80">
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {entry.id}
                        </td>
                        <td
                          className="px-5 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap"
                          title={formatUtcTimestamp(entry.timestamp)}
                        >
                          {formatUtcShort(entry.timestamp)}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <div className="font-mono text-xs font-medium text-slate-800">
                            {entry.ruleCode}
                          </div>
                          <div className="text-[11px] text-slate-500">{entry.ruleLabel}</div>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {entry.flightNumber}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <span
                            className={`text-xs font-semibold ${getHistoryActionTextClass(
                              entry.action
                            )}`}
                          >
                            {getHistoryActionLabel(entry.action)}
                          </span>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                          {entry.delayMinutes > 0 ? `+${entry.delayMinutes} min` : '0 min'}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={onOpenDisruptions}
                            className="font-mono text-xs font-semibold text-blue-700 hover:underline"
                          >
                            {entry.disruptionId}
                          </button>
                        </td>
                        <td className="max-w-xs px-5 py-3 text-xs text-slate-600">
                          {entry.detectionReason}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SECTION 4: TEST SUITE */}
      {section === 'testing' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-lg border border-slate-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="text-sm font-semibold text-slate-900">
                  Rule Verification Test Suite
                </h2>
                <span
                  className={`font-mono text-xs font-semibold tabular-nums ${
                    testPassedCount === activeTestResults.length
                      ? 'text-emerald-700'
                      : 'text-amber-700'
                  }`}
                >
                  {testPassedCount} / {activeTestResults.length} Passed
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Runs {activeTestResults.length} isolated scenarios through{' '}
                <span className="font-mono text-slate-700">scan_and_detect_disruptions()</span>{' '}
                against active thresholds (&gt;{thresholds.delayThresholdMinutes}m / &gt;{thresholds.significantDelayThresholdMinutes}m / &gt;{thresholds.majorDelayThresholdMinutes}m). Does not modify stored records.
              </p>
              {isCustomThresholds && (
                <p className="mt-1 text-xs text-amber-700">
                  Note: Expected outcomes reflect default 15 / 30 / 60 min thresholds. Custom thresholds may intentionally trigger different rules.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={handleRunTests}
              className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Run Test Suite
            </button>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                  <tr>
                    <th className="px-5 py-2.5">Case</th>
                    <th className="px-5 py-2.5">Scenario</th>
                    <th className="px-5 py-2.5">Sample Flight</th>
                    <th className="px-5 py-2.5">Dep Delay</th>
                    <th className="px-5 py-2.5">Expected Outcome</th>
                    <th className="px-5 py-2.5">Actual Outcome</th>
                    <th className="px-5 py-2.5">Reason</th>
                    <th className="px-5 py-2.5 text-right">Result</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {activeTestResults.map((result) => (
                    <tr key={result.testCase.id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {result.testCase.id}
                      </td>
                      <td className="px-5 py-3">
                        <div className="text-xs font-semibold text-slate-900">
                          {result.testCase.label}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500">
                          {result.testCase.description}
                        </div>
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                        <div>{result.testCase.flight.flightNumber}</div>
                        <div className="text-[11px] text-slate-400">
                          {FLIGHT_STATUS_LABELS[result.testCase.flight.status]}
                        </div>
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {result.delayMinutes > 0 ? `+${result.delayMinutes} min` : '0 min'}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {result.testCase.expectedOutcome}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                        {result.actualOutcome}
                      </td>
                      <td className="max-w-xs px-5 py-3 text-xs text-slate-600">
                        {result.detectionReason ?? 'Within normal operating threshold.'}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {result.passed ? (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Pass
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-700">
                            <XCircle className="h-3.5 w-3.5" />
                            Fail
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {/* SECTION 5: MANUAL DISRUPTION SIMULATION (Subtask 2.2.3) */}
      {section === 'simulate' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
          <form
            onSubmit={handleSimSubmit}
            className="rounded-lg border border-slate-200 bg-white lg:col-span-3"
            noValidate
          >
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Simulate Manual Disruption
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Creates a validated record via{' '}
                <span className="font-mono text-slate-700">
                  create_manual_disruption()
                </span>{' '}
                stored in Browser Demo Storage, Disruptions, and Detection History. Manual simulations are protected from auto-resolution.
              </p>
            </div>

            <div className="space-y-4 p-5">
              {getSimFieldIssue('duplicate') && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-600" />
                  <span>{getSimFieldIssue('duplicate')}</span>
                </div>
              )}

              {simCreated && (
                <div
                  role="status"
                  className="rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Simulated disruption{' '}
                      <span className="font-mono">{simCreated.id}</span> created for{' '}
                      <span className="font-mono">{simCreated.flightNumber}</span> (
                      {DISRUPTION_SEVERITY_LABELS[simCreated.severity]}).
                    </span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={onOpenDisruptions}
                        className="font-medium text-emerald-800 underline hover:text-emerald-950 whitespace-nowrap"
                      >
                        View Disruptions
                      </button>
                      <button
                        type="button"
                        onClick={() => setSection('history')}
                        className="font-medium text-emerald-800 underline hover:text-emerald-950 whitespace-nowrap"
                      >
                        View History
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="sim-flight"
                  className="block text-xs font-medium text-slate-700"
                >
                  Flight
                </label>
                <select
                  id="sim-flight"
                  value={simFlightId}
                  onChange={(e) => {
                    setSimFlightId(e.target.value);
                    setSimIssues([]);
                    setSimCreated(null);
                  }}
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                >
                  <option value="">Select a flight…</option>
                  {flights.map((flight) => (
                    <option key={flight.id} value={flight.id}>
                      {flight.flightNumber} ({flight.id}) — {flight.originAirport.iataCode} →{' '}
                      {flight.destinationAirport.iataCode} [{FLIGHT_STATUS_LABELS[flight.status]}]
                    </option>
                  ))}
                </select>
                {getSimFieldIssue('flightId') && (
                  <p className="mt-1 text-xs text-red-700">
                    {getSimFieldIssue('flightId')}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="sim-type"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Disruption Type
                  </label>
                  <select
                    id="sim-type"
                    value={simType}
                    onChange={(e) => {
                      setSimType(e.target.value as DisruptionType);
                      setSimIssues([]);
                    }}
                    className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  >
                    {Object.values(DisruptionType).map((type) => (
                      <option key={type} value={type}>
                        {DISRUPTION_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                  {getSimFieldIssue('disruptionType') && (
                    <p className="mt-1 text-xs text-red-700">
                      {getSimFieldIssue('disruptionType')}
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="sim-severity"
                      className="block text-xs font-medium text-slate-700"
                    >
                      Severity Level
                    </label>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${getDisruptionSeverityTextClass(
                        simSeverity
                      )}`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${getDisruptionSeverityDotClass(
                          simSeverity
                        )}`}
                        aria-hidden="true"
                      />
                      {DISRUPTION_SEVERITY_LABELS[simSeverity]}
                    </span>
                  </div>
                  <select
                    id="sim-severity"
                    value={simSeverity}
                    onChange={(e) => {
                      setSimSeverity(e.target.value as DisruptionSeverity);
                      setSimIssues([]);
                    }}
                    className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                  >
                    {Object.values(DisruptionSeverity).map((level) => (
                      <option key={level} value={level}>
                        {DISRUPTION_SEVERITY_LABELS[level]} ({level})
                      </option>
                    ))}
                  </select>
                  {getSimFieldIssue('severity') && (
                    <p className="mt-1 text-xs text-red-700">
                      {getSimFieldIssue('severity')}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="sim-reason"
                    className="block text-xs font-medium text-slate-700"
                  >
                    Custom Disruption Reason
                  </label>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {simReason.trim().length} / 160
                  </span>
                </div>
                <textarea
                  id="sim-reason"
                  rows={3}
                  maxLength={160}
                  value={simReason}
                  onChange={(e) => {
                    setSimReason(e.target.value);
                    setSimIssues((prev) =>
                      prev.filter((i) => i.field !== 'reason' && i.field !== 'duplicate')
                    );
                    setSimCreated(null);
                  }}
                  placeholder="e.g., Runway inspection hold due to foreign object debris on 27L"
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
                {getSimFieldIssue('reason') && (
                  <p className="mt-1 text-xs text-red-700">
                    {getSimFieldIssue('reason')}
                  </p>
                )}
              </div>

              <div>
                <label
                  htmlFor="sim-delay"
                  className="block text-xs font-medium text-slate-700"
                >
                  Simulated Delay Duration (minutes, optional)
                </label>
                <input
                  id="sim-delay"
                  type="number"
                  min={0}
                  max={1440}
                  step={1}
                  value={simDelayInput}
                  onChange={(e) => {
                    setSimDelayInput(e.target.value);
                    setSimIssues((prev) => prev.filter((i) => i.field !== 'delayMinutes'));
                  }}
                  placeholder={
                    selectedSimFlight
                      ? `Default: ${computeFlightDelayMinutes(selectedSimFlight).effectiveDelayMinutes} min (current departure delay)`
                      : '0'
                  }
                  className="mt-1.5 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900 placeholder:font-sans placeholder:text-slate-400 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
                />
                {getSimFieldIssue('delayMinutes') && (
                  <p className="mt-1 text-xs text-red-700">
                    {getSimFieldIssue('delayMinutes')}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="submit"
                  disabled={flights.length === 0}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  Simulate Disruption
                </button>
                <button
                  type="button"
                  onClick={handleResetSimForm}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  Clear Form
                </button>
              </div>
            </div>
          </form>

          <div className="rounded-lg border border-slate-200 bg-white lg:col-span-2">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-sm font-semibold text-slate-900">
                Recent Manual Simulations
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Logged under Detection History with action{' '}
                <span className="font-mono text-slate-700">MANUAL_SIMULATED</span>.
              </p>
            </div>
            {recentManualSimulations.length === 0 ? (
              <div className="px-5 py-10 text-center">
                <p className="text-xs font-medium text-slate-700">
                  No manual simulations logged yet.
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Submit the form to test custom disruption scenarios without modifying flight schedules.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-slate-200">
                {recentManualSimulations.map((entry) => (
                  <li key={entry.id} className="px-5 py-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 font-mono">
                        <button
                          type="button"
                          onClick={onOpenDisruptions}
                          className="font-semibold text-blue-700 hover:underline"
                        >
                          {entry.disruptionId}
                        </button>
                        <span className="text-slate-300">·</span>
                        <span className="font-semibold text-slate-900">
                          {entry.flightNumber}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                        {formatUtcShort(entry.timestamp)}
                      </span>
                    </div>
                    <p className="mt-1 leading-relaxed text-slate-600">
                      {entry.detectionReason}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* SECTION 6: OPENSKY OAUTH2 AUTHENTICATION */}
      {section === 'opensky' && (
        <OpenSkyErrorBoundary>
          <OpenSkyAuthPanel />
        </OpenSkyErrorBoundary>
      )}
    </div>
  );
}
