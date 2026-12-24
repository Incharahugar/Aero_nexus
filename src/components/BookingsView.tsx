import { useMemo, useState } from 'react';
import { MessageSquare, Pencil, Plus, QrCode, Repeat, Search, Trash2, X } from 'lucide-react';
import {
  type Booking,
  BOOKING_STATUS_LABELS,
  BookingStatus,
  type BookingWithRelations,
  TRAVEL_STATUS_LABELS,
} from '../db/models';
import {
  formatUtcShort,
  formatUtcTimestamp,
  getBookingStatusTextClass,
  getTravelStatusTextClass,
} from '../lib/format';

interface BookingsViewProps {
  bookings: BookingWithRelations[];
  passengerCount: number;
  flightCount: number;
  onAddBooking: () => void;
  onEditBooking: (booking: Booking) => void;
  onDeleteBooking: (booking: Booking) => void;
  onOpenBookingComms?: (bookingId: string, section: 'whatsapp' | 'qr_checkin' | 'rebooking') => void;
}

export function BookingsView({
  bookings,
  passengerCount,
  flightCount,
  onAddBooking,
  onEditBooking,
  onDeleteBooking,
  onOpenBookingComms,
}: BookingsViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | BookingStatus>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return bookings.filter((booking) => {
      if (statusFilter !== 'ALL' && booking.bookingStatus !== statusFilter) {
        return false;
      }
      if (!term) return true;
      return (
        booking.id.toLowerCase().includes(term) ||
        booking.bookingReference.toLowerCase().includes(term) ||
        booking.seatNumber.toLowerCase().includes(term) ||
        booking.passenger.fullName.toLowerCase().includes(term) ||
        booking.passenger.email.toLowerCase().includes(term) ||
        booking.flight.flightNumber.toLowerCase().includes(term) ||
        booking.flight.originAirport.iataCode.toLowerCase().includes(term) ||
        booking.flight.destinationAirport.iataCode.toLowerCase().includes(term)
      );
    });
  }, [bookings, query, statusFilter]);

  const selectedBooking = useMemo(
    () => bookings.find((b) => b.id === selectedId) ?? null,
    [bookings, selectedId]
  );

  const canCreate = passengerCount > 0 && flightCount > 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Bookings
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Reservations connecting existing passengers to scheduled flights with seat, booking status, and travel status tracking.
          </p>
        </div>
        <button
          type="button"
          onClick={onAddBooking}
          disabled={!canCreate}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Booking
        </button>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search reference, ID, passenger, flight, or seat..."
            className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-0.5 overflow-x-auto rounded-md border border-slate-200 bg-slate-100 p-0.5"
            role="tablist"
            aria-label="Filter bookings by booking status"
          >
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'ALL'}
              onClick={() => setStatusFilter('ALL')}
              className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === 'ALL'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All
            </button>
            {Object.values(BookingStatus).map((status) => (
              <button
                key={status}
                type="button"
                role="tab"
                aria-selected={statusFilter === status}
                onClick={() => setStatusFilter(status)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === status
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {BOOKING_STATUS_LABELS[status]}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {filtered.length} of {bookings.length}
          </span>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              {bookings.length === 0
                ? 'No bookings in the database.'
                : 'No bookings match your current filters.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {bookings.length === 0
                ? 'Create a booking linking an existing passenger and flight.'
                : 'Clear your search query or change the booking status filter.'}
            </p>
            {bookings.length === 0 && canCreate && (
              <button
                type="button"
                onClick={onAddBooking}
                className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                Add First Booking
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Reference</th>
                  <th className="px-4 py-2.5">Passenger</th>
                  <th className="px-4 py-2.5">Flight &amp; Route</th>
                  <th className="px-4 py-2.5">Seat</th>
                  <th className="px-4 py-2.5">Booked</th>
                  <th className="px-4 py-2.5">Booking Status</th>
                  <th className="px-4 py-2.5">Travel Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((booking) => {
                  const isSelected = selectedId === booking.id;
                  return (
                    <tr
                      key={booking.id}
                      onClick={() =>
                        setSelectedId(isSelected ? null : booking.id)
                      }
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono text-sm font-semibold text-blue-700">
                          {booking.bookingReference}
                        </div>
                        <div className="font-mono text-xs text-slate-500">
                          {booking.id}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900">
                          {booking.passenger.fullName}
                        </div>
                        <div className="font-mono text-xs text-slate-500">
                          {booking.passengerId}
                        </div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono text-sm font-medium text-slate-900">
                          {booking.flight.flightNumber}{' '}
                          <span className="font-normal text-slate-500">
                            {booking.flight.originAirport.iataCode} →{' '}
                            {booking.flight.destinationAirport.iataCode}
                          </span>
                        </div>
                        <div className="font-mono text-xs text-slate-500">
                          {booking.flightId}
                        </div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        {booking.seatNumber}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatUtcShort(booking.bookingDate)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${getBookingStatusTextClass(
                            booking.bookingStatus
                          )}`}
                        >
                          {BOOKING_STATUS_LABELS[booking.bookingStatus]}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${getTravelStatusTextClass(
                            booking.travelStatus
                          )}`}
                        >
                          {TRAVEL_STATUS_LABELS[booking.travelStatus]}
                        </span>
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditBooking(booking)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            aria-label={`Edit ${booking.bookingReference}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteBooking(booking)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                            aria-label={`Delete ${booking.bookingReference}`}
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

      {selectedBooking && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Booking {selectedBooking.bookingReference} · {selectedBooking.id}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Resolved foreign-key references for passenger, flight, and route airports.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="Close booking details"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-2 md:divide-x md:divide-y-0">
            <div className="space-y-3 p-5">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  Passenger Reference
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {selectedBooking.passenger.fullName}
                </p>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  {selectedBooking.passengerId} · {selectedBooking.passenger.email}
                </p>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  ID: {selectedBooking.passenger.identificationNumber} ·{' '}
                  {selectedBooking.passenger.phoneNumber}
                </p>
              </div>
              <div className="border-t border-slate-100 pt-3">
                <p className="text-xs font-medium text-slate-500">
                  Flight Reference
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {selectedBooking.flight.flightNumber} ·{' '}
                  {selectedBooking.flight.originAirport.iataCode} →{' '}
                  {selectedBooking.flight.destinationAirport.iataCode}
                </p>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  {selectedBooking.flightId} ·{' '}
                  {selectedBooking.flight.originAirport.city} to{' '}
                  {selectedBooking.flight.destinationAirport.city}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 p-5 text-xs">
              <div>
                <p className="text-slate-500">Seat Number</p>
                <p className="mt-1 font-mono text-sm font-medium text-slate-900">
                  {selectedBooking.seatNumber}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Booking Date</p>
                <p className="mt-1 font-mono text-slate-900 tabular-nums">
                  {formatUtcTimestamp(selectedBooking.bookingDate)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Booking Status</p>
                <p
                  className={`mt-1 font-medium ${getBookingStatusTextClass(
                    selectedBooking.bookingStatus
                  )}`}
                >
                  {BOOKING_STATUS_LABELS[selectedBooking.bookingStatus]}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Travel Status</p>
                <p
                  className={`mt-1 font-medium ${getTravelStatusTextClass(
                    selectedBooking.travelStatus
                  )}`}
                >
                  {TRAVEL_STATUS_LABELS[selectedBooking.travelStatus]}
                </p>
              </div>
              <div className="col-span-2 border-t border-slate-100 pt-3 font-mono text-slate-500">
                Created {formatUtcTimestamp(selectedBooking.createdAt)} · Updated{' '}
                {formatUtcTimestamp(selectedBooking.updatedAt)}
              </div>
              {onOpenBookingComms && (
                <div className="col-span-2 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                  <button
                    type="button"
                    onClick={() => onOpenBookingComms(selectedBooking.id, 'qr_checkin')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    QR Check-In
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenBookingComms(selectedBooking.id, 'rebooking')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100"
                  >
                    <Repeat className="h-3.5 w-3.5" />
                    Rebooking Link
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenBookingComms(selectedBooking.id, 'whatsapp')}
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Send WhatsApp
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
