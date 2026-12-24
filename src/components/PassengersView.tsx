import { useMemo, useState } from 'react';
import { MessageSquare, Pencil, Plus, QrCode, Repeat, Search, Trash2, X } from 'lucide-react';
import {
  BOOKING_STATUS_LABELS,
  type Passenger,
  type PassengerWithBookings,
  TRAVEL_STATUS_LABELS,
} from '../db/models';
import {
  formatUtcShort,
  formatUtcTimestamp,
  getBookingStatusTextClass,
  getTravelStatusTextClass,
} from '../lib/format';

interface PassengersViewProps {
  passengers: PassengerWithBookings[];
  onAddPassenger: () => void;
  onEditPassenger: (passenger: Passenger) => void;
  onDeletePassenger: (passenger: Passenger) => void;
  onOpenBookingComms?: (bookingId: string, section: 'whatsapp' | 'qr_checkin' | 'rebooking') => void;
}

export function PassengersView({
  passengers,
  onAddPassenger,
  onEditPassenger,
  onDeletePassenger,
  onOpenBookingComms,
}: PassengersViewProps) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return passengers;
    return passengers.filter(
      (p) =>
        p.id.toLowerCase().includes(term) ||
        p.fullName.toLowerCase().includes(term) ||
        p.email.toLowerCase().includes(term) ||
        p.phoneNumber.toLowerCase().includes(term) ||
        p.identificationNumber.toLowerCase().includes(term)
    );
  }, [passengers, query]);

  const selectedPassenger = useMemo(
    () => passengers.find((p) => p.id === selectedId) ?? null,
    [passengers, selectedId]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Passengers
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Registered passenger profiles referenced by flight bookings.
          </p>
        </div>
        <button
          type="button"
          onClick={onAddPassenger}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Passenger
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by ID, name, email, phone, or passport..."
            className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>
        <p className="text-xs text-slate-500 tabular-nums">
          {filtered.length} of {passengers.length} passengers
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              {passengers.length === 0
                ? 'No passengers in the database.'
                : 'No passengers match your search.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {passengers.length === 0
                ? 'Add a passenger before creating bookings.'
                : 'Try searching with a different name, email, or ID number.'}
            </p>
            {passengers.length === 0 && (
              <button
                type="button"
                onClick={onAddPassenger}
                className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                Add First Passenger
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-5 py-2.5">Passenger ID</th>
                  <th className="px-5 py-2.5">Full Name</th>
                  <th className="px-5 py-2.5">Email</th>
                  <th className="px-5 py-2.5">Phone</th>
                  <th className="px-5 py-2.5">Passport / ID</th>
                  <th className="px-5 py-2.5 text-right">Bookings</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((passenger) => {
                  const isSelected = selectedId === passenger.id;
                  return (
                    <tr
                      key={passenger.id}
                      onClick={() =>
                        setSelectedId(isSelected ? null : passenger.id)
                      }
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-5 py-3 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        {passenger.id}
                      </td>
                      <td className="px-5 py-3 font-medium text-slate-900 whitespace-nowrap">
                        {passenger.fullName}
                      </td>
                      <td className="px-5 py-3 text-slate-700 whitespace-nowrap">
                        {passenger.email}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                        {passenger.phoneNumber}
                      </td>
                      <td className="px-5 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {passenger.identificationNumber}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {passenger.bookings.length}
                      </td>
                      <td
                        className="px-5 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditPassenger(passenger)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            aria-label={`Edit ${passenger.fullName}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePassenger(passenger)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                            aria-label={`Delete ${passenger.fullName}`}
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

      {selectedPassenger && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {selectedPassenger.fullName} · {selectedPassenger.id}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Created {formatUtcTimestamp(selectedPassenger.createdAt)} · Updated{' '}
                {formatUtcTimestamp(selectedPassenger.updatedAt)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="Close passenger details"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-5">
            <h3 className="text-xs font-semibold text-slate-700">
              Linked Bookings ({selectedPassenger.bookings.length})
            </h3>
            {selectedPassenger.bookings.length === 0 ? (
              <p className="mt-3 text-xs text-slate-500">
                No bookings currently reference this passenger.
              </p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100">
                {selectedPassenger.bookings.map((booking) => (
                  <li
                    key={booking.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-mono font-semibold text-blue-700">
                        {booking.bookingReference}
                      </span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="font-mono text-slate-700">
                        {booking.flightId}
                      </span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="font-mono text-slate-600">
                        Seat {booking.seatNumber}
                      </span>
                      <span className="mx-1.5 text-slate-400">·</span>
                      <span className="font-mono text-slate-500">
                        {formatUtcShort(booking.bookingDate)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`font-medium ${getBookingStatusTextClass(
                          booking.bookingStatus
                        )}`}
                      >
                        {BOOKING_STATUS_LABELS[booking.bookingStatus]}
                      </span>
                      <span className="text-slate-300" aria-hidden="true">
                        /
                      </span>
                      <span
                        className={`font-medium ${getTravelStatusTextClass(
                          booking.travelStatus
                        )}`}
                      >
                        {TRAVEL_STATUS_LABELS[booking.travelStatus]}
                      </span>
                      {onOpenBookingComms && (
                        <div className="ml-2 flex items-center gap-1 border-l border-slate-200 pl-2">
                          <button
                            type="button"
                            onClick={() => onOpenBookingComms(booking.id, 'qr_checkin')}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                            title="Open QR Check-In link"
                          >
                            <QrCode className="h-3 w-3" />
                            QR
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenBookingComms(booking.id, 'rebooking')}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                            title="Open Rebooking Link"
                          >
                            <Repeat className="h-3 w-3" />
                            Rebook
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenBookingComms(booking.id, 'whatsapp')}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-700"
                            title="Send WhatsApp notification"
                          >
                            <MessageSquare className="h-3 w-3" />
                            WhatsApp
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
