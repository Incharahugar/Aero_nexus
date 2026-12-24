import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import {
  type Airport,
  type FlightWithAirports,
  type Gate,
  GATE_STATUS_LABELS,
  GateStatus,
  type ValidationIssue,
} from '../db/models';

interface GateModalProps {
  isOpen: boolean;
  editingGate: Gate | null;
  airports: Airport[];
  flights: FlightWithAirports[];
  onClose: () => void;
  onSave: (
    payload: Partial<Gate>,
    originalId?: string
  ) => { ok: true } | { ok: false; issues: ValidationIssue[] };
}

export function GateModal({
  isOpen,
  editingGate,
  airports,
  flights,
  onClose,
  onSave,
}: GateModalProps) {
  const [id, setId] = useState('');
  const [airportId, setAirportId] = useState('');
  const [terminal, setTerminal] = useState('');
  const [gateCode, setGateCode] = useState('');
  const [status, setStatus] = useState<GateStatus>(GateStatus.AVAILABLE);
  const [assignedFlightId, setAssignedFlightId] = useState('');
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingGate) {
      setId(editingGate.id);
      setAirportId(editingGate.airportId);
      setTerminal(editingGate.terminal);
      setGateCode(editingGate.gateCode);
      setStatus(editingGate.status);
      setAssignedFlightId(editingGate.assignedFlightId ?? '');
    } else {
      setId('');
      setAirportId(airports[0]?.id ?? '');
      setTerminal('');
      setGateCode('');
      setStatus(GateStatus.AVAILABLE);
      setAssignedFlightId('');
    }
    setIssues([]);
  }, [isOpen, editingGate, airports]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const compatibleFlights = useMemo(
    () =>
      flights.filter(
        (f) => f.originAirportId === airportId || f.destinationAirportId === airportId
      ),
    [flights, airportId]
  );

  if (!isOpen) return null;

  const getFieldError = (field: string) =>
    issues.find((issue) => issue.field === field)?.message;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const result = onSave(
      {
        id,
        airportId,
        terminal,
        gateCode,
        status,
        assignedFlightId: assignedFlightId.trim() ? assignedFlightId : null,
      },
      editingGate?.id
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
      aria-labelledby="gate-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="gate-modal-title" className="text-base font-semibold text-slate-900">
              {editingGate ? 'Edit Gate' : 'Add Gate'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Gate code must be unique per airport. Assigned flight is optional.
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
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="gate-id" className="mb-1.5 block text-xs font-medium text-slate-700">
                Gate ID
              </label>
              <input
                id="gate-id"
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="GTE-JFK-B14"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('id') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('id') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('id')}</p>
              )}
            </div>

            <div>
              <label htmlFor="gate-airport" className="mb-1.5 block text-xs font-medium text-slate-700">
                Airport (FK)
              </label>
              <select
                id="gate-airport"
                value={airportId}
                onChange={(e) => {
                  setAirportId(e.target.value);
                  setAssignedFlightId('');
                }}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('airportId') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                <option value="">Select airport</option>
                {airports.map((airport) => (
                  <option key={airport.id} value={airport.id}>
                    {airport.iataCode} — {airport.city} ({airport.id})
                  </option>
                ))}
              </select>
              {getFieldError('airportId') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('airportId')}</p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="gate-terminal" className="mb-1.5 block text-xs font-medium text-slate-700">
                Terminal
              </label>
              <input
                id="gate-terminal"
                type="text"
                value={terminal}
                onChange={(e) => setTerminal(e.target.value)}
                placeholder="Terminal 4"
                className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('terminal') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('terminal') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('terminal')}</p>
              )}
            </div>

            <div>
              <label htmlFor="gate-code" className="mb-1.5 block text-xs font-medium text-slate-700">
                Gate Code
              </label>
              <input
                id="gate-code"
                type="text"
                value={gateCode}
                onChange={(e) => setGateCode(e.target.value.toUpperCase())}
                placeholder="B14"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 uppercase placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('gateCode') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('gateCode') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('gateCode')}</p>
              )}
            </div>

            <div>
              <label htmlFor="gate-status" className="mb-1.5 block text-xs font-medium text-slate-700">
                Status
              </label>
              <select
                id="gate-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as GateStatus)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('status') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {Object.values(GateStatus).map((value) => (
                  <option key={value} value={value}>
                    {GATE_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
              {getFieldError('status') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('status')}</p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="gate-flight" className="mb-1.5 block text-xs font-medium text-slate-700">
              Assigned Flight (Optional FK)
            </label>
            <select
              id="gate-flight"
              value={assignedFlightId}
              onChange={(e) => setAssignedFlightId(e.target.value)}
              className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                getFieldError('assignedFlightId') ? 'border-red-500' : 'border-slate-300'
              }`}
            >
              <option value="">Unassigned</option>
              {compatibleFlights.map((flight) => (
                <option key={flight.id} value={flight.id}>
                  {flight.flightNumber} · {flight.originAirport.iataCode} →{' '}
                  {flight.destinationAirport.iataCode} ({flight.id})
                </option>
              ))}
            </select>
            {getFieldError('assignedFlightId') && (
              <p className="mt-1 text-xs text-red-600">{getFieldError('assignedFlightId')}</p>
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
              disabled={airports.length === 0}
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {editingGate ? 'Save Changes' : 'Create Gate'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
