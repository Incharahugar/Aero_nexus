import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  type Disruption,
  DISRUPTION_STATUS_LABELS,
  DISRUPTION_TYPE_LABELS,
  DisruptionStatus,
  type FlightWithAirports,
  type OperationalHistory,
  type ValidationIssue,
} from '../db/models';
import { isoToUtcInput, utcInputToIso } from '../lib/format';

interface OperationalHistoryModalProps {
  isOpen: boolean;
  editingEntry: OperationalHistory | null;
  defaultDisruptionId?: string;
  disruptions: Disruption[];
  flights: FlightWithAirports[];
  onClose: () => void;
  onSave: (
    payload: Partial<OperationalHistory>,
    originalId?: string
  ) => { ok: true } | { ok: false; issues: ValidationIssue[] };
}

const STATUS_SUGGESTIONS = Object.values(DisruptionStatus);

export function OperationalHistoryModal({
  isOpen,
  editingEntry,
  defaultDisruptionId,
  disruptions,
  flights,
  onClose,
  onSave,
}: OperationalHistoryModalProps) {
  const [id, setId] = useState('');
  const [disruptionId, setDisruptionId] = useState('');
  const [flightId, setFlightId] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [actionTaken, setActionTaken] = useState('');
  const [previousStatus, setPreviousStatus] = useState('');
  const [newStatus, setNewStatus] = useState<string>(DisruptionStatus.INVESTIGATING);
  const [timestamp, setTimestamp] = useState('');
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingEntry) {
      setId(editingEntry.id);
      setDisruptionId(editingEntry.disruptionId);
      setFlightId(editingEntry.flightId);
      setEventDescription(editingEntry.eventDescription);
      setActionTaken(editingEntry.actionTaken);
      setPreviousStatus(editingEntry.previousStatus ?? '');
      setNewStatus(editingEntry.newStatus);
      setTimestamp(isoToUtcInput(editingEntry.timestamp));
    } else {
      const initialDisruption =
        disruptions.find((d) => d.id === defaultDisruptionId) ?? disruptions[0];
      setId('');
      setDisruptionId(initialDisruption?.id ?? '');
      setFlightId(initialDisruption?.affectedFlightIds[0] ?? flights[0]?.id ?? '');
      setEventDescription('');
      setActionTaken('');
      setPreviousStatus(initialDisruption?.status ?? '');
      setNewStatus(DisruptionStatus.INVESTIGATING);
      setTimestamp(isoToUtcInput(new Date().toISOString()));
    }
    setIssues([]);
  }, [isOpen, editingEntry, defaultDisruptionId, disruptions, flights]);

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

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const result = onSave(
      {
        id,
        disruptionId,
        flightId,
        eventDescription,
        actionTaken,
        previousStatus: previousStatus.trim() ? previousStatus.trim() : null,
        newStatus,
        timestamp: utcInputToIso(timestamp) || new Date().toISOString(),
      },
      editingEntry?.id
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
      aria-labelledby="history-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="history-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              {editingEntry ? 'Edit History Entry' : 'Log Operational History'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Record status transitions and actions linked to a disruption and flight.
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
                htmlFor="his-id"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                History ID
              </label>
              <input
                id="his-id"
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="HIS-8007"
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
                htmlFor="his-timestamp"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Event Timestamp (UTC)
              </label>
              <input
                id="his-timestamp"
                type="datetime-local"
                value={timestamp}
                onChange={(e) => setTimestamp(e.target.value)}
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('timestamp') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('timestamp') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('timestamp')}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="his-disruption"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Associated Disruption (FK)
              </label>
              <select
                id="his-disruption"
                value={disruptionId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setDisruptionId(nextId);
                  const found = disruptions.find((d) => d.id === nextId);
                  if (found?.affectedFlightIds[0]) {
                    setFlightId(found.affectedFlightIds[0]);
                  }
                }}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('disruptionId') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                <option value="">Select disruption</option>
                {disruptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.id} — {DISRUPTION_TYPE_LABELS[item.disruptionType]}
                  </option>
                ))}
              </select>
              {getFieldError('disruptionId') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('disruptionId')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="his-flight"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Associated Flight (FK)
              </label>
              <select
                id="his-flight"
                value={flightId}
                onChange={(e) => setFlightId(e.target.value)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('flightId') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                <option value="">Select flight</option>
                {flights.map((flight) => (
                  <option key={flight.id} value={flight.id}>
                    {flight.flightNumber} · {flight.originAirport.iataCode} →{' '}
                    {flight.destinationAirport.iataCode} ({flight.id})
                  </option>
                ))}
              </select>
              {getFieldError('flightId') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('flightId')}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="his-prev-status"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Previous Status (optional)
              </label>
              <select
                id="his-prev-status"
                value={previousStatus}
                onChange={(e) => setPreviousStatus(e.target.value)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('previousStatus') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                <option value="">None (Initial Event)</option>
                {STATUS_SUGGESTIONS.map((value) => (
                  <option key={value} value={value}>
                    {DISRUPTION_STATUS_LABELS[value]} ({value})
                  </option>
                ))}
              </select>
              {getFieldError('previousStatus') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('previousStatus')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="his-new-status"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                New Status
              </label>
              <select
                id="his-new-status"
                value={newStatus}
                onChange={(e) => setNewStatus(e.target.value)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('newStatus') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {STATUS_SUGGESTIONS.map((value) => (
                  <option key={value} value={value}>
                    {DISRUPTION_STATUS_LABELS[value]} ({value})
                  </option>
                ))}
              </select>
              {getFieldError('newStatus') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('newStatus')}</p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="his-event"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Event Description
            </label>
            <textarea
              id="his-event"
              rows={2}
              value={eventDescription}
              onChange={(e) => setEventDescription(e.target.value)}
              placeholder="Describe the operational event or status transition..."
              className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                getFieldError('eventDescription') ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {getFieldError('eventDescription') && (
              <p className="mt-1 text-xs text-red-600">
                {getFieldError('eventDescription')}
              </p>
            )}
          </div>

          <div>
            <label
              htmlFor="his-action"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Action Taken
            </label>
            <textarea
              id="his-action"
              rows={2}
              value={actionTaken}
              onChange={(e) => setActionTaken(e.target.value)}
              placeholder="Describe the operational action executed..."
              className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                getFieldError('actionTaken') ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {getFieldError('actionTaken') && (
              <p className="mt-1 text-xs text-red-600">{getFieldError('actionTaken')}</p>
            )}
          </div>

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
              disabled={disruptions.length === 0 || flights.length === 0}
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {editingEntry ? 'Save Changes' : 'Log Entry'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
