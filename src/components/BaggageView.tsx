import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import {
  type Baggage,
  BAGGAGE_STATUS_LABELS,
  BAGGAGE_TYPE_LABELS,
  BaggageStatus,
  type BaggageWithRelations,
} from '../db/models';
import { formatUtcTimestamp, getBaggageStatusTextClass } from '../lib/format';

interface BaggageViewProps {
  baggage: BaggageWithRelations[];
  bookingCount: number;
  onAddBaggage: () => void;
  onEditBaggage: (item: Baggage) => void;
  onDeleteBaggage: (item: Baggage) => void;
}

export function BaggageView({
  baggage,
  bookingCount,
  onAddBaggage,
  onEditBaggage,
  onDeleteBaggage,
}: BaggageViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | BaggageStatus>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return baggage.filter((item) => {
      if (statusFilter !== 'ALL' && item.status !== statusFilter) return false;
      if (!term) return true;
      return (
        item.id.toLowerCase().includes(term) ||
        item.tagNumber.toLowerCase().includes(term) ||
        item.booking.bookingReference.toLowerCase().includes(term) ||
        item.passenger.fullName.toLowerCase().includes(term) ||
        item.flight.flightNumber.toLowerCase().includes(term) ||
        item.baggageType.toLowerCase().includes(term)
      );
    });
  }, [baggage, query, statusFilter]);

  const selectedItem = useMemo(
    () => baggage.find((b) => b.id === selectedId) ?? null,
    [baggage, selectedId]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Baggage</h1>
          <p className="mt-1 text-sm text-slate-600">
            Tracked baggage records linked to existing bookings, passengers, and flights.
          </p>
        </div>
        <button
          type="button"
          onClick={onAddBaggage}
          disabled={bookingCount === 0}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Baggage
        </button>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tag, ID, booking ref, passenger, or flight..."
            className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter baggage by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | BaggageStatus)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          >
            <option value="ALL">All Statuses</option>
            {Object.values(BaggageStatus).map((status) => (
              <option key={status} value={status}>
                {BAGGAGE_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {filtered.length} of {baggage.length}
          </span>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              {baggage.length === 0
                ? 'No baggage records in the database.'
                : 'No baggage records match your current filters.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {baggage.length === 0
                ? 'Add a baggage record linked to an existing booking.'
                : 'Clear your search query or change the baggage status filter.'}
            </p>
            {baggage.length === 0 && bookingCount > 0 && (
              <button
                type="button"
                onClick={onAddBaggage}
                className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                Add First Baggage Item
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Tag / ID</th>
                  <th className="px-4 py-2.5">Booking</th>
                  <th className="px-4 py-2.5">Passenger</th>
                  <th className="px-4 py-2.5">Flight</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5 text-right">Weight</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((item) => {
                  const isSelected = selectedId === item.id;
                  return (
                    <tr
                      key={item.id}
                      onClick={() => setSelectedId(isSelected ? null : item.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono text-sm font-semibold text-blue-700">
                          {item.tagNumber}
                        </div>
                        <div className="font-mono text-xs text-slate-500">{item.id}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-800 whitespace-nowrap">
                        {item.booking.bookingReference}
                      </td>
                      <td className="px-4 py-3 text-slate-900 whitespace-nowrap">
                        {item.passenger.fullName}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {item.flight.flightNumber}{' '}
                        <span className="text-slate-500">
                          {item.flight.originAirport.iataCode} →{' '}
                          {item.flight.destinationAirport.iataCode}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {BAGGAGE_TYPE_LABELS[item.baggageType]}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                        {item.weightKg.toFixed(1)} kg
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`text-xs font-medium ${getBaggageStatusTextClass(item.status)}`}>
                          {BAGGAGE_STATUS_LABELS[item.status]}
                        </span>
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditBaggage(item)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            aria-label={`Edit baggage ${item.tagNumber}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteBaggage(item)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                            aria-label={`Delete baggage ${item.tagNumber}`}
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

      {selectedItem && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Baggage {selectedItem.tagNumber} · {selectedItem.id}
              </h2>
              <p className="mt-0.5 font-mono text-xs text-slate-500">
                Updated {formatUtcTimestamp(selectedItem.updatedAt)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="Close baggage details"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 p-5 text-xs sm:grid-cols-3">
            <div>
              <p className="text-slate-500">Booking Reference</p>
              <p className="mt-1 font-mono text-sm font-medium text-slate-900">
                {selectedItem.booking.bookingReference}
              </p>
              <p className="mt-0.5 font-mono text-slate-500">{selectedItem.bookingId}</p>
            </div>
            <div>
              <p className="text-slate-500">Passenger Reference</p>
              <p className="mt-1 text-sm font-medium text-slate-900">
                {selectedItem.passenger.fullName}
              </p>
              <p className="mt-0.5 font-mono text-slate-500">{selectedItem.passengerId}</p>
            </div>
            <div>
              <p className="text-slate-500">Flight Reference</p>
              <p className="mt-1 font-mono text-sm font-medium text-slate-900">
                {selectedItem.flight.flightNumber} ·{' '}
                {selectedItem.flight.originAirport.iataCode} →{' '}
                {selectedItem.flight.destinationAirport.iataCode}
              </p>
              <p className="mt-0.5 font-mono text-slate-500">{selectedItem.flightId}</p>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
