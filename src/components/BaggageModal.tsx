import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  type Baggage,
  BAGGAGE_STATUS_LABELS,
  BAGGAGE_TYPE_LABELS,
  BaggageStatus,
  BaggageType,
  type BookingWithRelations,
  type ValidationIssue,
} from '../db/models';

interface BaggageModalProps {
  isOpen: boolean;
  editingBaggage: Baggage | null;
  bookings: BookingWithRelations[];
  onClose: () => void;
  onSave: (
    payload: Partial<Baggage>,
    originalId?: string
  ) => { ok: true } | { ok: false; issues: ValidationIssue[] };
}

export function BaggageModal({
  isOpen,
  editingBaggage,
  bookings,
  onClose,
  onSave,
}: BaggageModalProps) {
  const [id, setId] = useState('');
  const [tagNumber, setTagNumber] = useState('');
  const [bookingId, setBookingId] = useState('');
  const [weightKg, setWeightKg] = useState('18.0');
  const [baggageType, setBaggageType] = useState<BaggageType>(BaggageType.CHECKED);
  const [status, setStatus] = useState<BaggageStatus>(BaggageStatus.CHECKED_IN);
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingBaggage) {
      setId(editingBaggage.id);
      setTagNumber(editingBaggage.tagNumber);
      setBookingId(editingBaggage.bookingId);
      setWeightKg(String(editingBaggage.weightKg));
      setBaggageType(editingBaggage.baggageType);
      setStatus(editingBaggage.status);
    } else {
      setId('');
      setTagNumber('');
      setBookingId(bookings[0]?.id ?? '');
      setWeightKg('18.0');
      setBaggageType(BaggageType.CHECKED);
      setStatus(BaggageStatus.CHECKED_IN);
    }
    setIssues([]);
  }, [isOpen, editingBaggage, bookings]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const selectedBooking = bookings.find((b) => b.id === bookingId) ?? null;

  const getFieldError = (field: string) =>
    issues.find((issue) => issue.field === field)?.message;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const result = onSave(
      {
        id,
        tagNumber,
        bookingId,
        passengerId: selectedBooking?.passengerId ?? '',
        flightId: selectedBooking?.flightId ?? '',
        weightKg: Number.parseFloat(weightKg),
        baggageType,
        status,
      },
      editingBaggage?.id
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
      aria-labelledby="baggage-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="baggage-modal-title" className="text-base font-semibold text-slate-900">
              {editingBaggage ? 'Edit Baggage' : 'Add Baggage'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Baggage inherits passenger and flight references directly from the selected booking.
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
              <label htmlFor="baggage-id" className="mb-1.5 block text-xs font-medium text-slate-700">
                Baggage ID
              </label>
              <input
                id="baggage-id"
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="BAG-4007"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('id') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('id') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('id')}</p>
              )}
            </div>

            <div>
              <label htmlFor="baggage-tag" className="mb-1.5 block text-xs font-medium text-slate-700">
                Tag Number
              </label>
              <input
                id="baggage-tag"
                type="text"
                value={tagNumber}
                onChange={(e) => setTagNumber(e.target.value.toUpperCase())}
                placeholder="ANX-884070"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 uppercase placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('tagNumber') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('tagNumber') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('tagNumber')}</p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="baggage-booking" className="mb-1.5 block text-xs font-medium text-slate-700">
              Booking (FK)
            </label>
            <select
              id="baggage-booking"
              value={bookingId}
              onChange={(e) => setBookingId(e.target.value)}
              className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                getFieldError('bookingId') ? 'border-red-500' : 'border-slate-300'
              }`}
            >
              <option value="">Select booking</option>
              {bookings.map((booking) => (
                <option key={booking.id} value={booking.id}>
                  {booking.bookingReference} — {booking.passenger.fullName} ·{' '}
                  {booking.flight.flightNumber} ({booking.id})
                </option>
              ))}
            </select>
            {getFieldError('bookingId') && (
              <p className="mt-1 text-xs text-red-600">{getFieldError('bookingId')}</p>
            )}
            {selectedBooking && (
              <p className="mt-1.5 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
                Linked Passenger:{' '}
                <span className="font-mono text-slate-800">{selectedBooking.passengerId}</span>
                {' · '}Linked Flight:{' '}
                <span className="font-mono text-slate-800">{selectedBooking.flightId}</span>
              </p>
            )}
            {(getFieldError('passengerId') || getFieldError('flightId')) && (
              <p className="mt-1 text-xs text-red-600">
                {getFieldError('passengerId') ?? getFieldError('flightId')}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="baggage-weight" className="mb-1.5 block text-xs font-medium text-slate-700">
                Weight (kg)
              </label>
              <input
                id="baggage-weight"
                type="number"
                step="0.1"
                min="0.1"
                max="100"
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('weightKg') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('weightKg') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('weightKg')}</p>
              )}
            </div>

            <div>
              <label htmlFor="baggage-type" className="mb-1.5 block text-xs font-medium text-slate-700">
                Type
              </label>
              <select
                id="baggage-type"
                value={baggageType}
                onChange={(e) => setBaggageType(e.target.value as BaggageType)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('baggageType') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {Object.values(BaggageType).map((value) => (
                  <option key={value} value={value}>
                    {BAGGAGE_TYPE_LABELS[value]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="baggage-status" className="mb-1.5 block text-xs font-medium text-slate-700">
                Status
              </label>
              <select
                id="baggage-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as BaggageStatus)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('status') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {Object.values(BaggageStatus).map((value) => (
                  <option key={value} value={value}>
                    {BAGGAGE_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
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
              disabled={bookings.length === 0}
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {editingBaggage ? 'Save Changes' : 'Create Baggage'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
