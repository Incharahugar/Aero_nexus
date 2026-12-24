import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  type Disruption,
  DISRUPTION_SEVERITY_LABELS,
  DISRUPTION_STATUS_LABELS,
  DISRUPTION_TYPE_LABELS,
  DisruptionSeverity,
  DisruptionStatus,
  DisruptionType,
  FLIGHT_STATUS_LABELS,
  type FlightWithAirports,
  type ValidationIssue,
} from '../db/models';
import {
  getFlightStatusTextClass,
  isoToUtcInput,
  utcInputToIso,
} from '../lib/format';

interface DisruptionModalProps {
  isOpen: boolean;
  editingDisruption: Disruption | null;
  flights: FlightWithAirports[];
  onClose: () => void;
  onSave: (
    payload: Partial<Disruption>,
    originalId?: string
  ) => { ok: true } | { ok: false; issues: ValidationIssue[] };
}

export function DisruptionModal({
  isOpen,
  editingDisruption,
  flights,
  onClose,
  onSave,
}: DisruptionModalProps) {
  const [id, setId] = useState('');
  const [disruptionType, setDisruptionType] = useState<DisruptionType>(
    DisruptionType.WEATHER
  );
  const [severity, setSeverity] = useState<DisruptionSeverity>(
    DisruptionSeverity.MEDIUM
  );
  const [affectedFlightIds, setAffectedFlightIds] = useState<string[]>([]);
  const [rootCause, setRootCause] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<DisruptionStatus>(DisruptionStatus.DETECTED);
  const [reportedAt, setReportedAt] = useState('');
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingDisruption) {
      setId(editingDisruption.id);
      setDisruptionType(editingDisruption.disruptionType);
      setSeverity(editingDisruption.severity);
      setAffectedFlightIds([...editingDisruption.affectedFlightIds]);
      setRootCause(editingDisruption.rootCause);
      setDescription(editingDisruption.description);
      setStatus(editingDisruption.status);
      setReportedAt(isoToUtcInput(editingDisruption.reportedAt));
    } else {
      setId('');
      setDisruptionType(DisruptionType.WEATHER);
      setSeverity(DisruptionSeverity.MEDIUM);
      setAffectedFlightIds(flights[0] ? [flights[0].id] : []);
      setRootCause('');
      setDescription('');
      setStatus(DisruptionStatus.DETECTED);
      setReportedAt(isoToUtcInput(new Date().toISOString()));
    }
    setIssues([]);
  }, [isOpen, editingDisruption, flights]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const getFieldError = (field: string) =>
    issues.find((issue) => issue.field === field)?.message;

  const toggleFlight = (flightId: string) => {
    setAffectedFlightIds((prev) =>
      prev.includes(flightId)
        ? prev.filter((item) => item !== flightId)
        : [...prev, flightId]
    );
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const nowIso = new Date().toISOString();
    const reportedIso = utcInputToIso(reportedAt) || nowIso;
    const result = onSave(
      {
        id,
        disruptionType,
        severity,
        affectedFlightIds,
        rootCause,
        description,
        status,
        reportedAt: reportedIso,
        updatedAt: editingDisruption ? nowIso : reportedIso,
      },
      editingDisruption?.id
    );
    if (result.ok) {
      onClose();
    } else {
      setIssues(result.issues);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="disruption-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="disruption-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              {editingDisruption ? 'Edit Disruption' : 'Add Disruption'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Link one or more existing flights. Status changes are recorded in Operational History.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form
          onSubmit={handleSubmit}
          className="space-y-4 overflow-y-auto px-6 py-5"
          noValidate
        >
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="disruption-id"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Disruption ID
              </label>
              <input
                id="disruption-id"
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="DIS-6005"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('id') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('id') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('id')}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="disruption-reported"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Reported Date &amp; Time (UTC)
              </label>
              <input
                id="disruption-reported"
                type="datetime-local"
                value={reportedAt}
                onChange={(e) => setReportedAt(e.target.value)}
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('reportedAt') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('reportedAt') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('reportedAt')}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="disruption-type"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Disruption Type
              </label>
              <select
                id="disruption-type"
                value={disruptionType}
                onChange={(e) => setDisruptionType(e.target.value as DisruptionType)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('disruptionType') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {Object.values(DisruptionType).map((value) => (
                  <option key={value} value={value}>
                    {DISRUPTION_TYPE_LABELS[value]}
                  </option>
                ))}
              </select>
              {getFieldError('disruptionType') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('disruptionType')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="disruption-severity"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Severity
              </label>
              <select
                id="disruption-severity"
                value={severity}
                onChange={(e) => setSeverity(e.target.value as DisruptionSeverity)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('severity') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {Object.values(DisruptionSeverity).map((value) => (
                  <option key={value} value={value}>
                    {DISRUPTION_SEVERITY_LABELS[value]}
                  </option>
                ))}
              </select>
              {getFieldError('severity') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('severity')}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="disruption-status"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Current Status
              </label>
              <select
                id="disruption-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as DisruptionStatus)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('status') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {Object.values(DisruptionStatus).map((value) => (
                  <option key={value} value={value}>
                    {DISRUPTION_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
              {getFieldError('status') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('status')}</p>
              )}
            </div>
          </div>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">
                Affected Flight(s) (FK → flights.id)
              </span>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {affectedFlightIds.length} selected
              </span>
            </div>
            <div
              className={`max-h-40 divide-y divide-slate-200 overflow-y-auto rounded-md border bg-slate-50/40 ${
                getFieldError('affectedFlightIds') ? 'border-red-500' : 'border-slate-300'
              }`}
            >
              {flights.length === 0 ? (
                <p className="px-3 py-4 text-xs text-slate-500">
                  No flights available. Add a flight first.
                </p>
              ) : (
                flights.map((flight) => {
                  const checked = affectedFlightIds.includes(flight.id);
                  return (
                    <label
                      key={flight.id}
                      className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-xs transition-colors ${
                        checked ? 'bg-blue-50/70' : 'hover:bg-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFlight(flight.id)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                        />
                        <span className="font-mono font-semibold text-slate-900">
                          {flight.flightNumber}
                        </span>
                        <span className="font-mono text-slate-500">
                          {flight.originAirport.iataCode} →{' '}
                          {flight.destinationAirport.iataCode}
                        </span>
                        <span className="font-mono text-slate-400">({flight.id})</span>
                      </span>
                      <span
                        className={`font-medium whitespace-nowrap ${getFlightStatusTextClass(
                          flight.status
                        )}`}
                      >
                        {FLIGHT_STATUS_LABELS[flight.status]}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
            {getFieldError('affectedFlightIds') && (
              <p className="mt-1 text-xs text-red-600">
                {getFieldError('affectedFlightIds')}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="disruption-root-cause"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Root Cause
            </label>
            <input
              id="disruption-root-cause"
              type="text"
              value={rootCause}
              onChange={(e) => setRootCause(e.target.value)}
              placeholder="e.g., Runway 27R closed due to debris inspection"
              className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                getFieldError('rootCause') ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {getFieldError('rootCause') && (
              <p className="mt-1 text-xs text-red-600">{getFieldError('rootCause')}</p>
            )}
          </div>

          <div>
            <label
              htmlFor="disruption-description"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Description
            </label>
            <textarea
              id="disruption-description"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Operational impact, affected sectors, and initial coordination notes..."
              className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                getFieldError('description') ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {getFieldError('description') && (
              <p className="mt-1 text-xs text-red-600">{getFieldError('description')}</p>
            )}
          </div>

          {getFieldError('updatedAt') && (
            <p className="text-xs text-red-600">{getFieldError('updatedAt')}</p>
          )}

          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={flights.length === 0}
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {editingDisruption ? 'Save Changes' : 'Create Disruption'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
