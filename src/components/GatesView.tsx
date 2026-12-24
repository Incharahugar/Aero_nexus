import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import {
  type Gate,
  GATE_STATUS_LABELS,
  GateStatus,
  type GateWithRelations,
} from '../db/models';
import { formatUtcTimestamp, getGateStatusTextClass } from '../lib/format';

interface GatesViewProps {
  gates: GateWithRelations[];
  airportCount: number;
  onAddGate: () => void;
  onEditGate: (gate: Gate) => void;
  onDeleteGate: (gate: Gate) => void;
}

export function GatesView({
  gates,
  airportCount,
  onAddGate,
  onEditGate,
  onDeleteGate,
}: GatesViewProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | GateStatus>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return gates.filter((gate) => {
      if (statusFilter !== 'ALL' && gate.status !== statusFilter) return false;
      if (!term) return true;
      return (
        gate.id.toLowerCase().includes(term) ||
        gate.gateCode.toLowerCase().includes(term) ||
        gate.terminal.toLowerCase().includes(term) ||
        gate.airport.iataCode.toLowerCase().includes(term) ||
        gate.airport.city.toLowerCase().includes(term) ||
        (gate.assignedFlight?.flightNumber.toLowerCase().includes(term) ?? false)
      );
    });
  }, [gates, query, statusFilter]);

  const selectedGate = useMemo(
    () => gates.find((g) => g.id === selectedId) ?? null,
    [gates, selectedId]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Gates</h1>
          <p className="mt-1 text-sm text-slate-600">
            Terminal gates linked to existing airports with optional flight assignments.
          </p>
        </div>
        <button
          type="button"
          onClick={onAddGate}
          disabled={airportCount === 0}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Gate
        </button>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search gate ID, code, terminal, airport, or flight..."
            className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-0.5 overflow-x-auto rounded-md border border-slate-200 bg-slate-100 p-0.5"
            role="tablist"
            aria-label="Filter gates by status"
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
            {Object.values(GateStatus).map((status) => (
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
                {GATE_STATUS_LABELS[status]}
              </button>
            ))}
          </div>
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {filtered.length} of {gates.length}
          </span>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              {gates.length === 0
                ? 'No gates in the database.'
                : 'No gates match your current filters.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {gates.length === 0
                ? 'Add a gate linked to an existing airport.'
                : 'Clear your search query or change the gate status filter.'}
            </p>
            {gates.length === 0 && airportCount > 0 && (
              <button
                type="button"
                onClick={onAddGate}
                className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                Add First Gate
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-5 py-2.5">Gate ID</th>
                  <th className="px-5 py-2.5">Airport</th>
                  <th className="px-5 py-2.5">Terminal</th>
                  <th className="px-5 py-2.5">Gate</th>
                  <th className="px-5 py-2.5">Assigned Flight</th>
                  <th className="px-5 py-2.5">Status</th>
                  <th className="px-5 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((gate) => {
                  const isSelected = selectedId === gate.id;
                  return (
                    <tr
                      key={gate.id}
                      onClick={() => setSelectedId(isSelected ? null : gate.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-5 py-3 font-mono text-xs font-medium text-slate-900 whitespace-nowrap">
                        {gate.id}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span className="font-mono text-sm font-semibold text-blue-700">
                          {gate.airport.iataCode}
                        </span>
                        <span className="ml-1.5 text-xs text-slate-500">
                          {gate.airport.city}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-slate-700 whitespace-nowrap">
                        {gate.terminal}
                      </td>
                      <td className="px-5 py-3 font-mono text-sm font-semibold text-slate-900 whitespace-nowrap">
                        {gate.gateCode}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        {gate.assignedFlight ? (
                          <span className="font-mono text-xs text-slate-800">
                            {gate.assignedFlight.flightNumber}{' '}
                            <span className="text-slate-500">
                              ({gate.assignedFlight.originAirport.iataCode} →{' '}
                              {gate.assignedFlight.destinationAirport.iataCode})
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Unassigned</span>
                        )}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap">
                        <span className={`text-xs font-medium ${getGateStatusTextClass(gate.status)}`}>
                          {GATE_STATUS_LABELS[gate.status]}
                        </span>
                      </td>
                      <td
                        className="px-5 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditGate(gate)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            aria-label={`Edit gate ${gate.gateCode}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteGate(gate)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                            aria-label={`Delete gate ${gate.gateCode}`}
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

      {selectedGate && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Gate {selectedGate.gateCode} · {selectedGate.airport.iataCode} ({selectedGate.terminal})
              </h2>
              <p className="mt-0.5 font-mono text-xs text-slate-500">
                {selectedGate.id} · Updated {formatUtcTimestamp(selectedGate.updatedAt)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="Close gate details"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 p-5 text-xs sm:grid-cols-2">
            <div>
              <p className="text-slate-500">Airport Reference</p>
              <p className="mt-1 text-sm font-medium text-slate-900">
                {selectedGate.airport.name}
              </p>
              <p className="mt-0.5 font-mono text-slate-500">
                {selectedGate.airportId} · {selectedGate.airport.city}, {selectedGate.airport.country}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Assigned Flight Reference</p>
              {selectedGate.assignedFlight ? (
                <>
                  <p className="mt-1 text-sm font-medium text-slate-900">
                    {selectedGate.assignedFlight.flightNumber} ·{' '}
                    {selectedGate.assignedFlight.originAirport.iataCode} →{' '}
                    {selectedGate.assignedFlight.destinationAirport.iataCode}
                  </p>
                  <p className="mt-0.5 font-mono text-slate-500">
                    {selectedGate.assignedFlightId}
                  </p>
                </>
              ) : (
                <p className="mt-1 text-sm text-slate-500">No flight currently assigned.</p>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
