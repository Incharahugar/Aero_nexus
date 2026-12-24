import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { type Airport, type ValidationIssue } from '../db/models';

interface AirportModalProps {
  isOpen: boolean;
  editingAirport: Airport | null;
  onClose: () => void;
  onSave: (
    payload: Partial<Airport>,
    originalId?: string
  ) => { ok: true } | { ok: false; issues: ValidationIssue[] };
}

export function AirportModal({
  isOpen,
  editingAirport,
  onClose,
  onSave,
}: AirportModalProps) {
  const [id, setId] = useState('');
  const [name, setName] = useState('');
  const [iataCode, setIataCode] = useState('');
  const [city, setCity] = useState('');
  const [country, setCountry] = useState('');
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingAirport) {
      setId(editingAirport.id);
      setName(editingAirport.name);
      setIataCode(editingAirport.iataCode);
      setCity(editingAirport.city);
      setCountry(editingAirport.country);
    } else {
      setId('');
      setName('');
      setIataCode('');
      setCity('');
      setCountry('');
    }
    setIssues([]);
  }, [isOpen, editingAirport]);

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
      { id, name, iataCode, city, country },
      editingAirport?.id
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
      aria-labelledby="airport-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="airport-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              {editingAirport ? 'Edit Airport' : 'Add Airport'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              All fields are required. Airport ID and IATA code must be unique.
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
              <label
                htmlFor="airport-id"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Airport ID
              </label>
              <input
                id="airport-id"
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="APT-ORD-007"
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
                htmlFor="airport-iata"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                IATA Code
              </label>
              <input
                id="airport-iata"
                type="text"
                maxLength={3}
                value={iataCode}
                onChange={(e) => setIataCode(e.target.value.toUpperCase())}
                placeholder="ORD"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 uppercase placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('iataCode') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('iataCode') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('iataCode')}</p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="airport-name"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Airport Name
            </label>
            <input
              id="airport-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Chicago O'Hare International Airport"
              className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                getFieldError('name') ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {getFieldError('name') && (
              <p className="mt-1 text-xs text-red-600">{getFieldError('name')}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="airport-city"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                City
              </label>
              <input
                id="airport-city"
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Chicago"
                className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('city') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('city') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('city')}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="airport-country"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Country
              </label>
              <input
                id="airport-country"
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="United States"
                className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('country') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('country') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('country')}</p>
              )}
            </div>
          </div>

          {editingAirport && (
            <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Changing the Airport ID will cascade updates to any flights referencing{' '}
              <span className="font-mono font-medium text-slate-800">
                {editingAirport.id}
              </span>
              .
            </p>
          )}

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
              className="rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
            >
              {editingAirport ? 'Save Changes' : 'Create Airport'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
