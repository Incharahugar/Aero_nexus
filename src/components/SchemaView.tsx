import { useState } from 'react';
import { Check, Copy, Download, RotateCcw } from 'lucide-react';
import {
  AIRPORT_FIELDS,
  BAGGAGE_FIELDS,
  BOOKING_FIELDS,
  CREW_FIELDS,
  DISRUPTION_FIELDS,
  FLIGHT_FIELDS,
  GATE_FIELDS,
  JSON_SCHEMA,
  OPERATIONAL_HISTORY_FIELDS,
  PASSENGER_FIELDS,
  RECOVERY_PLAN_FIELDS,
  SQL_DDL,
} from '../db/schemaDefinition';
import { downloadTextFile } from '../lib/format';
import { RelationshipDiagram } from './RelationshipDiagram';

interface SchemaViewProps {
  airportCount: number;
  flightCount: number;
  passengerCount: number;
  bookingCount: number;
  exportJson: () => string;
  onResetSampleData: () => void;
}

type SchemaArtifactTab = 'sql' | 'jsonSchema' | 'dataExport';

export function SchemaView({
  airportCount,
  flightCount,
  passengerCount,
  bookingCount,
  exportJson,
  onResetSampleData,
}: SchemaViewProps) {
  const [artifactTab, setArtifactTab] = useState<SchemaArtifactTab>('sql');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const jsonSchemaString = JSON.stringify(JSON_SCHEMA, null, 2);

  const activeContent =
    artifactTab === 'sql'
      ? SQL_DDL
      : artifactTab === 'jsonSchema'
        ? jsonSchemaString
        : exportJson();

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeContent);
      setCopiedKey(artifactTab);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Clipboard API may be unavailable in restricted contexts.
    }
  };

  const handleDownload = () => {
    if (artifactTab === 'sql') {
      downloadTextFile('aeronexus-schema.sql', SQL_DDL, 'text/sql;charset=utf-8');
    } else if (artifactTab === 'jsonSchema') {
      downloadTextFile(
        'aeronexus-schema.json',
        jsonSchemaString,
        'application/json;charset=utf-8'
      );
    } else {
      downloadTextFile(
        'aeronexus-data.json',
        exportJson(),
        'application/json;charset=utf-8'
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Schema &amp; Relationships
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Database table definitions, field constraints, foreign-key relationships, and portable SQL / JSON exports.
          </p>
        </div>
        <button
          type="button"
          onClick={onResetSampleData}
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Reset Sample Data
        </button>
      </div>

      {/* Interactive ER Diagram */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Entity-Relationship Diagram
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Both foreign keys on flights reference airports.id with delete restriction and distinct origin/destination enforcement.
          </p>
        </div>
        <div className="p-5">
          <RelationshipDiagram
            airportCount={airportCount}
            flightCount={flightCount}
            passengerCount={passengerCount}
            bookingCount={bookingCount}
          />
        </div>
      </section>

      {/* Airport Model Specification */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Airport Model (<span className="font-mono font-medium">airports</span>)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Property / Column</th>
                <th className="px-5 py-2.5">Key</th>
                <th className="px-5 py-2.5">Type</th>
                <th className="px-5 py-2.5">Validation &amp; Constraints</th>
                <th className="px-5 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {AIRPORT_FIELDS.map((field) => (
                <tr key={field.name}>
                  <td className="px-5 py-3 font-mono text-slate-900 whitespace-nowrap">
                    <div className="font-medium">{field.name}</div>
                    <div className="text-slate-500">{field.sqlColumn}</div>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {field.keyType ?? '—'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-700 whitespace-nowrap">
                    {field.type}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-600">
                    {field.constraints}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Flight Model Specification */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Flight Model (<span className="font-mono font-medium">flights</span>)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Property / Column</th>
                <th className="px-5 py-2.5">Key</th>
                <th className="px-5 py-2.5">Type</th>
                <th className="px-5 py-2.5">Validation &amp; Constraints</th>
                <th className="px-5 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {FLIGHT_FIELDS.map((field) => (
                <tr key={field.name}>
                  <td className="px-5 py-3 font-mono text-slate-900 whitespace-nowrap">
                    <div className="font-medium">{field.name}</div>
                    <div className="text-slate-500">{field.sqlColumn}</div>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {field.keyType ?? '—'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-700 whitespace-nowrap">
                    {field.type}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-600">
                    {field.constraints}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Passenger Model Specification */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Passenger Model (<span className="font-mono font-medium">passengers</span>)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Property / Column</th>
                <th className="px-5 py-2.5">Key</th>
                <th className="px-5 py-2.5">Type</th>
                <th className="px-5 py-2.5">Validation &amp; Constraints</th>
                <th className="px-5 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {PASSENGER_FIELDS.map((field) => (
                <tr key={field.name}>
                  <td className="px-5 py-3 font-mono text-slate-900 whitespace-nowrap">
                    <div className="font-medium">{field.name}</div>
                    <div className="text-slate-500">{field.sqlColumn}</div>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {field.keyType ?? '—'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-700 whitespace-nowrap">
                    {field.type}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-600">
                    {field.constraints}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Booking Model Specification */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Booking Model (<span className="font-mono font-medium">bookings</span>)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Property / Column</th>
                <th className="px-5 py-2.5">Key</th>
                <th className="px-5 py-2.5">Type</th>
                <th className="px-5 py-2.5">Validation &amp; Constraints</th>
                <th className="px-5 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {BOOKING_FIELDS.map((field) => (
                <tr key={field.name}>
                  <td className="px-5 py-3 font-mono text-slate-900 whitespace-nowrap">
                    <div className="font-medium">{field.name}</div>
                    <div className="text-slate-500">{field.sqlColumn}</div>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {field.keyType ?? '—'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-700 whitespace-nowrap">
                    {field.type}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-600">
                    {field.constraints}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Gate Model Specification */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Gate Model (<span className="font-mono font-medium">gates</span>)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Property / Column</th>
                <th className="px-5 py-2.5">Key</th>
                <th className="px-5 py-2.5">Type</th>
                <th className="px-5 py-2.5">Validation &amp; Constraints</th>
                <th className="px-5 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {GATE_FIELDS.map((field) => (
                <tr key={field.name}>
                  <td className="px-5 py-3 font-mono text-slate-900 whitespace-nowrap">
                    <div className="font-medium">{field.name}</div>
                    <div className="text-slate-500">{field.sqlColumn}</div>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {field.keyType ?? '—'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-700 whitespace-nowrap">
                    {field.type}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-600">
                    {field.constraints}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Baggage Model Specification */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Baggage Model (<span className="font-mono font-medium">baggage</span>)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Property / Column</th>
                <th className="px-5 py-2.5">Key</th>
                <th className="px-5 py-2.5">Type</th>
                <th className="px-5 py-2.5">Validation &amp; Constraints</th>
                <th className="px-5 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {BAGGAGE_FIELDS.map((field) => (
                <tr key={field.name}>
                  <td className="px-5 py-3 font-mono text-slate-900 whitespace-nowrap">
                    <div className="font-medium">{field.name}</div>
                    <div className="text-slate-500">{field.sqlColumn}</div>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {field.keyType ?? '—'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-700 whitespace-nowrap">
                    {field.type}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-600">
                    {field.constraints}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Crew Model Specification */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Crew Model (<span className="font-mono font-medium">crew</span>)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Property / Column</th>
                <th className="px-5 py-2.5">Key</th>
                <th className="px-5 py-2.5">Type</th>
                <th className="px-5 py-2.5">Validation &amp; Constraints</th>
                <th className="px-5 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {CREW_FIELDS.map((field) => (
                <tr key={field.name}>
                  <td className="px-5 py-3 font-mono text-slate-900 whitespace-nowrap">
                    <div className="font-medium">{field.name}</div>
                    <div className="text-slate-500">{field.sqlColumn}</div>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {field.keyType ?? '—'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-700 whitespace-nowrap">
                    {field.type}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-600">
                    {field.constraints}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Disruption Model Specification */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Disruption Model (<span className="font-mono font-medium">disruptions</span> &amp;{' '}
            <span className="font-mono font-medium">disruption_flights</span>)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Property / Column</th>
                <th className="px-5 py-2.5">Key</th>
                <th className="px-5 py-2.5">Type</th>
                <th className="px-5 py-2.5">Validation &amp; Constraints</th>
                <th className="px-5 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {DISRUPTION_FIELDS.map((field) => (
                <tr key={field.name}>
                  <td className="px-5 py-3 font-mono text-slate-900 whitespace-nowrap">
                    <div className="font-medium">{field.name}</div>
                    <div className="text-slate-500">{field.sqlColumn}</div>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {field.keyType ?? '—'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-700 whitespace-nowrap">
                    {field.type}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-600">
                    {field.constraints}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recovery Plan Model Specification */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Recovery Plan Model (<span className="font-mono font-medium">recovery_plans</span>)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Property / Column</th>
                <th className="px-5 py-2.5">Key</th>
                <th className="px-5 py-2.5">Type</th>
                <th className="px-5 py-2.5">Validation &amp; Constraints</th>
                <th className="px-5 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {RECOVERY_PLAN_FIELDS.map((field) => (
                <tr key={field.name}>
                  <td className="px-5 py-3 font-mono text-slate-900 whitespace-nowrap">
                    <div className="font-medium">{field.name}</div>
                    <div className="text-slate-500">{field.sqlColumn}</div>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {field.keyType ?? '—'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-700 whitespace-nowrap">
                    {field.type}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-600">
                    {field.constraints}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Operational History Model Specification */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">
            Operational History Model (<span className="font-mono font-medium">operational_history</span>)
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/75 text-xs font-medium text-slate-600">
              <tr>
                <th className="px-5 py-2.5">Property / Column</th>
                <th className="px-5 py-2.5">Key</th>
                <th className="px-5 py-2.5">Type</th>
                <th className="px-5 py-2.5">Validation &amp; Constraints</th>
                <th className="px-5 py-2.5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {OPERATIONAL_HISTORY_FIELDS.map((field) => (
                <tr key={field.name}>
                  <td className="px-5 py-3 font-mono text-slate-900 whitespace-nowrap">
                    <div className="font-medium">{field.name}</div>
                    <div className="text-slate-500">{field.sqlColumn}</div>
                  </td>
                  <td className="px-5 py-3 font-mono font-semibold text-blue-700 whitespace-nowrap">
                    {field.keyType ?? '—'}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-700 whitespace-nowrap">
                    {field.type}
                  </td>
                  <td className="px-5 py-3 font-mono text-slate-600">
                    {field.constraints}
                  </td>
                  <td className="px-5 py-3 text-slate-600">{field.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* SQL DDL / JSON Schema / Live Export */}
      <section className="rounded-lg border border-slate-200 bg-white">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div
            className="flex items-center gap-0.5 self-start rounded-md border border-slate-200 bg-slate-100 p-0.5"
            role="tablist"
            aria-label="Schema export formats"
          >
            <button
              type="button"
              role="tab"
              aria-selected={artifactTab === 'sql'}
              onClick={() => setArtifactTab('sql')}
              className={`rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                artifactTab === 'sql'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              SQL DDL
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={artifactTab === 'jsonSchema'}
              onClick={() => setArtifactTab('jsonSchema')}
              className={`rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                artifactTab === 'jsonSchema'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              JSON Schema
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={artifactTab === 'dataExport'}
              onClick={() => setArtifactTab('dataExport')}
              className={`rounded px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                artifactTab === 'dataExport'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Current Data JSON
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              {copiedKey === artifactTab ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Download
            </button>
          </div>
        </div>

        <pre className="max-h-96 overflow-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-200">
          <code>{activeContent}</code>
        </pre>
      </section>
    </div>
  );
}
