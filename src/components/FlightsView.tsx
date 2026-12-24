import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import {
  type Flight,
  FLIGHT_STATUS_LABELS,
  FlightStatus,
  type FlightWithAirports,
} from '../db/models';
import {
  formatUtcShort,
  formatUtcTimestamp,
  getFlightStatusTextClass,
} from '../lib/format';

interface FlightsViewProps {
  flights: FlightWithAirports[];
  airportCount: number;
  onAddFlight: () => void;
  onEditFlight: (flight: Flight) => void;
  onDeleteFlight: (flight: Flight) => void;
}

export function FlightsView({
  flights,
  airportCount,
  onAddFlight,
  onEditFlight,
  onDeleteFlight,
}: FlightsViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | FlightStatus>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return flights.filter((flight) => {
      if (statusFilter !== 'ALL' && flight.status !== statusFilter) {
        return false;
      }
      if (!term) return true;
      return (
        flight.id.toLowerCase().includes(term) ||
        flight.flightNumber.toLowerCase().includes(term) ||
        flight.originAirport.iataCode.toLowerCase().includes(term) ||
        flight.originAirport.city.toLowerCase().includes(term) ||
        flight.destinationAirport.iataCode.toLowerCase().includes(term) ||
        flight.destinationAirport.city.toLowerCase().includes(term)
      );
    });
  }, [flights, query, statusFilter]);

  const selectedFlight = useMemo(
    () => flights.find((f) => f.id === selectedId) ?? null,
    [flights, selectedId]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Flights
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Flight records referencing existing origin and destination airports with scheduled and estimated UTC times.
          </p>
        </div>
        <button
          type="button"
          onClick={onAddFlight}
          disabled={airportCount < 2}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Flight
        </button>
      </div>

      {/* Filters toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search flight ID, number, IATA, or city..."
            className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-0.5 overflow-x-auto rounded-md border border-slate-200 bg-slate-100 p-0.5"
            role="tablist"
            aria-label="Filter flights by status"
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
            {Object.values(FlightStatus).map((status) => (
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
                {FLIGHT_STATUS_LABELS[status]}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {filtered.length} of {flights.length}
          </span>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              {flights.length === 0
                ? 'No flights in the database.'
                : 'No flights match your current filters.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {flights.length === 0
                ? 'Create a flight linking two existing airports.'
                : 'Clear your search query or change the status filter.'}
            </p>
            {flights.length === 0 && airportCount >= 2 && (
              <button
                type="button"
                onClick={onAddFlight}
                className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                Add First Flight
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Flight ID</th>
                  <th className="px-4 py-2.5">Number</th>
                  <th className="px-4 py-2.5">Origin</th>
                  <th className="px-4 py-2.5">Destination</th>
                  <th className="px-4 py-2.5">Sched. Dep</th>
                  <th className="px-4 py-2.5">Est. Dep</th>
                  <th className="px-4 py-2.5">Sched. Arr</th>
                  <th className="px-4 py-2.5">Est. Arr</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((flight) => {
                  const isSelected = selectedId === flight.id;
                  return (
                    <tr
                      key={flight.id}
                      onClick={() =>
                        setSelectedId(isSelected ? null : flight.id)
                      }
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-4 py-3 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        {flight.id}
                      </td>
                      <td className="px-4 py-3 font-mono text-sm font-semibold text-slate-900 whitespace-nowrap">
                        {flight.flightNumber}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="font-mono text-sm font-medium text-blue-700">
                          {flight.originAirport.iataCode}
                        </span>
                        <span className="ml-1.5 text-xs text-slate-500">
                          {flight.originAirport.city}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="font-mono text-sm font-medium text-blue-700">
                          {flight.destinationAirport.iataCode}
                        </span>
                        <span className="ml-1.5 text-xs text-slate-500">
                          {flight.destinationAirport.city}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatUtcShort(flight.scheduledDepartureTime)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatUtcShort(flight.estimatedDepartureTime)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatUtcShort(flight.scheduledArrivalTime)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatUtcShort(flight.estimatedArrivalTime)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`text-xs font-medium ${getFlightStatusTextClass(
                            flight.status
                          )}`}
                        >
                          {FLIGHT_STATUS_LABELS[flight.status]}
                        </span>
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditFlight(flight)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            aria-label={`Edit ${flight.flightNumber}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteFlight(flight)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                            aria-label={`Delete ${flight.flightNumber}`}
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

      {/* Selected flight relationship inspector */}
      {selectedFlight && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Flight {selectedFlight.flightNumber} · {selectedFlight.id}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                Resolved foreign-key references and full UTC timestamps.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="Close flight details"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-2 md:divide-x md:divide-y-0">
            <div className="space-y-3 p-5">
              <div>
                <p className="text-xs font-medium text-slate-500">
                  Origin Airport Reference
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {selectedFlight.originAirport.iataCode} ·{' '}
                  {selectedFlight.originAirport.name}
                </p>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  {selectedFlight.originAirportId} · {selectedFlight.originAirport.city},{' '}
                  {selectedFlight.originAirport.country}
                </p>
              </div>
              <div className="border-t border-slate-100 pt-3">
                <p className="text-xs font-medium text-slate-500">
                  Destination Airport Reference
                </p>
                <p className="mt-1 text-sm font-medium text-slate-900">
                  {selectedFlight.destinationAirport.iataCode} ·{' '}
                  {selectedFlight.destinationAirport.name}
                </p>
                <p className="mt-0.5 font-mono text-xs text-slate-500">
                  {selectedFlight.destinationAirportId} ·{' '}
                  {selectedFlight.destinationAirport.city},{' '}
                  {selectedFlight.destinationAirport.country}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 p-5 text-xs">
              <div>
                <p className="text-slate-500">Scheduled Departure</p>
                <p className="mt-1 font-mono text-slate-900 tabular-nums">
                  {formatUtcTimestamp(selectedFlight.scheduledDepartureTime)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Estimated Departure</p>
                <p className="mt-1 font-mono text-slate-900 tabular-nums">
                  {formatUtcTimestamp(selectedFlight.estimatedDepartureTime)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Scheduled Arrival</p>
                <p className="mt-1 font-mono text-slate-900 tabular-nums">
                  {formatUtcTimestamp(selectedFlight.scheduledArrivalTime)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Estimated Arrival</p>
                <p className="mt-1 font-mono text-slate-900 tabular-nums">
                  {formatUtcTimestamp(selectedFlight.estimatedArrivalTime)}
                </p>
              </div>
              <div className="col-span-2 border-t border-slate-100 pt-3">
                <span className="text-slate-500">Flight Status: </span>
                <span
                  className={`font-medium ${getFlightStatusTextClass(
                    selectedFlight.status
                  )}`}
                >
                  {FLIGHT_STATUS_LABELS[selectedFlight.status]}
                </span>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
