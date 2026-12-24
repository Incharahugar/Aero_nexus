import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import {
  type Airport,
  type Baggage,
  type Booking,
  type Crew,
  type Disruption,
  type Flight,
  type Gate,
  type Passenger,
  type RecoveryPlan,
} from '../src/db/models.ts';
import { computeFlightDelayMinutes } from '../src/engine/detectionEngine.ts';
import { classifyDisruptionSeverity } from '../src/engine/severityClassifier.ts';
import { getPipelineOperationalSnapshot } from './commandCentre.ts';
import {
  GEMINI_DISRUPTION_MODEL,
  analyzeDisruptionWithGemini,
} from './disruptionAi.ts';

export const PIPELINE_AGENT_ORDER = [
  'flight_delay_agent',
  'passenger_agent',
  'gate_agent',
  'baggage_agent',
  'crew_agent',
  'resolution_agent',
] as const;

export type PipelineAgentId = (typeof PIPELINE_AGENT_ORDER)[number];

interface OperationalData {
  airports: Airport[];
  flights: Flight[];
  passengers: Passenger[];
  bookings: Booking[];
  gates: Gate[];
  baggage: Baggage[];
  crew: Crew[];
  disruptions: Disruption[];
  recoveryPlans: RecoveryPlan[];
  thresholds: {
    delayThresholdMinutes: number;
    significantDelayThresholdMinutes: number;
    majorDelayThresholdMinutes: number;
  };
}

interface AgentExecutionMeta {
  status: 'COMPLETED' | 'FAILED';
  startedAt: string;
  completedAt: string;
  durationMs: number;
  error?: string;
}

interface PipelineErrorItem {
  agentId: string;
  message: string;
  timestamp: string;
}

const SEVERITY_RANK: Record<string, number> = {
  CRITICAL: 4,
  HIGH: 3,
  MEDIUM: 2,
  LOW: 1,
};

function nowIso(): string {
  return new Date().toISOString();
}

function makeRunId(): string {
  return `WF-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY ?? '').trim();
  return Boolean(key && !key.startsWith('MY_GEMINI'));
}

// Shared LangGraph State definition (Subtask 3.2.5)
const PipelineStateAnnotation = Annotation.Root({
  runId: Annotation<string>,
  input: Annotation<{
    flightId: string | null;
    disruptionId: string | null;
    useGeminiSummary: boolean;
    simulatePrimaryFailure?: boolean;
  }>,
  operationalData: Annotation<OperationalData>,
  executionOrder: Annotation<string[]>({
    reducer: (prev, next) => next,
    default: () => [],
  }),
  agentStatuses: Annotation<Record<string, AgentExecutionMeta>>({
    reducer: (prev, next) => ({ ...prev, ...next }),
    default: () => ({}),
  }),
  flightDelayOutput: Annotation<Record<string, unknown> | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  passengerOutput: Annotation<Record<string, unknown> | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  gateOutput: Annotation<Record<string, unknown> | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  baggageOutput: Annotation<Record<string, unknown> | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  crewOutput: Annotation<Record<string, unknown> | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  resolutionOutput: Annotation<Record<string, unknown> | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
  errors: Annotation<PipelineErrorItem[]>({
    reducer: (prev, next) => [...prev, ...next],
    default: () => [],
  }),
  status: Annotation<'RUNNING' | 'COMPLETED' | 'PARTIAL_FAILURE' | 'FAILED'>({
    reducer: (_prev, next) => next,
    default: () => 'RUNNING',
  }),
  startedAt: Annotation<string>,
  completedAt: Annotation<string | null>({
    reducer: (_prev, next) => next,
    default: () => null,
  }),
});

type PipelineStateType = typeof PipelineStateAnnotation.State;

function recordMeta(
  state: PipelineStateType,
  agentId: PipelineAgentId,
  startedMs: number,
  startedAt: string,
  status: 'COMPLETED' | 'FAILED',
  error?: string
) {
  const completedAt = nowIso();
  const durationMs = Math.max(0, Date.now() - startedMs);
  const nextOrder = state.executionOrder.includes(agentId)
    ? [...state.executionOrder]
    : [...state.executionOrder, agentId];
  const meta: AgentExecutionMeta = {
    status,
    startedAt,
    completedAt,
    durationMs,
    ...(error ? { error } : {}),
  };
  return {
    executionOrder: nextOrder,
    agentStatuses: { [agentId]: meta },
    errors: error ? [{ agentId, message: error, timestamp: completedAt }] : [],
  };
}

function getTargetFlights(state: PipelineStateType): Flight[] {
  const { flights, disruptions } = state.operationalData;
  const { flightId, disruptionId } = state.input;
  if (flightId) {
    return flights.filter((f) => f.id === flightId);
  }
  if (disruptionId) {
    const dis = disruptions.find((d) => d.id === disruptionId);
    if (!dis) return [];
    const affected = new Set(dis.affectedFlightIds);
    return flights.filter((f) => affected.has(f.id));
  }
  return flights;
}

// 1. Flight Delay Agent (Subtask 3.2.1)
async function flightDelayAgentNode(state: PipelineStateType) {
  const agentId: PipelineAgentId = 'flight_delay_agent';
  const startedMs = Date.now();
  const startedAt = nowIso();
  try {
    const { airports, disruptions, thresholds } = state.operationalData;
    const airportById = new Map(airports.map((a) => [a.id, a]));
    const flights = getTargetFlights(state);

    const findings: Array<Record<string, unknown>> = [];
    const recommendations: string[] = [];
    const disruptedFlightIds: string[] = [];

    for (const fl of flights) {
      const { departureDelayMinutes, arrivalDelayMinutes } = computeFlightDelayMinutes(fl);
      const linked = disruptions.filter(
        (d) => d.affectedFlightIds.includes(fl.id) && d.status !== 'RESOLVED'
      );
      const isDisrupted =
        fl.status === 'DELAYED' ||
        fl.status === 'CANCELLED' ||
        fl.status === 'DIVERTED' ||
        departureDelayMinutes >= thresholds.delayThresholdMinutes ||
        linked.length > 0;
      if (!isDisrupted) continue;

      let severity: string = classifyDisruptionSeverity({
        flightStatus: fl.status,
        delayMinutes: departureDelayMinutes,
      });
      for (const dis of linked) {
        if ((SEVERITY_RANK[dis.severity] ?? 0) > (SEVERITY_RANK[severity] ?? 0)) {
          severity = dis.severity;
        }
      }

      const orig = airportById.get(fl.originAirportId)?.iataCode ?? fl.originAirportId;
      const dest = airportById.get(fl.destinationAirportId)?.iataCode ?? fl.destinationAirportId;
      disruptedFlightIds.push(fl.id);
      findings.push({
        flightId: fl.id,
        flightNumber: fl.flightNumber,
        route: `${orig}->${dest}`,
        status: fl.status,
        departureDelayMinutes,
        arrivalDelayMinutes,
        severity,
        linkedDisruptionIds: linked.map((d) => d.id),
        summary: `Flight ${fl.flightNumber} (${orig}->${dest}) is ${fl.status} with ${departureDelayMinutes}m departure delay (${severity}).`,
      });

      if (fl.status === 'CANCELLED') {
        recommendations.push(
          `Initiate aircraft swap evaluation and slot release for cancelled flight ${fl.flightNumber}.`
        );
      } else if (fl.status === 'DIVERTED') {
        recommendations.push(
          `Coordinate diversion recovery slot and onward positioning for flight ${fl.flightNumber}.`
        );
      } else if (departureDelayMinutes >= 60) {
        recommendations.push(
          `Request revised ATC flow slot and prioritize turnaround for ${fl.flightNumber} (${departureDelayMinutes}m delay).`
        );
      } else {
        recommendations.push(
          `Monitor departure sequence for ${fl.flightNumber} (${departureDelayMinutes}m delay) to prevent escalation.`
        );
      }
    }

    const highestSeverity =
      findings.length > 0
        ? findings.reduce(
            (best, cur) =>
              (SEVERITY_RANK[String(cur.severity)] ?? 0) > (SEVERITY_RANK[best] ?? 0)
                ? String(cur.severity)
                : best,
            'LOW'
          )
        : 'LOW';

    return {
      ...recordMeta(state, agentId, startedMs, startedAt, 'COMPLETED'),
      flightDelayOutput: {
        agentId,
        agentName: 'Flight Delay Agent',
        analyzedFlights: flights.length,
        disruptedCount: findings.length,
        disruptedFlightIds,
        highestSeverity,
        thresholdsUsed: thresholds,
        findings,
        recommendations:
          recommendations.length > 0
            ? recommendations
            : ['No delayed, cancelled, or diverted flights detected within the selected scope.'],
        summary: `Analyzed ${flights.length} flight(s); identified ${findings.length} disrupted flight(s).`,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Flight Delay Agent error.';
    return {
      ...recordMeta(state, agentId, startedMs, startedAt, 'FAILED', msg),
      flightDelayOutput: {
        agentId,
        agentName: 'Flight Delay Agent',
        error: msg,
        disruptedFlightIds: [],
        findings: [],
        recommendations: [],
      },
    };
  }
}

// 2. Passenger Agent (Subtask 3.2.1)
async function passengerAgentNode(state: PipelineStateType) {
  const agentId: PipelineAgentId = 'passenger_agent';
  const startedMs = Date.now();
  const startedAt = nowIso();
  try {
    const { passengers, bookings } = state.operationalData;
    const flOut = (state.flightDelayOutput ?? {}) as {
      disruptedFlightIds?: string[];
      findings?: Array<{ flightId: string; flightNumber: string; severity: string }>;
    };
    const disruptedIds = new Set(flOut.disruptedFlightIds ?? []);
    const flMap = new Map((flOut.findings ?? []).map((f) => [f.flightId, f]));
    const paxById = new Map(passengers.map((p) => [p.id, p]));

    const impacted: Array<Record<string, unknown>> = [];
    let highOrCriticalCount = 0;

    for (const bkg of bookings) {
      if (!disruptedIds.has(bkg.flightId) || bkg.bookingStatus === 'CANCELLED') continue;
      const pax = paxById.get(bkg.passengerId);
      const flInfo = flMap.get(bkg.flightId);
      const impactLevel = flInfo?.severity ?? 'MEDIUM';
      if (impactLevel === 'CRITICAL' || impactLevel === 'HIGH') highOrCriticalCount += 1;
      impacted.push({
        bookingId: bkg.id,
        bookingReference: bkg.bookingReference,
        passengerId: bkg.passengerId,
        passengerName: pax?.fullName ?? bkg.passengerId,
        flightId: bkg.flightId,
        flightNumber: flInfo?.flightNumber ?? bkg.flightId,
        seatNumber: bkg.seatNumber,
        bookingStatus: bkg.bookingStatus,
        travelStatus: bkg.travelStatus,
        impactLevel,
      });
    }

    const recommendations: string[] = [];
    if (impacted.some((i) => i.impactLevel === 'CRITICAL')) {
      recommendations.push(
        'Trigger immediate rebooking assistance, fee waivers, and meal/hotel voucher outreach for CRITICAL-impact passengers.'
      );
    }
    if (impacted.some((i) => i.travelStatus === 'CHECKED_IN' || i.travelStatus === 'BOARDED')) {
      recommendations.push(
        'Send SMS/email gate and revised departure updates immediately to checked-in and boarded passengers.'
      );
    }
    if (impacted.length > 0) {
      recommendations.push(
        `Prioritize connection protection across ${impacted.length} active booking(s) affected by disrupted flights.`
      );
    } else {
      recommendations.push('No active passenger bookings are impacted by the selected flight scope.');
    }

    return {
      ...recordMeta(state, agentId, startedMs, startedAt, 'COMPLETED'),
      passengerOutput: {
        agentId,
        agentName: 'Passenger Agent',
        impactedBookingsCount: impacted.length,
        highOrCriticalCount,
        impactedPassengers: impacted,
        recommendations,
        summary: `Identified ${impacted.length} impacted active booking(s) (${highOrCriticalCount} HIGH/CRITICAL impact) across ${disruptedIds.size} disrupted flight(s).`,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Passenger Agent error.';
    return {
      ...recordMeta(state, agentId, startedMs, startedAt, 'FAILED', msg),
      passengerOutput: {
        agentId,
        agentName: 'Passenger Agent',
        error: msg,
        impactedPassengers: [],
        recommendations: [],
      },
    };
  }
}

// 3. Gate Agent (Subtask 3.2.2)
async function gateAgentNode(state: PipelineStateType) {
  const agentId: PipelineAgentId = 'gate_agent';
  const startedMs = Date.now();
  const startedAt = nowIso();
  try {
    const { gates, flights } = state.operationalData;
    const flOut = (state.flightDelayOutput ?? {}) as { disruptedFlightIds?: string[] };
    const disruptedIds = new Set(flOut.disruptedFlightIds ?? []);
    const flightsById = new Map(flights.map((f) => [f.id, f]));

    const unavailable = gates.filter((g) => g.status === 'MAINTENANCE' || g.status === 'CLOSED');
    const affectedGates: Array<Record<string, unknown>> = [];
    const recommendations: string[] = [];

    for (const g of gates) {
      const isUnavailable = g.status === 'MAINTENANCE' || g.status === 'CLOSED';
      const isDisrupted = Boolean(g.assignedFlightId && disruptedIds.has(g.assignedFlightId));
      if (!isUnavailable && !isDisrupted) continue;

      const altGates = gates
        .filter((ag) => ag.id !== g.id && ag.airportId === g.airportId && ag.status === 'AVAILABLE')
        .map((ag) => ({ gateId: ag.id, gateCode: ag.gateCode, terminal: ag.terminal }));
      const fl = g.assignedFlightId ? flightsById.get(g.assignedFlightId) : undefined;
      const issue =
        isUnavailable && g.assignedFlightId
          ? 'UNAVAILABLE_WITH_FLIGHT'
          : isUnavailable
          ? 'MAINTENANCE_OR_CLOSED'
          : 'ASSIGNED_TO_DISRUPTED_FLIGHT';

      affectedGates.push({
        gateId: g.id,
        airportId: g.airportId,
        terminal: g.terminal,
        gateCode: g.gateCode,
        status: g.status,
        assignedFlightId: g.assignedFlightId,
        assignedFlightNumber: fl?.flightNumber ?? null,
        issue,
        alternativeGates: altGates,
      });

      if (isUnavailable && g.assignedFlightId) {
        if (altGates.length > 0) {
          recommendations.push(
            `Reassign flight ${fl?.flightNumber ?? g.assignedFlightId} from unavailable Gate ${g.gateCode} to Gate ${altGates[0].gateCode}.`
          );
        } else {
          recommendations.push(
            `No AVAILABLE alternate gate at ${g.airportId} for Gate ${g.gateCode}; prepare remote-stand bus boarding.`
          );
        }
      } else if (isDisrupted) {
        if (fl?.status === 'CANCELLED') {
          recommendations.push(
            `Release Gate ${g.gateCode} assigned to cancelled flight ${fl.flightNumber} to reduce congestion.`
          );
        } else if (altGates.length > 0) {
          recommendations.push(
            `Evaluate holding Gate ${g.gateCode} or shifting ${fl?.flightNumber ?? g.assignedFlightId} to Gate ${altGates[0].gateCode}.`
          );
        } else {
          recommendations.push(
            `Retain Gate ${g.gateCode} for ${fl?.flightNumber ?? g.assignedFlightId} (no spare AVAILABLE gates recorded at ${g.airportId}).`
          );
        }
      }
    }

    if (recommendations.length === 0) {
      recommendations.push('No gate conflicts or maintenance outages affecting the selected scope.');
    }
    const availableCount = gates.filter((g) => g.status === 'AVAILABLE').length;

    return {
      ...recordMeta(state, agentId, startedMs, startedAt, 'COMPLETED'),
      gateOutput: {
        agentId,
        agentName: 'Gate Agent',
        totalGates: gates.length,
        availableGatesCount: availableCount,
        unavailableGatesCount: unavailable.length,
        affectedGatesCount: affectedGates.length,
        affectedGates,
        recommendations,
        summary: `Evaluated ${gates.length} gate(s): ${availableCount} available, ${unavailable.length} maintenance/closed, ${affectedGates.length} requiring attention.`,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gate Agent error.';
    return {
      ...recordMeta(state, agentId, startedMs, startedAt, 'FAILED', msg),
      gateOutput: {
        agentId,
        agentName: 'Gate Agent',
        error: msg,
        affectedGates: [],
        recommendations: [],
      },
    };
  }
}

// 4. Baggage Agent (Subtask 3.2.2)
async function baggageAgentNode(state: PipelineStateType) {
  const agentId: PipelineAgentId = 'baggage_agent';
  const startedMs = Date.now();
  const startedAt = nowIso();
  try {
    const { baggage, flights } = state.operationalData;
    const flOut = (state.flightDelayOutput ?? {}) as { disruptedFlightIds?: string[] };
    const disruptedIds = new Set(flOut.disruptedFlightIds ?? []);
    const flightsById = new Map(flights.map((f) => [f.id, f]));

    const impactedBaggage: Array<Record<string, unknown>> = [];
    let totalWeight = 0;
    let handlingIssuesCount = 0;

    for (const bag of baggage) {
      const onDisrupted = disruptedIds.has(bag.flightId);
      const hasIssue = bag.status === 'DELAYED' || bag.status === 'LOST';
      if (!onDisrupted && !hasIssue) continue;
      if (hasIssue) handlingIssuesCount += 1;
      totalWeight += bag.weightKg;
      const fl = flightsById.get(bag.flightId);
      impactedBaggage.push({
        baggageId: bag.id,
        tagNumber: bag.tagNumber,
        bookingId: bag.bookingId,
        passengerId: bag.passengerId,
        flightId: bag.flightId,
        flightNumber: fl?.flightNumber ?? bag.flightId,
        flightStatus: fl?.status ?? null,
        weightKg: bag.weightKg,
        baggageType: bag.baggageType,
        status: bag.status,
        onDisruptedFlight: onDisrupted,
        hasHandlingIssue: hasIssue,
      });
    }

    const recommendations: string[] = [];
    if (impactedBaggage.some((b) => b.flightStatus === 'CANCELLED' || b.flightStatus === 'DIVERTED')) {
      recommendations.push(
        'Quarantine and re-tag baggage assigned to CANCELLED/DIVERTED flights for rebooked itineraries.'
      );
    }
    if (impactedBaggage.some((b) => b.status === 'DELAYED' || b.status === 'LOST')) {
      recommendations.push(
        'Escalate DELAYED/LOST baggage tags to baggage tracing desk and confirm courier delivery window.'
      );
    }
    if (impactedBaggage.some((b) => b.baggageType === 'OVERSIZED' || b.baggageType === 'SPECIAL')) {
      recommendations.push(
        'Flag OVERSIZED/SPECIAL items for manual ramp transfer during gate changes or tight turnarounds.'
      );
    }
    if (impactedBaggage.length > 0 && recommendations.length === 0) {
      recommendations.push(
        `Hold and monitor ${impactedBaggage.length} baggage item(s) (${totalWeight.toFixed(1)} kg) until revised departure clears.`
      );
    }
    if (impactedBaggage.length === 0) {
      recommendations.push('No baggage items impacted by the selected disruption scope.');
    }

    return {
      ...recordMeta(state, agentId, startedMs, startedAt, 'COMPLETED'),
      baggageOutput: {
        agentId,
        agentName: 'Baggage Agent',
        totalBaggageRecords: baggage.length,
        impactedCount: impactedBaggage.length,
        handlingIssuesCount,
        totalImpactedWeightKg: Number(totalWeight.toFixed(1)),
        impactedBaggage,
        recommendations,
        summary: `Scanned ${baggage.length} baggage item(s): ${impactedBaggage.length} impacted (${totalWeight.toFixed(1)} kg total, ${handlingIssuesCount} DELAYED/LOST).`,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Baggage Agent error.';
    return {
      ...recordMeta(state, agentId, startedMs, startedAt, 'FAILED', msg),
      baggageOutput: {
        agentId,
        agentName: 'Baggage Agent',
        error: msg,
        impactedBaggage: [],
        recommendations: [],
      },
    };
  }
}

// 5. Crew Agent (Subtask 3.2.3)
async function crewAgentNode(state: PipelineStateType) {
  const agentId: PipelineAgentId = 'crew_agent';
  const startedMs = Date.now();
  const startedAt = nowIso();
  try {
    const { crew, flights } = state.operationalData;
    const flOut = (state.flightDelayOutput ?? {}) as { disruptedFlightIds?: string[] };
    const disruptedIds = new Set(flOut.disruptedFlightIds ?? []);
    const flightsById = new Map(flights.map((f) => [f.id, f]));

    const standbyPool = crew
      .filter((c) => c.status === 'STANDBY' || (c.status === 'ACTIVE' && !c.assignedFlightId))
      .map((c) => ({
        crewId: c.id,
        fullName: c.fullName,
        role: c.role,
        baseAirportId: c.baseAirportId,
        status: c.status,
      }));

    const affectedCrew: Array<Record<string, unknown>> = [];
    const conflicts: Array<Record<string, unknown>> = [];

    for (const member of crew) {
      const onDisrupted = Boolean(member.assignedFlightId && disruptedIds.has(member.assignedFlightId));
      const statusConflict = Boolean(
        member.assignedFlightId && (member.status === 'ON_LEAVE' || member.status === 'OFF_DUTY')
      );
      if (!onDisrupted && !statusConflict) continue;

      const fl = member.assignedFlightId ? flightsById.get(member.assignedFlightId) : undefined;
      affectedCrew.push({
        crewId: member.id,
        employeeCode: member.employeeCode,
        fullName: member.fullName,
        role: member.role,
        baseAirportId: member.baseAirportId,
        status: member.status,
        assignedFlightId: member.assignedFlightId,
        assignedFlightNumber: fl?.flightNumber ?? null,
        flightStatus: fl?.status ?? null,
        issue: statusConflict ? 'UNAVAILABLE_CREW_ASSIGNED' : 'ASSIGNED_TO_DISRUPTED_FLIGHT',
      });
      if (statusConflict) {
        conflicts.push({
          crewId: member.id,
          fullName: member.fullName,
          flightId: member.assignedFlightId,
          reason: `Crew member status is ${member.status} while assigned to ${member.assignedFlightId}.`,
        });
      }
    }

    const recommendations: string[] = [];
    if (conflicts.length > 0) {
      recommendations.push(
        `Resolve ${conflicts.length} crew status conflict(s) immediately by assigning qualified STANDBY/ACTIVE crew.`
      );
    }
    if (affectedCrew.length > 0) {
      recommendations.push(
        `Monitor flight-duty-time limits for ${affectedCrew.length} crew member(s) tied to disrupted flights.`
      );
    }
    if (standbyPool.length > 0 && affectedCrew.length > 0) {
      const sample = standbyPool
        .slice(0, 2)
        .map((c) => `${c.fullName} (${c.role})`)
        .join(', ');
      recommendations.push(`Alert standby/unassigned reserve crew pool: ${sample}.`);
    } else if (affectedCrew.length > 0) {
      recommendations.push(
        'No STANDBY reserve crew found in current roster; coordinate cross-base crew positioning.'
      );
    }
    if (recommendations.length === 0) {
      recommendations.push('No crew disruptions or scheduling conflicts detected.');
    }

    return {
      ...recordMeta(state, agentId, startedMs, startedAt, 'COMPLETED'),
      crewOutput: {
        agentId,
        agentName: 'Crew Agent',
        totalCrew: crew.length,
        affectedCrewCount: affectedCrew.length,
        conflictsCount: conflicts.length,
        standbyPoolCount: standbyPool.length,
        affectedCrew,
        conflicts,
        standbyPool,
        recommendations,
        summary: `Reviewed ${crew.length} crew member(s): ${affectedCrew.length} impacted, ${conflicts.length} scheduling conflict(s), ${standbyPool.length} standby/unassigned.`,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Crew Agent error.';
    return {
      ...recordMeta(state, agentId, startedMs, startedAt, 'FAILED', msg),
      crewOutput: {
        agentId,
        agentName: 'Crew Agent',
        error: msg,
        affectedCrew: [],
        conflicts: [],
        recommendations: [],
      },
    };
  }
}

// 6. Resolution Agent (Subtask 3.2.4)
async function resolutionAgentNode(state: PipelineStateType) {
  const agentId: PipelineAgentId = 'resolution_agent';
  const startedMs = Date.now();
  const startedAt = nowIso();
  try {
    const flOut = (state.flightDelayOutput ?? {}) as {
      disruptedCount?: number;
      disruptedFlightIds?: string[];
      highestSeverity?: string;
      findings?: Array<Record<string, unknown>>;
      recommendations?: string[];
      summary?: string;
    };
    const paxOut = (state.passengerOutput ?? {}) as {
      impactedBookingsCount?: number;
      impactedPassengers?: Array<{ impactLevel?: string }>;
      recommendations?: string[];
      summary?: string;
    };
    const gateOut = (state.gateOutput ?? {}) as {
      affectedGatesCount?: number;
      affectedGates?: Array<{
        gateCode?: string;
        assignedFlightId?: string | null;
        assignedFlightNumber?: string | null;
        airportId?: string;
        issue?: string;
        alternativeGates?: unknown[];
      }>;
      recommendations?: string[];
      summary?: string;
    };
    const bagOut = (state.baggageOutput ?? {}) as {
      impactedCount?: number;
      handlingIssuesCount?: number;
      impactedBaggage?: Array<{
        tagNumber?: string;
        flightId?: string;
        flightNumber?: string;
        status?: string;
      }>;
      recommendations?: string[];
      summary?: string;
    };
    const crewOut = (state.crewOutput ?? {}) as {
      affectedCrewCount?: number;
      conflictsCount?: number;
      conflicts?: Array<{ reason?: string }>;
      recommendations?: string[];
      summary?: string;
    };

    const conflictsDetected: string[] = [];
    const cancelledFids = new Set(
      (flOut.findings ?? [])
        .filter((f) => f.status === 'CANCELLED' || f.status === 'DIVERTED')
        .map((f) => String(f.flightId))
    );

    for (const g of gateOut.affectedGates ?? []) {
      if (g.assignedFlightId && cancelledFids.has(g.assignedFlightId)) {
        conflictsDetected.push(
          `Gate ${g.gateCode} remains assigned to ${g.assignedFlightNumber ?? g.assignedFlightId} despite CANCELLED/DIVERTED status.`
        );
      }
      if (g.issue === 'UNAVAILABLE_WITH_FLIGHT' && (!g.alternativeGates || g.alternativeGates.length === 0)) {
        conflictsDetected.push(
          `Gate ${g.gateCode} is unavailable with an assigned flight and has zero AVAILABLE alternatives at ${g.airportId}.`
        );
      }
    }
    for (const b of bagOut.impactedBaggage ?? []) {
      if (b.flightId && cancelledFids.has(b.flightId) && (b.status === 'LOADED' || b.status === 'IN_TRANSIT')) {
        conflictsDetected.push(
          `Baggage ${b.tagNumber} is marked ${b.status} on CANCELLED/DIVERTED flight ${b.flightNumber}.`
        );
      }
    }
    for (const c of crewOut.conflicts ?? []) {
      if (c.reason) conflictsDetected.push(c.reason);
    }

    const prioritizedActions: Array<{
      id: string;
      sourceAgent: string;
      priority: string;
      action: string;
      status: 'RECOMMENDED';
    }> = [];

    if ((flOut.disruptedCount ?? 0) > 0) {
      (flOut.recommendations ?? []).forEach((rec, i) => {
        prioritizedActions.push({
          id: `ACT-FLT-${i + 1}`,
          sourceAgent: 'Flight Delay Agent',
          priority: flOut.highestSeverity === 'CRITICAL' ? 'CRITICAL' : 'HIGH',
          action: rec,
          status: 'RECOMMENDED',
        });
      });
    }
    if ((paxOut.impactedBookingsCount ?? 0) > 0) {
      const hasCrit = (paxOut.impactedPassengers ?? []).some((p) => p.impactLevel === 'CRITICAL');
      (paxOut.recommendations ?? []).forEach((rec, i) => {
        prioritizedActions.push({
          id: `ACT-PAX-${i + 1}`,
          sourceAgent: 'Passenger Agent',
          priority: hasCrit ? 'CRITICAL' : 'HIGH',
          action: rec,
          status: 'RECOMMENDED',
        });
      });
    }
    if ((gateOut.affectedGatesCount ?? 0) > 0) {
      (gateOut.recommendations ?? []).forEach((rec, i) => {
        prioritizedActions.push({
          id: `ACT-GTE-${i + 1}`,
          sourceAgent: 'Gate Agent',
          priority: 'HIGH',
          action: rec,
          status: 'RECOMMENDED',
        });
      });
    }
    if ((bagOut.impactedCount ?? 0) > 0) {
      (bagOut.recommendations ?? []).forEach((rec, i) => {
        prioritizedActions.push({
          id: `ACT-BAG-${i + 1}`,
          sourceAgent: 'Baggage Agent',
          priority: (bagOut.handlingIssuesCount ?? 0) > 0 ? 'HIGH' : 'MEDIUM',
          action: rec,
          status: 'RECOMMENDED',
        });
      });
    }
    if ((crewOut.affectedCrewCount ?? 0) > 0 || (crewOut.conflictsCount ?? 0) > 0) {
      (crewOut.recommendations ?? []).forEach((rec, i) => {
        prioritizedActions.push({
          id: `ACT-CRW-${i + 1}`,
          sourceAgent: 'Crew Agent',
          priority: (crewOut.conflictsCount ?? 0) > 0 ? 'CRITICAL' : 'MEDIUM',
          action: rec,
          status: 'RECOMMENDED',
        });
      });
    }

    prioritizedActions.sort(
      (a, b) => (SEVERITY_RANK[b.priority] ?? 0) - (SEVERITY_RANK[a.priority] ?? 0)
    );

    // Optional real AI synthesis with automatic Groq fallback (never fabricated)
    let geminiSynthesisStatus = 'SKIPPED';
    let geminiSynthesis: Record<string, unknown> | null = null;
    if (state.input.useGeminiSummary) {
      if ((flOut.findings ?? []).length > 0) {
        try {
          const top = flOut.findings![0];
          const aiRes = await analyzeDisruptionWithGemini({
            disruptionType: top.status === 'CANCELLED' ? 'TECHNICAL' : 'AIR_TRAFFIC',
            severity: String(top.severity ?? 'HIGH'),
            rootCause: `Coordinated six-agent assessment for ${(flOut.findings ?? []).length} disrupted flight(s)`,
            description: `Flights: ${flOut.summary} Passengers: ${paxOut.summary} Gates: ${gateOut.summary} Baggage: ${bagOut.summary} Crew: ${crewOut.summary}`.slice(
              0,
              1100
            ),
            delayDurationMinutes: Number(top.departureDelayMinutes ?? 0),
            affectedFlights: (flOut.findings ?? [])
              .slice(0, 6)
              .map((f) => String(f.flightNumber ?? f.flightId)),
            simulatePrimaryFailure: state.input.simulatePrimaryFailure === true,
            allowSimulatedFallback: true,
          });
          geminiSynthesisStatus = aiRes.mode === 'SIMULATED' ? 'SIMULATED_FALLBACK' : 'COMPLETED';
          geminiSynthesis = {
            provider: aiRes.provider,
            model: aiRes.model || GEMINI_DISRUPTION_MODEL,
            mode: aiRes.mode,
            fallbackUsed: aiRes.fallbackUsed,
            primaryStatus: aiRes.primaryStatus,
            fallbackReason: aiRes.fallbackReason,
            attempts: aiRes.attempts,
            ...aiRes.analysis,
          };
        } catch {
          geminiSynthesisStatus = 'UNAVAILABLE';
        }
      } else if (!isGeminiConfigured()) {
        geminiSynthesisStatus = 'NOT_CONFIGURED';
      }
    }

    let overallPriority = flOut.highestSeverity ?? 'LOW';
    if (conflictsDetected.length > 0 && (overallPriority === 'LOW' || overallPriority === 'MEDIUM')) {
      overallPriority = 'HIGH';
    }

    const meta = recordMeta(state, agentId, startedMs, startedAt, 'COMPLETED');
    const totalErrors = state.errors.length + meta.errors.length;

    return {
      ...meta,
      status: totalErrors > 0 ? ('PARTIAL_FAILURE' as const) : ('COMPLETED' as const),
      completedAt: nowIso(),
      resolutionOutput: {
        agentId,
        agentName: 'Resolution Agent',
        executionMode: 'RECOMMENDATION_ONLY',
        overallPriority,
        affectedFlightIds: flOut.disruptedFlightIds ?? [],
        impactSummary: {
          disruptedFlights: flOut.disruptedCount ?? 0,
          impactedBookings: paxOut.impactedBookingsCount ?? 0,
          affectedGates: gateOut.affectedGatesCount ?? 0,
          impactedBaggage: bagOut.impactedCount ?? 0,
          affectedCrew: crewOut.affectedCrewCount ?? 0,
          conflictsDetected: conflictsDetected.length,
        },
        conflictsDetected,
        prioritizedActions,
        geminiSynthesisStatus,
        geminiSynthesis,
        summary: `Coordinated recovery plan generated with ${prioritizedActions.length} prioritized recommendation(s) and ${conflictsDetected.length} cross-agent conflict(s). Actions are recommended only and have not been auto-executed.`,
      },
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Resolution Agent error.';
    return {
      ...recordMeta(state, agentId, startedMs, startedAt, 'FAILED', msg),
      status: 'FAILED' as const,
      completedAt: nowIso(),
      resolutionOutput: {
        agentId,
        agentName: 'Resolution Agent',
        error: msg,
        prioritizedActions: [],
      },
    };
  }
}

// Compile real LangGraph StateGraph executing all 6 agents sequentially
function buildSixAgentGraph() {
  return new StateGraph(PipelineStateAnnotation)
    .addNode('flight_delay_agent', flightDelayAgentNode)
    .addNode('passenger_agent', passengerAgentNode)
    .addNode('gate_agent', gateAgentNode)
    .addNode('baggage_agent', baggageAgentNode)
    .addNode('crew_agent', crewAgentNode)
    .addNode('resolution_agent', resolutionAgentNode)
    .addEdge(START, 'flight_delay_agent')
    .addEdge('flight_delay_agent', 'passenger_agent')
    .addEdge('passenger_agent', 'gate_agent')
    .addEdge('gate_agent', 'baggage_agent')
    .addEdge('baggage_agent', 'crew_agent')
    .addEdge('crew_agent', 'resolution_agent')
    .addEdge('resolution_agent', END)
    .compile();
}

export interface PipelineRunRecord {
  runId: string;
  engine: string;
  backend: string;
  status: string;
  input: {
    flightId: string | null;
    disruptionId: string | null;
    useGeminiSummary: boolean;
    simulatePrimaryFailure?: boolean;
  };
  expectedOrder: readonly string[];
  executionOrder: string[];
  agentStatuses: Record<string, AgentExecutionMeta>;
  agentOutputs: Record<string, Record<string, unknown> | null>;
  finalRecommendation: Record<string, unknown> | null;
  errors: PipelineErrorItem[];
  startedAt: string;
  completedAt: string;
  durationMs: number;
}

const MAX_STORED_RUNS = 25;
const storedRuns: PipelineRunRecord[] = [];

function saveRun(run: PipelineRunRecord) {
  storedRuns.unshift(run);
  if (storedRuns.length > MAX_STORED_RUNS) {
    storedRuns.length = MAX_STORED_RUNS;
  }
}

export function getPipelineRunMetrics(
  dateFromMs?: number | null,
  dateToMs?: number | null
): { pipelineRunsCount: number; avgPipelineDurationMs: number } {
  const filtered = storedRuns.filter((r) => {
    const ms = Date.parse(r.startedAt);
    if (!Number.isFinite(ms)) return true;
    if (dateFromMs != null && ms < dateFromMs) return false;
    if (dateToMs != null && ms > dateToMs) return false;
    return true;
  });
  const count = filtered.length;
  const avg =
    count > 0
      ? Math.round(filtered.reduce((sum, r) => sum + (Number(r.durationMs) || 0), 0) / count)
      : 0;
  return { pipelineRunsCount: count, avgPipelineDurationMs: avg };
}

export function registerPipelineRoutes(app: Express): void {
  app.get('/api/pipeline/runs', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      engine: 'langgraph-js',
      expectedOrder: PIPELINE_AGENT_ORDER,
      items: storedRuns.map((r) => ({
        runId: r.runId,
        status: r.status,
        input: r.input,
        executionOrder: r.executionOrder,
        overallPriority: (r.finalRecommendation as { overallPriority?: string } | null)?.overallPriority ?? null,
        startedAt: r.startedAt,
        completedAt: r.completedAt,
        durationMs: r.durationMs,
      })),
    });
  });

  app.post('/api/pipeline/run', async (req: Request, res: Response) => {
    const body = req.body ?? {};
    if (typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_JSON',
        error: 'Request body must be a JSON object.',
      });
      return;
    }

    const operationalData = getPipelineOperationalSnapshot();
    const flightId =
      typeof body.flightId === 'string' && body.flightId.trim()
        ? body.flightId.trim().toUpperCase()
        : null;
    if (flightId && !operationalData.flights.some((f) => f.id === flightId)) {
      res.status(404).json({
        ok: false,
        code: 'NOT_FOUND',
        error: `Flight '${flightId}' not found.`,
      });
      return;
    }

    const disruptionId =
      typeof body.disruptionId === 'string' && body.disruptionId.trim()
        ? body.disruptionId.trim().toUpperCase()
        : null;
    if (disruptionId && !operationalData.disruptions.some((d) => d.id === disruptionId)) {
      res.status(404).json({
        ok: false,
        code: 'NOT_FOUND',
        error: `Disruption '${disruptionId}' not found.`,
      });
      return;
    }

    const useGeminiSummary = body.useGeminiSummary === true;
    const simulatePrimaryFailure = body.simulatePrimaryFailure === true;
    const runId = makeRunId();
    const startedMs = Date.now();
    const startedAt = nowIso();

    try {
      const compiledGraph = buildSixAgentGraph();
      const finalState = await compiledGraph.invoke({
        runId,
        input: { flightId, disruptionId, useGeminiSummary, simulatePrimaryFailure },
        operationalData,
        executionOrder: [],
        agentStatuses: {},
        errors: [],
        status: 'RUNNING',
        startedAt,
      });

      const completedAt = finalState.completedAt ?? nowIso();
      const durationMs = Math.max(0, Date.now() - startedMs);

      const run: PipelineRunRecord = {
        runId,
        engine: 'langgraph-js',
        backend: 'express',
        status: finalState.status,
        input: finalState.input,
        expectedOrder: PIPELINE_AGENT_ORDER,
        executionOrder: finalState.executionOrder,
        agentStatuses: finalState.agentStatuses,
        agentOutputs: {
          flight_delay_agent: finalState.flightDelayOutput,
          passenger_agent: finalState.passengerOutput,
          gate_agent: finalState.gateOutput,
          baggage_agent: finalState.baggageOutput,
          crew_agent: finalState.crewOutput,
          resolution_agent: finalState.resolutionOutput,
        },
        finalRecommendation: finalState.resolutionOutput,
        errors: finalState.errors,
        startedAt,
        completedAt,
        durationMs,
      };
      saveRun(run);
      res.json({ ok: true, run });
    } catch (err) {
      console.error('[pipeline] LangGraph execution error:', err instanceof Error ? err.message : err);
      res.status(500).json({
        ok: false,
        code: 'PIPELINE_ERROR',
        error: 'LangGraph pipeline failed to execute.',
      });
    }
  });

  app.get('/api/pipeline/runs/:runId', (req: Request, res: Response) => {
    const id = String(req.params.runId ?? '').trim().toUpperCase();
    const run = storedRuns.find((r) => r.runId === id);
    if (!run) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: `Pipeline run '${id}' not found.` });
      return;
    }
    res.json({ ok: true, run });
  });

  app.get('/api/pipeline/runs/:runId/agents/:agentId', (req: Request, res: Response) => {
    const id = String(req.params.runId ?? '').trim().toUpperCase();
    const run = storedRuns.find((r) => r.runId === id);
    if (!run) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: `Pipeline run '${id}' not found.` });
      return;
    }
    const agentId = String(req.params.agentId ?? '').trim().toLowerCase();
    if (!(PIPELINE_AGENT_ORDER as readonly string[]).includes(agentId)) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: `agentId must be one of: ${PIPELINE_AGENT_ORDER.join(', ')}.`,
      });
      return;
    }
    res.json({
      ok: true,
      runId: run.runId,
      agentId,
      executionStatus: run.agentStatuses[agentId] ?? null,
      output: run.agentOutputs[agentId] ?? null,
    });
  });

  app.get('/api/pipeline/runs/:runId/recommendation', (req: Request, res: Response) => {
    const id = String(req.params.runId ?? '').trim().toUpperCase();
    const run = storedRuns.find((r) => r.runId === id);
    if (!run) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: `Pipeline run '${id}' not found.` });
      return;
    }
    res.json({
      ok: true,
      runId: run.runId,
      status: run.status,
      executionOrder: run.executionOrder,
      recommendation: run.finalRecommendation,
    });
  });
}
