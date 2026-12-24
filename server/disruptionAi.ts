import { GoogleGenAI } from '@google/genai';

export const GEMINI_DISRUPTION_MODEL = 'gemini-helium';
export const DEFAULT_GROQ_MODEL = 'llama-3.3-70b-versatile';
const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';

const VALID_TYPES = new Set([
  'WEATHER',
  'TECHNICAL',
  'SECURITY',
  'RUNWAY',
  'AIR_TRAFFIC',
  'OTHER',
]);

const VALID_SEVERITIES = new Set(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']);

export type AiProviderId = 'gemini' | 'groq' | 'simulated_fallback';

export interface DisruptionAnalysisRequest {
  disruptionId?: string;
  disruptionType: string;
  severity: string;
  rootCause: string;
  description: string;
  delayDurationMinutes?: number | null;
  affectedFlights?: string[];
  simulatePrimaryFailure?: boolean;
  allowSimulatedFallback?: boolean;
}

export interface RecommendedRecoveryAction {
  recoveryStrategy: string;
  actionDescription: string;
  assignedTeam: string;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  estimatedRecoveryTime: string;
}

export interface DisruptionAiAnalysis {
  executiveSummary: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  operationalImpact: string;
  passengerCommunicationTip: string;
  recommendedActions: RecommendedRecoveryAction[];
}

export interface AiProviderAttempt {
  provider: AiProviderId;
  model: string;
  status: 'SUCCESS' | 'FAILED' | 'TIMEOUT' | 'NOT_CONFIGURED' | 'SIMULATED_FAILURE' | 'SIMULATED_SUCCESS';
  durationMs: number;
  error?: string;
}

export interface DisruptionAiResult {
  ok: true;
  provider: AiProviderId;
  model: string;
  backend: 'express';
  mode: 'LIVE' | 'SIMULATED';
  fallbackUsed: boolean;
  primaryStatus: AiProviderAttempt['status'];
  primaryError: string | null;
  fallbackReason: string | null;
  attempts: AiProviderAttempt[];
  analysis: DisruptionAiAnalysis;
}

export interface AiProviderStatusResponse {
  ok: true;
  backend: 'express';
  fallbackOrder: ['gemini', 'groq'];
  primary: {
    id: 'gemini';
    label: string;
    model: string;
    configured: boolean;
    timeoutMs: number;
  };
  fallback: {
    id: 'groq';
    label: string;
    model: string;
    configured: boolean;
    timeoutMs: number;
    missingEnvVars: string[];
  };
  simulatedTestModeAvailable: true;
  lastExecution: {
    provider: AiProviderId;
    model: string;
    mode: 'LIVE' | 'SIMULATED';
    fallbackUsed: boolean;
    primaryStatus: AiProviderAttempt['status'];
    fallbackReason: string | null;
    timestamp: string;
  } | null;
}

export class DisruptionAiError extends Error {
  statusCode: number;
  code: string;
  attempts?: AiProviderAttempt[];

  constructor(statusCode: number, code: string, message: string, attempts?: AiProviderAttempt[]) {
    super(message);
    this.name = 'DisruptionAiError';
    this.statusCode = statusCode;
    this.code = code;
    this.attempts = attempts;
  }
}

let lastAiExecution: AiProviderStatusResponse['lastExecution'] = null;

function readPositiveIntEnv(name: string, fallbackSeconds: number, minSeconds = 3): number {
  const raw = (process.env[name] ?? '').trim();
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < minSeconds) {
    return fallbackSeconds * 1000;
  }
  return Math.min(parsed, 120) * 1000;
}

export function getGeminiTimeoutMs(): number {
  return readPositiveIntEnv('GEMINI_TIMEOUT_SECONDS', 25, 3);
}

export function getGroqModel(): string {
  return (process.env.GROQ_MODEL ?? '').trim() || DEFAULT_GROQ_MODEL;
}

export function getGroqTimeoutMs(): number {
  return readPositiveIntEnv('GROQ_TIMEOUT_SECONDS', 20, 3);
}

export function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY ?? '').trim();
  return Boolean(key && !key.startsWith('MY_GEMINI'));
}

export function isGroqConfigured(): boolean {
  const key = (process.env.GROQ_API_KEY ?? '').trim();
  return Boolean(key && !key.startsWith('MY_GROQ') && !key.startsWith('your_groq'));
}

export function getAiProviderStatus(): AiProviderStatusResponse {
  const groqConfigured = isGroqConfigured();
  return {
    ok: true,
    backend: 'express',
    fallbackOrder: ['gemini', 'groq'],
    primary: {
      id: 'gemini',
      label: 'Google Gemini (Primary)',
      model: GEMINI_DISRUPTION_MODEL,
      configured: isGeminiConfigured(),
      timeoutMs: getGeminiTimeoutMs(),
    },
    fallback: {
      id: 'groq',
      label: 'Groq Cloud (Fallback)',
      model: getGroqModel(),
      configured: groqConfigured,
      timeoutMs: getGroqTimeoutMs(),
      missingEnvVars: groqConfigured ? [] : ['GROQ_API_KEY'],
    },
    simulatedTestModeAvailable: true,
    lastExecution: lastAiExecution,
  };
}

const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    executiveSummary: {
      type: 'string',
      description: 'Concise 2-3 sentence operational summary of the disruption and key priorities.',
    },
    riskLevel: {
      type: 'string',
      enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
    },
    operationalImpact: {
      type: 'string',
      description: 'Expected impact on gates, crew rotations, passenger connections, and baggage.',
    },
    passengerCommunicationTip: {
      type: 'string',
      description: 'Short, clear message guidance for passenger updates.',
    },
    recommendedActions: {
      type: 'array',
      minItems: 2,
      maxItems: 4,
      items: {
        type: 'object',
        properties: {
          recoveryStrategy: { type: 'string' },
          actionDescription: { type: 'string' },
          assignedTeam: { type: 'string' },
          priority: {
            type: 'string',
            enum: ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'],
          },
          estimatedRecoveryTime: { type: 'string' },
        },
        required: [
          'recoveryStrategy',
          'actionDescription',
          'assignedTeam',
          'priority',
          'estimatedRecoveryTime',
        ],
        additionalProperties: false,
      },
    },
  },
  required: [
    'executiveSummary',
    'riskLevel',
    'operationalImpact',
    'passengerCommunicationTip',
    'recommendedActions',
  ],
  additionalProperties: false,
};

const SYSTEM_INSTRUCTION =
  'You are an experienced airport operations recovery advisor for AeroNexus. ' +
  'Analyze the provided flight disruption record and produce realistic, concise, actionable ' +
  'recovery recommendations tailored to the disruption type, severity, delay duration, and ' +
  'affected flights. Return strictly valid JSON matching the requested schema: ' +
  '{ "executiveSummary": string, "riskLevel": "LOW"|"MEDIUM"|"HIGH"|"CRITICAL", ' +
  '"operationalImpact": string, "passengerCommunicationTip": string, ' +
  '"recommendedActions": [{ "recoveryStrategy": string, "actionDescription": string, ' +
  '"assignedTeam": string, "priority": "LOW"|"MEDIUM"|"HIGH"|"CRITICAL", "estimatedRecoveryTime": string }] }.';

function validateInput(raw: unknown): DisruptionAnalysisRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new DisruptionAiError(400, 'VALIDATION_ERROR', 'Request body must be a JSON object.');
  }
  const body = raw as Record<string, unknown>;

  const disruptionType = String(body.disruptionType ?? '').trim().toUpperCase();
  if (!VALID_TYPES.has(disruptionType)) {
    throw new DisruptionAiError(
      400,
      'VALIDATION_ERROR',
      'disruptionType must be one of WEATHER, TECHNICAL, SECURITY, RUNWAY, AIR_TRAFFIC, or OTHER.',
    );
  }

  const severity = String(body.severity ?? '').trim().toUpperCase();
  if (!VALID_SEVERITIES.has(severity)) {
    throw new DisruptionAiError(
      400,
      'VALIDATION_ERROR',
      'severity must be one of LOW, MEDIUM, HIGH, or CRITICAL.',
    );
  }

  const rootCause = String(body.rootCause ?? '').trim();
  if (rootCause.length < 3 || rootCause.length > 200) {
    throw new DisruptionAiError(
      400,
      'VALIDATION_ERROR',
      'rootCause must be between 3 and 200 characters.',
    );
  }

  const description = String(body.description ?? '').trim();
  if (description.length < 5 || description.length > 1200) {
    throw new DisruptionAiError(
      400,
      'VALIDATION_ERROR',
      'description must be between 5 and 1200 characters.',
    );
  }

  let delayDurationMinutes: number | null = null;
  if (body.delayDurationMinutes !== undefined && body.delayDurationMinutes !== null && body.delayDurationMinutes !== '') {
    const parsed = Number(body.delayDurationMinutes);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 10080) {
      throw new DisruptionAiError(
        400,
        'VALIDATION_ERROR',
        'delayDurationMinutes must be a number between 0 and 10080.',
      );
    }
    delayDurationMinutes = Math.round(parsed);
  }

  const affectedFlights: string[] = [];
  if (Array.isArray(body.affectedFlights)) {
    for (const item of body.affectedFlights.slice(0, 12)) {
      if (typeof item === 'string' && item.trim()) {
        affectedFlights.push(item.trim().slice(0, 80));
      }
    }
  }

  const disruptionId =
    typeof body.disruptionId === 'string' ? body.disruptionId.trim().slice(0, 40) : undefined;

  return {
    disruptionId,
    disruptionType,
    severity,
    rootCause,
    description,
    delayDurationMinutes,
    affectedFlights,
    simulatePrimaryFailure: body.simulatePrimaryFailure === true,
    allowSimulatedFallback: body.allowSimulatedFallback !== false,
  };
}

function buildPrompt(input: DisruptionAnalysisRequest): string {
  return [
    'Analyze this airport flight disruption and suggest recovery actions:',
    `- Disruption ID: ${input.disruptionId || 'N/A'}`,
    `- Type: ${input.disruptionType}`,
    `- Severity: ${input.severity}`,
    `- Delay Duration (minutes): ${input.delayDurationMinutes !== null && input.delayDurationMinutes !== undefined ? input.delayDurationMinutes : 'Unknown'}`,
    `- Affected Flights: ${input.affectedFlights && input.affectedFlights.length > 0 ? input.affectedFlights.join(', ') : 'None specified'}`,
    `- Root Cause: ${input.rootCause}`,
    `- Operational Description: ${input.description}`,
  ].join('\n');
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s.`));
    }, timeoutMs);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

function extractTextOutput(interaction: unknown): string | null {
  if (!interaction || typeof interaction !== 'object') {
    return null;
  }
  const obj = interaction as Record<string, unknown>;
  if (typeof obj.output_text === 'string' && obj.output_text.trim()) {
    return obj.output_text.trim();
  }
  if (Array.isArray(obj.outputs)) {
    const chunks: string[] = [];
    for (const part of obj.outputs) {
      if (
        part &&
        typeof part === 'object' &&
        (part as Record<string, unknown>).type === 'text' &&
        typeof (part as Record<string, unknown>).text === 'string'
      ) {
        chunks.push((part as Record<string, unknown>).text as string);
      }
    }
    if (chunks.length > 0) {
      return chunks.join('\n').trim();
    }
  }
  return null;
}

function normalizeAnalysis(parsed: unknown, defaultSeverity: string): DisruptionAiAnalysis {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('AI service returned an unexpected response structure.');
  }
  const obj = parsed as Record<string, unknown>;
  const validLevel = (val: unknown, fallback: string) => {
    const upper = String(val ?? fallback).trim().toUpperCase();
    return (VALID_SEVERITIES.has(upper) ? upper : fallback) as DisruptionAiAnalysis['riskLevel'];
  };
  const executiveSummary = String(obj.executiveSummary ?? '').trim();
  const operationalImpact = String(obj.operationalImpact ?? '').trim();
  const passengerCommunicationTip = String(obj.passengerCommunicationTip ?? '').trim();
  if (!executiveSummary) {
    throw new Error('AI response is missing executiveSummary.');
  }
  const rawActions = Array.isArray(obj.recommendedActions) ? obj.recommendedActions : [];
  const recommendedActions: RecommendedRecoveryAction[] = rawActions
    .filter((item) => item && typeof item === 'object')
    .slice(0, 4)
    .map((item) => {
      const a = item as Record<string, unknown>;
      return {
        recoveryStrategy: String(a.recoveryStrategy ?? 'Operational Mitigation').trim().slice(0, 140),
        actionDescription: String(a.actionDescription ?? 'Coordinate targeted recovery action.').trim().slice(0, 900),
        assignedTeam: String(a.assignedTeam ?? 'Airport Operations Control').trim().slice(0, 120),
        priority: validLevel(a.priority, defaultSeverity),
        estimatedRecoveryTime: String(a.estimatedRecoveryTime ?? '30-60 min').trim().slice(0, 60),
      };
    });
  if (recommendedActions.length === 0) {
    throw new Error('AI response did not include recommendedActions.');
  }
  return {
    executiveSummary,
    riskLevel: validLevel(obj.riskLevel, defaultSeverity),
    operationalImpact: operationalImpact || 'Potential knock-on impact to gates, crew, passengers, and baggage.',
    passengerCommunicationTip:
      passengerCommunicationTip || 'Issue concise updates with revised departure estimates and rebooking options.',
    recommendedActions,
  };
}

async function callGeminiPrimary(input: DisruptionAnalysisRequest): Promise<DisruptionAiAnalysis> {
  const apiKey = (process.env.GEMINI_API_KEY ?? '').trim();
  if (!apiKey || apiKey.startsWith('MY_GEMINI')) {
    throw new Error('NOT_CONFIGURED: GEMINI_API_KEY is not configured on the server.');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  const timeoutMs = getGeminiTimeoutMs();
  const interaction = await withTimeout(
    ai.interactions.create({
      model: GEMINI_DISRUPTION_MODEL,
      system_instruction: SYSTEM_INSTRUCTION,
      input: buildPrompt(input),
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: RESPONSE_SCHEMA,
      },
    } as Parameters<typeof ai.interactions.create>[0]),
    timeoutMs,
    'Gemini primary request',
  );
  const text = extractTextOutput(interaction);
  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }
  return normalizeAnalysis(JSON.parse(text), input.severity);
}

async function callGroqFallback(input: DisruptionAnalysisRequest): Promise<{
  model: string;
  analysis: DisruptionAiAnalysis;
}> {
  const apiKey = (process.env.GROQ_API_KEY ?? '').trim();
  if (!apiKey || apiKey.startsWith('MY_GROQ') || apiKey.startsWith('your_groq')) {
    throw new Error('NOT_CONFIGURED: GROQ_API_KEY is not configured on the server.');
  }
  const model = getGroqModel();
  const timeoutMs = getGroqTimeoutMs();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(GROQ_CHAT_COMPLETIONS_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_INSTRUCTION },
          { role: 'user', content: buildPrompt(input) },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`Groq API returned HTTP ${response.status}.`);
    }
    const payload = (await response.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = payload.choices?.[0]?.message?.content?.trim();
    if (!content) {
      throw new Error('Groq API returned an empty completion.');
    }
    const cleaned = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    return {
      model,
      analysis: normalizeAnalysis(JSON.parse(cleaned), input.severity),
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error(`Groq fallback timed out after ${Math.round(timeoutMs / 1000)}s.`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function buildSimulatedFallbackAnalysis(input: DisruptionAnalysisRequest): DisruptionAiAnalysis {
  const flightsLabel =
    input.affectedFlights && input.affectedFlights.length > 0
      ? input.affectedFlights.join(', ')
      : 'the affected flight scope';
  const delayLabel =
    input.delayDurationMinutes !== null && input.delayDurationMinutes !== undefined
      ? `${input.delayDurationMinutes}-minute delay`
      : 'schedule disruption';
  const riskLevel = (VALID_SEVERITIES.has(input.severity) ? input.severity : 'HIGH') as DisruptionAiAnalysis['riskLevel'];
  const priority = riskLevel === 'LOW' ? 'MEDIUM' : riskLevel;

  return {
    executiveSummary:
      `[SIMULATED FALLBACK — GROQ_API_KEY not configured] Deterministic recovery assessment generated for ` +
      `${input.disruptionType} (${delayLabel}) impacting ${flightsLabel}. Root cause: ${input.rootCause}. ` +
      `Configure GROQ_API_KEY on the backend to enable live Groq Cloud fallback responses.`,
    riskLevel,
    operationalImpact:
      `Possible knock-on disruption across gates, passenger connections, baggage transfers, and crew duty limits for ${flightsLabel}.`,
    passengerCommunicationTip:
      `Send passengers their updated departure estimate, QR check-in reminder, and secure rebooking link if the delay continues.`,
    recommendedActions: [
      {
        recoveryStrategy: 'Stabilize Gate & Turnaround Allocation',
        actionDescription: `Confirm alternate gate availability and turnaround crew readiness for ${flightsLabel} to prevent secondary congestion.`,
        assignedTeam: 'Airport Operations Control',
        priority,
        estimatedRecoveryTime: '20-40 min',
      },
      {
        recoveryStrategy: 'Proactive Passenger Rebooking & WhatsApp Alerts',
        actionDescription: `Notify impacted passengers via WhatsApp/SMS with current status and passenger-specific rebooking links for alternative flights.`,
        assignedTeam: 'Passenger Care & Comms',
        priority: riskLevel === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
        estimatedRecoveryTime: '15-30 min',
      },
      {
        recoveryStrategy: 'Baggage Hold & Crew Duty Check',
        actionDescription: `Verify baggage routing tags for delayed or cancelled departures and place reserve standby crew on alert.`,
        assignedTeam: 'Ramp & Crew Dispatch',
        priority: 'MEDIUM',
        estimatedRecoveryTime: '30-60 min',
      },
    ],
  };
}

export async function analyzeDisruptionWithGemini(rawPayload: unknown): Promise<DisruptionAiResult> {
  const input = validateInput(rawPayload);
  const attempts: AiProviderAttempt[] = [];
  let primaryStatus: AiProviderAttempt['status'] = 'SUCCESS';
  let primaryError: string | null = null;

  // Step 1: Primary provider (Gemini)
  const primaryStart = Date.now();
  if (input.simulatePrimaryFailure) {
    primaryStatus = 'SIMULATED_FAILURE';
    primaryError = 'Simulated primary Gemini outage requested for fallback testing.';
    attempts.push({
      provider: 'gemini',
      model: GEMINI_DISRUPTION_MODEL,
      status: 'SIMULATED_FAILURE',
      durationMs: Math.max(0, Date.now() - primaryStart),
      error: primaryError,
    });
    console.info('[ai] Primary Gemini failure simulated; engaging Groq fallback.');
  } else if (!isGeminiConfigured()) {
    primaryStatus = 'NOT_CONFIGURED';
    primaryError = 'GEMINI_API_KEY is not configured on the server.';
    attempts.push({
      provider: 'gemini',
      model: GEMINI_DISRUPTION_MODEL,
      status: 'NOT_CONFIGURED',
      durationMs: 0,
      error: primaryError,
    });
    console.warn('[ai] Gemini is not configured; engaging Groq fallback.');
  } else {
    try {
      const analysis = await callGeminiPrimary(input);
      const durationMs = Math.max(0, Date.now() - primaryStart);
      attempts.push({
        provider: 'gemini',
        model: GEMINI_DISRUPTION_MODEL,
        status: 'SUCCESS',
        durationMs,
      });
      lastAiExecution = {
        provider: 'gemini',
        model: GEMINI_DISRUPTION_MODEL,
        mode: 'LIVE',
        fallbackUsed: false,
        primaryStatus: 'SUCCESS',
        fallbackReason: null,
        timestamp: new Date().toISOString(),
      };
      return {
        ok: true,
        provider: 'gemini',
        model: GEMINI_DISRUPTION_MODEL,
        backend: 'express',
        mode: 'LIVE',
        fallbackUsed: false,
        primaryStatus: 'SUCCESS',
        primaryError: null,
        fallbackReason: null,
        attempts,
        analysis,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Primary Gemini call failed.';
      const isTimeout = /timed out|timeout|abort/i.test(msg);
      primaryStatus = isTimeout ? 'TIMEOUT' : 'FAILED';
      primaryError = isTimeout
        ? msg
        : /429|rate limit|quota/i.test(msg)
        ? 'Primary Gemini provider hit rate limit (HTTP 429).'
        : 'Primary Gemini provider failed or returned an invalid response.';
      attempts.push({
        provider: 'gemini',
        model: GEMINI_DISRUPTION_MODEL,
        status: primaryStatus,
        durationMs: Math.max(0, Date.now() - primaryStart),
        error: primaryError,
      });
      console.warn('[ai] Gemini primary failed (%s); switching to Groq fallback.', primaryStatus);
    }
  }

  // Step 2: Automatic Groq fallback
  const groqStart = Date.now();
  const groqModel = getGroqModel();
  if (!isGroqConfigured()) {
    attempts.push({
      provider: 'groq',
      model: groqModel,
      status: 'NOT_CONFIGURED',
      durationMs: 0,
      error: 'GROQ_API_KEY is not configured on the server.',
    });
  } else {
    try {
      const groqRes = await callGroqFallback(input);
      const durationMs = Math.max(0, Date.now() - groqStart);
      attempts.push({
        provider: 'groq',
        model: groqRes.model,
        status: 'SUCCESS',
        durationMs,
      });
      const fallbackReason = primaryError || 'Primary Gemini provider unavailable.';
      lastAiExecution = {
        provider: 'groq',
        model: groqRes.model,
        mode: 'LIVE',
        fallbackUsed: true,
        primaryStatus,
        fallbackReason,
        timestamp: new Date().toISOString(),
      };
      return {
        ok: true,
        provider: 'groq',
        model: groqRes.model,
        backend: 'express',
        mode: 'LIVE',
        fallbackUsed: true,
        primaryStatus,
        primaryError,
        fallbackReason,
        attempts,
        analysis: groqRes.analysis,
      };
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Groq fallback call failed.';
      const isTimeout = /timed out|timeout|abort/i.test(msg);
      attempts.push({
        provider: 'groq',
        model: groqModel,
        status: isTimeout ? 'TIMEOUT' : 'FAILED',
        durationMs: Math.max(0, Date.now() - groqStart),
        error: msg,
      });
      console.error('[ai] Groq fallback failed (%s): %s', isTimeout ? 'TIMEOUT' : 'FAILED', msg);
    }
  }

  // Step 3: Safe, explicitly labelled simulated fallback ONLY when allowed (never claims live provider success)
  if (input.allowSimulatedFallback) {
    const fallbackReason =
      !isGroqConfigured()
        ? `${primaryError ?? 'Primary Gemini unavailable.'} GROQ_API_KEY is not configured; returned clearly labelled simulated fallback output.`
        : `${primaryError ?? 'Primary Gemini unavailable.'} Groq fallback also failed; returned clearly labelled simulated fallback output.`;
    attempts.push({
      provider: 'simulated_fallback',
      model: 'deterministic-test-fallback-v1',
      status: 'SIMULATED_SUCCESS',
      durationMs: 1,
    });
    lastAiExecution = {
      provider: 'simulated_fallback',
      model: 'deterministic-test-fallback-v1',
      mode: 'SIMULATED',
      fallbackUsed: true,
      primaryStatus,
      fallbackReason,
      timestamp: new Date().toISOString(),
    };
    return {
      ok: true,
      provider: 'simulated_fallback',
      model: 'deterministic-test-fallback-v1',
      backend: 'express',
      mode: 'SIMULATED',
      fallbackUsed: true,
      primaryStatus,
      primaryError,
      fallbackReason,
      attempts,
      analysis: buildSimulatedFallbackAnalysis(input),
    };
  }

  throw new DisruptionAiError(
    502,
    'AI_ALL_PROVIDERS_FAILED',
    'Both primary Gemini and Groq fallback providers are unavailable.',
    attempts,
  );
}
