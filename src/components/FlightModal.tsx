import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  type Airport,
  type Flight,
  FLIGHT_STATUS_LABELS,
  FlightStatus,
  type ValidationIssue,
} from '../db/models';
import { isoToUtcInput, utcInputToIso } from '../lib/format';

interface FlightModalProps {
  isOpen: boolean;
  editingFlight: Flight | null;
  airports: Airport[];
  onClose: () => void;
  onSave: (
    payload: Partial<Flight>,
    originalId?: string
  ) => { ok: true } | { ok: false; issues: ValidationIssue[] };
}

export function FlightModal({
  isOpen,
  editingFlight,
  airports,
  onClose,
  onSave,
}: FlightModalProps) {
  const [id, setId] = useState('');
  const [flightNumber, setFlightNumber] = useState('');
  const [originAirportId, setOriginAirportId] = useState('');
  const [destinationAirportId, setDestinationAirportId] = useState('');
  const [scheduledDeparture, setScheduledDeparture] = useState('');
  const [estimatedDeparture, setEstimatedDeparture] = useState('');
  const [scheduledArrival, setScheduledArrival] = useState('');
  const [estimatedArrival, setEstimatedArrival] = useState('');
  const [status, setStatus] = useState<FlightStatus>(FlightStatus.SCHEDULED);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingFlight) {
      setId(editingFlight.id);
      setFlightNumber(editingFlight.flightNumber);
      setOriginAirportId(editingFlight.originAirportId);
      setDestinationAirportId(editingFlight.destinationAirportId);
      setScheduledDeparture(isoToUtcInput(editingFlight.scheduledDepartureTime));
      setEstimatedDeparture(isoToUtcInput(editingFlight.estimatedDepartureTime));
      setScheduledArrival(isoToUtcInput(editingFlight.scheduledArrivalTime));
      setEstimatedArrival(isoToUtcInput(editingFlight.estimatedArrivalTime));
      setStatus(editingFlight.status);
    } else {
      setId('');
      setFlightNumber('');
      setOriginAirportId(airports[0]?.id ?? '');
      setDestinationAirportId(airports[1]?.id ?? '');
      setScheduledDeparture('2026-12-22T10:00');
      setEstimatedDeparture('2026-12-22T10:00');
      setScheduledArrival('2026-12-22T14:30');
      setEstimatedArrival('2026-12-22T14:30');
      setStatus(FlightStatus.SCHEDULED);
    }
    setIssues([]);
  }, [isOpen, editingFlight, airports]);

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
        flightNumber,
        originAirportId,
        destinationAirportId,
        scheduledDepartureTime: utcInputToIso(scheduledDeparture),
        estimatedDepartureTime: utcInputToIso(estimatedDeparture),
        scheduledArrivalTime: utcInputToIso(scheduledArrival),
        estimatedArrivalTime: utcInputToIso(estimatedArrival),
        status,
      },
      editingFlight?.id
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
      aria-labelledby="flight-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="flight-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              {editingFlight ? 'Edit Flight' : 'Add Flight'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Origin and destination must reference distinct existing airports. Times are UTC.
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

        <form onSubmit={handleSubmit} className="space-y-4 px-6 py-5" noValidate>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="flight-id"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Flight ID
              </label>
              <input
                id="flight-id"
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="FLT-1009"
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
                htmlFor="flight-number"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Flight Number
              </label>
              <input
                id="flight-number"
                type="text"
                value={flightNumber}
                onChange={(e) => setFlightNumber(e.target.value.toUpperCase())}
                placeholder="AN901"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 uppercase placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('flightNumber') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('flightNumber') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('flightNumber')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="flight-status"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Flight Status
              </label>
              <select
                id="flight-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as FlightStatus)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('status') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {Object.values(FlightStatus).map((value) => (
                  <option key={value} value={value}>
                    {FLIGHT_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
              {getFieldError('status') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('status')}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="flight-origin"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Origin Airport (FK)
              </label>
              <select
                id="flight-origin"
                value={originAirportId}
                onChange={(e) => setOriginAirportId(e.target.value)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('originAirportId') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                <option value="">Select origin airport</option>
                {airports.map((airport) => (
                  <option key={airport.id} value={airport.id}>
                    {airport.iataCode} — {airport.city} ({airport.id})
                  </option>
                ))}
              </select>
              {getFieldError('originAirportId') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('originAirportId')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="flight-destination"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Destination Airport (FK)
              </label>
              <select
                id="flight-destination"
                value={destinationAirportId}
                onChange={(e) => setDestinationAirportId(e.target.value)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('destinationAirportId')
                    ? 'border-red-500'
                    : 'border-slate-300'
                }`}
              >
                <option value="">Select destination airport</option>
                {airports.map((airport) => (
                  <option key={airport.id} value={airport.id}>
                    {airport.iataCode} — {airport.city} ({airport.id})
                  </option>
                ))}
              </select>
              {getFieldError('destinationAirportId') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('destinationAirportId')}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="flight-sched-dep"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Scheduled Departure (UTC)
              </label>
              <input
                id="flight-sched-dep"
                type="datetime-local"
                value={scheduledDeparture}
                onChange={(e) => setScheduledDeparture(e.target.value)}
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('scheduledDepartureTime')
                    ? 'border-red-500'
                    : 'border-slate-300'
                }`}
              />
              {getFieldError('scheduledDepartureTime') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('scheduledDepartureTime')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="flight-est-dep"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Estimated Departure (UTC)
              </label>
              <input
                id="flight-est-dep"
                type="datetime-local"
                value={estimatedDeparture}
                onChange={(e) => setEstimatedDeparture(e.target.value)}
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('estimatedDepartureTime')
                    ? 'border-red-500'
                    : 'border-slate-300'
                }`}
              />
              {getFieldError('estimatedDepartureTime') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('estimatedDepartureTime')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="flight-sched-arr"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Scheduled Arrival (UTC)
              </label>
              <input
                id="flight-sched-arr"
                type="datetime-local"
                value={scheduledArrival}
                onChange={(e) => setScheduledArrival(e.target.value)}
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('scheduledArrivalTime')
                    ? 'border-red-500'
                    : 'border-slate-300'
                }`}
              />
              {getFieldError('scheduledArrivalTime') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('scheduledArrivalTime')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="flight-est-arr"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Estimated Arrival (UTC)
              </label>
              <input
                id="flight-est-arr"
                type="datetime-local"
                value={estimatedArrival}
                onChange={(e) => setEstimatedArrival(e.target.value)}
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('estimatedArrivalTime')
                    ? 'border-red-500'
                    : 'border-slate-300'
                }`}
              />
              {getFieldError('estimatedArrivalTime') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('estimatedArrivalTime')}
                </p>
              )}
            </div>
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
              disabled={airports.length < 2}
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {editingFlight ? 'Save Changes' : 'Create Flight'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
