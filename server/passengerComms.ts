import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import QRCode from 'qrcode';
import {
  type Airport,
  BookingStatus,
  type Flight,
  FlightStatus,
  TravelStatus,
} from '../src/db/models.ts';
import { computeFlightDelayMinutes } from '../src/engine/detectionEngine.ts';
import { getRuntimeCommsContext, pushRuntimeNotification } from './commandCentre.ts';

// ---------------------------------------------------------------------------
// Configuration & Secrets (server-side only; never exposed to clients)
// ---------------------------------------------------------------------------

const EPHEMERAL_TOKEN_SECRET = crypto.randomBytes(32).toString('hex');

function getPassengerTokenSecret(): string {
  const configured = (process.env.PASSENGER_TOKEN_SECRET ?? '').trim();
  if (configured && configured.length >= 16) return configured;
  return EPHEMERAL_TOKEN_SECRET;
}

const PLACEHOLDER_MARKERS = ['your_', 'replace_with', 'change_me', 'example_'];

function isPlaceholderValue(val: string): boolean {
  const lower = val.trim().toLowerCase();
  if (!lower) return true;
  return PLACEHOLDER_MARKERS.some((marker) => lower.startsWith(marker) || lower.includes(marker));
}

function isWrappedInQuotes(raw: string): boolean {
  const t = raw.trim();
  return t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")));
}

export interface TwilioConfigStatus {
  accountSid: string;
  authToken: string;
  whatsappFrom: string;
  normalizedFrom: string;
  contentSid: string;
  timeoutMs: number;
  configured: boolean;
  baseConfigValid: boolean;
  configValid: boolean;
  sidFormatValid: boolean;
  tokenFormatValid: boolean;
  senderFormatValid: boolean;
  isSandboxSender: boolean;
  contentSidConfigured: boolean;
  contentSidFormatValid: boolean;
  missingEnvVars: string[];
  configIssues: string[];
}

export function getTwilioConfig(env: NodeJS.ProcessEnv = process.env): TwilioConfigStatus {
  const rawSid = env.TWILIO_ACCOUNT_SID ?? '';
  const rawToken = env.TWILIO_AUTH_TOKEN ?? '';
  const rawFrom = env.TWILIO_WHATSAPP_FROM ?? '';
  const rawContentSid = env.TWILIO_CONTENT_SID ?? '';

  const accountSid = rawSid.trim();
  const authToken = rawToken.trim();
  const whatsappFrom = rawFrom.trim();
  const contentSid = rawContentSid.trim();

  const timeoutRaw = Number.parseInt((env.TWILIO_TIMEOUT_SECONDS ?? '').trim(), 10);
  const timeoutMs = Number.isFinite(timeoutRaw) && timeoutRaw >= 3 ? Math.min(timeoutRaw, 60) * 1000 : 12000;

  const missing: string[] = [];
  if (!accountSid || isPlaceholderValue(accountSid)) missing.push('TWILIO_ACCOUNT_SID');
  if (!authToken || isPlaceholderValue(authToken)) missing.push('TWILIO_AUTH_TOKEN');
  if (!whatsappFrom || isPlaceholderValue(whatsappFrom)) missing.push('TWILIO_WHATSAPP_FROM');

  const configIssues: string[] = [];

  let sidFormatValid = false;
  if (accountSid && !isPlaceholderValue(accountSid)) {
    if (isWrappedInQuotes(rawSid)) {
      configIssues.push('TWILIO_ACCOUNT_SID appears wrapped in quotes. Remove surrounding quotes in environment variables.');
    } else if (/\s/.test(accountSid)) {
      configIssues.push('TWILIO_ACCOUNT_SID contains whitespace.');
    } else if (/^SK[0-9a-fA-F]{32}$/.test(accountSid)) {
      configIssues.push('TWILIO_ACCOUNT_SID looks like an API Key SID (starts with SK). Use your Account SID (starts with AC) together with your primary Auth Token.');
    } else if (/^AC[0-9a-fA-F]{32}$/.test(accountSid)) {
      sidFormatValid = true;
    } else {
      configIssues.push('TWILIO_ACCOUNT_SID must start with AC followed by 32 hexadecimal characters.');
    }
  }

  let tokenFormatValid = false;
  if (authToken && !isPlaceholderValue(authToken)) {
    if (isWrappedInQuotes(rawToken)) {
      configIssues.push('TWILIO_AUTH_TOKEN appears wrapped in quotes. Remove surrounding quotes in environment variables.');
    } else if (/\s/.test(authToken)) {
      configIssues.push('TWILIO_AUTH_TOKEN contains whitespace.');
    } else if (/^[0-9a-zA-Z_\-]{16,64}$/.test(authToken)) {
      tokenFormatValid = true;
      if (!/^[0-9a-fA-F]{32}$/.test(authToken)) {
        configIssues.push('TWILIO_AUTH_TOKEN is typically 32 hexadecimal characters (0-9, a-f) in the Twilio Console. If verification fails, ensure you copied the primary Auth Token, not an API Key Secret.');
      }
    } else {
      configIssues.push('TWILIO_AUTH_TOKEN must be a 32-character Auth Token without spaces or special characters.');
    }
  }

  let senderFormatValid = false;
  let normalizedFrom = '';
  if (whatsappFrom && !isPlaceholderValue(whatsappFrom)) {
    if (isWrappedInQuotes(rawFrom)) {
      configIssues.push('TWILIO_WHATSAPP_FROM appears wrapped in quotes. Remove surrounding quotes in environment variables.');
    } else {
      const senderCheck = normalizeAndValidatePhone(whatsappFrom);
      if (!senderCheck.ok) {
        configIssues.push('TWILIO_WHATSAPP_FROM must be a valid E.164 WhatsApp sender (e.g., whatsapp:+14155238886).');
      } else {
        senderFormatValid = true;
        normalizedFrom = `whatsapp:${senderCheck.e164}`;
      }
    }
  }

  let contentSidConfigured = false;
  let contentSidFormatValid = false;
  if (contentSid && !isPlaceholderValue(contentSid)) {
    contentSidConfigured = true;
    if (isWrappedInQuotes(rawContentSid)) {
      configIssues.push('TWILIO_CONTENT_SID appears wrapped in quotes. Remove surrounding quotes in environment variables.');
    } else if (/\s/.test(contentSid)) {
      configIssues.push('TWILIO_CONTENT_SID contains whitespace.');
    } else if (/^HX[0-9a-fA-F]{32}$/.test(contentSid)) {
      contentSidFormatValid = true;
    } else {
      configIssues.push('TWILIO_CONTENT_SID must start with HX followed by 32 hexadecimal characters.');
    }
  }

  const configured = missing.length === 0;
  const baseConfigValid = configured && sidFormatValid && tokenFormatValid && senderFormatValid;
  const isSandboxSender = normalizedFrom === 'whatsapp:+14155238886';
  const configValid = baseConfigValid && (!contentSidConfigured || contentSidFormatValid);

  return {
    accountSid,
    authToken,
    whatsappFrom,
    normalizedFrom,
    contentSid,
    timeoutMs,
    configured,
    baseConfigValid,
    configValid,
    sidFormatValid,
    tokenFormatValid,
    senderFormatValid,
    isSandboxSender,
    contentSidConfigured,
    contentSidFormatValid,
    missingEnvVars: missing,
    configIssues,
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function shortId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function resolvePublicBaseUrl(req: Request): string {
  const ngrokUrl = (process.env.NGROK_PUBLIC_URL ?? '').trim().replace(/\/+$/, '');
  if (ngrokUrl && /^https?:\/\//i.test(ngrokUrl)) {
    return ngrokUrl;
  }
  const envUrl = (process.env.APP_URL ?? '').trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
    return envUrl;
  }
  const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol ?? 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] ?? req.get('host') ?? 'localhost:3000').split(',')[0].trim();
  return `${proto}://${host}`;
}

// ---------------------------------------------------------------------------
// E.164 Phone Validation & Twilio WhatsApp Messaging (Subtask 3.3.2)
// ---------------------------------------------------------------------------

export type WhatsAppEventType =
  | 'FLIGHT_DELAY'
  | 'FLIGHT_CANCELLATION'
  | 'DISRUPTION_ALERT'
  | 'RECOVERY_PLAN'
  | 'REBOOKING_UPDATE';

const VALID_WHATSAPP_EVENTS = new Set<WhatsAppEventType>([
  'FLIGHT_DELAY',
  'FLIGHT_CANCELLATION',
  'DISRUPTION_ALERT',
  'RECOVERY_PLAN',
  'REBOOKING_UPDATE',
]);

export type WhatsAppSendMode = 'auto' | 'template' | 'body';
export type WhatsAppDeliveryMode = 'TEMPLATE' | 'BODY' | 'SIMULATED';

const VALID_WHATSAPP_SEND_MODES = new Set<WhatsAppSendMode>(['auto', 'template', 'body']);

export interface WhatsAppMessageRecord {
  id: string;
  eventType: WhatsAppEventType;
  passengerId: string | null;
  passengerName: string;
  bookingId: string | null;
  bookingReference: string | null;
  flightId: string | null;
  flightNumber: string | null;
  toPhone: string;
  messageBody: string;
  provider: 'twilio' | 'twilio-simulated';
  mode: 'LIVE' | 'SIMULATED';
  deliveryMode: WhatsAppDeliveryMode;
  templateUsed: boolean;
  twilioMessageSid: string | null;
  deliveryStatus: string;
  errorCode: string | null;
  twilioErrorCode: number | null;
  errorMessage: string | null;
  includedLink: string | null;
  createdAt: string;
  updatedAt: string;
}

const whatsAppLog: WhatsAppMessageRecord[] = [];

export function normalizeAndValidatePhone(raw: string): { ok: true; e164: string } | { ok: false; error: string } {
  const cleaned = raw.trim().replace(/^whatsapp:/i, '').replace(/[\s\-().]/g, '');
  if (!cleaned) {
    return { ok: false, error: 'Recipient phone number is required.' };
  }
  const normalized = cleaned.startsWith('+') ? cleaned : cleaned.startsWith('00') ? `+${cleaned.slice(2)}` : '';
  if (!normalized || !/^\+[1-9]\d{7,14}$/.test(normalized)) {
    return {
      ok: false,
      error: 'Phone number must be in valid international E.164 format (e.g., +14155550199).',
    };
  }
  return { ok: true, e164: normalized };
}

function buildWhatsAppMessageBody(params: {
  eventType: WhatsAppEventType;
  passengerName: string;
  bookingReference: string | null;
  flightNumber: string;
  routeLabel: string;
  flightStatus: string;
  delayMinutes: number;
  customNote: string;
  linkUrl: string | null;
}): string {
  const refPart = params.bookingReference ? ` (Ref: ${params.bookingReference})` : '';
  const delayPart = params.delayMinutes > 0 ? ` Current estimated delay: ${params.delayMinutes} min.` : '';
  const notePart = params.customNote ? `\nNote: ${params.customNote}` : '';
  const linkPart = params.linkUrl ? `\nAction link: ${params.linkUrl}` : '';

  switch (params.eventType) {
    case 'FLIGHT_DELAY':
      return `AeroNexus Update — Hello ${params.passengerName}, flight ${params.flightNumber} (${params.routeLabel})${refPart} is currently DELAYED.${delayPart}${notePart}${linkPart}`;
    case 'FLIGHT_CANCELLATION':
      return `AeroNexus Alert — Hello ${params.passengerName}, flight ${params.flightNumber} (${params.routeLabel})${refPart} has been CANCELLED. Please review available rebooking options.${notePart}${linkPart}`;
    case 'DISRUPTION_ALERT':
      return `AeroNexus Disruption Alert — Hello ${params.passengerName}, an active disruption is affecting flight ${params.flightNumber} (${params.routeLabel}, status: ${params.flightStatus})${refPart}.${delayPart}${notePart}${linkPart}`;
    case 'RECOVERY_PLAN':
      return `AeroNexus Recovery Update — Hello ${params.passengerName}, our operations team has prepared a recovery plan for flight ${params.flightNumber} (${params.routeLabel})${refPart}.${notePart}${linkPart}`;
    case 'REBOOKING_UPDATE':
      return `AeroNexus Rebooking Update — Hello ${params.passengerName}, your itinerary${refPart} on flight ${params.flightNumber} (${params.routeLabel}) has a rebooking update.${notePart}${linkPart}`;
    default:
      return `AeroNexus Alert — Hello ${params.passengerName}, update for flight ${params.flightNumber} (${params.routeLabel})${refPart}.${notePart}${linkPart}`;
  }
}

export function redactTwilioSecrets(
  text: string,
  cfg?: Pick<TwilioConfigStatus, 'accountSid' | 'authToken'> & Partial<Pick<TwilioConfigStatus, 'contentSid'>>
): string {
  let out = text;
  if (cfg?.authToken && cfg.authToken.length >= 6) {
    out = out.split(cfg.authToken).join('[REDACTED]');
  }
  if (cfg?.accountSid && cfg.accountSid.length >= 6) {
    out = out.split(cfg.accountSid).join('[REDACTED_SID]');
  }
  if (cfg?.contentSid && cfg.contentSid.length >= 6) {
    out = out.split(cfg.contentSid).join('[REDACTED_CONTENT_SID]');
  }
  out = out.replace(/\b(?:AC|SK)[0-9a-fA-F]{32}\b/g, '[REDACTED_SID]');
  out = out.replace(/\bHX[0-9a-fA-F]{32}\b/g, '[REDACTED_CONTENT_SID]');
  out = out.replace(/Basic\s+[A-Za-z0-9+/=]+/gi, 'Basic [REDACTED]');
  return out;
}

export function classifyTwilioError(
  httpStatus: number,
  data: Record<string, unknown> | null,
  cfg?: Pick<TwilioConfigStatus, 'accountSid' | 'authToken'> &
    Partial<Pick<TwilioConfigStatus, 'contentSid' | 'isSandboxSender'>>
): { code: string; twilioCode: number | null; message: string } {
  const parsedCode = typeof data?.code === 'number' ? data.code : Number(data?.code);
  const twilioCode = Number.isFinite(parsedCode) && parsedCode > 0 ? parsedCode : null;
  const rawMsg = typeof data?.message === 'string' ? data.message : '';
  const safeMsg = redactTwilioSecrets(rawMsg, cfg).trim();

  if (httpStatus === 401 || twilioCode === 20003) {
    return {
      code: 'TWILIO_AUTH_FAILED',
      twilioCode,
      message:
        'Twilio authentication failed (HTTP 401). Verify that TWILIO_AUTH_TOKEN matches your TWILIO_ACCOUNT_SID in server environment variables (use the primary Auth Token from Twilio Console, not an API Key Secret or rotated token), with no extra quotes or spaces, then restart the server.',
    };
  }
  if (twilioCode === 21656) {
    return {
      code: 'TWILIO_CONTENT_VARIABLES_INVALID',
      twilioCode,
      message: safeMsg
        ? `Twilio rejected the template variables (ContentVariables): ${safeMsg}`
        : 'Twilio rejected the ContentVariables payload for the configured TWILIO_CONTENT_SID template.',
    };
  }
  if (
    twilioCode === 63016 ||
    twilioCode === 21654 ||
    twilioCode === 21655 ||
    twilioCode === 63027 ||
    twilioCode === 63032 ||
    twilioCode === 63042 ||
    /content\s*sid|content\s*template|message template|outside the allowed window/i.test(safeMsg)
  ) {
    const detailSuffix = safeMsg ? ` (Twilio response: "${safeMsg}")` : '';
    const senderHint = cfg?.isSandboxSender
      ? 'For Twilio Sandbox Body-mode testing without TWILIO_CONTENT_SID, have the recipient send the Sandbox join message (or any reply) to the Sandbox number to open an active 24-hour customer-service session, then retry with Message Body.'
      : 'Your configured TWILIO_WHATSAPP_FROM is not the Twilio WhatsApp Sandbox sender (+14155238886). Configure an approved TWILIO_CONTENT_SID (HX...) for business-initiated messages, or switch TWILIO_WHATSAPP_FROM to the Sandbox sender with an active 24-hour recipient session.';
    return {
      code: 'TWILIO_CONTENT_SID_REQUIRED',
      twilioCode,
      message: `Twilio requires a Content Template SID (TWILIO_CONTENT_SID, starting with HX) for this WhatsApp message${detailSuffix}. ${senderHint}`,
    };
  }
  if (twilioCode === 21608 || twilioCode === 63015) {
    return {
      code: 'TWILIO_RECIPIENT_ERROR',
      twilioCode,
      message:
        'Recipient WhatsApp number has not joined the Twilio Sandbox or is not verified for this trial account. Have the recipient send the Sandbox join code first, or use a verified WhatsApp number.',
    };
  }
  if (twilioCode === 21211 || twilioCode === 21614) {
    return {
      code: 'TWILIO_RECIPIENT_ERROR',
      twilioCode,
      message: safeMsg || 'Recipient phone number is invalid or cannot receive WhatsApp messages via Twilio.',
    };
  }
  if (twilioCode === 21606 || twilioCode === 21659 || twilioCode === 21212 || twilioCode === 63007) {
    return {
      code: 'TWILIO_SENDER_ERROR',
      twilioCode,
      message:
        'TWILIO_WHATSAPP_FROM is not an active WhatsApp-enabled Twilio sender for this account. For Sandbox testing, use whatsapp:+14155238886.',
    };
  }
  if (httpStatus === 429 || twilioCode === 20429 || twilioCode === 63038) {
    return {
      code: 'TWILIO_RATE_LIMITED',
      twilioCode,
      message: safeMsg || 'Twilio rate limit or daily messaging cap reached. Wait briefly and retry.',
    };
  }
  if (httpStatus === 404) {
    return {
      code: 'TWILIO_ACCOUNT_NOT_FOUND',
      twilioCode,
      message:
        'Twilio could not find the configured Account SID (HTTP 404). Verify TWILIO_ACCOUNT_SID in your environment variables.',
    };
  }
  return {
    code: 'TWILIO_ERROR',
    twilioCode,
    message: safeMsg || `Twilio API returned HTTP ${httpStatus}.`,
  };
}

interface ContentTemplateCacheEntry {
  variableKeys: string[];
  fetchedAt: number;
}

const contentTemplateCache = new Map<string, ContentTemplateCacheEntry>();
const CONTENT_TEMPLATE_CACHE_TTL_MS = 5 * 60 * 1000;

export async function fetchTwilioContentTemplateMeta(
  cfg: TwilioConfigStatus = getTwilioConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<{ ok: true; variableKeys: string[] } | { ok: false; code: string; error: string }> {
  if (!cfg.contentSidConfigured || !cfg.contentSidFormatValid) {
    return {
      ok: false,
      code: cfg.contentSidConfigured ? 'TWILIO_CONTENT_SID_INVALID' : 'TWILIO_CONTENT_SID_NOT_CONFIGURED',
      error: cfg.contentSidConfigured
        ? 'TWILIO_CONTENT_SID must start with HX followed by 32 hexadecimal characters.'
        : 'TWILIO_CONTENT_SID is not configured.',
    };
  }

  const cacheKey = crypto
    .createHash('sha256')
    .update(`${cfg.accountSid}:${cfg.contentSid}`)
    .digest('hex');
  const cached = contentTemplateCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CONTENT_TEMPLATE_CACHE_TTL_MS) {
    return { ok: true, variableKeys: cached.variableKeys };
  }

  const endpoint = `https://content.twilio.com/v1/Content/${encodeURIComponent(cfg.contentSid)}`;
  const basicAuth = Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString('base64');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.min(cfg.timeoutMs, 8000));
  try {
    const response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: { Authorization: `Basic ${basicAuth}` },
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      const classified = classifyTwilioError(response.status, data, cfg);
      return { ok: false, code: classified.code, error: classified.message };
    }
    const rawVars = data?.variables;
    const variableKeys =
      rawVars && typeof rawVars === 'object' && !Array.isArray(rawVars)
        ? Object.keys(rawVars as Record<string, unknown>)
        : [];
    contentTemplateCache.set(cacheKey, { variableKeys, fetchedAt: Date.now() });
    return { ok: true, variableKeys };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      code: isTimeout ? 'TWILIO_TIMEOUT' : 'TWILIO_UNREACHABLE',
      error: isTimeout
        ? 'Timed out while inspecting configured Twilio Content Template.'
        : 'Unable to reach Twilio Content API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export function buildContentVariables(params: {
  eventType: WhatsAppEventType;
  passengerName: string;
  bookingReference: string | null;
  flightNumber: string;
  routeLabel: string;
  flightStatus: string;
  delayMinutes: number;
  customNote: string;
  linkUrl: string | null;
  messageBody: string;
  templateVariableKeys?: string[] | null;
  overrideVariables?: Record<string, string> | null;
}): Record<string, string> {
  if (params.overrideVariables && Object.keys(params.overrideVariables).length > 0) {
    return params.overrideVariables;
  }

  const eventLabel = params.eventType.replace(/_/g, ' ');
  const delayLabel = params.delayMinutes > 0 ? `${params.delayMinutes} min` : 'N/A';
  const refLabel = params.bookingReference ?? 'N/A';
  const noteLabel = params.customNote || 'Please check for updated flight information.';
  const flightRoute = `${params.flightNumber} (${params.routeLabel})`;
  const statusDetail =
    params.delayMinutes > 0
      ? `${params.flightStatus} (Est. delay: ${params.delayMinutes} min)`
      : params.flightStatus;

  const keys = params.templateVariableKeys;
  if (Array.isArray(keys)) {
    if (keys.length === 0) {
      return {};
    }
    const allNumeric = keys.every((k) => /^\d+$/.test(k));
    if (allNumeric) {
      const sorted = [...keys].sort((a, b) => Number(a) - Number(b));
      if (sorted.length === 1) {
        return { [sorted[0]]: params.messageBody };
      }
      if (sorted.length === 2) {
        return {
          [sorted[0]]: `${flightRoute} — ${eventLabel}`,
          [sorted[1]]: `${statusDetail}. Ref: ${refLabel}. ${noteLabel}`,
        };
      }
      const orderedValues = [
        params.passengerName,
        flightRoute,
        statusDetail,
        refLabel,
        noteLabel,
        params.linkUrl ?? 'Check AeroNexus for updates',
      ];
      const mapped: Record<string, string> = {};
      sorted.forEach((key, idx) => {
        mapped[key] = orderedValues[idx] ?? noteLabel;
      });
      return mapped;
    }

    const mapped: Record<string, string> = {};
    for (const key of keys) {
      const lower = key.toLowerCase();
      if (lower.includes('passenger') || lower.includes('name')) mapped[key] = params.passengerName;
      else if (lower.includes('flight') && lower.includes('route')) mapped[key] = flightRoute;
      else if (lower.includes('flight')) mapped[key] = params.flightNumber;
      else if (lower.includes('route')) mapped[key] = params.routeLabel;
      else if (lower.includes('ref') || lower.includes('booking') || lower.includes('pnr')) mapped[key] = refLabel;
      else if (lower.includes('delay')) mapped[key] = delayLabel;
      else if (lower.includes('status')) mapped[key] = params.flightStatus;
      else if (lower.includes('event') || lower.includes('type')) mapped[key] = eventLabel;
      else if (lower.includes('link') || lower.includes('url')) mapped[key] = params.linkUrl ?? 'N/A';
      else if (lower.includes('note') || lower.includes('reason') || lower.includes('detail')) mapped[key] = noteLabel;
      else if (lower.includes('body') || lower.includes('message')) mapped[key] = params.messageBody;
      else mapped[key] = noteLabel;
    }
    return mapped;
  }

  // Fallback default variable mapping when template metadata is unavailable.
  const defaults: Record<string, string> = {
    '1': params.passengerName,
    '2': flightRoute,
    '3': statusDetail,
    '4': refLabel,
    '5': noteLabel,
  };
  if (params.linkUrl) {
    defaults['6'] = params.linkUrl;
  }
  return defaults;
}

export function sanitizeContentVariablesOverride(
  raw: unknown
): { ok: true; value: Record<string, string> | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return { ok: true, value: null };
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'contentVariables must be a flat JSON object mapping template keys to values.' };
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > 20) {
    return { ok: false, error: 'contentVariables cannot contain more than 20 entries.' };
  }
  const result: Record<string, string> = {};
  for (const [k, v] of entries) {
    const key = k.trim();
    if (!key || key.length > 64 || !/^[a-zA-Z0-9_]+$/.test(key)) {
      return { ok: false, error: 'contentVariables keys must be alphanumeric/underscore strings (max 64 chars).' };
    }
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') {
      return { ok: false, error: `contentVariables['${key}'] must be a string, number, or boolean.` };
    }
    result[key] = String(v).trim().slice(0, 320);
  }
  return { ok: true, value: result };
}

export async function verifyTwilioCredentials(
  cfg: TwilioConfigStatus = getTwilioConfig(),
  fetchImpl: typeof fetch = fetch
): Promise<
  | {
      ok: true;
      status: number;
      accountStatus: string;
      friendlyName: string | null;
      contentTemplateVerified?: boolean;
      contentTemplateVariablesCount?: number;
      contentTemplateError?: string;
    }
  | { ok: false; status: number; code: string; error: string }
> {
  if (!cfg.configured) {
    return {
      ok: false,
      status: 503,
      code: 'TWILIO_NOT_CONFIGURED',
      error: `Missing Twilio environment variables: ${cfg.missingEnvVars.join(', ')}.`,
    };
  }
  if (!cfg.configValid) {
    return {
      ok: false,
      status: 503,
      code: 'TWILIO_CONFIG_INVALID',
      error: cfg.configIssues[0] ?? 'Twilio environment variables are malformed.',
    };
  }

  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid)}.json`;
  const basicAuth = Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString('base64');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  try {
    const response = await fetchImpl(endpoint, {
      method: 'GET',
      headers: { Authorization: `Basic ${basicAuth}` },
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      const classified = classifyTwilioError(response.status, data, cfg);
      return {
        ok: false,
        status: response.status === 401 ? 401 : 502,
        code: classified.code,
        error: classified.message,
      };
    }

    const baseResult = {
      ok: true as const,
      status: response.status,
      accountStatus: String(data?.status ?? 'active').toUpperCase(),
      friendlyName: typeof data?.friendly_name === 'string' ? redactTwilioSecrets(data.friendly_name, cfg) : null,
    };

    if (cfg.contentSidConfigured && cfg.contentSidFormatValid) {
      const tpl = await fetchTwilioContentTemplateMeta(cfg, fetchImpl);
      if (tpl.ok) {
        return {
          ...baseResult,
          contentTemplateVerified: true,
          contentTemplateVariablesCount: tpl.variableKeys.length,
        };
      }
      return {
        ...baseResult,
        contentTemplateVerified: false,
        contentTemplateError: tpl.error,
      };
    }

    return baseResult;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return {
        ok: false,
        status: 504,
        code: 'TWILIO_TIMEOUT',
        error: `Twilio verification timed out after ${Math.round(cfg.timeoutMs / 1000)}s.`,
      };
    }
    return {
      ok: false,
      status: 502,
      code: 'TWILIO_UNREACHABLE',
      error: 'Unable to reach Twilio API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function sendViaTwilioRest(params: {
  toE164: string;
  bodyText: string;
  useTemplate: boolean;
  contentVariables?: Record<string, string>;
  cfg?: TwilioConfigStatus;
  fetchImpl?: typeof fetch;
}) {
  const cfg = params.cfg ?? getTwilioConfig();
  const fetchImpl = params.fetchImpl ?? fetch;
  const fromFormatted =
    cfg.normalizedFrom || (cfg.whatsappFrom.startsWith('whatsapp:') ? cfg.whatsappFrom : `whatsapp:${cfg.whatsappFrom}`);
  const toFormatted = `whatsapp:${params.toE164}`;
  const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid)}/Messages.json`;
  const basicAuth = Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString('base64');

  const form = new URLSearchParams();
  form.set('From', fromFormatted);
  form.set('To', toFormatted);
  if (params.useTemplate) {
    form.set('ContentSid', cfg.contentSid);
    if (params.contentVariables && Object.keys(params.contentVariables).length > 0) {
      form.set('ContentVariables', JSON.stringify(params.contentVariables));
    }
  } else {
    form.set('Body', params.bodyText);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${basicAuth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
      signal: controller.signal,
    });
    const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
    if (!response.ok) {
      const classified = classifyTwilioError(response.status, data, cfg);
      return {
        ok: false as const,
        status: 'FAILED',
        code: classified.code,
        twilioErrorCode: classified.twilioCode,
        sid: null,
        error: classified.message,
      };
    }
    const rawStatus = String(data?.status ?? 'queued').toUpperCase();
    const rawErrCode = data?.error_code;
    const rawErrMsg = typeof data?.error_message === 'string' ? redactTwilioSecrets(data.error_message, cfg).trim() : '';
    const isImmediateFailure = rawStatus === 'FAILED' || rawStatus === 'UNDELIVERED';
    if (isImmediateFailure) {
      const classified = classifyTwilioError(
        response.status,
        { code: rawErrCode, message: rawErrMsg || `Twilio reported status ${rawStatus}.` },
        cfg
      );
      return {
        ok: false as const,
        status: rawStatus,
        code: classified.code,
        twilioErrorCode: classified.twilioCode,
        sid: data?.sid ? String(data.sid) : null,
        error: classified.message,
      };
    }
    return {
      ok: true as const,
      status: rawStatus,
      code: null,
      twilioErrorCode: null,
      sid: data?.sid ? String(data.sid) : null,
      error: null,
    };
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false as const,
      status: 'FAILED',
      code: isTimeout ? 'TWILIO_TIMEOUT' : 'TWILIO_UNREACHABLE',
      twilioErrorCode: null,
      sid: null,
      error: isTimeout
        ? `Twilio request timed out after ${Math.round(cfg.timeoutMs / 1000)}s.`
        : 'Unable to reach Twilio WhatsApp API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------------------
// HMAC-SHA256 Signed QR Check-In & Rebooking Tokens (Subtask 3.3.3)
// ---------------------------------------------------------------------------

type TokenPurpose = 'CHECK_IN' | 'REBOOK';

interface SignedTokenPayload {
  jti: string;
  purpose: TokenPurpose;
  bookingId: string;
  passengerId: string;
  flightId: string;
  bookingReference: string;
  iat: number;
  exp: number;
}

interface StoredTokenAudit {
  jti: string;
  purpose: TokenPurpose;
  bookingId: string;
  passengerId: string;
  flightId: string;
  bookingReference: string;
  tokenPreview: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  usedAction: string | null;
  rebookedToFlightId?: string | null;
}

const tokenAudits = new Map<string, StoredTokenAudit>();

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function signToken(payload: SignedTokenPayload): string {
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', getPassengerTokenSecret())
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${sig}`;
}

function verifyToken(
  rawToken: string,
  expectedPurpose: TokenPurpose
): { ok: true; payload: SignedTokenPayload; audit: StoredTokenAudit } | { ok: false; status: number; code: string; error: string } {
  const token = rawToken.trim();
  if (!token || !token.includes('.')) {
    return { ok: false, status: 400, code: 'INVALID_TOKEN', error: 'Token format is invalid.' };
  }
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, status: 400, code: 'INVALID_TOKEN', error: 'Token format is invalid.' };
  }
  const [encodedPayload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getPassengerTokenSecret())
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return { ok: false, status: 401, code: 'INVALID_SIGNATURE', error: 'QR/rebooking token signature is invalid or tampered.' };
  }

  let payload: SignedTokenPayload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as SignedTokenPayload;
  } catch {
    return { ok: false, status: 400, code: 'INVALID_TOKEN', error: 'Token payload could not be decoded.' };
  }

  if (payload.purpose !== expectedPurpose) {
    return {
      ok: false,
      status: 403,
      code: 'WRONG_TOKEN_PURPOSE',
      error: `This token is valid for ${payload.purpose}, not ${expectedPurpose}.`,
    };
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload.exp || nowSec > payload.exp) {
    return { ok: false, status: 401, code: 'TOKEN_EXPIRED', error: 'This link or QR code has expired.' };
  }

  const audit = tokenAudits.get(payload.jti);
  if (!audit) {
    return { ok: false, status: 401, code: 'TOKEN_UNKNOWN', error: 'Token is not recognized or was issued in a previous server session.' };
  }

  return { ok: true, payload, audit };
}

function isFlightDisrupted(flight: Flight, disruptions: Array<{ affectedFlightIds: string[]; status: string }>): boolean {
  if (
    flight.status === FlightStatus.DELAYED ||
    flight.status === FlightStatus.CANCELLED ||
    flight.status === FlightStatus.DIVERTED
  ) {
    return true;
  }
  return disruptions.some((d) => d.status !== 'RESOLVED' && d.affectedFlightIds.includes(flight.id));
}

function routeLabel(flight: Flight, airportsById: Map<string, Airport>): string {
  const orig = airportsById.get(flight.originAirportId)?.iataCode ?? flight.originAirportId;
  const dest = airportsById.get(flight.destinationAirportId)?.iataCode ?? flight.destinationAirportId;
  return `${orig} → ${dest}`;
}

function pickAvailableSeat(flightId: string, preferredSeat?: string): string {
  const ctx = getRuntimeCommsContext();
  const occupied = new Set(
    ctx.bookings
      .filter((b) => b.flightId === flightId && b.bookingStatus !== BookingStatus.CANCELLED)
      .map((b) => b.seatNumber.toUpperCase())
  );
  if (preferredSeat && /^[0-9]{1,2}[A-F]$/i.test(preferredSeat.trim())) {
    const clean = preferredSeat.trim().toUpperCase();
    if (!occupied.has(clean)) return clean;
  }
  const letters = ['A', 'B', 'C', 'D', 'E', 'F'];
  for (let row = 8; row <= 30; row++) {
    for (const letter of letters) {
      const candidate = `${row}${letter}`;
      if (!occupied.has(candidate)) return candidate;
    }
  }
  return `31A`;
}

export function registerPassengerCommsRoutes(app: Express): void {
  // -------------------------------------------------------------------------
  // Subtask 3.3.2 — Twilio WhatsApp Notification Endpoints
  // -------------------------------------------------------------------------
  app.get('/api/communications/whatsapp/status', (_req: Request, res: Response) => {
    const cfg = getTwilioConfig();
    const defaultDeliveryMode: WhatsAppDeliveryMode = !cfg.configured
      ? 'SIMULATED'
      : cfg.contentSidConfigured && cfg.contentSidFormatValid
      ? 'TEMPLATE'
      : 'BODY';
    res.json({
      ok: true,
      backend: 'express',
      configured: cfg.configured,
      baseConfigValid: cfg.baseConfigValid,
      configValid: cfg.configValid,
      sidFormatValid: cfg.sidFormatValid,
      tokenFormatValid: cfg.tokenFormatValid,
      senderFormatValid: cfg.senderFormatValid,
      isSandboxSender: cfg.isSandboxSender,
      contentSidConfigured: cfg.contentSidConfigured,
      contentSidFormatValid: cfg.contentSidFormatValid,
      defaultDeliveryMode,
      supportedSendModes: Array.from(VALID_WHATSAPP_SEND_MODES),
      mode: cfg.configured ? 'LIVE' : 'SIMULATED',
      senderConfigured: Boolean(cfg.whatsappFrom && !isPlaceholderValue(cfg.whatsappFrom)),
      timeoutMs: cfg.timeoutMs,
      missingEnvVars: cfg.missingEnvVars,
      configIssues: cfg.configIssues,
      supportedEvents: Array.from(VALID_WHATSAPP_EVENTS),
      messagesSentCount: whatsAppLog.length,
    });
  });

  app.post('/api/communications/whatsapp/verify-credentials', async (_req: Request, res: Response) => {
    const cfg = getTwilioConfig();
    const check = await verifyTwilioCredentials(cfg);
    if (!check.ok) {
      res.status(check.status).json({
        ok: false,
        code: check.code,
        error: check.error,
        configIssues: cfg.configIssues,
        missingEnvVars: cfg.missingEnvVars,
      });
      return;
    }
    res.json({
      ok: true,
      status: 'VERIFIED',
      accountStatus: check.accountStatus,
      friendlyName: check.friendlyName,
      senderFormatValid: cfg.senderFormatValid,
      isSandboxSender: cfg.isSandboxSender,
      contentSidConfigured: cfg.contentSidConfigured,
      contentSidFormatValid: cfg.contentSidFormatValid,
      ...(check.contentTemplateVerified !== undefined
        ? { contentTemplateVerified: check.contentTemplateVerified }
        : {}),
      ...(check.contentTemplateVariablesCount !== undefined
        ? { contentTemplateVariablesCount: check.contentTemplateVariablesCount }
        : {}),
      ...(check.contentTemplateError ? { contentTemplateError: check.contentTemplateError } : {}),
      note: 'Read-only Twilio Account verification succeeded. No WhatsApp message was sent.',
    });
  });

  app.get('/api/communications/whatsapp/messages', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      items: whatsAppLog,
      totalCount: whatsAppLog.length,
    });
  });

  app.post('/api/communications/whatsapp/send', async (req: Request, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const eventType = String(body.eventType ?? 'DISRUPTION_ALERT').trim().toUpperCase() as WhatsAppEventType;
    if (!VALID_WHATSAPP_EVENTS.has(eventType)) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: `eventType must be one of: ${Array.from(VALID_WHATSAPP_EVENTS).join(', ')}.`,
      });
      return;
    }

    const ctx = getRuntimeCommsContext();
    const airportsById = new Map(ctx.airports.map((a) => [a.id, a]));

    const bookingId = typeof body.bookingId === 'string' ? body.bookingId.trim().toUpperCase() : '';
    const booking = bookingId ? ctx.bookings.find((b) => b.id === bookingId) : undefined;
    if (bookingId && !booking) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: `Booking '${bookingId}' not found.` });
      return;
    }

    const passengerId =
      booking?.passengerId ??
      (typeof body.passengerId === 'string' ? body.passengerId.trim().toUpperCase() : '');
    const passenger = passengerId ? ctx.passengers.find((p) => p.id === passengerId) : undefined;
    if (!passenger) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'Provide a valid bookingId or passengerId.',
      });
      return;
    }

    const flightId =
      booking?.flightId ??
      (typeof body.flightId === 'string' ? body.flightId.trim().toUpperCase() : '');
    const flight = flightId ? ctx.flights.find((f) => f.id === flightId) : undefined;
    if (!flight) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'Provide a valid bookingId or flightId.',
      });
      return;
    }

    const rawPhone =
      typeof body.phoneOverride === 'string' && body.phoneOverride.trim()
        ? body.phoneOverride
        : passenger.phoneNumber;
    const phoneCheck = normalizeAndValidatePhone(rawPhone);
    if (!phoneCheck.ok) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_PHONE_NUMBER',
        error: phoneCheck.error,
      });
      return;
    }

    const customNote = typeof body.customNote === 'string' ? body.customNote.trim().slice(0, 320) : '';
    const includedLink =
      typeof body.actionLink === 'string' && body.actionLink.trim()
        ? body.actionLink.trim().slice(0, 400)
        : null;

    const { departureDelayMinutes } = computeFlightDelayMinutes(flight);
    const messageBody = buildWhatsAppMessageBody({
      eventType,
      passengerName: passenger.fullName,
      bookingReference: booking?.bookingReference ?? null,
      flightNumber: flight.flightNumber,
      routeLabel: routeLabel(flight, airportsById),
      flightStatus: flight.status,
      delayMinutes: departureDelayMinutes,
      customNote,
      linkUrl: includedLink,
    });

    const sendModeRaw = typeof body.sendMode === 'string' && body.sendMode.trim()
      ? body.sendMode.trim().toLowerCase()
      : 'auto';
    if (!VALID_WHATSAPP_SEND_MODES.has(sendModeRaw as WhatsAppSendMode)) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'sendMode must be one of: auto, template, body.',
      });
      return;
    }
    const sendMode = sendModeRaw as WhatsAppSendMode;

    const overrideVarsCheck = sanitizeContentVariablesOverride(body.contentVariables);
    if (!overrideVarsCheck.ok) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: overrideVarsCheck.error,
      });
      return;
    }

    const cfg = getTwilioConfig();
    const forceSimulated = body.forceSimulated === true || !cfg.configured;
    const createdAt = nowIso();
    let record: WhatsAppMessageRecord;
    let errorCode: string | null = null;

    // Never let an optional/malformed TWILIO_CONTENT_SID block Body-mode (Sandbox) testing.
    if (!forceSimulated && !cfg.baseConfigValid) {
      res.status(503).json({
        ok: false,
        code: 'TWILIO_CONFIG_INVALID',
        error: cfg.configIssues[0] ?? 'Twilio environment variables are malformed.',
        configIssues: cfg.configIssues,
      });
      return;
    }

    const useTemplate =
      !forceSimulated &&
      (sendMode === 'template' ||
        (sendMode === 'auto' && cfg.contentSidConfigured && cfg.contentSidFormatValid));

    if (!forceSimulated && sendMode === 'template') {
      if (!cfg.contentSidConfigured) {
        res.status(503).json({
          ok: false,
          code: 'TWILIO_CONTENT_SID_NOT_CONFIGURED',
          error:
            'TWILIO_CONTENT_SID is not configured on the server. Set an approved HX... Content Template SID in environment variables, or switch sendMode to "body" for Twilio Sandbox / active 24-hour WhatsApp sessions.',
        });
        return;
      }
      if (!cfg.contentSidFormatValid) {
        res.status(503).json({
          ok: false,
          code: 'TWILIO_CONTENT_SID_INVALID',
          error: 'TWILIO_CONTENT_SID must start with HX followed by 32 hexadecimal characters.',
        });
        return;
      }
    }

    if (forceSimulated) {
      record = {
        id: shortId('WA'),
        eventType,
        passengerId: passenger.id,
        passengerName: passenger.fullName,
        bookingId: booking?.id ?? null,
        bookingReference: booking?.bookingReference ?? null,
        flightId: flight.id,
        flightNumber: flight.flightNumber,
        toPhone: phoneCheck.e164,
        messageBody,
        provider: 'twilio-simulated',
        mode: 'SIMULATED',
        deliveryMode: 'SIMULATED',
        templateUsed: false,
        twilioMessageSid: `SIM-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
        deliveryStatus: 'SIMULATED_SENT',
        errorCode: null,
        twilioErrorCode: null,
        errorMessage: cfg.configured
          ? 'Test mode requested; message was NOT sent through Twilio.'
          : 'Twilio credentials not configured; message was simulated safely (NOT sent through Twilio).',
        includedLink,
        createdAt,
        updatedAt: createdAt,
      };
    } else {
      let contentVariables: Record<string, string> | undefined;
      if (useTemplate) {
        let templateVariableKeys: string[] | null = null;
        if (!overrideVarsCheck.value) {
          const tplMeta = await fetchTwilioContentTemplateMeta(cfg);
          if (tplMeta.ok) {
            templateVariableKeys = tplMeta.variableKeys;
          }
        }
        contentVariables = buildContentVariables({
          eventType,
          passengerName: passenger.fullName,
          bookingReference: booking?.bookingReference ?? null,
          flightNumber: flight.flightNumber,
          routeLabel: routeLabel(flight, airportsById),
          flightStatus: flight.status,
          delayMinutes: departureDelayMinutes,
          customNote,
          linkUrl: includedLink,
          messageBody,
          templateVariableKeys,
          overrideVariables: overrideVarsCheck.value,
        });
      }

      const twilioRes = await sendViaTwilioRest({
        toE164: phoneCheck.e164,
        bodyText: messageBody,
        useTemplate,
        contentVariables,
        cfg,
      });
      errorCode = twilioRes.code;
      record = {
        id: shortId('WA'),
        eventType,
        passengerId: passenger.id,
        passengerName: passenger.fullName,
        bookingId: booking?.id ?? null,
        bookingReference: booking?.bookingReference ?? null,
        flightId: flight.id,
        flightNumber: flight.flightNumber,
        toPhone: phoneCheck.e164,
        messageBody,
        provider: 'twilio',
        mode: 'LIVE',
        deliveryMode: useTemplate ? 'TEMPLATE' : 'BODY',
        templateUsed: useTemplate,
        twilioMessageSid: twilioRes.sid,
        deliveryStatus: twilioRes.status,
        errorCode: twilioRes.code,
        twilioErrorCode: twilioRes.twilioErrorCode,
        errorMessage: twilioRes.error,
        includedLink,
        createdAt,
        updatedAt: nowIso(),
      };
    }

    whatsAppLog.unshift(record);
    if (whatsAppLog.length > 50) whatsAppLog.length = 50;

    const failed = record.deliveryStatus === 'FAILED' || record.deliveryStatus === 'UNDELIVERED';
    pushRuntimeNotification({
      title: `WhatsApp (${record.mode}/${record.deliveryMode}): ${eventType.replace(/_/g, ' ')}`,
      message: `${passenger.fullName} · ${flight.flightNumber} · ${record.deliveryStatus}`,
      severity: failed ? 'HIGH' : 'INFO',
      category: 'RECOVERY',
      relatedEntityType: booking ? 'BOOKING' : 'PASSENGER',
      relatedEntityId: booking?.id ?? passenger.id,
    });

    res.status(failed ? 502 : 201).json({
      ok: !failed,
      item: record,
      ...(failed
        ? {
            code: errorCode ?? 'TWILIO_ERROR',
            twilioErrorCode: record.twilioErrorCode,
            error: record.errorMessage ?? 'Twilio delivery failed.',
          }
        : {}),
    });
  });

  app.post('/api/communications/whatsapp/messages/:id/refresh-status', async (req: Request, res: Response) => {
    const id = String(req.params.id ?? '').trim().toUpperCase();
    const msg = whatsAppLog.find((m) => m.id === id);
    if (!msg) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'WhatsApp message not found.' });
      return;
    }
    if (msg.mode === 'SIMULATED' || !msg.twilioMessageSid) {
      res.json({ ok: true, item: msg, note: 'Simulated message; no live Twilio status available.' });
      return;
    }
    const cfg = getTwilioConfig();
    if (!cfg.configured) {
      res.status(503).json({ ok: false, code: 'TWILIO_NOT_CONFIGURED', error: 'Twilio credentials are not configured.' });
      return;
    }
    if (!cfg.baseConfigValid) {
      res.status(503).json({
        ok: false,
        code: 'TWILIO_CONFIG_INVALID',
        error: cfg.configIssues[0] ?? 'Twilio environment variables are malformed.',
      });
      return;
    }
    const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(cfg.accountSid)}/Messages/${encodeURIComponent(msg.twilioMessageSid)}.json`;
    const basicAuth = Buffer.from(`${cfg.accountSid}:${cfg.authToken}`).toString('base64');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.timeoutMs);
    try {
      const response = await fetch(endpoint, {
        headers: { Authorization: `Basic ${basicAuth}` },
        signal: controller.signal,
      });
      const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
      if (!response.ok) {
        const classified = classifyTwilioError(response.status, data, cfg);
        res.status(502).json({ ok: false, code: classified.code, error: classified.message });
        return;
      }
      msg.deliveryStatus = String(data?.status ?? msg.deliveryStatus).toUpperCase();
      if (msg.deliveryStatus === 'FAILED' || msg.deliveryStatus === 'UNDELIVERED') {
        const classified = classifyTwilioError(
          response.status,
          { code: data?.error_code, message: data?.error_message },
          cfg
        );
        msg.errorCode = classified.code;
        msg.twilioErrorCode = classified.twilioCode;
        msg.errorMessage = classified.message;
      }
      msg.updatedAt = nowIso();
      res.json({ ok: true, item: msg });
    } catch (err) {
      const isTimeout = err instanceof Error && err.name === 'AbortError';
      res.status(isTimeout ? 504 : 502).json({
        ok: false,
        code: isTimeout ? 'TWILIO_TIMEOUT' : 'TWILIO_UNREACHABLE',
        error: isTimeout
          ? `Twilio status request timed out after ${Math.round(cfg.timeoutMs / 1000)}s.`
          : 'Unable to reach Twilio status endpoint.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  // -------------------------------------------------------------------------
  // Subtask 3.3.3 — QR Check-In Generation & Validation
  // -------------------------------------------------------------------------
  app.get('/api/bookings/:bookingId/tokens', (req: Request, res: Response) => {
    const bookingId = String(req.params.bookingId ?? '').trim().toUpperCase();
    const items = Array.from(tokenAudits.values())
      .filter((t) => t.bookingId === bookingId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    res.json({ ok: true, items });
  });

  app.post('/api/bookings/:bookingId/qr-checkin/generate', async (req: Request, res: Response) => {
    const bookingId = String(req.params.bookingId ?? '').trim().toUpperCase();
    const ctx = getRuntimeCommsContext();
    const booking = ctx.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: `Booking '${bookingId}' not found.` });
      return;
    }
    const passenger = ctx.passengers.find((p) => p.id === booking.passengerId);
    const flight = ctx.flights.find((f) => f.id === booking.flightId);
    if (!passenger || !flight) {
      res.status(400).json({ ok: false, code: 'INVALID_BOOKING_RELATIONS', error: 'Booking passenger or flight record is missing.' });
      return;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + 48 * 3600;
    const jti = shortId('QR');
    const token = signToken({
      jti,
      purpose: 'CHECK_IN',
      bookingId: booking.id,
      passengerId: passenger.id,
      flightId: flight.id,
      bookingReference: booking.bookingReference,
      iat: nowSec,
      exp: expSec,
    });

    const createdAt = new Date(nowSec * 1000).toISOString();
    const expiresAt = new Date(expSec * 1000).toISOString();
    tokenAudits.set(jti, {
      jti,
      purpose: 'CHECK_IN',
      bookingId: booking.id,
      passengerId: passenger.id,
      flightId: flight.id,
      bookingReference: booking.bookingReference,
      tokenPreview: `${token.slice(0, 14)}…${token.slice(-6)}`,
      createdAt,
      expiresAt,
      usedAt: null,
      usedAction: null,
    });

    const baseUrl = resolvePublicBaseUrl(req);
    const checkInUrl = `${baseUrl}/#/checkin?token=${encodeURIComponent(token)}`;
    const qrCodeDataUrl = await QRCode.toDataURL(checkInUrl, {
      width: 260,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    });

    const airportsById = new Map(ctx.airports.map((a) => [a.id, a]));
    res.status(201).json({
      ok: true,
      jti,
      token,
      checkInUrl,
      qrCodeDataUrl,
      expiresAt,
      booking: {
        id: booking.id,
        bookingReference: booking.bookingReference,
        seatNumber: booking.seatNumber,
        bookingStatus: booking.bookingStatus,
        travelStatus: booking.travelStatus,
      },
      passenger: {
        id: passenger.id,
        fullName: passenger.fullName,
        email: passenger.email,
      },
      flight: {
        id: flight.id,
        flightNumber: flight.flightNumber,
        route: routeLabel(flight, airportsById),
        status: flight.status,
      },
    });
  });

  app.get('/api/checkin/inspect', (req: Request, res: Response) => {
    const rawToken = String(req.query.token ?? '');
    const check = verifyToken(rawToken, 'CHECK_IN');
    if (!check.ok) {
      res.status(check.status).json({ ok: false, code: check.code, error: check.error });
      return;
    }
    const ctx = getRuntimeCommsContext();
    const booking = ctx.bookings.find((b) => b.id === check.payload.bookingId);
    const passenger = ctx.passengers.find((p) => p.id === check.payload.passengerId);
    const flight = booking ? ctx.flights.find((f) => f.id === booking.flightId) : undefined;
    if (!booking || !passenger || !flight) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Associated booking record not found.' });
      return;
    }
    const airportsById = new Map(ctx.airports.map((a) => [a.id, a]));
    const alreadyCheckedIn =
      booking.travelStatus === TravelStatus.CHECKED_IN ||
      booking.travelStatus === TravelStatus.BOARDED ||
      booking.travelStatus === TravelStatus.COMPLETED;

    res.json({
      ok: true,
      valid: true,
      alreadyCheckedIn,
      canCheckIn: booking.bookingStatus !== BookingStatus.CANCELLED && !alreadyCheckedIn && !check.audit.usedAt,
      expiresAt: check.audit.expiresAt,
      booking,
      passenger: { id: passenger.id, fullName: passenger.fullName, email: passenger.email },
      flight: {
        ...flight,
        route: routeLabel(flight, airportsById),
      },
    });
  });

  app.post('/api/checkin/validate', (req: Request, res: Response) => {
    const rawToken = String(req.body?.token ?? '');
    const check = verifyToken(rawToken, 'CHECK_IN');
    if (!check.ok) {
      res.status(check.status).json({ ok: false, code: check.code, error: check.error });
      return;
    }

    const ctx = getRuntimeCommsContext();
    const booking = ctx.bookings.find((b) => b.id === check.payload.bookingId);
    if (!booking || booking.passengerId !== check.payload.passengerId) {
      res.status(401).json({ ok: false, code: 'BOOKING_MISMATCH', error: 'QR token does not match an active booking/passenger.' });
      return;
    }

    if (booking.bookingStatus === BookingStatus.CANCELLED) {
      res.status(409).json({ ok: false, code: 'BOOKING_CANCELLED', error: 'Cancelled bookings cannot be checked in.' });
      return;
    }

    if (
      check.audit.usedAt ||
      booking.travelStatus === TravelStatus.CHECKED_IN ||
      booking.travelStatus === TravelStatus.BOARDED ||
      booking.travelStatus === TravelStatus.COMPLETED
    ) {
      res.status(409).json({
        ok: false,
        code: 'ALREADY_CHECKED_IN',
        error: `Duplicate check-in prevented: Booking ${booking.bookingReference} is already ${booking.travelStatus}.`,
        booking,
      });
      return;
    }

    const now = nowIso();
    booking.travelStatus = TravelStatus.CHECKED_IN;
    booking.updatedAt = now;
    check.audit.usedAt = now;
    check.audit.usedAction = 'CHECKED_IN';

    const passenger = ctx.passengers.find((p) => p.id === booking.passengerId);
    const flight = ctx.flights.find((f) => f.id === booking.flightId);

    pushRuntimeNotification({
      title: `QR Check-In Confirmed: ${booking.bookingReference}`,
      message: `${passenger?.fullName ?? booking.passengerId} checked in for ${flight?.flightNumber ?? booking.flightId} (Seat ${booking.seatNumber}).`,
      severity: 'INFO',
      category: 'SYSTEM',
      relatedEntityType: 'BOOKING',
      relatedEntityId: booking.id,
    });

    res.json({
      ok: true,
      status: 'CHECKED_IN',
      message: `Check-in confirmed for ${passenger?.fullName ?? booking.passengerId} on ${flight?.flightNumber ?? booking.flightId}.`,
      checkedInAt: now,
      booking,
      passenger: passenger ? { id: passenger.id, fullName: passenger.fullName, email: passenger.email } : null,
      flight,
    });
  });

  // -------------------------------------------------------------------------
  // Subtask 3.3.3 — Passenger Rebooking Links & Confirmation
  // -------------------------------------------------------------------------
  app.post('/api/bookings/:bookingId/rebooking-link/generate', (req: Request, res: Response) => {
    const bookingId = String(req.params.bookingId ?? '').trim().toUpperCase();
    const force = req.body?.force === true;
    const ctx = getRuntimeCommsContext();
    const booking = ctx.bookings.find((b) => b.id === bookingId);
    if (!booking) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: `Booking '${bookingId}' not found.` });
      return;
    }
    const passenger = ctx.passengers.find((p) => p.id === booking.passengerId);
    const flight = ctx.flights.find((f) => f.id === booking.flightId);
    if (!passenger || !flight) {
      res.status(400).json({ ok: false, code: 'INVALID_BOOKING_RELATIONS', error: 'Booking passenger or flight record is missing.' });
      return;
    }

    const disrupted = isFlightDisrupted(flight, ctx.disruptions);
    if (!disrupted && !force) {
      res.status(409).json({
        ok: false,
        code: 'FLIGHT_NOT_DISRUPTED',
        error: `Flight ${flight.flightNumber} is currently ${flight.status} with no active disruption. Pass force=true to generate a manual rebooking link.`,
      });
      return;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const expSec = nowSec + 72 * 3600;
    const jti = shortId('RBK');
    const token = signToken({
      jti,
      purpose: 'REBOOK',
      bookingId: booking.id,
      passengerId: passenger.id,
      flightId: flight.id,
      bookingReference: booking.bookingReference,
      iat: nowSec,
      exp: expSec,
    });

    const createdAt = new Date(nowSec * 1000).toISOString();
    const expiresAt = new Date(expSec * 1000).toISOString();
    tokenAudits.set(jti, {
      jti,
      purpose: 'REBOOK',
      bookingId: booking.id,
      passengerId: passenger.id,
      flightId: flight.id,
      bookingReference: booking.bookingReference,
      tokenPreview: `${token.slice(0, 14)}…${token.slice(-6)}`,
      createdAt,
      expiresAt,
      usedAt: null,
      usedAction: null,
      rebookedToFlightId: null,
    });

    const baseUrl = resolvePublicBaseUrl(req);
    const rebookingUrl = `${baseUrl}/#/rebook?token=${encodeURIComponent(token)}`;
    const airportsById = new Map(ctx.airports.map((a) => [a.id, a]));

    res.status(201).json({
      ok: true,
      jti,
      token,
      rebookingUrl,
      expiresAt,
      disrupted,
      booking: {
        id: booking.id,
        bookingReference: booking.bookingReference,
        seatNumber: booking.seatNumber,
        bookingStatus: booking.bookingStatus,
      },
      passenger: {
        id: passenger.id,
        fullName: passenger.fullName,
        email: passenger.email,
      },
      flight: {
        id: flight.id,
        flightNumber: flight.flightNumber,
        route: routeLabel(flight, airportsById),
        status: flight.status,
      },
    });
  });

  app.get('/api/rebooking/options', (req: Request, res: Response) => {
    const rawToken = String(req.query.token ?? '');
    const check = verifyToken(rawToken, 'REBOOK');
    if (!check.ok) {
      res.status(check.status).json({ ok: false, code: check.code, error: check.error });
      return;
    }

    const ctx = getRuntimeCommsContext();
    const booking = ctx.bookings.find((b) => b.id === check.payload.bookingId);
    const passenger = ctx.passengers.find((p) => p.id === check.payload.passengerId);
    const currentFlight = booking ? ctx.flights.find((f) => f.id === booking.flightId) : undefined;
    if (!booking || !passenger || !currentFlight) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Associated booking record not found.' });
      return;
    }

    const airportsById = new Map(ctx.airports.map((a) => [a.id, a]));
    const options = ctx.flights
      .filter(
        (f) =>
          f.id !== currentFlight.id &&
          f.status !== FlightStatus.CANCELLED &&
          f.status !== FlightStatus.DIVERTED &&
          f.status !== FlightStatus.ARRIVED
      )
      .map((f) => {
        const sameRoute =
          f.originAirportId === currentFlight.originAirportId &&
          f.destinationAirportId === currentFlight.destinationAirportId;
        const sameOrigin = f.originAirportId === currentFlight.originAirportId;
        const sameDest = f.destinationAirportId === currentFlight.destinationAirportId;
        const matchTier = sameRoute
          ? 'EXACT_ROUTE'
          : sameOrigin
          ? 'SAME_ORIGIN'
          : sameDest
          ? 'SAME_DESTINATION'
          : 'NETWORK_ALTERNATIVE';
        const rank = sameRoute ? 4 : sameOrigin ? 3 : sameDest ? 2 : 1;
        return {
          flightId: f.id,
          flightNumber: f.flightNumber,
          originIata: airportsById.get(f.originAirportId)?.iataCode ?? f.originAirportId,
          destinationIata: airportsById.get(f.destinationAirportId)?.iataCode ?? f.destinationAirportId,
          route: routeLabel(f, airportsById),
          scheduledDepartureTime: f.scheduledDepartureTime,
          estimatedDepartureTime: f.estimatedDepartureTime,
          scheduledArrivalTime: f.scheduledArrivalTime,
          status: f.status,
          matchTier,
          suggestedSeat: pickAvailableSeat(f.id),
          rank,
        };
      })
      .sort((a, b) => b.rank - a.rank || a.estimatedDepartureTime.localeCompare(b.estimatedDepartureTime));

    res.json({
      ok: true,
      alreadyUsed: Boolean(check.audit.usedAt),
      rebookedToFlightId: check.audit.rebookedToFlightId ?? null,
      expiresAt: check.audit.expiresAt,
      booking,
      passenger: { id: passenger.id, fullName: passenger.fullName, email: passenger.email },
      currentFlight: {
        ...currentFlight,
        route: routeLabel(currentFlight, airportsById),
      },
      options,
    });
  });

  app.post('/api/rebooking/confirm', (req: Request, res: Response) => {
    const rawToken = String(req.body?.token ?? '');
    const newFlightId = String(req.body?.newFlightId ?? '').trim().toUpperCase();
    const preferredSeat = typeof req.body?.preferredSeat === 'string' ? req.body.preferredSeat : undefined;

    if (!newFlightId) {
      res.status(400).json({ ok: false, code: 'VALIDATION_ERROR', error: 'newFlightId is required.' });
      return;
    }

    const check = verifyToken(rawToken, 'REBOOK');
    if (!check.ok) {
      res.status(check.status).json({ ok: false, code: check.code, error: check.error });
      return;
    }

    if (check.audit.usedAt) {
      res.status(409).json({
        ok: false,
        code: 'TOKEN_ALREADY_USED',
        error: 'This rebooking link has already been used.',
        rebookedToFlightId: check.audit.rebookedToFlightId ?? null,
      });
      return;
    }

    const ctx = getRuntimeCommsContext();
    const booking = ctx.bookings.find((b) => b.id === check.payload.bookingId);
    const passenger = ctx.passengers.find((p) => p.id === check.payload.passengerId);
    const newFlight = ctx.flights.find((f) => f.id === newFlightId);

    if (!booking || !passenger) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Booking not found.' });
      return;
    }
    if (!newFlight) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: `Alternative flight '${newFlightId}' not found.` });
      return;
    }
    if (newFlight.id === booking.flightId) {
      res.status(400).json({ ok: false, code: 'SAME_FLIGHT', error: 'Select a different alternative flight.' });
      return;
    }
    if (
      newFlight.status === FlightStatus.CANCELLED ||
      newFlight.status === FlightStatus.DIVERTED ||
      newFlight.status === FlightStatus.ARRIVED
    ) {
      res.status(409).json({
        ok: false,
        code: 'FLIGHT_UNAVAILABLE',
        error: `Flight ${newFlight.flightNumber} is ${newFlight.status} and cannot accept rebookings.`,
      });
      return;
    }

    const previousFlightId = booking.flightId;
    const assignedSeat = pickAvailableSeat(newFlight.id, preferredSeat);
    const now = nowIso();

    booking.flightId = newFlight.id;
    booking.seatNumber = assignedSeat;
    booking.bookingStatus = BookingStatus.CONFIRMED;
    booking.travelStatus = TravelStatus.UPCOMING;
    booking.updatedAt = now;

    check.audit.usedAt = now;
    check.audit.usedAction = 'REBOOKED';
    check.audit.rebookedToFlightId = newFlight.id;

    const airportsById = new Map(ctx.airports.map((a) => [a.id, a]));
    pushRuntimeNotification({
      title: `Passenger Rebooked: ${booking.bookingReference}`,
      message: `${passenger.fullName} moved from ${previousFlightId} to ${newFlight.flightNumber} (Seat ${assignedSeat}).`,
      severity: 'INFO',
      category: 'RECOVERY',
      relatedEntityType: 'BOOKING',
      relatedEntityId: booking.id,
    });

    res.json({
      ok: true,
      status: 'REBOOKED',
      message: `Booking ${booking.bookingReference} rebooked onto ${newFlight.flightNumber} (${routeLabel(newFlight, airportsById)}), seat ${assignedSeat}.`,
      previousFlightId,
      rebookedAt: now,
      booking,
      passenger: { id: passenger.id, fullName: passenger.fullName, email: passenger.email },
      newFlight: { ...newFlight, route: routeLabel(newFlight, airportsById) },
    });
  });

  // Twilio WhatsApp Inbound Webhook (signature-verified, PII-safe)
  app.post('/api/communications/whatsapp/webhook', (req: Request, res: Response) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ ok: false, code: 'INVALID_PAYLOAD', error: 'Webhook payload must be a form or JSON object.' });
      return;
    }

    const sigCheck = verifyTwilioWebhookSignature(req, body as Record<string, unknown>);
    if (!sigCheck.ok) {
      res.status(sigCheck.status).json({ ok: false, code: sigCheck.code, error: sigCheck.error });
      return;
    }

    const messageSid = String((body as Record<string, unknown>).MessageSid ?? '').trim();
    const fromRaw = String((body as Record<string, unknown>).From ?? '').trim();
    const messageBody = String((body as Record<string, unknown>).Body ?? '').trim();
    if (!messageSid && !fromRaw && !messageBody) {
      res.status(400).json({ ok: false, code: 'MISSING_FIELDS', error: 'Webhook payload must include MessageSid, From, or Body.' });
      return;
    }
    if (messageSid && !/^(?:SM|MM)[0-9a-fA-F]{32}$/.test(messageSid)) {
      res.status(400).json({ ok: false, code: 'INVALID_MESSAGE_SID', error: 'Invalid MessageSid format.' });
      return;
    }

    // Respond with safe empty TwiML so Twilio accepts receipt without leaking internal data or PII.
    res.setHeader('Content-Type', 'text/xml; charset=utf-8');
    res.status(200).send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
  });

  // Twilio WhatsApp Delivery Status Callback (signature-verified)
  app.post('/api/communications/whatsapp/status-callback', (req: Request, res: Response) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({ ok: false, code: 'INVALID_PAYLOAD', error: 'Status callback payload must be a form or JSON object.' });
      return;
    }

    const sigCheck = verifyTwilioWebhookSignature(req, body as Record<string, unknown>);
    if (!sigCheck.ok) {
      res.status(sigCheck.status).json({ ok: false, code: sigCheck.code, error: sigCheck.error });
      return;
    }

    const messageSid = String((body as Record<string, unknown>).MessageSid ?? '').trim();
    const rawStatus = String((body as Record<string, unknown>).MessageStatus ?? '').trim().toLowerCase();
    const allowedStatuses = new Set(['queued', 'accepted', 'sending', 'sent', 'delivered', 'read', 'undelivered', 'failed', 'canceled']);
    if (!messageSid || !/^(?:SM|MM)[0-9a-fA-F]{32}$/.test(messageSid)) {
      res.status(400).json({ ok: false, code: 'INVALID_MESSAGE_SID', error: 'Valid MessageSid is required.' });
      return;
    }
    if (!rawStatus || !allowedStatuses.has(rawStatus)) {
      res.status(400).json({ ok: false, code: 'INVALID_MESSAGE_STATUS', error: 'Unsupported or missing MessageStatus.' });
      return;
    }

    let updated = false;
    const match = whatsAppLog.find((m) => m.twilioMessageSid === messageSid);
    if (match) {
      match.deliveryStatus = rawStatus.toUpperCase();
      match.updatedAt = nowIso();
      updated = true;
    }

    res.status(200).json({
      ok: true,
      received: true,
      updated,
      status: rawStatus.toUpperCase(),
      signatureVerified: sigCheck.verified,
    });
  });
}

export function computeTwilioSignature(
  url: string,
  params: Record<string, unknown>,
  authToken: string
): string {
  const sortedKeys = Object.keys(params).sort();
  let data = url;
  for (const key of sortedKeys) {
    const val = params[key];
    data += key + (val === undefined || val === null ? '' : String(val));
  }
  return crypto.createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}

function buildWebhookCandidateUrls(req: Request): string[] {
  const urls: string[] = [];
  const configuredBase = (process.env.NGROK_PUBLIC_URL || process.env.APP_URL || '').trim().replace(/\/+$/, '');
  const pathWithQuery = req.originalUrl || req.url;
  if (configuredBase && /^https?:\/\//i.test(configuredBase)) {
    urls.push(`${configuredBase}${pathWithQuery}`);
  }
  const protoHeader = req.headers['x-forwarded-proto'];
  const proto = (typeof protoHeader === 'string' ? protoHeader.split(',')[0].trim() : req.protocol) || 'https';
  const hostHeader = req.headers['x-forwarded-host'] || req.headers.host || '';
  const host = typeof hostHeader === 'string' ? hostHeader.split(',')[0].trim() : '';
  if (host) {
    urls.push(`${proto}://${host}${pathWithQuery}`);
  }
  return Array.from(new Set(urls));
}

export function verifyTwilioWebhookSignature(
  req: Request,
  params: Record<string, unknown>
): { ok: true; verified: boolean } | { ok: false; status: number; code: string; error: string } {
  const cfg = getTwilioConfig();
  const enforceRaw = (process.env.TWILIO_WEBHOOK_ENFORCE_SIGNATURE ?? 'true').trim().toLowerCase();
  const enforce = enforceRaw !== 'false' && enforceRaw !== '0' && enforceRaw !== 'no';

  if (!enforce) {
    return { ok: true, verified: false };
  }
  if (!cfg.authToken) {
    return {
      ok: false,
      status: 503,
      code: 'WEBHOOK_NOT_CONFIGURED',
      error: 'TWILIO_AUTH_TOKEN is not configured; webhook signature verification cannot proceed.',
    };
  }

  const provided = req.headers['x-twilio-signature'];
  const sig = typeof provided === 'string' ? provided.trim() : '';
  if (!sig) {
    return {
      ok: false,
      status: 403,
      code: 'MISSING_SIGNATURE',
      error: 'Missing X-Twilio-Signature header.',
    };
  }

  const providedBuf = Buffer.from(sig, 'utf8');
  for (const candidateUrl of buildWebhookCandidateUrls(req)) {
    const expected = computeTwilioSignature(candidateUrl, params, cfg.authToken);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      return { ok: true, verified: true };
    }
  }

  return {
    ok: false,
    status: 403,
    code: 'INVALID_SIGNATURE',
    error: 'Invalid X-Twilio-Signature header.',
  };
}

