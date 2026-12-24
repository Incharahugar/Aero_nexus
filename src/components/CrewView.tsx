import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import {
  type Crew,
  CREW_ROLE_LABELS,
  CREW_STATUS_LABELS,
  CrewRole,
  type CrewWithRelations,
} from '../db/models';
import { formatUtcTimestamp, getCrewStatusTextClass } from '../lib/format';

interface CrewViewProps {
  crew: CrewWithRelations[];
  airportCount: number;
  onAddCrew: () => void;
  onEditCrew: (member: Crew) => void;
  onDeleteCrew: (member: Crew) => void;
}

export function CrewView({
  crew,
  airportCount,
  onAddCrew,
  onEditCrew,
  onDeleteCrew,
}: CrewViewProps) {
  const [query, setQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'ALL' | CrewRole>('ALL');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();
    return crew.filter((member) => {
      if (roleFilter !== 'ALL' && member.role !== roleFilter) return false;
      if (!term) return true;
      return (
        member.id.toLowerCase().includes(term) ||
        member.employeeCode.toLowerCase().includes(term) ||
        member.fullName.toLowerCase().includes(term) ||
        member.email.toLowerCase().includes(term) ||
        member.baseAirport.iataCode.toLowerCase().includes(term) ||
        (member.assignedFlight?.flightNumber.toLowerCase().includes(term) ?? false)
      );
    });
  }, [crew, query, roleFilter]);

  const selectedMember = useMemo(
    () => crew.find((m) => m.id === selectedId) ?? null,
    [crew, selectedId]
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Crew</h1>
          <p className="mt-1 text-sm text-slate-600">
            Flight and ground personnel assigned to base airports and optional flight rosters.
          </p>
        </div>
        <button
          type="button"
          onClick={onAddCrew}
          disabled={airportCount === 0}
          className="inline-flex items-center justify-center gap-1.5 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          Add Crew Member
        </button>
      </div>

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search ID, employee code, name, base, or flight..."
            className="w-full rounded-md border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter crew by role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'ALL' | CrewRole)}
            className="rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          >
            <option value="ALL">All Roles</option>
            {Object.values(CrewRole).map((role) => (
              <option key={role} value={role}>
                {CREW_ROLE_LABELS[role]}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
            {filtered.length} of {crew.length}
          </span>
        </div>
      </div>

      <div className="rounded-lg border border-slate-200 bg-white">
        {filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-medium text-slate-800">
              {crew.length === 0
                ? 'No crew members in the database.'
                : 'No crew members match your current filters.'}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {crew.length === 0
                ? 'Add a crew member assigned to an existing base airport.'
                : 'Clear your search query or change the role filter.'}
            </p>
            {crew.length === 0 && airportCount > 0 && (
              <button
                type="button"
                onClick={onAddCrew}
                className="mt-4 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800"
              >
                Add First Crew Member
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Employee / ID</th>
                  <th className="px-4 py-2.5">Full Name</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Base Airport</th>
                  <th className="px-4 py-2.5">Assigned Flight</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filtered.map((member) => {
                  const isSelected = selectedId === member.id;
                  return (
                    <tr
                      key={member.id}
                      onClick={() => setSelectedId(isSelected ? null : member.id)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-blue-50/60' : 'hover:bg-slate-50/80'
                      }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-mono text-sm font-semibold text-blue-700">
                          {member.employeeCode}
                        </div>
                        <div className="font-mono text-xs text-slate-500">{member.id}</div>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{member.fullName}</div>
                        <div className="text-xs text-slate-500">{member.email}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-700 whitespace-nowrap">
                        {CREW_ROLE_LABELS[member.role]}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className="font-mono text-xs font-semibold text-slate-900">
                          {member.baseAirport.iataCode}
                        </span>
                        <span className="ml-1.5 text-xs text-slate-500">
                          {member.baseAirport.city}
                        </span>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {member.assignedFlight ? (
                          <span className="font-mono text-xs text-slate-800">
                            {member.assignedFlight.flightNumber}{' '}
                            <span className="text-slate-500">
                              ({member.assignedFlight.originAirport.iataCode} →{' '}
                              {member.assignedFlight.destinationAirport.iataCode})
                            </span>
                          </span>
                        ) : (
                          <span className="text-xs text-slate-400">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span className={`text-xs font-medium ${getCrewStatusTextClass(member.status)}`}>
                          {CREW_STATUS_LABELS[member.status]}
                        </span>
                      </td>
                      <td
                        className="px-4 py-3 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onEditCrew(member)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                            aria-label={`Edit ${member.fullName}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteCrew(member)}
                            className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700"
                            aria-label={`Delete ${member.fullName}`}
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

      {selectedMember && (
        <section className="rounded-lg border border-slate-200 bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                {selectedMember.fullName} · {selectedMember.employeeCode}
              </h2>
              <p className="mt-0.5 font-mono text-xs text-slate-500">
                {selectedMember.id} · Updated {formatUtcTimestamp(selectedMember.updatedAt)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="Close crew details"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 gap-4 p-5 text-xs sm:grid-cols-3">
            <div>
              <p className="text-slate-500">Contact</p>
              <p className="mt-1 text-slate-900">{selectedMember.email}</p>
              <p className="mt-0.5 font-mono text-slate-500">{selectedMember.phoneNumber}</p>
            </div>
            <div>
              <p className="text-slate-500">Base Airport Reference</p>
              <p className="mt-1 text-sm font-medium text-slate-900">
                {selectedMember.baseAirport.iataCode} · {selectedMember.baseAirport.name}
              </p>
              <p className="mt-0.5 font-mono text-slate-500">{selectedMember.baseAirportId}</p>
            </div>
            <div>
              <p className="text-slate-500">Assigned Flight Reference</p>
              {selectedMember.assignedFlight ? (
                <>
                  <p className="mt-1 font-mono text-sm font-medium text-slate-900">
                    {selectedMember.assignedFlight.flightNumber} ·{' '}
                    {selectedMember.assignedFlight.originAirport.iataCode} →{' '}
                    {selectedMember.assignedFlight.destinationAirport.iataCode}
                  </p>
                  <p className="mt-0.5 font-mono text-slate-500">
                    {selectedMember.assignedFlightId}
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
