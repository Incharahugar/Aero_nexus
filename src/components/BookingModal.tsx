import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import {
  type Booking,
  BOOKING_STATUS_LABELS,
  BookingStatus,
  type FlightWithAirports,
  type Passenger,
  TRAVEL_STATUS_LABELS,
  TravelStatus,
  type ValidationIssue,
} from '../db/models';
import { isoToUtcInput, utcInputToIso } from '../lib/format';

interface BookingModalProps {
  isOpen: boolean;
  editingBooking: Booking | null;
  passengers: Passenger[];
  flights: FlightWithAirports[];
  onClose: () => void;
  onSave: (
    payload: Partial<Booking>,
    originalId?: string
  ) => { ok: true } | { ok: false; issues: ValidationIssue[] };
}

export function BookingModal({
  isOpen,
  editingBooking,
  passengers,
  flights,
  onClose,
  onSave,
}: BookingModalProps) {
  const [id, setId] = useState('');
  const [bookingReference, setBookingReference] = useState('');
  const [passengerId, setPassengerId] = useState('');
  const [flightId, setFlightId] = useState('');
  const [bookingDate, setBookingDate] = useState('');
  const [seatNumber, setSeatNumber] = useState('');
  const [bookingStatus, setBookingStatus] = useState<BookingStatus>(
    BookingStatus.CONFIRMED
  );
  const [travelStatus, setTravelStatus] = useState<TravelStatus>(
    TravelStatus.UPCOMING
  );
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingBooking) {
      setId(editingBooking.id);
      setBookingReference(editingBooking.bookingReference);
      setPassengerId(editingBooking.passengerId);
      setFlightId(editingBooking.flightId);
      setBookingDate(isoToUtcInput(editingBooking.bookingDate));
      setSeatNumber(editingBooking.seatNumber);
      setBookingStatus(editingBooking.bookingStatus);
      setTravelStatus(editingBooking.travelStatus);
    } else {
      setId('');
      setBookingReference('');
      setPassengerId(passengers[0]?.id ?? '');
      setFlightId(flights[0]?.id ?? '');
      setBookingDate('2026-12-21T05:15');
      setSeatNumber('');
      setBookingStatus(BookingStatus.CONFIRMED);
      setTravelStatus(TravelStatus.UPCOMING);
    }
    setIssues([]);
  }, [isOpen, editingBooking, passengers, flights]);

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
        bookingReference,
        passengerId,
        flightId,
        bookingDate: utcInputToIso(bookingDate),
        seatNumber,
        bookingStatus,
        travelStatus,
      },
      editingBooking?.id
    );
    if (result.ok) {
      onClose();
    } else {
      setIssues(result.issues);
    }
  };

  const canSubmit = passengers.length > 0 && flights.length > 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/35 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="booking-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="booking-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              {editingBooking ? 'Edit Booking' : 'Add Booking'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Each booking references an existing passenger and flight with a unique 6-character PNR reference.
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
                htmlFor="booking-id"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Booking ID
              </label>
              <input
                id="booking-id"
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="BKG-3009"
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
                htmlFor="booking-reference"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Booking Reference
              </label>
              <input
                id="booking-reference"
                type="text"
                maxLength={6}
                value={bookingReference}
                onChange={(e) => setBookingReference(e.target.value.toUpperCase())}
                placeholder="ANX5Q8"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 uppercase placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('bookingReference')
                    ? 'border-red-500'
                    : 'border-slate-300'
                }`}
              />
              {getFieldError('bookingReference') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('bookingReference')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="booking-seat"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Seat Number
              </label>
              <input
                id="booking-seat"
                type="text"
                maxLength={4}
                value={seatNumber}
                onChange={(e) => setSeatNumber(e.target.value.toUpperCase())}
                placeholder="15B"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 uppercase placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('seatNumber') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('seatNumber') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('seatNumber')}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="booking-passenger"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Passenger (FK)
              </label>
              <select
                id="booking-passenger"
                value={passengerId}
                onChange={(e) => setPassengerId(e.target.value)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('passengerId') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                <option value="">Select passenger</option>
                {passengers.map((passenger) => (
                  <option key={passenger.id} value={passenger.id}>
                    {passenger.fullName} ({passenger.id})
                  </option>
                ))}
              </select>
              {getFieldError('passengerId') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('passengerId')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="booking-flight"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Flight (FK)
              </label>
              <select
                id="booking-flight"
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

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="booking-date"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Booking Date (UTC)
              </label>
              <input
                id="booking-date"
                type="datetime-local"
                value={bookingDate}
                onChange={(e) => setBookingDate(e.target.value)}
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('bookingDate') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('bookingDate') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('bookingDate')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="booking-status"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Booking Status
              </label>
              <select
                id="booking-status"
                value={bookingStatus}
                onChange={(e) => setBookingStatus(e.target.value as BookingStatus)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('bookingStatus') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {Object.values(BookingStatus).map((value) => (
                  <option key={value} value={value}>
                    {BOOKING_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
              {getFieldError('bookingStatus') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('bookingStatus')}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="travel-status"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Travel Status
              </label>
              <select
                id="travel-status"
                value={travelStatus}
                onChange={(e) => setTravelStatus(e.target.value as TravelStatus)}
                className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('travelStatus') ? 'border-red-500' : 'border-slate-300'
                }`}
              >
                {Object.values(TravelStatus).map((value) => (
                  <option key={value} value={value}>
                    {TRAVEL_STATUS_LABELS[value]}
                  </option>
                ))}
              </select>
              {getFieldError('travelStatus') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('travelStatus')}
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
              disabled={!canSubmit}
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {editingBooking ? 'Save Changes' : 'Create Booking'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
