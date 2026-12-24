import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  QrCode,
  Repeat,
  XCircle,
} from 'lucide-react';
import {
  backendApi,
  type CheckInInspectResponse,
  type RebookingOptionsResponse,
} from '../lib/backendApi';

interface PassengerPortalViewProps {
  mode: 'checkin' | 'rebook';
  token: string;
  isFlaskConnected: boolean;
  onBack: () => void;
  onBookingUpdated: (updatedBooking?: {
    id: string;
    flightId: string;
    seatNumber: string;
    bookingStatus: string;
    travelStatus: string;
    updatedAt: string;
  }) => void;
}

export function PassengerPortalView({
  mode,
  token,
  isFlaskConnected,
  onBack,
  onBookingUpdated,
}: PassengerPortalViewProps) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [checkInInfo, setCheckInInfo] = useState<CheckInInspectResponse | null>(null);
  const [rebookInfo, setRebookInfo] = useState<RebookingOptionsResponse | null>(null);
  const [selectedFlightId, setSelectedFlightId] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError(null);
      setSuccess(null);
      try {
        if (!token) {
          setError('Missing token in link URL.');
          return;
        }
        if (mode === 'checkin') {
          const res = await backendApi.checkin.inspect(token, { preferFlask: isFlaskConnected });
          if (!active) return;
          if (!res.ok) setError(res.error);
          else setCheckInInfo(res.data);
        } else {
          const res = await backendApi.rebooking.getOptions(token, { preferFlask: isFlaskConnected });
          if (!active) return;
          if (!res.ok) setError(res.error);
          else {
            setRebookInfo(res.data);
            if (res.data.options.length > 0) setSelectedFlightId(res.data.options[0].flightId);
          }
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [mode, token, isFlaskConnected]);

  const handleConfirmCheckIn = async () => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await backendApi.checkin.validate(token, { preferFlask: isFlaskConnected });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSuccess(res.data.message);
      onBookingUpdated(res.data.booking);
      const refreshed = await backendApi.checkin.inspect(token, { preferFlask: isFlaskConnected });
      if (refreshed.ok) setCheckInInfo(refreshed.data);
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmRebook = async () => {
    if (!selectedFlightId) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await backendApi.rebooking.confirm(
        { token, newFlightId: selectedFlightId },
        { preferFlask: isFlaskConnected }
      );
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSuccess(res.data.message);
      onBookingUpdated(res.data.booking);
      const refreshed = await backendApi.rebooking.getOptions(token, { preferFlask: isFlaskConnected });
      if (refreshed.ok) setRebookInfo(refreshed.data);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <button
        type="button"
        onClick={onBack}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to AeroNexus Operations
      </button>

      <div className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center gap-2.5 border-b border-slate-100 pb-4">
          {mode === 'checkin' ? (
            <QrCode className="h-5 w-5 text-blue-700" />
          ) : (
            <Repeat className="h-5 w-5 text-blue-700" />
          )}
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              {mode === 'checkin' ? 'Passenger QR Check-In' : 'Passenger Flight Rebooking'}
            </h1>
            <p className="text-xs text-slate-500">
              Secure HMAC-verified self-service portal linked to your AeroNexus booking.
            </p>
          </div>
        </div>

        {loading && <p className="text-sm text-slate-500">Verifying secure token…</p>}

        {error && (
          <div className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-800">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-800">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{success}</span>
          </div>
        )}

        {!loading && mode === 'checkin' && checkInInfo && (
          <div className="space-y-4 text-sm">
            <div className="grid grid-cols-2 gap-3 rounded-md border border-slate-200 bg-slate-50 p-4 text-xs">
              <div>
                <p className="text-slate-500">Passenger</p>
                <p className="mt-0.5 font-semibold text-slate-900">{checkInInfo.passenger.fullName}</p>
              </div>
              <div>
                <p className="text-slate-500">Booking Reference</p>
                <p className="mt-0.5 font-mono font-semibold text-blue-700">
                  {checkInInfo.booking.bookingReference}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Flight</p>
                <p className="mt-0.5 font-mono font-medium text-slate-900">
                  {checkInInfo.flight.flightNumber} ({checkInInfo.flight.route})
                </p>
              </div>
              <div>
                <p className="text-slate-500">Seat / Status</p>
                <p className="mt-0.5 font-mono text-slate-900">
                  {checkInInfo.booking.seatNumber} · {checkInInfo.booking.travelStatus}
                </p>
              </div>
            </div>

            {checkInInfo.canCheckIn ? (
              <button
                type="button"
                onClick={() => void handleConfirmCheckIn()}
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                {submitting ? 'Checking In…' : 'Complete Check-In'}
              </button>
            ) : (
              <p className="flex items-center gap-2 text-xs text-amber-800">
                <AlertTriangle className="h-4 w-4" />
                {checkInInfo.alreadyCheckedIn
                  ? `Already checked in (${checkInInfo.booking.travelStatus}). Duplicate check-in prevented.`
                  : 'This booking is not eligible for check-in.'}
              </p>
            )}
          </div>
        )}

        {!loading && mode === 'rebook' && rebookInfo && (
          <div className="space-y-4 text-sm">
            <div className="rounded-md border border-slate-200 bg-slate-50 p-4 text-xs space-y-1">
              <p className="font-semibold text-slate-900">
                {rebookInfo.passenger.fullName} · Ref {rebookInfo.booking.bookingReference}
              </p>
              <p className="font-mono text-slate-700">
                Current flight: {rebookInfo.currentFlight.flightNumber} ({rebookInfo.currentFlight.route}) —{' '}
                {rebookInfo.currentFlight.status}
              </p>
            </div>

            {rebookInfo.alreadyUsed ? (
              <p className="flex items-center gap-2 text-xs text-emerald-800">
                <CheckCircle2 className="h-4 w-4" />
                This rebooking link was already used (rebooked to {rebookInfo.rebookedToFlightId}).
              </p>
            ) : (
              <div className="space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Available Alternative Flights
                </p>
                <div className="space-y-2">
                  {rebookInfo.options.map((opt) => (
                    <label
                      key={opt.flightId}
                      className={`flex cursor-pointer items-center justify-between rounded-md border p-3 text-xs transition-colors ${
                        selectedFlightId === opt.flightId
                          ? 'border-blue-600 bg-blue-50/70'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <input
                          type="radio"
                          name="rebook-option"
                          checked={selectedFlightId === opt.flightId}
                          onChange={() => setSelectedFlightId(opt.flightId)}
                        />
                        <div>
                          <p className="font-mono font-semibold text-slate-900">
                            {opt.flightNumber} · {opt.route}
                          </p>
                          <p className="text-slate-600">
                            {opt.matchTier.replace(/_/g, ' ')} · Status: {opt.status} · Suggested seat{' '}
                            {opt.suggestedSeat}
                          </p>
                        </div>
                      </div>
                    </label>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => void handleConfirmRebook()}
                  disabled={submitting || !selectedFlightId}
                  className="inline-flex items-center gap-2 rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Repeat className="h-4 w-4" />
                  {submitting ? 'Confirming…' : 'Confirm New Flight'}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
