import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  MessageSquare,
  QrCode,
  RefreshCw,
  Repeat,
  Send,
  ShieldCheck,
  Sparkles,
  XCircle,
} from 'lucide-react';
import type { BookingWithRelations, Disruption, Flight } from '../db/models';
import {
  backendApi,
  type AiProviderStatusResponse,
  type CheckInInspectResponse,
  type CheckInValidateResponse,
  type DisruptionAiResponse,
  type QrCheckInGenerateResponse,
  type RebookingConfirmResponse,
  type RebookingLinkGenerateResponse,
  type RebookingOptionsResponse,
  type WhatsAppEventType,
  type WhatsAppMessageItem,
  type WhatsAppSendMode,
  type WhatsAppStatusResponse,
  type WhatsAppVerifyResponse,
} from '../lib/backendApi';

export type CommsSection = 'ai_fallback' | 'whatsapp' | 'qr_checkin' | 'rebooking';

interface PassengerCommsViewProps {
  bookings: BookingWithRelations[];
  flights: Flight[];
  disruptions: Disruption[];
  isFlaskConnected: boolean;
  canMutate: boolean;
  initialSection?: CommsSection;
  initialBookingId?: string;
  onBookingUpdated: (updatedBooking?: {
    id: string;
    flightId: string;
    seatNumber: string;
    bookingStatus: string;
    travelStatus: string;
    updatedAt: string;
  }) => void;
}

const WHATSAPP_EVENTS: Array<{ id: WhatsAppEventType; label: string }> = [
  { id: 'FLIGHT_DELAY', label: 'Flight Delay' },
  { id: 'FLIGHT_CANCELLATION', label: 'Flight Cancellation' },
  { id: 'DISRUPTION_ALERT', label: 'Disruption Alert' },
  { id: 'RECOVERY_PLAN', label: 'Recovery Plan' },
  { id: 'REBOOKING_UPDATE', label: 'Rebooking Update' },
];

export function PassengerCommsView({
  bookings,
  flights,
  disruptions,
  isFlaskConnected,
  canMutate,
  initialSection = 'ai_fallback',
  initialBookingId,
  onBookingUpdated,
}: PassengerCommsViewProps) {
  const [section, setSection] = useState<CommsSection>(initialSection);

  // Sync deep-links from Bookings / Passengers view
  useEffect(() => {
    setSection(initialSection);
  }, [initialSection]);

  // --- Subtask 3.3.1: Groq AI Fallback ---
  const [aiStatus, setAiStatus] = useState<AiProviderStatusResponse | null>(null);
  const [loadingAiStatus, setLoadingAiStatus] = useState(false);
  const [testingFallback, setTestingFallback] = useState(false);
  const [simulateOutage, setSimulateOutage] = useState(true);
  const [aiResult, setAiResult] = useState<DisruptionAiResponse | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  // --- Subtask 3.3.2: Twilio WhatsApp ---
  const [waStatus, setWaStatus] = useState<WhatsAppStatusResponse | null>(null);
  const [waMessages, setWaMessages] = useState<WhatsAppMessageItem[]>([]);
  const [loadingWa, setLoadingWa] = useState(false);
  const [sendingWa, setSendingWa] = useState(false);
  const [waBookingId, setWaBookingId] = useState<string>(initialBookingId || bookings[0]?.id || '');
  const [waEventType, setWaEventType] = useState<WhatsAppEventType>('FLIGHT_DELAY');
  const [waSendMode, setWaSendMode] = useState<WhatsAppSendMode>('auto');
  const [waPhoneOverride, setWaPhoneOverride] = useState('');
  const [waCustomNote, setWaCustomNote] = useState('');
  const [waActionLink, setWaActionLink] = useState('');
  const [waError, setWaError] = useState<string | null>(null);
  const [waLastSent, setWaLastSent] = useState<WhatsAppMessageItem | null>(null);
  const [verifyingWa, setVerifyingWa] = useState(false);
  const [waVerifyResult, setWaVerifyResult] = useState<WhatsAppVerifyResponse | null>(null);
  const [refreshingWaId, setRefreshingWaId] = useState<string | null>(null);

  // --- Subtask 3.3.3: QR Check-In ---
  const [qrBookingId, setQrBookingId] = useState<string>(initialBookingId || 'BKG-3007');
  const [generatingQr, setGeneratingQr] = useState(false);
  const [qrData, setQrData] = useState<QrCheckInGenerateResponse | null>(null);
  const [qrTokenInput, setQrTokenInput] = useState('');
  const [qrInspect, setQrInspect] = useState<CheckInInspectResponse | null>(null);
  const [qrValidateRes, setQrValidateRes] = useState<CheckInValidateResponse | null>(null);
  const [qrError, setQrError] = useState<string | null>(null);
  const [validatingQr, setValidatingQr] = useState(false);

  // --- Subtask 3.3.3: Rebooking Links ---
  const [rbkBookingId, setRbkBookingId] = useState<string>(initialBookingId || 'BKG-3004');
  const [rbkForce, setRbkForce] = useState(false);
  const [generatingRbk, setGeneratingRbk] = useState(false);
  const [rbkData, setRbkData] = useState<RebookingLinkGenerateResponse | null>(null);
  const [rbkTokenInput, setRbkTokenInput] = useState('');
  const [rbkOptions, setRbkOptions] = useState<RebookingOptionsResponse | null>(null);
  const [rbkSelectedFlightId, setRbkSelectedFlightId] = useState('');
  const [rbkConfirmRes, setRbkConfirmRes] = useState<RebookingConfirmResponse | null>(null);
  const [rbkError, setRbkError] = useState<string | null>(null);
  const [loadingRbk, setLoadingRbk] = useState(false);

  const [copiedMsg, setCopiedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (initialBookingId) {
      setWaBookingId(initialBookingId);
      setQrBookingId(initialBookingId);
      setRbkBookingId(initialBookingId);
    }
  }, [initialBookingId]);

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMsg(`${label} copied`);
      window.setTimeout(() => setCopiedMsg(null), 2200);
    } catch {
      setCopiedMsg('Copy unavailable');
    }
  };

  const loadAiStatus = useCallback(async () => {
    setLoadingAiStatus(true);
    try {
      const res = await backendApi.ai.getProviders({ preferFlask: isFlaskConnected });
      if (res.ok) setAiStatus(res.data);
      else setAiError(res.error);
    } finally {
      setLoadingAiStatus(false);
    }
  }, [isFlaskConnected]);

  const loadWhatsApp = useCallback(async () => {
    setLoadingWa(true);
    try {
      const [st, msgs] = await Promise.all([
        backendApi.whatsapp.getStatus({ preferFlask: isFlaskConnected }),
        backendApi.whatsapp.listMessages({ preferFlask: isFlaskConnected }),
      ]);
      if (st.ok) setWaStatus(st.data);
      if (msgs.ok) setWaMessages(msgs.data.items);
    } finally {
      setLoadingWa(false);
    }
  }, [isFlaskConnected]);

  useEffect(() => {
    void loadAiStatus();
    void loadWhatsApp();
  }, [loadAiStatus, loadWhatsApp]);

  const handleTestAiFallback = async () => {
    setAiError(null);
    setTestingFallback(true);
    try {
      const sampleDis = disruptions[0];
      const res = await backendApi.ai.analyzeDisruption(
        {
          disruptionId: sampleDis?.id ?? 'DIS-6001',
          disruptionType: sampleDis?.disruptionType ?? 'AIR_TRAFFIC',
          severity: sampleDis?.severity ?? 'HIGH',
          rootCause: sampleDis?.rootCause ?? 'Terminal airspace flow restriction',
          description:
            sampleDis?.description ??
            'Coordinated test verifying primary Gemini execution and automatic Groq Cloud fallback handling.',
          delayDurationMinutes: sampleDis?.delayDurationMinutes ?? 45,
          affectedFlights: flights
            .filter((f) => f.status === 'DELAYED' || f.status === 'CANCELLED')
            .slice(0, 3)
            .map((f) => f.flightNumber),
          simulatePrimaryFailure: simulateOutage,
          allowSimulatedFallback: true,
        },
        { preferFlask: isFlaskConnected }
      );
      if (!res.ok) {
        setAiError(res.error);
        return;
      }
      setAiResult(res.data);
      await loadAiStatus();
    } finally {
      setTestingFallback(false);
    }
  };

  const handleSendWhatsApp = async () => {
    setWaError(null);
    setWaLastSent(null);
    if (!waBookingId) {
      setWaError('Select a booking first.');
      return;
    }
    setSendingWa(true);
    try {
      const res = await backendApi.whatsapp.send(
        {
          bookingId: waBookingId,
          eventType: waEventType,
          sendMode: waSendMode,
          ...(waPhoneOverride.trim() ? { phoneOverride: waPhoneOverride.trim() } : {}),
          ...(waCustomNote.trim() ? { customNote: waCustomNote.trim() } : {}),
          ...(waActionLink.trim() ? { actionLink: waActionLink.trim() } : {}),
        },
        { preferFlask: isFlaskConnected }
      );
      if (!res.ok) {
        setWaError(res.error);
        await loadWhatsApp();
        return;
      }
      setWaLastSent(res.data.item);
      await loadWhatsApp();
    } finally {
      setSendingWa(false);
    }
  };

  const handleRefreshWaStatus = async (msgId: string) => {
    setWaError(null);
    setRefreshingWaId(msgId);
    try {
      const res = await backendApi.whatsapp.refreshStatus(msgId, { preferFlask: isFlaskConnected });
      if (!res.ok) {
        setWaError(res.error);
        return;
      }
      await loadWhatsApp();
    } finally {
      setRefreshingWaId(null);
    }
  };

  const handleVerifyTwilio = async () => {
    setWaError(null);
    setWaVerifyResult(null);
    setVerifyingWa(true);
    try {
      const res = await backendApi.whatsapp.verifyCredentials({ preferFlask: isFlaskConnected });
      if (!res.ok) {
        setWaError(res.error);
        return;
      }
      setWaVerifyResult(res.data);
      await loadWhatsApp();
    } finally {
      setVerifyingWa(false);
    }
  };

  const handleGenerateQr = async () => {
    setQrError(null);
    setQrInspect(null);
    setQrValidateRes(null);
    if (!qrBookingId) {
      setQrError('Select a booking to generate a QR check-in code.');
      return;
    }
    setGeneratingQr(true);
    try {
      const res = await backendApi.checkin.generate(qrBookingId, { preferFlask: isFlaskConnected });
      if (!res.ok) {
        setQrError(res.error);
        return;
      }
      setQrData(res.data);
      setQrTokenInput(res.data.token);
      setWaActionLink(res.data.checkInUrl);
    } finally {
      setGeneratingQr(false);
    }
  };

  const handleInspectQr = async () => {
    setQrError(null);
    setQrInspect(null);
    if (!qrTokenInput.trim()) {
      setQrError('Paste or generate a QR check-in token first.');
      return;
    }
    const res = await backendApi.checkin.inspect(qrTokenInput.trim(), { preferFlask: isFlaskConnected });
    if (!res.ok) {
      setQrError(`${res.code ?? 'ERROR'}: ${res.error}`);
      return;
    }
    setQrInspect(res.data);
  };

  const handleValidateQr = async () => {
    setQrError(null);
    setQrValidateRes(null);
    if (!qrTokenInput.trim()) {
      setQrError('Paste or generate a QR check-in token first.');
      return;
    }
    setValidatingQr(true);
    try {
      const res = await backendApi.checkin.validate(qrTokenInput.trim(), { preferFlask: isFlaskConnected });
      if (!res.ok) {
        setQrError(`${res.code ?? 'ERROR'}: ${res.error}`);
        return;
      }
      setQrValidateRes(res.data);
      onBookingUpdated(res.data.booking);
    } finally {
      setValidatingQr(false);
    }
  };

  const handleGenerateRebooking = async () => {
    setRbkError(null);
    setRbkOptions(null);
    setRbkConfirmRes(null);
    if (!rbkBookingId) {
      setRbkError('Select a booking first.');
      return;
    }
    setGeneratingRbk(true);
    try {
      const res = await backendApi.rebooking.generate(rbkBookingId, rbkForce, {
        preferFlask: isFlaskConnected,
      });
      if (!res.ok) {
        setRbkError(`${res.code ?? 'ERROR'}: ${res.error}`);
        return;
      }
      setRbkData(res.data);
      setRbkTokenInput(res.data.token);
      setWaActionLink(res.data.rebookingUrl);
    } finally {
      setGeneratingRbk(false);
    }
  };

  const handleLoadRebookingOptions = async () => {
    setRbkError(null);
    setRbkOptions(null);
    if (!rbkTokenInput.trim()) {
      setRbkError('Paste or generate a rebooking token first.');
      return;
    }
    setLoadingRbk(true);
    try {
      const res = await backendApi.rebooking.getOptions(rbkTokenInput.trim(), {
        preferFlask: isFlaskConnected,
      });
      if (!res.ok) {
        setRbkError(`${res.code ?? 'ERROR'}: ${res.error}`);
        return;
      }
      setRbkOptions(res.data);
      if (res.data.options.length > 0) {
        setRbkSelectedFlightId(res.data.options[0].flightId);
      }
    } finally {
      setLoadingRbk(false);
    }
  };

  const handleConfirmRebooking = async () => {
    setRbkError(null);
    setRbkConfirmRes(null);
    if (!rbkTokenInput.trim() || !rbkSelectedFlightId) {
      setRbkError('Load options and select an alternative flight first.');
      return;
    }
    setLoadingRbk(true);
    try {
      const res = await backendApi.rebooking.confirm(
        { token: rbkTokenInput.trim(), newFlightId: rbkSelectedFlightId },
        { preferFlask: isFlaskConnected }
      );
      if (!res.ok) {
        setRbkError(`${res.code ?? 'ERROR'}: ${res.error}`);
        return;
      }
      setRbkConfirmRes(res.data);
      onBookingUpdated(res.data.booking);
    } finally {
      setLoadingRbk(false);
    }
  };

  const selectedWaBooking = bookings.find((b) => b.id === waBookingId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-blue-700">
            <MessageSquare className="h-3.5 w-3.5" />
            <span>Milestone 3.3 • AI Recovery &amp; Passenger Communications</span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Passenger Comms &amp; AI Fallback
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manage Groq model fallback, Twilio WhatsApp alerts, signed QR check-in codes, and
            passenger-specific rebooking links.
          </p>
        </div>
        {copiedMsg && (
          <span className="inline-flex items-center gap-1.5 rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {copiedMsg}
          </span>
        )}
      </div>

      {/* Sub-navigation tabs */}
      <div
        className="flex flex-wrap gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1"
        role="tablist"
        aria-label="Milestone 3.3 sections"
      >
        {(
          [
            ['ai_fallback', 'AI Provider & Groq Fallback', Sparkles],
            ['whatsapp', 'Twilio WhatsApp Alerts', MessageSquare],
            ['qr_checkin', 'QR Check-In', QrCode],
            ['rebooking', 'Rebooking Links', Repeat],
          ] as Array<[CommsSection, string, typeof Sparkles]>
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={section === id}
            onClick={() => setSection(id)}
            className={`inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              section === id
                ? 'bg-white text-blue-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* 3.3.1 AI Provider & Groq Fallback */}
      {section === 'ai_fallback' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Primary: {aiStatus?.primary.label ?? 'Google Gemini'}
                </h2>
                <span
                  className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                    aiStatus?.primary.configured
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  {aiStatus?.primary.configured ? 'CONFIGURED' : 'NOT CONFIGURED'}
                </span>
              </div>
              <p className="mt-2 font-mono text-xs text-slate-600">
                Model: {aiStatus?.primary.model ?? 'gemini-helium'}
              </p>
              <p className="mt-0.5 font-mono text-xs text-slate-500">
                Timeout: {Math.round((aiStatus?.primary.timeoutMs ?? 25000) / 1000)}s
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-slate-900">
                  Fallback: {aiStatus?.fallback.label ?? 'Groq Cloud'}
                </h2>
                <span
                  className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                    aiStatus?.fallback.configured
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  {aiStatus?.fallback.configured ? 'CONFIGURED' : 'SIMULATED TEST MODE'}
                </span>
              </div>
              <p className="mt-2 font-mono text-xs text-slate-600">
                Model: {aiStatus?.fallback.model ?? 'llama-3.3-70b-versatile'}
              </p>
              <p className="mt-0.5 font-mono text-xs text-slate-500">
                Timeout: {Math.round((aiStatus?.fallback.timeoutMs ?? 20000) / 1000)}s
                {aiStatus?.fallback.missingEnvVars?.length
                  ? ` · Missing: ${aiStatus.fallback.missingEnvVars.join(', ')}`
                  : ''}
              </p>
            </div>
          </div>

          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Test Automatic Fallback Execution
                </h3>
                <p className="text-xs text-slate-500">
                  Runs the real `/api/ai/analyze-disruption` provider chain (Gemini → Groq → explicit
                  simulated fallback if Groq key is not configured).
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadAiStatus()}
                  disabled={loadingAiStatus}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingAiStatus ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => void handleTestAiFallback()}
                  disabled={testingFallback}
                  className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  <Sparkles className={`h-3.5 w-3.5 ${testingFallback ? 'animate-spin' : ''}`} />
                  {testingFallback ? 'Running…' : 'Run Provider Test'}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={simulateOutage}
                onChange={(e) => setSimulateOutage(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <span>Simulate primary Gemini outage to trigger automatic Groq fallback path</span>
            </label>

            {aiError && (
              <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                {aiError}
              </div>
            )}

            {aiResult && (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        aiResult.mode === 'SIMULATED'
                          ? 'border-amber-200 bg-amber-50 text-amber-800'
                          : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {aiResult.mode ?? 'LIVE'}
                    </span>
                    <span className="font-mono text-xs font-semibold text-slate-800">
                      Provider used: {aiResult.provider} ({aiResult.model})
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-500">
                    fallbackUsed: {String(Boolean(aiResult.fallbackUsed))}
                  </span>
                </div>

                {aiResult.fallbackReason && (
                  <p className="rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
                    {aiResult.fallbackReason}
                  </p>
                )}

                <p className="text-sm text-slate-800">{aiResult.analysis.executiveSummary}</p>

                {aiResult.attempts && aiResult.attempts.length > 0 && (
                  <div className="overflow-x-auto rounded border border-slate-200 bg-white">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                      <thead className="bg-slate-50 text-slate-600">
                        <tr>
                          <th className="px-3 py-1.5 font-semibold">Provider</th>
                          <th className="px-3 py-1.5 font-semibold">Model</th>
                          <th className="px-3 py-1.5 font-semibold">Status</th>
                          <th className="px-3 py-1.5 font-semibold">Latency</th>
                          <th className="px-3 py-1.5 font-semibold">Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {aiResult.attempts.map((a, idx) => (
                          <tr key={`${a.provider}-${idx}`}>
                            <td className="px-3 py-1.5 font-mono font-medium">{a.provider}</td>
                            <td className="px-3 py-1.5 font-mono text-slate-600">{a.model}</td>
                            <td className="px-3 py-1.5 font-mono">{a.status}</td>
                            <td className="px-3 py-1.5 font-mono tabular-nums">{a.durationMs}ms</td>
                            <td className="px-3 py-1.5 text-slate-600">{a.error ?? 'OK'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* 3.3.2 Twilio WhatsApp Notifications */}
      {section === 'whatsapp' && (
        <div className="space-y-5">
          <div className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Twilio WhatsApp Notification Service
                </h2>
                <p className="text-xs text-slate-500">
                  {waStatus?.configured
                    ? waStatus.baseConfigValid === false
                      ? 'Twilio variables detected, but one or more values need formatting fixes.'
                      : waStatus.contentSidConfigured && waStatus.contentSidFormatValid !== false
                      ? 'Twilio LIVE mode active with Content Template SID configured on backend (values hidden).'
                      : waStatus.isSandboxSender
                      ? 'Twilio Sandbox LIVE mode active — normal Message Body supported without TWILIO_CONTENT_SID during an active 24h recipient session.'
                      : 'Twilio LIVE mode active (Body mode for active 24h WhatsApp sessions; configure TWILIO_CONTENT_SID for approved template messages).'
                    : `Safe SIMULATED mode active — missing: ${(
                        waStatus?.missingEnvVars ?? [
                          'TWILIO_ACCOUNT_SID',
                          'TWILIO_AUTH_TOKEN',
                          'TWILIO_WHATSAPP_FROM',
                        ]
                      ).join(', ')}.`}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {waStatus?.configured && waStatus.isSandboxSender && (
                  <span className="rounded border border-sky-200 bg-sky-50 px-2 py-1 font-mono text-[11px] font-semibold text-sky-700">
                    SANDBOX
                  </span>
                )}
                {waStatus?.configured && (
                  <span
                    className={`rounded border px-2 py-1 font-mono text-[11px] font-semibold ${
                      waStatus.contentSidConfigured
                        ? waStatus.contentSidFormatValid === false
                          ? 'border-rose-200 bg-rose-50 text-rose-700'
                          : 'border-blue-200 bg-blue-50 text-blue-700'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    {waStatus.contentSidConfigured
                      ? waStatus.contentSidFormatValid === false
                        ? 'TEMPLATE: INVALID'
                        : 'TEMPLATE: CONFIGURED'
                      : 'BODY MODE (NO TEMPLATE SID)'}
                  </span>
                )}
                <span
                  className={`rounded border px-2.5 py-1 font-mono text-xs font-semibold ${
                    waStatus?.mode === 'LIVE'
                      ? waStatus.baseConfigValid === false
                        ? 'border-rose-200 bg-rose-50 text-rose-700'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-700'
                      : 'border-amber-200 bg-amber-50 text-amber-800'
                  }`}
                >
                  MODE: {waStatus?.mode ?? 'SIMULATED'}
                </span>
              </div>
            </div>

            {waStatus?.configIssues && waStatus.configIssues.length > 0 && (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  Twilio configuration checks need attention
                </div>
                <ul className="list-disc pl-5 space-y-0.5">
                  {waStatus.configIssues.map((issue, idx) => (
                    <li key={idx}>{issue}</li>
                  ))}
                </ul>
              </div>
            )}

            {waStatus?.configured &&
              waStatus.baseConfigValid !== false &&
              !waStatus.contentSidConfigured &&
              waStatus.isSandboxSender === false && (
                <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    Sender is not the Twilio WhatsApp Sandbox
                  </div>
                  <p className="mt-0.5">
                    No <span className="font-mono">TWILIO_CONTENT_SID</span> is configured and{' '}
                    <span className="font-mono">TWILIO_WHATSAPP_FROM</span> is not{' '}
                    <span className="font-mono">whatsapp:+14155238886</span>. Twilio may reject
                    free-form <span className="font-mono">Body</span> messages with error{' '}
                    <span className="font-mono">21654 (ContentSid Required)</span> unless you
                    switch <span className="font-mono">TWILIO_WHATSAPP_FROM</span> to the Sandbox
                    sender (with an active 24h recipient session) or configure an approved{' '}
                    <span className="font-mono">TWILIO_CONTENT_SID</span> (<span className="font-mono">HX...</span>).
                  </p>
                </div>
              )}

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Booking</label>
                <select
                  value={waBookingId}
                  onChange={(e) => setWaBookingId(e.target.value)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="">Select a booking…</option>
                  {bookings.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.bookingReference} ({b.id}) — {b.passenger.fullName} · {b.flight.flightNumber}
                    </option>
                  ))}
                </select>
                {selectedWaBooking && (
                  <p className="mt-1 font-mono text-[11px] text-slate-500">
                    Passenger phone: {selectedWaBooking.passenger.phoneNumber}
                    {' → '}
                    {selectedWaBooking.passenger.phoneNumber.replace(/^whatsapp:/i, '').replace(/[\s\-().]/g, '')}
                    {' · '}Flight: {selectedWaBooking.flight.status}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">Event Type</label>
                <select
                  value={waEventType}
                  onChange={(e) => setWaEventType(e.target.value as WhatsAppEventType)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  {WHATSAPP_EVENTS.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Phone Override (E.164 optional)
                </label>
                <input
                  type="text"
                  value={waPhoneOverride}
                  onChange={(e) => setWaPhoneOverride(e.target.value)}
                  placeholder="+14155550199"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-sm text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Action Link (QR check-in or rebooking URL, optional)
                </label>
                <input
                  type="text"
                  value={waActionLink}
                  onChange={(e) => setWaActionLink(e.target.value)}
                  placeholder="Auto-filled when you generate a QR or rebooking link"
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Delivery Method
                </label>
                <select
                  value={waSendMode}
                  onChange={(e) => setWaSendMode(e.target.value as WhatsAppSendMode)}
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="auto">
                    Auto (
                    {waStatus?.contentSidConfigured && waStatus?.contentSidFormatValid !== false
                      ? 'Use Content Template'
                      : 'Use Message Body'}
                    )
                  </option>
                  <option value="body">Message Body (Sandbox / active 24h session)</option>
                  <option value="template">Content Template (requires TWILIO_CONTENT_SID)</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  Operational Note (optional)
                </label>
                <input
                  type="text"
                  value={waCustomNote}
                  onChange={(e) => setWaCustomNote(e.target.value)}
                  placeholder="e.g., Gate reassigned to A4; meal vouchers available at Desk 3."
                  className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                />
              </div>
            </div>

            {waVerifyResult && (
              <div className="flex items-start gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Twilio credentials verified (Account status:{' '}
                  <span className="font-mono font-semibold">{waVerifyResult.accountStatus}</span>
                  {waVerifyResult.contentSidConfigured
                    ? waVerifyResult.contentTemplateVerified
                      ? ` · Content Template verified (${waVerifyResult.contentTemplateVariablesCount ?? 0} variable(s))`
                      : ` · Template check warning: ${waVerifyResult.contentTemplateError ?? 'Unable to verify template.'}`
                    : ''}
                  ). {waVerifyResult.note}
                </span>
              </div>
            )}

            {waError && (
              <div className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{waError}</span>
              </div>
            )}

            {waLastSent && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3.5 text-xs text-emerald-900 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                  <span>
                    {waLastSent.mode === 'LIVE'
                      ? `Accepted by Twilio WhatsApp (${waLastSent.deliveryMode === 'TEMPLATE' ? 'Content Template' : 'Message Body'}) — check Delivery Log for final confirmation`
                      : 'Simulated WhatsApp Alert Logged (NOT sent via Twilio)'}
                  </span>
                  <span className="font-mono">{waLastSent.deliveryStatus}</span>
                </div>
                <p className="font-mono text-[11px] text-emerald-800">
                  To: {waLastSent.toPhone} · SID: {waLastSent.twilioMessageSid ?? '—'}
                </p>
                <p className="whitespace-pre-line text-slate-800">{waLastSent.messageBody}</p>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void loadWhatsApp()}
                  disabled={loadingWa}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingWa ? 'animate-spin' : ''}`} />
                  Refresh Log
                </button>
                <button
                  type="button"
                  onClick={() => void handleVerifyTwilio()}
                  disabled={verifyingWa || !canMutate}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <ShieldCheck className={`h-3.5 w-3.5 ${verifyingWa ? 'animate-pulse' : ''}`} />
                  {verifyingWa ? 'Verifying…' : 'Verify Credentials'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => void handleSendWhatsApp()}
                disabled={sendingWa || !canMutate}
                className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
              >
                <Send className="h-3.5 w-3.5" />
                {sendingWa ? 'Sending…' : waStatus?.mode === 'LIVE' ? 'Send WhatsApp Alert' : 'Send Simulated Alert'}
              </button>
            </div>
          </div>

          <section className="rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-5 py-3">
              <h3 className="text-sm font-semibold text-slate-900">
                WhatsApp Delivery Log ({waMessages.length})
              </h3>
            </div>
            {waMessages.length === 0 ? (
              <p className="px-5 py-6 text-sm text-slate-500">No WhatsApp messages logged yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-4 py-2 font-semibold">Mode / Method</th>
                      <th className="px-4 py-2 font-semibold">Event</th>
                      <th className="px-4 py-2 font-semibold">Passenger / Ref</th>
                      <th className="px-4 py-2 font-semibold">Recipient</th>
                      <th className="px-4 py-2 font-semibold">Delivery Status</th>
                      <th className="px-4 py-2 font-semibold">Message / Error</th>
                      <th className="px-4 py-2 font-semibold text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {waMessages.map((m) => {
                      const isFailed = m.deliveryStatus === 'FAILED' || m.deliveryStatus === 'UNDELIVERED';
                      const isConfirmed = m.deliveryStatus === 'DELIVERED' || m.deliveryStatus === 'READ';
                      return (
                        <tr key={m.id}>
                          <td className="px-4 py-2 whitespace-nowrap">
                            <span
                              className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                                m.mode === 'LIVE'
                                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                  : 'border-amber-200 bg-amber-50 text-amber-800'
                              }`}
                            >
                              {m.mode}
                              {m.deliveryMode && m.mode === 'LIVE' ? ` · ${m.deliveryMode}` : ''}
                            </span>
                          </td>
                          <td className="px-4 py-2 font-mono text-slate-700 whitespace-nowrap">
                            {m.eventType}
                          </td>
                          <td className="px-4 py-2 whitespace-nowrap">
                            {m.passengerName}{' '}
                            <span className="font-mono text-slate-500">
                              {m.bookingReference ?? ''}
                            </span>
                          </td>
                          <td className="px-4 py-2 font-mono text-slate-600 whitespace-nowrap">
                            {m.toPhone}
                          </td>
                          <td className="px-4 py-2 whitespace-nowrap">
                            <span
                              className={`font-mono font-semibold ${
                                isFailed
                                  ? 'text-rose-700'
                                  : isConfirmed
                                  ? 'text-emerald-700'
                                  : 'text-slate-800'
                              }`}
                            >
                              {m.deliveryStatus}
                            </span>
                          </td>
                          <td className="max-w-sm px-4 py-2 text-slate-600">
                            <div className="truncate" title={m.messageBody}>
                              {m.messageBody}
                            </div>
                            {m.errorMessage && (
                              <div className="mt-0.5 truncate text-[11px] text-rose-700" title={m.errorMessage}>
                                {m.twilioErrorCode ? `[Twilio ${m.twilioErrorCode}] ` : ''}
                                {m.errorMessage}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2 text-right whitespace-nowrap">
                            {m.mode === 'LIVE' && m.twilioMessageSid && (
                              <button
                                type="button"
                                onClick={() => void handleRefreshWaStatus(m.id)}
                                disabled={refreshingWaId === m.id}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                <RefreshCw className={`h-3 w-3 ${refreshingWaId === m.id ? 'animate-spin' : ''}`} />
                                Check
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* 3.3.3 QR Check-In */}
      {section === 'qr_checkin' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Generate Passenger QR Check-In</h2>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Select Booking</label>
              <select
                value={qrBookingId}
                onChange={(e) => setQrBookingId(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {bookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bookingReference} ({b.id}) — {b.passenger.fullName} · {b.flight.flightNumber}{' '}
                    [{b.travelStatus}]
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              onClick={() => void handleGenerateQr()}
              disabled={generatingQr || !canMutate}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <QrCode className="h-4 w-4" />
              {generatingQr ? 'Generating…' : 'Generate Signed QR Code'}
            </button>

            {qrData && (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-4 space-y-3">
                <div className="flex flex-col items-center gap-3 sm:flex-row">
                  <img
                    src={qrData.qrCodeDataUrl}
                    alt={`QR Check-In for ${qrData.booking.bookingReference}`}
                    className="h-40 w-40 rounded border border-slate-200 bg-white p-1"
                  />
                  <div className="space-y-1 text-xs">
                    <p className="font-mono text-sm font-bold text-slate-900">
                      Ref: {qrData.booking.bookingReference} · Seat {qrData.booking.seatNumber}
                    </p>
                    <p className="font-medium text-slate-800">{qrData.passenger.fullName}</p>
                    <p className="font-mono text-slate-600">
                      {qrData.flight.flightNumber} ({qrData.flight.route}) · {qrData.flight.status}
                    </p>
                    <p className="font-mono text-[11px] text-slate-500">
                      Status: {qrData.booking.travelStatus} · Token ID: {qrData.jti}
                    </p>
                    <div className="flex flex-wrap gap-2 pt-1.5">
                      <button
                        type="button"
                        onClick={() => void copyText('Check-in link', qrData.checkInUrl)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <Copy className="h-3 w-3" />
                        Copy Link
                      </button>
                      <a
                        href={`#/checkin?token=${encodeURIComponent(qrData.token)}`}
                        className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Open Portal
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Validate QR Check-In Token</h2>
            <p className="text-xs text-slate-500">
              Verifies HMAC-SHA256 signature, passenger binding, cancellation status, and prevents
              duplicate check-ins.
            </p>
            <textarea
              value={qrTokenInput}
              onChange={(e) => setQrTokenInput(e.target.value)}
              rows={3}
              placeholder="Paste signed QR token here (auto-filled when you generate above)…"
              className="w-full rounded-md border border-slate-300 bg-white p-2.5 font-mono text-xs text-slate-900"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleInspectQr()}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                Inspect Token
              </button>
              <button
                type="button"
                onClick={() => void handleValidateQr()}
                disabled={validatingQr}
                className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {validatingQr ? 'Validating…' : 'Confirm Check-In'}
              </button>
            </div>

            {qrError && (
              <div className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{qrError}</span>
              </div>
            )}

            {qrInspect && (
              <div className="rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900 space-y-1">
                <p className="font-semibold">
                  Token Valid · {qrInspect.booking.bookingReference} ({qrInspect.passenger.fullName})
                </p>
                <p className="font-mono">
                  Flight: {qrInspect.flight.flightNumber} ({qrInspect.flight.route}) · Current Status:{' '}
                  {qrInspect.booking.travelStatus}
                </p>
                <p>
                  Can check in: <strong>{qrInspect.canCheckIn ? 'YES' : 'NO (Already checked in / cancelled)'}</strong>
                </p>
              </div>
            )}

            {qrValidateRes && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 space-y-1">
                <p className="flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  {qrValidateRes.status}: {qrValidateRes.message}
                </p>
                <p className="font-mono">
                  Booking {qrValidateRes.booking.bookingReference} updated to{' '}
                  {qrValidateRes.booking.travelStatus}.
                </p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* 3.3.3 Rebooking Links */}
      {section === 'rebooking' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Generate Passenger Rebooking Link
            </h2>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">Select Booking</label>
              <select
                value={rbkBookingId}
                onChange={(e) => setRbkBookingId(e.target.value)}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
              >
                {bookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.bookingReference} ({b.id}) — {b.passenger.fullName} · {b.flight.flightNumber}{' '}
                    [{b.flight.status}]
                  </option>
                ))}
              </select>
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={rbkForce}
                onChange={(e) => setRbkForce(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>Allow manual link even if flight is not currently marked disrupted</span>
            </label>
            <button
              type="button"
              onClick={() => void handleGenerateRebooking()}
              disabled={generatingRbk || !canMutate}
              className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            >
              <Repeat className="h-4 w-4" />
              {generatingRbk ? 'Generating…' : 'Generate Rebooking Link'}
            </button>

            {rbkData && (
              <div className="rounded-md border border-slate-200 bg-slate-50 p-4 space-y-2 text-xs">
                <p className="font-semibold text-slate-900">
                  {rbkData.passenger.fullName} · Ref {rbkData.booking.bookingReference}
                </p>
                <p className="font-mono text-slate-600">
                  Current: {rbkData.flight.flightNumber} ({rbkData.flight.route}) ·{' '}
                  {rbkData.flight.status}
                </p>
                <p className="break-all rounded border border-slate-200 bg-white p-2 font-mono text-[11px] text-slate-700">
                  {rbkData.rebookingUrl}
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void copyText('Rebooking link', rbkData.rebookingUrl)}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Copy className="h-3 w-3" />
                    Copy Link
                  </button>
                  <a
                    href={`#/rebook?token=${encodeURIComponent(rbkData.token)}`}
                    className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700 hover:bg-blue-100"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Open Rebooking Portal
                  </a>
                </div>
              </div>
            )}
          </section>

          <section className="rounded-lg border border-slate-200 bg-white p-5 space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">
              Preview Options &amp; Confirm Rebooking
            </h2>
            <textarea
              value={rbkTokenInput}
              onChange={(e) => setRbkTokenInput(e.target.value)}
              rows={2}
              placeholder="Paste signed rebooking token…"
              className="w-full rounded-md border border-slate-300 bg-white p-2.5 font-mono text-xs text-slate-900"
            />
            <button
              type="button"
              onClick={() => void handleLoadRebookingOptions()}
              disabled={loadingRbk}
              className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingRbk ? 'animate-spin' : ''}`} />
              Load Available Alternatives
            </button>

            {rbkError && (
              <div className="flex items-start gap-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{rbkError}</span>
              </div>
            )}

            {rbkOptions && (
              <div className="space-y-3">
                <p className="text-xs text-slate-700">
                  <strong>{rbkOptions.passenger.fullName}</strong> on{' '}
                  <span className="font-mono">{rbkOptions.currentFlight.flightNumber}</span> (
                  {rbkOptions.currentFlight.route}) —{' '}
                  {rbkOptions.alreadyUsed ? 'Link already used' : `${rbkOptions.options.length} alternative(s)`}
                </p>
                {!rbkOptions.alreadyUsed && rbkOptions.options.length > 0 && (
                  <>
                    <select
                      value={rbkSelectedFlightId}
                      onChange={(e) => setRbkSelectedFlightId(e.target.value)}
                      className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900"
                    >
                      {rbkOptions.options.map((opt) => (
                        <option key={opt.flightId} value={opt.flightId}>
                          {opt.flightNumber} ({opt.route}) — {opt.status} · Seat {opt.suggestedSeat} [{opt.matchTier}]
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => void handleConfirmRebooking()}
                      disabled={loadingRbk}
                      className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Confirm Rebooking
                    </button>
                  </>
                )}
              </div>
            )}

            {rbkConfirmRes && (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900 space-y-1">
                <p className="font-semibold">{rbkConfirmRes.status}: {rbkConfirmRes.message}</p>
                <p className="font-mono">
                  Moved from {rbkConfirmRes.previousFlightId} → {rbkConfirmRes.booking.flightId} ·
                  Seat {rbkConfirmRes.booking.seatNumber}
                </p>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
