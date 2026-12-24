import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  type Airport,
  type Crew,
  CREW_ROLE_LABELS,
  CREW_STATUS_LABELS,
  CrewRole,
  CrewStatus,
  type FlightWithAirports,
  type ValidationIssue,
} from '../db/models';

interface CrewModalProps {
  isOpen: boolean;
  editingCrew: Crew | null;
  airports: Airport[];
  flights: FlightWithAirports[];
  onClose: () => void;
  onSave: (
    payload: Partial<Crew>,
    originalId?: string
  ) => { ok: true } | { ok: false; issues: ValidationIssue[] };
}

export function CrewModal({
  isOpen,
  editingCrew,
  airports,
  flights,
  onClose,
  onSave,
}: CrewModalProps) {
  const [id, setId] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<CrewRole>(CrewRole.FLIGHT_ATTENDANT);
  const [baseAirportId, setBaseAirportId] = useState('');
  const [assignedFlightId, setAssignedFlightId] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [status, setStatus] = useState<CrewStatus>(CrewStatus.ACTIVE);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingCrew) {
      setId(editingCrew.id);
      setEmployeeCode(editingCrew.employeeCode);
      setFullName(editingCrew.fullName);
      setRole(editingCrew.role);
      setBaseAirportId(editingCrew.baseAirportId);
      setAssignedFlightId(editingCrew.assignedFlightId ?? '');
      setEmail(editingCrew.email);
      setPhoneNumber(editingCrew.phoneNumber);
      setStatus(editingCrew.status);
    } else {
      setId('');
      setEmployeeCode('');
      setFullName('');
      setRole(CrewRole.FLIGHT_ATTENDANT);
      setBaseAirportId(airports[0]?.id ?? '');
      setAssignedFlightId('');
      setEmail('');
      setPhoneNumber('');
      setStatus(CrewStatus.ACTIVE);
    }
    setIssues([]);
  }, [isOpen, editingCrew, airports]);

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
        employeeCode,
        fullName,
        role,
        baseAirportId,
        assignedFlightId: assignedFlightId.trim() ? assignedFlightId : null,
        email,
        phoneNumber,
        status,
      },
      editingCrew?.id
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
      aria-labelledby="crew-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="crew-modal-title" className="text-base font-semibold text-slate-900">
              {editingCrew ? 'Edit Crew Member' : 'Add Crew Member'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Crew ID, employee code, and email must be unique. Assigned flight is optional.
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
              <label htmlFor="crew-id" className="mb-1.5 block text-xs font-medium text-slate-700">
                Crew ID
              </label>
              <input
                id="crew-id"
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="CRW-5007"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('id') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('id') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('id')}</p>
              )}
            </div>

            <div>
              <label htmlFor="crew-employee" className="mb-1.5 block text-xs font-medium text-slate-700">
                Employee Code
              </label>
              <input
                id="crew-employee"
                type="text"
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value.toUpperCase())}
                placeholder="EMP-3310"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 uppercase placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('employeeCode') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('employeeCode') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('employeeCode')}</p>
              )}
            </div>

            <div>
              <label htmlFor="crew-status" className="mb-1.5 block text-xs font-medium text-slate-700">
                Status
              </label>
              <select
                id="crew-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as CrewStatus)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              >
                {Object.values(CrewStatus).map((value) => (
                  <option key={value} value={value}>
                    {CREW_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="crew-name" className="mb-1.5 block text-xs font-medium text-slate-700">
                Full Name
              </label>
              <input
                id="crew-name"
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Capt. David Morales"
                className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('fullName') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('fullName') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('fullName')}</p>
              )}
            </div>

            <div>
              <label htmlFor="crew-role" className="mb-1.5 block text-xs font-medium text-slate-700">
                Role
              </label>
              <select
                id="crew-role"
                value={role}
                onChange={(e) => setRole(e.target.value as CrewRole)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
              >
                {Object.values(CrewRole).map((value) => (
                  <option key={value} value={value}>
                    {CREW_ROLE_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="crew-base" className="mb-1.5 block text-xs font-medium text-slate-700">
                Base Airport (FK)
              </label>
              <select
                id="crew-base"
                value={baseAirportId}
                onChange={(e) => setBaseAirportId(e.target.value)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('baseAirportId') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                <option value="">Select base airport</option>
                {airports.map((airport) => (
                  <option key={airport.id} value={airport.id}>
                    {airport.iataCode} — {airport.city} ({airport.id})
                  </option>
                ))}
              </select>
              {getFieldError('baseAirportId') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('baseAirportId')}</p>
              )}
            </div>

            <div>
              <label htmlFor="crew-flight" className="mb-1.5 block text-xs font-medium text-slate-700">
                Assigned Flight (Optional FK)
              </label>
              <select
                id="crew-flight"
                value={assignedFlightId}
                onChange={(e) => setAssignedFlightId(e.target.value)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('assignedFlightId') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                <option value="">Unassigned</option>
                {flights.map((flight) => (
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
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="crew-email" className="mb-1.5 block text-xs font-medium text-slate-700">
                Work Email
              </label>
              <input
                id="crew-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="david.morales@aeronexus.aero"
                className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('email') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('email') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('email')}</p>
              )}
            </div>

            <div>
              <label htmlFor="crew-phone" className="mb-1.5 block text-xs font-medium text-slate-700">
                Phone Number
              </label>
              <input
                id="crew-phone"
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+1 212 555 0299"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('phoneNumber') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('phoneNumber') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('phoneNumber')}</p>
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
              disabled={airports.length === 0}
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {editingCrew ? 'Save Changes' : 'Create Crew Member'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
