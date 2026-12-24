import { useMemo, useState } from 'react';
import {
  ArrowRight,
  Clock,
  Info,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import {
  type Disruption,
  DISRUPTION_SEVERITY_LABELS,
  DISRUPTION_STATUS_LABELS,
  DISRUPTION_TYPE_LABELS,
  DisruptionSeverity,
  DisruptionStatus,
  DisruptionType,
  type DisruptionWithRelations,
  FLIGHT_STATUS_LABELS,
  type OperationalHistory,
  type OperationalHistoryWithRelations,
  RECOVERY_PRIORITY_LABELS,
  RECOVERY_STATUS_LABELS,
  type RecoveryPlan,
  type RecoveryPlanWithRelations,
  RecoveryStatus,
} from '../db/models';
import {
  formatUtcShort,
  formatUtcTimestamp,
  getDisruptionSeverityDotClass,
  getDisruptionSeverityTextClass,
  getDisruptionStatusTextClass,
  getFlightStatusTextClass,
  getRecoveryPriorityTextClass,
  getRecoveryStatusTextClass,
} from '../lib/format';
import type { AiRecommendedAction } from '../lib/backendApi';
import { DisruptionAiPanel } from './DisruptionAiPanel';

export type DisruptionSection = 'disruptions' | 'recovery' | 'history';

interface DisruptionsViewProps {
  disruptions: DisruptionWithRelations[];
  recoveryPlans: RecoveryPlanWithRelations[];
  operationalHistory: OperationalHistoryWithRelations[];
  flightCount: number;
  isFlaskConnected?: boolean;
  canMutate?: boolean;
  onAddDisruption: () => void;
  onEditDisruption: (disruption: Disruption) => void;
  onDeleteDisruption: (disruption: Disruption) => void;
  onAddRecoveryPlan: (defaultDisruptionId?: string) => void;
  onEditRecoveryPlan: (plan: RecoveryPlan) => void;
  onDeleteRecoveryPlan: (plan: RecoveryPlan) => void;
  onAddHistory: (defaultDisruptionId?: string) => void;
  onEditHistory: (entry: OperationalHistory) => void;
  onDeleteHistory: (entry: OperationalHistory) => void;
  onApplyAiRecommendation: (disruptionId: string, action: AiRecommendedAction) => void;
}

function getStatusDisplayLabel(status: string | null): string {
  if (!status) return 'Initial';
  if (status in DISRUPTION_STATUS_LABELS) {
    return DISRUPTION_STATUS_LABELS[status as DisruptionStatus];
  }
  return status;
}

export function DisruptionsView({
  disruptions,
  recoveryPlans,
  operationalHistory,
  flightCount,
  isFlaskConnected = false,
  canMutate = true,
  onAddDisruption,
  onEditDisruption,
  onDeleteDisruption,
  onAddRecoveryPlan,
  onEditRecoveryPlan,
  onDeleteRecoveryPlan,
  onAddHistory,
  onEditHistory,
  onDeleteHistory,
  onApplyAiRecommendation,
}: DisruptionsViewProps) {
  const [section, setSection] = useState<DisruptionSection>('disruptions');

  // Disruption filters
  const [disruptionQuery, setDisruptionQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | DisruptionType>('ALL');
  const [severityFilter, setSeverityFilter] = useState<'ALL' | DisruptionSeverity>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | DisruptionStatus>('ALL');
  const [selectedDisruptionId, setSelectedDisruptionId] = useState<string | null>(null);

  // Recovery plan filters
  const [recoveryQuery, setRecoveryQuery] = useState('');
  const [recoveryStatusFilter, setRecoveryStatusFilter] = useState<'ALL' | RecoveryStatus>('ALL');

  // History filters
  const [historyQuery, setHistoryQuery] = useState('');
  const [historyDisruptionFilter, setHistoryDisruptionFilter] = useState<string>('ALL');

  const activeCount = useMemo(
    () => disruptions.filter((d) => d.status !== DisruptionStatus.RESOLVED).length,
    [disruptions]
  );

  const highCriticalCount = useMemo(
    () =>
      disruptions.filter(
        (d) =>
          (d.severity === DisruptionSeverity.HIGH ||
            d.severity === DisruptionSeverity.CRITICAL) &&
          d.status !== DisruptionStatus.RESOLVED
      ).length,
    [disruptions]
  );

  const inProgressPlansCount = useMemo(
    () => recoveryPlans.filter((p) => p.status === RecoveryStatus.IN_PROGRESS).length,
    [recoveryPlans]
  );

  const filteredDisruptions = useMemo(() => {
    const term = disruptionQuery.trim().toLowerCase();
    return disruptions.filter((item) => {
      if (typeFilter !== 'ALL' && item.disruptionType !== typeFilter) return false;
      if (severityFilter !== 'ALL' && item.severity !== severityFilter) return false;
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!term) return true;
      return (
        item.id.toLowerCase().includes(term) ||
        item.rootCause.toLowerCase().includes(term) ||
        item.description.toLowerCase().includes(term) ||
        DISRUPTION_TYPE_LABELS[item.disruptionType].toLowerCase().includes(term) ||
        item.affectedFlights.some(
          (f) =>
            f.id.toLowerCase().includes(term) ||
            f.flightNumber.toLowerCase().includes(term) ||
            f.originAirport.iataCode.toLowerCase().includes(term) ||
            f.destinationAirport.iataCode.toLowerCase().includes(term)
        )
      );
    });
  }, [disruptions, disruptionQuery, typeFilter, severityFilter, statusFilter]);

  const selectedDisruption = useMemo(
    () => disruptions.find((d) => d.id === selectedDisruptionId) ?? null,
    [disruptions, selectedDisruptionId]
  );

  const filteredRecoveryPlans = useMemo(() => {
    const term = recoveryQuery.trim().toLowerCase();
    return recoveryPlans.filter((plan) => {
      if (recoveryStatusFilter !== 'ALL' && plan.status !== recoveryStatusFilter) {
        return false;
      }
      if (!term) return true;
      return (
        plan.id.toLowerCase().includes(term) ||
        plan.disruptionId.toLowerCase().includes(term) ||
        plan.recoveryStrategy.toLowerCase().includes(term) ||
        plan.actionDescription.toLowerCase().includes(term) ||
        plan.assignedTeam.toLowerCase().includes(term)
      );
    });
  }, [recoveryPlans, recoveryQuery, recoveryStatusFilter]);

  const filteredHistory = useMemo(() => {
    const term = historyQuery.trim().toLowerCase();
    return operationalHistory.filter((entry) => {
      if (
        historyDisruptionFilter !== 'ALL' &&
        entry.disruptionId !== historyDisruptionFilter
      ) {
        return false;
      }
      if (!term) return true;
      return (
        entry.id.toLowerCase().includes(term) ||
        entry.disruptionId.toLowerCase().includes(term) ||
        entry.flight.flightNumber.toLowerCase().includes(term) ||
        entry.flightId.toLowerCase().includes(term) ||
        entry.eventDescription.toLowerCase().includes(term) ||
        entry.actionTaken.toLowerCase().includes(term) ||
        entry.newStatus.toLowerCase().includes(term) ||
        (entry.previousStatus?.toLowerCase().includes(term) ?? false)
      );
    });
  }, [operationalHistory, historyQuery, historyDisruptionFilter]);

  const handlePrimaryAction = () => {
    if (section === 'disruptions') {
      onAddDisruption();
    } else if (section === 'recovery') {
      onAddRecoveryPlan();
    } else {
      onAddHistory();
    }
  };

  const primaryActionLabel =
    section === 'disruptions'
      ? 'Add Disruption'
      : section === 'recovery'
        ? 'Add Recovery Plan'
        : 'Log History';

  const primaryActionDisabled =
    section === 'disruptions'
      ? flightCount === 0
      : section === 'recovery'
        ? disruptions.length === 0
        : disruptions.length === 0 || flightCount === 0;

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Disruption &amp; Recovery Management
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Relational records for disruptions, recovery plans, and operational history linked to existing flights.
          </p>
        </div>
        <button
          type="button"
          onClick={handlePrimaryAction}
          disabled={primaryActionDisabled}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          {primaryActionLabel}
        </button>
      </div>

      {/* Storage Mode Notice */}
      <div className="flex items-start gap-2.5 rounded-md border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs text-slate-600">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
        {isFlaskConnected ? (
          <p>
            <span className="font-medium text-slate-800">Connected to Flask Database:</span>{' '}
            Disruption, recovery, and history records are synced with your authenticated Flask
            SQLite/PostgreSQL backend. Select any disruption row to run AI recovery analysis.
          </p>
        ) : (
          <p>
            <span className="font-medium text-slate-800">Local Demo Mode:</span>{' '}
            Records are stored in this browser until you sign in to your local Flask backend.
            Select any disruption row to run AI recovery analysis.
          </p>
        )}
      </div>

      {/* Summary metrics strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <button
          type="button"
          onClick={() => setSection('disruptions')}
          className="px-5 py-3.5 text-left transition-colors hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Active Disruptions</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {activeCount}
          </p>
        </button>
        <button
          type="button"
          onClick={() => {
            setSection('disruptions');
            setSeverityFilter(DisruptionSeverity.CRITICAL);
          }}
          className="px-5 py-3.5 text-left transition-colors hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">High / Critical Open</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-red-700 tabular-nums">
            {highCriticalCount}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setSection('recovery')}
          className="px-5 py-3.5 text-left transition-colors hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">Plans In Progress</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-blue-700 tabular-nums">
            {inProgressPlansCount}
          </p>
        </button>
        <button
          type="button"
          onClick={() => setSection('history')}
          className="px-5 py-3.5 text-left transition-colors hover:bg-slate-50"
        >
          <p className="text-xs font-medium text-slate-500">History Events</p>
          <p className="mt-1 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {operationalHistory.length}
          </p>
        </button>
      </div>

      {/* Section tabs */}
      <div className="flex flex-col gap-3 border-b border-slate-200 pb-0 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="flex items-center gap-1 overflow-x-auto"
          role="tablist"
          aria-label="Disruption and recovery sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={section === 'disruptions'}
            onClick={() => setSection('disruptions')}
            className={`border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'disruptions'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            Disruption Management
            <span className="ml-2 font-mono text-xs text-slate-400 tabular-nums">
              {disruptions.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'recovery'}
            onClick={() => setSection('recovery')}
            className={`border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'recovery'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            Recovery Plans
            <span className="ml-2 font-mono text-xs text-slate-400 tabular-nums">
              {recoveryPlans.length}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={section === 'history'}
            onClick={() => setSection('history')}
            className={`border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
              section === 'history'
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
            }`}
          >
            Operational History
            <span className="ml-2 font-mono text-xs text-slate-400 tabular-nums">
              {operationalHistory.length}
            </span>
          </button>
        </div>
      </div>

      {/* SECTION 1: DISRUPTION MANAGEMENT */}
      {section === 'disruptions' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={disruptionQuery}
                onChange={(e) => setDisruptionQuery(e.target.value)}
                placeholder="Search ID, flight, type, or root cause..."
                className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'ALL' | DisruptionType)}
                aria-label="Filter disruptions by type"
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">All Types</option>
                {Object.values(DisruptionType).map((value) => (
                  <option key={value} value={value}>
                    {DISRUPTION_TYPE_LABELS[value]}
                  </option>
                ))}
              </select>

              <select
                value={severityFilter}
                onChange={(e) =>
                  setSeverityFilter(e.target.value as 'ALL' | DisruptionSeverity)
                }
                aria-label="Filter disruptions by severity"
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">All Severities</option>
                {Object.values(DisruptionSeverity).map((value) => (
                  <option key={value} value={value}>
                    {DISRUPTION_SEVERITY_LABELS[value]}
                  </option>
                ))}
              </select>

              <select
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(e.target.value as 'ALL' | DisruptionStatus)
                }
                aria-label="Filter disruptions by status"
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">All Statuses</option>
                {Object.values(DisruptionStatus).map((value) => (
                  <option key={value} value={value}>
                    {DISRUPTION_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>

              {(typeFilter !== 'ALL' ||
                severityFilter !== 'ALL' ||
                statusFilter !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setTypeFilter('ALL');
                    setSeverityFilter('ALL');
                    setStatusFilter('ALL');
                  }}
                  className="text-xs font-medium text-blue-700 hover:text-blue-800 whitespace-nowrap"
                >
                  Clear filters
                </button>
              )}

              <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                {filteredDisruptions.length} of {disruptions.length}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white">
            {filteredDisruptions.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-800">
                  {disruptions.length === 0
                    ? 'No disruption records yet.'
                    : 'No disruptions match your current filters.'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {disruptions.length === 0
                    ? 'Add a disruption linked to one or more existing flights.'
                    : 'Try clearing the search query or adjusting filters.'}
                </p>
                {disruptions.length === 0 && flightCount > 0 && (
                  <button
                    type="button"
                    onClick={onAddDisruption}
                    className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
                  >
                    Add First Disruption
                  </button>
                )}
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                    <tr>
                      <th className="px-5 py-2.5">Disruption ID</th>
                      <th className="px-5 py-2.5">Type</th>
                      <th className="px-5 py-2.5">Severity</th>
                      <th className="px-5 py-2.5">Affected Flights</th>
                      <th className="px-5 py-2.5">Root Cause</th>
                      <th className="px-5 py-2.5">Status</th>
                      <th className="px-5 py-2.5">Reported (UTC)</th>
                      <th className="px-5 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredDisruptions.map((item) => {
                      const isSelected = selectedDisruptionId === item.id;
                      return (
                        <tr
                          key={item.id}
                          onClick={() =>
                            setSelectedDisruptionId(isSelected ? null : item.id)
                          }
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                          }`}
                        >
                          <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                            <div>{item.id}</div>
                            <div className="mt-0.5 font-sans text-[11px] font-normal text-slate-400">
                              {item.recoveryPlans.length} plan
                              {item.recoveryPlans.length === 1 ? '' : 's'} ·{' '}
                              {item.historyRecords.length} log
                              {item.historyRecords.length === 1 ? '' : 's'}
                            </div>
                          </td>
                          <td className="px-5 py-3 text-xs font-medium text-slate-800 whitespace-nowrap">
                            {DISRUPTION_TYPE_LABELS[item.disruptionType]}
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap">
                            <span
                              className={`inline-flex items-center gap-1.5 text-xs font-semibold ${getDisruptionSeverityTextClass(
                                item.severity
                              )}`}
                            >
                              <span
                                className={`h-2 w-2 rounded-full ${getDisruptionSeverityDotClass(
                                  item.severity
                                )}`}
                                aria-hidden="true"
                              />
                              {DISRUPTION_SEVERITY_LABELS[item.severity]}
                            </span>
                          </td>
                          <td className="px-5 py-3 font-mono text-xs text-blue-700 whitespace-nowrap">
                            {item.affectedFlights.length > 0
                              ? item.affectedFlights
                                  .map((f) => f.flightNumber)
                                  .join(', ')
                              : item.affectedFlightIds.join(', ')}
                          </td>
                          <td className="max-w-xs truncate px-5 py-3 text-xs text-slate-700">
                            {item.rootCause}
                          </td>
                          <td className="px-5 py-3 whitespace-nowrap">
                            <span
                              className={`text-xs font-medium ${getDisruptionStatusTextClass(
                                item.status
                              )}`}
                            >
                              {DISRUPTION_STATUS_LABELS[item.status]}
                            </span>
                          </td>
                          <td className="px-5 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                            {formatUtcShort(item.reportedAt)}
                          </td>
                          <td
                            className="px-5 py-3 text-right whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => onEditDisruption(item)}
                                className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                                aria-label={`Edit disruption ${item.id}`}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeleteDisruption(item)}
                                className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                                aria-label={`Delete disruption ${item.id}`}
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Disruption Detail Drawer Panel */}
          {selectedDisruption && (
            <section className="rounded-lg border border-slate-200 bg-white">
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="font-mono text-sm font-semibold text-slate-900">
                      {selectedDisruption.id}
                    </h2>
                    <span className="text-slate-300">·</span>
                    <span className="text-sm font-medium text-slate-800">
                      {DISRUPTION_TYPE_LABELS[selectedDisruption.disruptionType]}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 text-xs font-semibold ${getDisruptionSeverityTextClass(
                        selectedDisruption.severity
                      )}`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${getDisruptionSeverityDotClass(
                          selectedDisruption.severity
                        )}`}
                      />
                      {DISRUPTION_SEVERITY_LABELS[selectedDisruption.severity]}
                    </span>
                    <span
                      className={`text-xs font-medium ${getDisruptionStatusTextClass(
                        selectedDisruption.status
                      )}`}
                    >
                      {DISRUPTION_STATUS_LABELS[selectedDisruption.status]}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-xs text-slate-500">
                    Reported {formatUtcTimestamp(selectedDisruption.reportedAt)} · Updated{' '}
                    {formatUtcTimestamp(selectedDisruption.updatedAt)}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onAddRecoveryPlan(selectedDisruption.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Recovery Plan
                  </button>
                  <button
                    type="button"
                    onClick={() => onAddHistory(selectedDisruption.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Clock className="h-3.5 w-3.5" />
                    Log Event
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedDisruptionId(null)}
                    className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                    aria-label="Close disruption details"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-3">
                <div className="space-y-4 lg:col-span-1">
                  <div>
                    <p className="text-xs font-medium text-slate-500">Root Cause</p>
                    <p className="mt-1 text-sm font-medium text-slate-900">
                      {selectedDisruption.rootCause}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">Description</p>
                    <p className="mt-1 text-xs leading-relaxed text-slate-700">
                      {selectedDisruption.description}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-slate-500">
                      Affected Flights ({selectedDisruption.affectedFlights.length})
                    </p>
                    <ul className="mt-2 divide-y divide-slate-200 rounded-md border border-slate-200">
                      {selectedDisruption.affectedFlights.map((flight) => (
                        <li
                          key={flight.id}
                          className="flex items-center justify-between gap-2 px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-mono font-semibold text-slate-900">
                              {flight.flightNumber}
                            </span>{' '}
                            <span className="font-mono text-slate-500">
                              {flight.originAirport.iataCode} →{' '}
                              {flight.destinationAirport.iataCode}
                            </span>
                            <div className="font-mono text-[11px] text-slate-400">
                              {flight.id}
                            </div>
                          </div>
                          <span
                            className={`font-medium whitespace-nowrap ${getFlightStatusTextClass(
                              flight.status
                            )}`}
                          >
                            {FLIGHT_STATUS_LABELS[flight.status]}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="space-y-4 lg:col-span-2">
                  <DisruptionAiPanel
                    disruption={selectedDisruption}
                    preferFlask={isFlaskConnected}
                    canSavePlan={canMutate}
                    onSaveRecommendation={onApplyAiRecommendation}
                  />

                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Linked Recovery Plans ({selectedDisruption.recoveryPlans.length})
                    </h3>
                    {selectedDisruption.recoveryPlans.length === 0 ? (
                      <p className="mt-2 rounded-md border border-dashed border-slate-200 px-3 py-4 text-xs text-slate-500">
                        No recovery plans linked to this disruption yet.
                      </p>
                    ) : (
                      <div className="mt-2 divide-y divide-slate-200 rounded-md border border-slate-200">
                        {selectedDisruption.recoveryPlans.map((plan) => (
                          <div
                            key={plan.id}
                            className="flex flex-col gap-2 px-3.5 py-2.5 sm:flex-row sm:items-start sm:justify-between"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono text-xs font-semibold text-slate-900">
                                  {plan.id}
                                </span>
                                <span className="text-xs font-medium text-slate-800">
                                  {plan.recoveryStrategy}
                                </span>
                              </div>
                              <p className="mt-0.5 text-xs text-slate-600">
                                {plan.assignedTeam} · ETA {plan.estimatedRecoveryTime}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-3">
                              <span
                                className={`text-xs font-medium ${getRecoveryStatusTextClass(
                                  plan.status
                                )}`}
                              >
                                {RECOVERY_STATUS_LABELS[plan.status]}
                              </span>
                              <button
                                type="button"
                                onClick={() => onEditRecoveryPlan(plan)}
                                className="text-xs font-medium text-blue-700 hover:text-blue-800"
                              >
                                Edit
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                      Operational History ({selectedDisruption.historyRecords.length})
                    </h3>
                    {selectedDisruption.historyRecords.length === 0 ? (
                      <p className="mt-2 rounded-md border border-dashed border-slate-200 px-3 py-4 text-xs text-slate-500">
                        No operational history recorded yet.
                      </p>
                    ) : (
                      <ol className="mt-2 divide-y divide-slate-200 rounded-md border border-slate-200">
                        {selectedDisruption.historyRecords.map((entry) => (
                          <li key={entry.id} className="px-3.5 py-2.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-1.5 font-mono">
                                <span className="font-semibold text-slate-900">
                                  {entry.id}
                                </span>
                                <span className="text-slate-400">·</span>
                                <span className="text-slate-600">
                                  {getStatusDisplayLabel(entry.previousStatus)}
                                </span>
                                <ArrowRight className="h-3 w-3 text-slate-400" />
                                <span className="font-medium text-blue-700">
                                  {getStatusDisplayLabel(entry.newStatus)}
                                </span>
                              </div>
                              <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                                {formatUtcShort(entry.timestamp)}
                              </span>
                            </div>
                            <p className="mt-1 text-slate-800">
                              {entry.eventDescription}
                            </p>
                            <p className="mt-0.5 text-slate-500">
                              Action: {entry.actionTaken}
                            </p>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      )}

      {/* SECTION 2: RECOVERY PLANS */}
      {section === 'recovery' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={recoveryQuery}
                onChange={(e) => setRecoveryQuery(e.target.value)}
                placeholder="Search plan ID, disruption, strategy, or team..."
                className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                className="flex items-center gap-0.5 overflow-x-auto rounded-md border border-slate-200 bg-slate-100 p-0.5"
                role="tablist"
                aria-label="Filter recovery plans by status"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={recoveryStatusFilter === 'ALL'}
                  onClick={() => setRecoveryStatusFilter('ALL')}
                  className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    recoveryStatusFilter === 'ALL'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All
                </button>
                {Object.values(RecoveryStatus).map((value) => (
                  <button
                    key={value}
                    type="button"
                    role="tab"
                    aria-selected={recoveryStatusFilter === value}
                    onClick={() => setRecoveryStatusFilter(value)}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      recoveryStatusFilter === value
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {RECOVERY_STATUS_LABELS[value]}
                  </button>
                ))}
              </div>
              <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                {filteredRecoveryPlans.length} of {recoveryPlans.length}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white">
            {filteredRecoveryPlans.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-800">
                  {recoveryPlans.length === 0
                    ? 'No recovery plans yet.'
                    : 'No recovery plans match your current filters.'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  {recoveryPlans.length === 0
                    ? 'Create a recovery plan associated with an existing disruption.'
                    : 'Clear your search query or change the status filter.'}
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                    <tr>
                      <th className="px-5 py-2.5">Plan ID</th>
                      <th className="px-5 py-2.5">Disruption</th>
                      <th className="px-5 py-2.5">Strategy &amp; Action</th>
                      <th className="px-5 py-2.5">Assigned Team</th>
                      <th className="px-5 py-2.5">Priority</th>
                      <th className="px-5 py-2.5">Est. Time</th>
                      <th className="px-5 py-2.5">Status</th>
                      <th className="px-5 py-2.5">Completed</th>
                      <th className="px-5 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredRecoveryPlans.map((plan) => (
                      <tr key={plan.id} className="hover:bg-slate-50/80">
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {plan.id}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <div className="font-mono text-xs font-semibold text-blue-700">
                            {plan.disruptionId}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {plan.affectedFlights.map((f) => f.flightNumber).join(', ')}
                          </div>
                        </td>
                        <td className="max-w-xs px-5 py-3">
                          <div className="text-xs font-semibold text-slate-900">
                            {plan.recoveryStrategy}
                          </div>
                          <div className="mt-0.5 line-clamp-2 text-xs text-slate-600">
                            {plan.actionDescription}
                          </div>
                        </td>
                        <td className="px-5 py-3 text-xs text-slate-700 whitespace-nowrap">
                          {plan.assignedTeam}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <span
                            className={`text-xs font-semibold ${getRecoveryPriorityTextClass(
                              plan.priority
                            )}`}
                          >
                            {RECOVERY_PRIORITY_LABELS[plan.priority]}
                          </span>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                          {plan.estimatedRecoveryTime}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <span
                            className={`text-xs font-medium ${getRecoveryStatusTextClass(
                              plan.status
                            )}`}
                          >
                            {RECOVERY_STATUS_LABELS[plan.status]}
                          </span>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                          {plan.completedAt ? formatUtcShort(plan.completedAt) : '—'}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditRecoveryPlan(plan)}
                              className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                              aria-label={`Edit recovery plan ${plan.id}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteRecoveryPlan(plan)}
                              className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                              aria-label={`Delete recovery plan ${plan.id}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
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

      {/* SECTION 3: OPERATIONAL HISTORY */}
      {section === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={historyQuery}
                onChange={(e) => setHistoryQuery(e.target.value)}
                placeholder="Search history ID, disruption, flight, or event..."
                className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={historyDisruptionFilter}
                onChange={(e) => setHistoryDisruptionFilter(e.target.value)}
                aria-label="Filter history by disruption"
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
              >
                <option value="ALL">All Disruptions</option>
                {disruptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id} — {DISRUPTION_TYPE_LABELS[item.disruptionType]}
                  </option>
                ))}
              </select>
              <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                {filteredHistory.length} of {operationalHistory.length}
              </span>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-white">
            {filteredHistory.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-800">
                  {operationalHistory.length === 0
                    ? 'No operational history recorded yet.'
                    : 'No history records match your current filters.'}
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Status transitions on disruptions are logged automatically, or add an entry manually.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                    <tr>
                      <th className="px-5 py-2.5">History ID</th>
                      <th className="px-5 py-2.5">Disruption</th>
                      <th className="px-5 py-2.5">Flight</th>
                      <th className="px-5 py-2.5">Event &amp; Action Taken</th>
                      <th className="px-5 py-2.5">Status Transition</th>
                      <th className="px-5 py-2.5">Timestamp (UTC)</th>
                      <th className="px-5 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {filteredHistory.map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-50/80">
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                          {entry.id}
                        </td>
                        <td className="px-5 py-3 font-mono text-xs font-semibold text-blue-700 whitespace-nowrap">
                          {entry.disruptionId}
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <div className="font-mono text-xs font-medium text-slate-900">
                            {entry.flight.flightNumber}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {entry.flight.originAirport.iataCode} →{' '}
                            {entry.flight.destinationAirport.iataCode}
                          </div>
                        </td>
                        <td className="max-w-sm px-5 py-3">
                          <div className="text-xs font-medium text-slate-900">
                            {entry.eventDescription}
                          </div>
                          <div className="mt-0.5 text-xs text-slate-500">
                            Action: {entry.actionTaken}
                          </div>
                        </td>
                        <td className="px-5 py-3 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1.5 font-mono text-xs">
                            <span className="text-slate-500">
                              {getStatusDisplayLabel(entry.previousStatus)}
                            </span>
                            <ArrowRight className="h-3 w-3 text-slate-400" />
                            <span className="font-semibold text-slate-900">
                              {getStatusDisplayLabel(entry.newStatus)}
                            </span>
                          </span>
                        </td>
                        <td className="px-5 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {formatUtcTimestamp(entry.timestamp)}
                        </td>
                        <td className="px-5 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => onEditHistory(entry)}
                              className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                              aria-label={`Edit history record ${entry.id}`}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteHistory(entry)}
                              className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                              aria-label={`Delete history record ${entry.id}`}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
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
    </div>
  );
}
