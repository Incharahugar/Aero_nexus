/**
 * Typed frontend API client for the AeroNexus Flask backend (Milestone 3 Task 3.1).
 *
 * Uses the shared credentialed `apiRequest` helper so:
 * - Signed HttpOnly session cookies are sent automatically (`credentials: 'include'`).
 * - In-memory `X-CSRF-Token` is attached on all POST/PUT/PATCH/DELETE calls.
 * - Offline / AI Studio preview environments return `backendUnavailable: true`
 *   cleanly so existing localStorage workflows remain uninterrupted.
 */

import type {
  Airport,
  Baggage,
  Booking,
  Crew,
  Disruption,
  Flight,
  Gate,
  OperationalHistory,
  Passenger,
  RecoveryPlan,
} from '../db';
import type {
  DetectionHistoryEntry,
  DetectionThresholds,
  ManualDisruptionInput,
} from '../engine';
import { apiRequest, type ApiResult } from './apiClient';

export interface AiRecommendedAction {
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
  recommendedActions: AiRecommendedAction[];
}

export type AiProviderId = 'gemini' | 'groq' | 'simulated_fallback';

export interface AiProviderAttempt {
  provider: AiProviderId;
  model: string;
  status: 'SUCCESS' | 'FAILED' | 'TIMEOUT' | 'NOT_CONFIGURED' | 'SIMULATED_FAILURE' | 'SIMULATED_SUCCESS';
  durationMs: number;
  error?: string;
}

export interface DisruptionAiPayload {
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

export interface DisruptionAiResponse {
  ok: true;
  provider?: AiProviderId;
  model: string;
  backend: 'flask' | 'express' | string;
  mode?: 'LIVE' | 'SIMULATED';
  fallbackUsed?: boolean;
  primaryStatus?: AiProviderAttempt['status'];
  primaryError?: string | null;
  fallbackReason?: string | null;
  attempts?: AiProviderAttempt[];
  analysis: DisruptionAiAnalysis;
}

export interface AiProviderStatusResponse {
  ok: true;
  backend: string;
  fallbackOrder: string[];
  primary: {
    id: string;
    label: string;
    model: string;
    configured: boolean;
    timeoutMs: number;
  };
  fallback: {
    id: string;
    label: string;
    model: string;
    configured: boolean;
    timeoutMs: number;
    missingEnvVars: string[];
  };
  simulatedTestModeAvailable: boolean;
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

export type WhatsAppEventType =
  | 'FLIGHT_DELAY'
  | 'FLIGHT_CANCELLATION'
  | 'DISRUPTION_ALERT'
  | 'RECOVERY_PLAN'
  | 'REBOOKING_UPDATE';

export type WhatsAppSendMode = 'auto' | 'template' | 'body';
export type WhatsAppDeliveryMode = 'TEMPLATE' | 'BODY' | 'SIMULATED';

export interface WhatsAppStatusResponse {
  ok: true;
  backend: string;
  configured: boolean;
  baseConfigValid?: boolean;
  configValid?: boolean;
  sidFormatValid?: boolean;
  tokenFormatValid?: boolean;
  senderFormatValid?: boolean;
  isSandboxSender?: boolean;
  contentSidConfigured?: boolean;
  contentSidFormatValid?: boolean;
  defaultDeliveryMode?: WhatsAppDeliveryMode;
  supportedSendModes?: WhatsAppSendMode[];
  mode: 'LIVE' | 'SIMULATED';
  senderConfigured: boolean;
  timeoutMs: number;
  missingEnvVars: string[];
  configIssues?: string[];
  supportedEvents: WhatsAppEventType[];
  messagesSentCount: number;
}

export interface WhatsAppVerifyResponse {
  ok: true;
  status: 'VERIFIED';
  accountStatus: string;
  friendlyName: string | null;
  senderFormatValid: boolean;
  isSandboxSender?: boolean;
  contentSidConfigured?: boolean;
  contentSidFormatValid?: boolean;
  contentTemplateVerified?: boolean;
  contentTemplateVariablesCount?: number;
  contentTemplateError?: string;
  note: string;
}

export interface WhatsAppMessageItem {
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
  provider: 'twilio' | 'twilio-simulated' | string;
  mode: 'LIVE' | 'SIMULATED';
  deliveryMode?: WhatsAppDeliveryMode;
  templateUsed?: boolean;
  twilioMessageSid: string | null;
  deliveryStatus: string;
  errorCode?: string | null;
  twilioErrorCode?: number | null;
  errorMessage: string | null;
  includedLink: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QrCheckInGenerateResponse {
  ok: true;
  jti: string;
  token: string;
  checkInUrl: string;
  qrCodeDataUrl: string;
  expiresAt: string;
  booking: {
    id: string;
    bookingReference: string;
    seatNumber: string;
    bookingStatus: string;
    travelStatus: string;
  };
  passenger: { id: string; fullName: string; email: string };
  flight: { id: string; flightNumber: string; route: string; status: string };
}

export interface CheckInInspectResponse {
  ok: true;
  valid: boolean;
  alreadyCheckedIn: boolean;
  canCheckIn: boolean;
  expiresAt: string;
  booking: Booking;
  passenger: { id: string; fullName: string; email: string };
  flight: Flight & { route: string };
}

export interface CheckInValidateResponse {
  ok: true;
  status: string;
  message: string;
  checkedInAt: string;
  booking: Booking;
  passenger: { id: string; fullName: string; email: string } | null;
  flight: Flight | null;
}

export interface RebookingLinkGenerateResponse {
  ok: true;
  jti: string;
  token: string;
  rebookingUrl: string;
  expiresAt: string;
  disrupted: boolean;
  booking: { id: string; bookingReference: string; seatNumber: string; bookingStatus: string };
  passenger: { id: string; fullName: string; email: string };
  flight: { id: string; flightNumber: string; route: string; status: string };
}

export interface RebookingOptionItem {
  flightId: string;
  flightNumber: string;
  originIata: string;
  destinationIata: string;
  route: string;
  scheduledDepartureTime: string;
  estimatedDepartureTime: string;
  scheduledArrivalTime: string;
  status: string;
  matchTier: string;
  suggestedSeat: string;
  rank: number;
}

export interface RebookingOptionsResponse {
  ok: true;
  alreadyUsed: boolean;
  rebookedToFlightId: string | null;
  expiresAt: string;
  booking: Booking;
  passenger: { id: string; fullName: string; email: string };
  currentFlight: Flight & { route: string };
  options: RebookingOptionItem[];
}

export interface RebookingConfirmResponse {
  ok: true;
  status: string;
  message: string;
  previousFlightId: string;
  rebookedAt: string;
  booking: Booking;
  passenger: { id: string; fullName: string; email: string };
  newFlight: Flight & { route: string };
}

export interface EngineScanSummary {
  flightsScanned: number;
  created: number;
  updated: number;
  resolved: number;
  timestamp: string;
}

export interface BackendHealthResponse {
  ok: boolean;
  service: string;
  database: 'connected' | 'unavailable';
}

export interface DashboardSummaryResponse {
  ok: true;
  counts: {
    airports: number;
    flights: number;
    passengers: number;
    bookings: number;
    gates: number;
    baggage: number;
    crew: number;
    disruptions: number;
    recoveryPlans: number;
    operationalHistory: number;
    detectionHistory: number;
  };
  breakdowns: {
    flightsByStatus: Record<string, number>;
    disruptionsByStatus: Record<string, number>;
    disruptionsBySeverity: Record<string, number>;
    recoveryPlansByStatus: Record<string, number>;
  };
  recentOperationalHistory: OperationalHistory[];
}

export type OperationalHealthStatus = 'NORMAL' | 'DELAYED' | 'DISRUPTED' | 'CRITICAL';

export type NotificationSeverity = 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';
export type NotificationCategory = 'DISRUPTION' | 'SIMULATION' | 'AGENT' | 'RECOVERY' | 'SYSTEM';
export type NotificationStatus = 'UNREAD' | 'READ' | 'ACKNOWLEDGED';

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  severity: NotificationSeverity;
  category: NotificationCategory;
  status: NotificationStatus;
  relatedEntityType: string | null;
  relatedEntityId: string | null;
  createdAt: string;
  readAt: string | null;
}

export interface AirportOperationalItem extends Airport {
  flightCount: number;
  delayedFlights: number;
  cancelledOrDivertedFlights: number;
  gateCount: number;
  availableGates: number;
  maintenanceOrClosedGates: number;
  activeDisruptions: number;
  healthStatus: OperationalHealthStatus;
}

export interface DashboardOverviewResponse {
  ok: true;
  dataSource: string;
  generatedAt: string;
  overallStatus: OperationalHealthStatus;
  counts: {
    airports: number;
    flights: number;
    delayedFlights?: number;
    passengers: number;
    bookings: number;
    gates: number;
    availableGates?: number;
    baggage: number;
    delayedOrLostBaggage?: number;
    crew: number;
    availableCrew?: number;
    disruptions: number;
    activeDisruptions: number;
    recoveryPlans: number;
    operationalHistory: number;
    unreadNotifications: number;
  };
  breakdowns: {
    flightsByStatus: Record<string, number>;
    gatesByStatus: Record<string, number>;
    baggageByStatus?: Record<string, number>;
    crewByStatus?: Record<string, number>;
    disruptionsByStatus: Record<string, number>;
    disruptionsBySeverity: Record<string, number>;
    recoveryPlansByStatus: Record<string, number>;
  };
  airports: AirportOperationalItem[];
  flights: Flight[];
  gates: Gate[];
  disruptions: Disruption[];
  recoveryPlans: RecoveryPlan[];
  recentOperationalHistory: OperationalHistory[];
  notifications: NotificationItem[];
  unreadNotificationsCount: number;
}

export type SimulationScenario =
  | 'DELAY_SPIKE'
  | 'WEATHER_HOLD'
  | 'GATE_OUTAGE'
  | 'CANCEL_FLIGHT'
  | 'DIVERT_FLIGHT'
  | 'AIRPORT_DISRUPTION'
  | 'CUSTOM';

export interface SimulationTriggerPayload {
  scenario: SimulationScenario;
  flightId?: string;
  airportId?: string;
  delayMinutes?: number;
  disruptionType?: string;
  severity?: string;
  reason?: string;
  gateId?: string;
}

export interface SimulationTriggerResponse {
  ok: true;
  backend: string;
  simulationId: string;
  scenario: SimulationScenario;
  status: string;
  summary: string;
  affectedFlight: Flight;
  affectedFlights?: Flight[];
  affectedGate: Gate | null;
  disruption: Disruption;
  notification: NotificationItem;
  historyEntry: DetectionHistoryEntry;
  timestamp: string;
}

export interface ReportsAnalyticsFilters {
  airportId?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface AirportAnalyticsRow {
  airportId: string;
  iataCode: string;
  name: string;
  city: string;
  departures: number;
  arrivals: number;
  totalFlights: number;
  delayed: number;
  cancelledOrDiverted: number;
  availableGates: number;
  gateCount: number;
  activeDisruptions: number;
  healthStatus: OperationalHealthStatus;
}

export interface ReportsAnalyticsResponse {
  ok: true;
  dataSource: string;
  generatedAt: string;
  filters: {
    airportId: string | null;
    dateFrom: string | null;
    dateTo: string | null;
  };
  flightPerformance: {
    total: number;
    onTimeCount: number;
    onTimeRatePct: number;
    delayed: number;
    cancelled: number;
    diverted: number;
    avgDelayMinutes: number;
  };
  airportPerformance: AirportAnalyticsRow[];
  disruptionSummary: {
    total: number;
    active: number;
    resolved: number;
    bySeverity: Record<string, number>;
    byStatus: Record<string, number>;
    byType: Record<string, number>;
  };
  baggageSummary: {
    total: number;
    delayedOrLost: number;
    byStatus: Record<string, number>;
  };
  crewSummary: {
    total: number;
    available: number;
    byStatus: Record<string, number>;
  };
  recoveryPerformance: {
    totalPlans: number;
    completed: number;
    inProgress: number;
    pending: number;
    completionRatePct: number;
    pipelineRunsCount: number;
    avgPipelineDurationMs: number;
  };
  breakdowns: {
    flightsByStatus: Record<string, number>;
    gatesByStatus: Record<string, number>;
    baggageByStatus: Record<string, number>;
    crewByStatus: Record<string, number>;
    disruptionsByStatus: Record<string, number>;
    disruptionsBySeverity: Record<string, number>;
    disruptionsByType: Record<string, number>;
    recoveryPlansByStatus: Record<string, number>;
  };
}

export interface AgentDescriptor {
  id: string;
  name: string;
  description: string;
  configured: boolean;
  requiresParameters: boolean;
  sampleParameters: Record<string, unknown>;
}

export interface AgentExecutionResponse {
  ok: true;
  backend: string;
  executionId: string;
  agentId: string;
  status: string;
  model?: string;
  result: Record<string, unknown> | DisruptionAiAnalysis;
  executedAt: string;
}

export interface NotificationsListResponse {
  ok: true;
  items: NotificationItem[];
  unreadCount: number;
  totalCount: number;
}

export type PipelineAgentId =
  | 'flight_delay_agent'
  | 'passenger_agent'
  | 'gate_agent'
  | 'baggage_agent'
  | 'crew_agent'
  | 'resolution_agent';

export interface PipelineAgentExecutionMeta {
  status: 'COMPLETED' | 'FAILED';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  error?: string;
}

export interface PipelineRunInput {
  flightId: string | null;
  disruptionId: string | null;
  useGeminiSummary: boolean;
}

export interface PipelineRunSummary {
  runId: string;
  status: string;
  input: PipelineRunInput;
  executionOrder: string[];
  overallPriority: string | null;
  startedAt: string;
  completedAt: string;
  durationMs: number;
}

export interface PipelineErrorItem {
  agentId: string;
  message: string;
  timestamp: string;
}

export interface PipelinePrioritizedAction {
  id: string;
  sourceAgent: string;
  priority: string;
  action: string;
  status: 'RECOMMENDED';
}

export interface PipelineResolutionOutput {
  agentId: 'resolution_agent';
  agentName: string;
  executionMode?: string;
  overallPriority?: string;
  affectedFlightIds?: string[];
  impactSummary?: {
    disruptedFlights: number;
    impactedBookings: number;
    affectedGates: number;
    impactedBaggage: number;
    affectedCrew: number;
    conflictsDetected: number;
  };
  conflictsDetected?: string[];
  prioritizedActions?: PipelinePrioritizedAction[];
  geminiSynthesisStatus?: string;
  geminiSynthesis?: (DisruptionAiAnalysis & {
    provider?: AiProviderId;
    model?: string;
    mode?: 'LIVE' | 'SIMULATED';
    fallbackUsed?: boolean;
    primaryStatus?: AiProviderAttempt['status'];
    fallbackReason?: string | null;
    attempts?: AiProviderAttempt[];
  }) | null;
  summary?: string;
  error?: string;
}

export interface PipelineRunRecord {
  runId: string;
  engine: string;
  backend: string;
  status: string;
  input: PipelineRunInput;
  expectedOrder: string[];
  executionOrder: string[];
  agentStatuses: Record<string, PipelineAgentExecutionMeta>;
  agentOutputs: Record<string, Record<string, unknown> | null>;
  finalRecommendation: PipelineResolutionOutput | null;
  errors: PipelineErrorItem[];
  startedAt: string;
  completedAt: string;
  durationMs: number;
}

export interface PipelineListRunsResponse {
  ok: true;
  engine: string;
  expectedOrder: string[];
  items: PipelineRunSummary[];
}

export interface PipelineRunResponse {
  ok: true;
  run: PipelineRunRecord;
}

export interface PipelineAgentOutputResponse {
  ok: true;
  runId: string;
  agentId: PipelineAgentId;
  executionStatus: PipelineAgentExecutionMeta | null;
  output: Record<string, unknown> | null;
}

export interface PipelineRecommendationResponse {
  ok: true;
  runId: string;
  status: string;
  executionOrder: string[];
  recommendation: PipelineResolutionOutput | null;
}

export interface ListResponse<T> {
  ok: true;
  items: T[];
}

export interface ItemResponse<T> {
  ok: true;
  item: T;
}

export interface DeleteResponse {
  ok: true;
  deleted: boolean;
}

function withQuery(path: string, params?: Record<string, string | number | boolean | undefined>): string {
  if (!params) return path;
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `${path}?${qs}` : path;
}

function createResourceApi<T>(basePath: string) {
  return {
    list: (filters?: Record<string, string | number | boolean | undefined>): Promise<ApiResult<ListResponse<T>>> =>
      apiRequest<ListResponse<T>>(withQuery(basePath, filters), { method: 'GET' }),
    get: (id: string): Promise<ApiResult<ItemResponse<T>>> =>
      apiRequest<ItemResponse<T>>(`${basePath}/${encodeURIComponent(id)}`, { method: 'GET' }),
    create: (payload: Partial<T>): Promise<ApiResult<ItemResponse<T>>> =>
      apiRequest<ItemResponse<T>>(basePath, { method: 'POST', body: payload }),
    update: (id: string, payload: Partial<T>): Promise<ApiResult<ItemResponse<T>>> =>
      apiRequest<ItemResponse<T>>(`${basePath}/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: payload,
      }),
    remove: (id: string): Promise<ApiResult<DeleteResponse>> =>
      apiRequest<DeleteResponse>(`${basePath}/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  };
}

async function requestWithPreviewFallback<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    preferFlask?: boolean;
    timeoutMs?: number;
  } = {}
): Promise<ApiResult<T>> {
  const { method = 'GET', body, preferFlask = false, timeoutMs = 15000 } = options;
  if (preferFlask) {
    const flaskResult = await apiRequest<T>(path, { method, body, timeoutMs });
    if (flaskResult.ok || !flaskResult.backendUnavailable) {
      return flaskResult;
    }
  }

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers: Record<string, string> = { Accept: 'application/json' };
      const hasBody = body !== undefined;
      if (hasBody) headers['Content-Type'] = 'application/json';
      const response = await fetch(path, {
        method,
        headers,
        body: hasBody ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
      const data = (await response.json().catch(() => null)) as
        | (T & { ok?: boolean })
        | { ok: false; code?: string; error?: string }
        | null;
      if (!response.ok || !data || (typeof data === 'object' && 'ok' in data && data.ok === false)) {
        return {
          ok: false,
          status: response.status,
          code: (data && 'code' in data && data.code) || `HTTP_${response.status}`,
          error:
            (data && 'error' in data && data.error) ||
            `Request failed (HTTP ${response.status}).`,
        };
      }
      return { ok: true, status: response.status, data: data as T };
    } finally {
      window.clearTimeout(timer);
    }
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      code: isAbort ? 'TIMEOUT' : 'NETWORK_ERROR',
      error: isAbort
        ? 'Request timed out. Please try again.'
        : 'Unable to reach the backend API endpoint.',
    };
  }
}

export const backendApi = {
  getHealth: (): Promise<ApiResult<BackendHealthResponse>> =>
    apiRequest<BackendHealthResponse>('/api/health', { method: 'GET', timeoutMs: 3500 }),

  getDashboardSummary: (): Promise<ApiResult<DashboardSummaryResponse>> =>
    apiRequest<DashboardSummaryResponse>('/api/dashboard/summary', { method: 'GET' }),

  getDashboardOverview: (
    options: { preferFlask?: boolean } = {}
  ): Promise<ApiResult<DashboardOverviewResponse>> =>
    requestWithPreviewFallback<DashboardOverviewResponse>('/api/dashboard/overview', {
      method: 'GET',
      preferFlask: options.preferFlask,
      timeoutMs: 8000,
    }),

  reports: {
    getAnalytics: (
      filters: ReportsAnalyticsFilters = {},
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<ReportsAnalyticsResponse>> =>
      requestWithPreviewFallback<ReportsAnalyticsResponse>(
        withQuery('/api/reports/analytics', {
          ...(filters.airportId ? { airportId: filters.airportId } : {}),
          ...(filters.dateFrom ? { dateFrom: filters.dateFrom } : {}),
          ...(filters.dateTo ? { dateTo: filters.dateTo } : {}),
        }),
        {
          method: 'GET',
          preferFlask: options.preferFlask,
          timeoutMs: 10000,
        }
      ),
  },

  airports: createResourceApi<Airport>('/api/airports'),
  flights: createResourceApi<Flight>('/api/flights'),
  passengers: createResourceApi<Passenger>('/api/passengers'),
  bookings: createResourceApi<Booking>('/api/bookings'),
  gates: createResourceApi<Gate>('/api/gates'),
  baggage: createResourceApi<Baggage>('/api/baggage'),
  crew: createResourceApi<Crew>('/api/crew'),
  disruptions: createResourceApi<Disruption>('/api/disruptions'),
  recoveryPlans: createResourceApi<RecoveryPlan>('/api/recovery-plans'),
  operationalHistory: createResourceApi<OperationalHistory>('/api/operational-history'),

  engine: {
    getThresholds: (): Promise<ApiResult<{ ok: true; thresholds: DetectionThresholds & { updatedAt?: string } }>> =>
      apiRequest('/api/engine/thresholds', { method: 'GET' }),
    updateThresholds: (
      payload: Partial<DetectionThresholds>
    ): Promise<ApiResult<{ ok: true; thresholds: DetectionThresholds & { updatedAt?: string } }>> =>
      apiRequest('/api/engine/thresholds', { method: 'PATCH', body: payload }),
    listHistory: (filters?: {
      flightId?: string;
      disruptionId?: string;
      limit?: number;
    }): Promise<ApiResult<ListResponse<DetectionHistoryEntry>>> =>
      apiRequest<ListResponse<DetectionHistoryEntry>>(withQuery('/api/engine/history', filters), {
        method: 'GET',
      }),
    clearHistory: (): Promise<ApiResult<{ ok: true; deletedCount: number }>> =>
      apiRequest('/api/engine/history', { method: 'DELETE' }),
    createManualDisruption: (
      input: ManualDisruptionInput
    ): Promise<ApiResult<{ ok: true; disruption: Disruption; historyEntry: DetectionHistoryEntry }>> =>
      apiRequest('/api/engine/manual-disruption', {
        method: 'POST',
        body: {
          flightId: input.flightId,
          disruptionType: input.disruptionType,
          severity: input.severity,
          reason: input.reason,
          ...(input.delayMinutes !== undefined ? { delayMinutes: input.delayMinutes } : {}),
        },
      }),
    runScan: (): Promise<ApiResult<{ ok: true; summary: EngineScanSummary }>> =>
      apiRequest('/api/engine/scan', { method: 'POST' }),
  },

  ai: {
    getProviders: (
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<AiProviderStatusResponse>> =>
      requestWithPreviewFallback<AiProviderStatusResponse>('/api/ai/providers', {
        method: 'GET',
        preferFlask: options.preferFlask,
      }),
    analyzeDisruption: async (
      payload: DisruptionAiPayload,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<DisruptionAiResponse>> => {
      return requestWithPreviewFallback<DisruptionAiResponse>('/api/ai/analyze-disruption', {
        method: 'POST',
        body: payload,
        preferFlask: options.preferFlask,
        timeoutMs: 45000,
      });
    },
  },

  simulations: {
    list: (
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<{ ok: true; scenarios: SimulationScenario[]; items: DetectionHistoryEntry[] }>> =>
      requestWithPreviewFallback('/api/simulations', {
        method: 'GET',
        preferFlask: options.preferFlask,
      }),
    trigger: (
      payload: SimulationTriggerPayload,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<SimulationTriggerResponse>> =>
      requestWithPreviewFallback<SimulationTriggerResponse>('/api/simulations/trigger', {
        method: 'POST',
        body: payload,
        preferFlask: options.preferFlask,
      }),
  },

  agents: {
    list: (
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<{ ok: true; backend: string; agents: AgentDescriptor[] }>> =>
      requestWithPreviewFallback('/api/agents', {
        method: 'GET',
        preferFlask: options.preferFlask,
      }),
    execute: (
      agentId: string,
      parameters: Record<string, unknown> = {},
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<AgentExecutionResponse>> =>
      requestWithPreviewFallback<AgentExecutionResponse>('/api/agents/execute', {
        method: 'POST',
        body: { agentId, parameters },
        preferFlask: options.preferFlask,
        timeoutMs: 35000,
      }),
  },

  notifications: {
    list: (
      filters?: { status?: NotificationStatus; severity?: NotificationSeverity; category?: NotificationCategory; limit?: number },
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<NotificationsListResponse>> =>
      requestWithPreviewFallback<NotificationsListResponse>(
        withQuery('/api/notifications', filters),
        { method: 'GET', preferFlask: options.preferFlask }
      ),
    create: (
      payload: {
        title: string;
        message: string;
        severity?: NotificationSeverity;
        category?: NotificationCategory;
        relatedEntityType?: string;
        relatedEntityId?: string;
      },
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<{ ok: true; item: NotificationItem; unreadCount: number }>> =>
      requestWithPreviewFallback('/api/notifications', {
        method: 'POST',
        body: payload,
        preferFlask: options.preferFlask,
      }),
    updateStatus: (
      id: string,
      status: NotificationStatus,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<{ ok: true; item: NotificationItem; unreadCount: number }>> =>
      requestWithPreviewFallback(`/api/notifications/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: { status },
        preferFlask: options.preferFlask,
      }),
    markAllRead: (
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<{ ok: true; updatedCount: number; unreadCount: number }>> =>
      requestWithPreviewFallback('/api/notifications/mark-all-read', {
        method: 'POST',
        preferFlask: options.preferFlask,
      }),
    remove: (
      id: string,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<{ ok: true; deleted: boolean; unreadCount: number }>> =>
      requestWithPreviewFallback(`/api/notifications/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        preferFlask: options.preferFlask,
      }),
  },

  pipeline: {
    listRuns: (
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<PipelineListRunsResponse>> =>
      requestWithPreviewFallback<PipelineListRunsResponse>('/api/pipeline/runs', {
        method: 'GET',
        preferFlask: options.preferFlask,
      }),
    run: (
      payload: {
        flightId?: string | null;
        disruptionId?: string | null;
        useGeminiSummary?: boolean;
        simulatePrimaryFailure?: boolean;
      } = {},
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<PipelineRunResponse>> =>
      requestWithPreviewFallback<PipelineRunResponse>('/api/pipeline/run', {
        method: 'POST',
        body: payload,
        preferFlask: options.preferFlask,
        timeoutMs: 50000,
      }),
    getRun: (
      runId: string,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<PipelineRunResponse>> =>
      requestWithPreviewFallback<PipelineRunResponse>(
        `/api/pipeline/runs/${encodeURIComponent(runId)}`,
        {
          method: 'GET',
          preferFlask: options.preferFlask,
        }
      ),
    getAgentOutput: (
      runId: string,
      agentId: PipelineAgentId,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<PipelineAgentOutputResponse>> =>
      requestWithPreviewFallback<PipelineAgentOutputResponse>(
        `/api/pipeline/runs/${encodeURIComponent(runId)}/agents/${encodeURIComponent(agentId)}`,
        {
          method: 'GET',
          preferFlask: options.preferFlask,
        }
      ),
    getRecommendation: (
      runId: string,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<PipelineRecommendationResponse>> =>
      requestWithPreviewFallback<PipelineRecommendationResponse>(
        `/api/pipeline/runs/${encodeURIComponent(runId)}/recommendation`,
        {
          method: 'GET',
          preferFlask: options.preferFlask,
        }
      ),
  },

  whatsapp: {
    getStatus: (
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<WhatsAppStatusResponse>> =>
      requestWithPreviewFallback<WhatsAppStatusResponse>('/api/communications/whatsapp/status', {
        method: 'GET',
        preferFlask: options.preferFlask,
      }),
    verifyCredentials: (
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<WhatsAppVerifyResponse>> =>
      requestWithPreviewFallback<WhatsAppVerifyResponse>(
        '/api/communications/whatsapp/verify-credentials',
        { method: 'POST', preferFlask: options.preferFlask }
      ),
    listMessages: (
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<{ ok: true; items: WhatsAppMessageItem[]; totalCount: number }>> =>
      requestWithPreviewFallback('/api/communications/whatsapp/messages', {
        method: 'GET',
        preferFlask: options.preferFlask,
      }),
    send: (
      payload: {
        bookingId?: string;
        passengerId?: string;
        flightId?: string;
        eventType: WhatsAppEventType;
        phoneOverride?: string;
        customNote?: string;
        actionLink?: string;
        sendMode?: WhatsAppSendMode;
        contentVariables?: Record<string, string>;
        forceSimulated?: boolean;
      },
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<{ ok: true; item: WhatsAppMessageItem }>> =>
      requestWithPreviewFallback('/api/communications/whatsapp/send', {
        method: 'POST',
        body: payload,
        preferFlask: options.preferFlask,
      }),
    refreshStatus: (
      id: string,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<{ ok: true; item: WhatsAppMessageItem; note?: string }>> =>
      requestWithPreviewFallback(
        `/api/communications/whatsapp/messages/${encodeURIComponent(id)}/refresh-status`,
        { method: 'POST', preferFlask: options.preferFlask }
      ),
  },

  checkin: {
    generate: (
      bookingId: string,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<QrCheckInGenerateResponse>> =>
      requestWithPreviewFallback<QrCheckInGenerateResponse>(
        `/api/bookings/${encodeURIComponent(bookingId)}/qr-checkin/generate`,
        { method: 'POST', preferFlask: options.preferFlask }
      ),
    inspect: (
      token: string,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<CheckInInspectResponse>> =>
      requestWithPreviewFallback<CheckInInspectResponse>(
        withQuery('/api/checkin/inspect', { token }),
        { method: 'GET', preferFlask: options.preferFlask }
      ),
    validate: (
      token: string,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<CheckInValidateResponse>> =>
      requestWithPreviewFallback<CheckInValidateResponse>('/api/checkin/validate', {
        method: 'POST',
        body: { token },
        preferFlask: options.preferFlask,
      }),
  },

  rebooking: {
    generate: (
      bookingId: string,
      force = false,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<RebookingLinkGenerateResponse>> =>
      requestWithPreviewFallback<RebookingLinkGenerateResponse>(
        `/api/bookings/${encodeURIComponent(bookingId)}/rebooking-link/generate`,
        { method: 'POST', body: { force }, preferFlask: options.preferFlask }
      ),
    getOptions: (
      token: string,
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<RebookingOptionsResponse>> =>
      requestWithPreviewFallback<RebookingOptionsResponse>(
        withQuery('/api/rebooking/options', { token }),
        { method: 'GET', preferFlask: options.preferFlask }
      ),
    confirm: (
      payload: { token: string; newFlightId: string; preferredSeat?: string },
      options: { preferFlask?: boolean } = {}
    ): Promise<ApiResult<RebookingConfirmResponse>> =>
      requestWithPreviewFallback<RebookingConfirmResponse>('/api/rebooking/confirm', {
        method: 'POST',
        body: payload,
        preferFlask: options.preferFlask,
      }),
  },
};
