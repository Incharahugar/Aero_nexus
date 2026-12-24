import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import {
  type Airport,
  type AirportWithFlights,
  FLIGHT_STATUS_LABELS,
} from '../db/models';
import { formatUtcShort, getFlightStatusTextClass } from '../lib/format';

interface AirportsViewProps {
  airports: AirportWithFlights[];
  onAddAirport: () => void;
  onEditAirport: (airport: Airport) => void;
  onDeleteAirport: (airport: Airport) => void;
}

export function AirportsView({
  airports,
  onAddAirport,
  onEditAirport,
  onDeleteAirport,
}: AirportsViewProps) {
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term) return airports;
    return airports.filter(
      (a) =>
        a.id.toLowerCase().includes(term) ||
        a.name.toLowerCase().includes(term) ||
        a.iataCode.toLowerCase().includes(term) ||
        a.city.toLowerCase().includes(term) ||
        a.country.toLowerCase().includes(term)
    );
  }, [airports, query]);

  const selectedAirport = useMemo(
    () => airports.find((a) => a.id === selectedId) ?? null,
    [airports, selectedId]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Airports
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Master airport records referenced by flight origin and destination foreign keys.
          </p>
        </div>
        <button
          type="button"
          onClick={onAddAirport}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Airport
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by ID, IATA code, name, city, or country..."
            className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>
        <p className="text-xs text-slate-500 tabular-nums">
          {filtered.length} of {airports.length} airports
        </p>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              {airports.length === 0
                ? 'No airports in the database.'
                : 'No airports match your search.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {airports.length === 0
                ? 'Add at least two airports before creating flights.'
                : 'Try searching with a different IATA code, city, or ID.'}
            </p>
            {airports.length === 0 && (
              <button
                type="button"
                onClick={onAddAirport}
                className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                Add First Airport
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-5 py-2.5">Airport ID</th>
                  <th className="px-5 py-2.5">IATA</th>
                  <th className="px-5 py-2.5">Airport Name</th>
                  <th className="px-5 py-2.5">City</th>
                  <th className="px-5 py-2.5">Country</th>
                  <th className="px-5 py-2.5 text-right">Outbound</th>
                  <th className="px-5 py-2.5 text-right">Inbound</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((airport) => {
                  const isSelected = selectedId === airport.id;
                  return (
                    <tr
                      key={airport.id}
                      onClick={() =>
                        setSelectedId(isSelected ? null : airport.id)
                      }
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-5 py-3 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        {airport.id}
                      </td>
                      <td className="px-5 py-3 font-mono text-sm font-semibold text-blue-700 whitespace-nowrap">
                        {airport.iataCode}
                      </td>
                      <td className="px-5 py-3 text-slate-900">{airport.name}</td>
                      <td className="px-5 py-3 text-slate-700 whitespace-nowrap">
                        {airport.city}
                      </td>
                      <td className="px-5 py-3 text-slate-600 whitespace-nowrap">
                        {airport.country}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {airport.departingFlights.length}
                      </td>
                      <td className="px-5 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {airport.arrivingFlights.length}
                      </td>
                      <td
                        className="px-5 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditAirport(airport)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            aria-label={`Edit ${airport.iataCode}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteAirport(airport)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                            aria-label={`Delete ${airport.iataCode}`}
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

      {/* Selected airport relationship inspector */}
      {selectedAirport && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Linked Flights for {selectedAirport.iataCode} · {selectedAirport.name}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {selectedAirport.id} · {selectedAirport.city}, {selectedAirport.country}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="Close airport details"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 divide-y divide-slate-200 md:grid-cols-2 md:divide-x md:divide-y-0">
            <div className="p-5">
              <h3 className="text-xs font-semibold text-slate-700">
                Departing Flights ({selectedAirport.departingFlights.length})
              </h3>
              {selectedAirport.departingFlights.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">
                  No flights reference this airport as origin.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100">
                  {selectedAirport.departingFlights.map((flight) => (
                    <li
                      key={flight.id}
                      className="flex items-center justify-between py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono font-medium text-slate-900">
                          {flight.flightNumber}
                        </span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="font-mono text-slate-500">
                          {formatUtcShort(flight.scheduledDepartureTime)}
                        </span>
                      </div>
                      <span
                        className={`font-medium ${getFlightStatusTextClass(
                          flight.status
                        )}`}
                      >
                        {FLIGHT_STATUS_LABELS[flight.status]}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="p-5">
              <h3 className="text-xs font-semibold text-slate-700">
                Arriving Flights ({selectedAirport.arrivingFlights.length})
              </h3>
              {selectedAirport.arrivingFlights.length === 0 ? (
                <p className="mt-3 text-xs text-slate-500">
                  No flights reference this airport as destination.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-slate-100">
                  {selectedAirport.arrivingFlights.map((flight) => (
                    <li
                      key={flight.id}
                      className="flex items-center justify-between py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono font-medium text-slate-900">
                          {flight.flightNumber}
                        </span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="font-mono text-slate-500">
                          {formatUtcShort(flight.scheduledArrivalTime)}
                        </span>
                      </div>
                      <span
                        className={`font-medium ${getFlightStatusTextClass(
                          flight.status
                        )}`}
                      >
                        {FLIGHT_STATUS_LABELS[flight.status]}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
