import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { type Passenger, type ValidationIssue } from '../db/models';

interface PassengerModalProps {
  isOpen: boolean;
  editingPassenger: Passenger | null;
  onClose: () => void;
  onSave: (
    payload: Partial<Passenger>,
    originalId?: string
  ) => { ok: true } | { ok: false; issues: ValidationIssue[] };
}

export function PassengerModal({
  isOpen,
  editingPassenger,
  onClose,
  onSave,
}: PassengerModalProps) {
  const [id, setId] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [identificationNumber, setIdentificationNumber] = useState('');
  const [issues, setIssues] = useState<ValidationIssue[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (editingPassenger) {
      setId(editingPassenger.id);
      setFullName(editingPassenger.fullName);
      setEmail(editingPassenger.email);
      setPhoneNumber(editingPassenger.phoneNumber);
      setIdentificationNumber(editingPassenger.identificationNumber);
    } else {
      setId('');
      setFullName('');
      setEmail('');
      setPhoneNumber('');
      setIdentificationNumber('');
    }
    setIssues([]);
  }, [isOpen, editingPassenger]);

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
        fullName,
        email,
        phoneNumber,
        identificationNumber,
      },
      editingPassenger?.id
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
      aria-labelledby="passenger-modal-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-lg border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="passenger-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              {editingPassenger ? 'Edit Passenger' : 'Add Passenger'}
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Passenger ID and email must be unique. Timestamps update automatically.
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
                htmlFor="passenger-id"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Passenger ID
              </label>
              <input
                id="passenger-id"
                type="text"
                value={id}
                onChange={(e) => setId(e.target.value)}
                placeholder="PAX-2007"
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
                htmlFor="passenger-identification"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Passport / ID Number
              </label>
              <input
                id="passenger-identification"
                type="text"
                value={identificationNumber}
                onChange={(e) => setIdentificationNumber(e.target.value.toUpperCase())}
                placeholder="P-US-92014833"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 uppercase placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('identificationNumber')
                    ? 'border-red-500'
                    : 'border-slate-300'
                }`}
              />
              {getFieldError('identificationNumber') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('identificationNumber')}
                </p>
              )}
            </div>
          </div>

          <div>
            <label
              htmlFor="passenger-name"
              className="mb-1.5 block text-xs font-medium text-slate-700"
            >
              Full Name
            </label>
            <input
              id="passenger-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Elena Alvarez"
              className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                getFieldError('fullName') ? 'border-red-500' : 'border-slate-300'
              }`}
            />
            {getFieldError('fullName') && (
              <p className="mt-1 text-xs text-red-600">{getFieldError('fullName')}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="passenger-email"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Email
              </label>
              <input
                id="passenger-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="elena.alvarez@example.com"
                className={`w-full rounded-md border px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('email') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('email') && (
                <p className="mt-1 text-xs text-red-600">{getFieldError('email')}</p>
              )}
            </div>

            <div>
              <label
                htmlFor="passenger-phone"
                className="mb-1.5 block text-xs font-medium text-slate-700"
              >
                Phone Number
              </label>
              <input
                id="passenger-phone"
                type="tel"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                placeholder="+1 415 555 0192"
                className={`w-full rounded-md border px-3 py-2 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15 ${
                  getFieldError('phoneNumber') ? 'border-red-500' : 'border-slate-300'
                }`}
              />
              {getFieldError('phoneNumber') && (
                <p className="mt-1 text-xs text-red-600">
                  {getFieldError('phoneNumber')}
                </p>
              )}
            </div>
          </div>

          {editingPassenger && (
            <p className="rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
              Changing the Passenger ID will cascade updates to any bookings referencing{' '}
              <span className="font-mono font-medium text-slate-800">
                {editingPassenger.id}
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
              {editingPassenger ? 'Save Changes' : 'Create Passenger'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
