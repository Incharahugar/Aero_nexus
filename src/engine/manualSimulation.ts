import {
  type Airport,
  type Disruption,
  DisruptionSeverity,
  DisruptionStatus,
  DisruptionType,
  DISRUPTION_SEVERITY_LABELS,
  DISRUPTION_TYPE_LABELS,
  type Flight,
  type FlightWithAirports,
  type ValidationIssue,
} from '../db/models';
import { SCHEMA_CONSTRAINTS } from '../db/validators';
import {
  DETECTION_RULE_LABELS,
  type DetectionHistoryEntry,
  DetectionRuleCode,
} from './detectionTypes';
import { computeFlightDelayMinutes } from './detectionEngine';

const VALID_DISRUPTION_TYPES = new Set<string>(Object.values(DisruptionType));
const VALID_SEVERITIES = new Set<string>(Object.values(DisruptionSeverity));
const MAX_SIMULATED_DELAY_MINUTES = 1440;

export interface ManualDisruptionInput {
  /** Foreign key referencing an existing Flight.id. */
  flightId: string;
  /** Selected disruption category. */
  disruptionType: DisruptionType;
  /** Operator-selected severity level (LOW, MEDIUM, HIGH, CRITICAL). */
  severity: DisruptionSeverity;
  /** Custom disruption reason entered by the operator. */
  reason: string;
  /** Optional simulated departure delay in minutes (defaults to flight's current delay). */
  delayMinutes?: number;
}

export type ManualDisruptionResult =
  | {
      ok: true;
      disruption: Disruption;
      historyEntry: DetectionHistoryEntry;
    }
  | {
      ok: false;
      issues: ValidationIssue[];
      duplicateDisruptionId?: string;
    };

function allocateUniqueId(prefix: string, start: number, reserved: Set<string>): string {
  let num = start;
  let candidate = `${prefix}-${num}`;
  while (reserved.has(candidate)) {
    num += 1;
    candidate = `${prefix}-${num}`;
  }
  reserved.add(candidate);
  return candidate;
}

function resolveRoute(
  flight: Flight | FlightWithAirports,
  airportsById?: Map<string, Airport>
): string {
  if ('originAirport' in flight && 'destinationAirport' in flight) {
    return `${flight.originAirport.iataCode} → ${flight.destinationAirport.iataCode}`;
  }
  const origin = airportsById?.get(flight.originAirportId)?.iataCode ?? flight.originAirportId;
  const destination =
    airportsById?.get(flight.destinationAirportId)?.iataCode ?? flight.destinationAirportId;
  return `${origin} → ${destination}`;
}

/**
 * Creates a validated, deduplicated manual flight disruption record for Subtask 2.2.3.
 * Produces both a Disruption record (compatible with AeroNexusDatabase and localStorage)
 * and a DetectionHistoryEntry tagged with MANUAL_SIMULATED.
 */
export function create_manual_disruption(
  input: ManualDisruptionInput,
  existingFlights: Array<Flight | FlightWithAirports>,
  existingDisruptions: Disruption[],
  existingDetectionHistory: DetectionHistoryEntry[] = [],
  nowIso: string = new Date().toISOString(),
  airportsById?: Map<string, Airport>
): ManualDisruptionResult {
  const issues: ValidationIssue[] = [];

  const normalizedFlightId = (input.flightId ?? '').trim().toUpperCase();
  const flight = existingFlights.find((item) => item.id === normalizedFlightId) ?? null;

  if (!normalizedFlightId) {
    issues.push({
      field: 'flightId',
      message: 'Please select an existing flight.',
    });
  } else if (!flight) {
    issues.push({
      field: 'flightId',
      message: `Flight "${normalizedFlightId}" was not found in stored flights.`,
    });
  }

  if (!VALID_DISRUPTION_TYPES.has(input.disruptionType)) {
    issues.push({
      field: 'disruptionType',
      message: `Select a valid disruption type (${Object.values(DisruptionType).join(', ')}).`,
    });
  }

  if (!VALID_SEVERITIES.has(input.severity)) {
    issues.push({
      field: 'severity',
      message: `Select a valid severity level (${Object.values(DisruptionSeverity).join(', ')}).`,
    });
  }

  const trimmedReason = (input.reason ?? '').trim();
  if (!trimmedReason) {
    issues.push({
      field: 'reason',
      message: 'Enter a custom disruption reason.',
    });
  } else if (trimmedReason.length < SCHEMA_CONSTRAINTS.rootCause.minLength) {
    issues.push({
      field: 'reason',
      message: `Disruption reason must be at least ${SCHEMA_CONSTRAINTS.rootCause.minLength} characters.`,
    });
  } else if (trimmedReason.length > SCHEMA_CONSTRAINTS.rootCause.maxLength) {
    issues.push({
      field: 'reason',
      message: `Disruption reason must be ${SCHEMA_CONSTRAINTS.rootCause.maxLength} characters or fewer.`,
    });
  }

  let delayDurationMinutes = flight
    ? computeFlightDelayMinutes(flight).effectiveDelayMinutes
    : 0;

  if (input.delayMinutes !== undefined) {
    if (
      typeof input.delayMinutes !== 'number' ||
      !Number.isFinite(input.delayMinutes) ||
      !Number.isInteger(input.delayMinutes) ||
      input.delayMinutes < 0 ||
      input.delayMinutes > MAX_SIMULATED_DELAY_MINUTES
    ) {
      issues.push({
        field: 'delayMinutes',
        message: `Delay duration must be a whole number between 0 and ${MAX_SIMULATED_DELAY_MINUTES} minutes.`,
      });
    } else {
      delayDurationMinutes = input.delayMinutes;
    }
  }

  if (issues.length > 0 || !flight) {
    return { ok: false, issues };
  }

  // Prevent duplicate active disruption records for the same flight & condition.
  const reasonLower = trimmedReason.toLowerCase();
  const duplicate = existingDisruptions.find((existing) => {
    if (existing.status === DisruptionStatus.RESOLVED) return false;
    if (!existing.affectedFlightIds.includes(flight.id)) return false;
    const sameType = existing.disruptionType === input.disruptionType;
    const sameReason =
      existing.rootCause.trim().toLowerCase() === reasonLower ||
      (existing.detectionReason?.trim().toLowerCase() ?? '') === reasonLower;
    return sameType || sameReason;
  });

  if (duplicate) {
    return {
      ok: false,
      duplicateDisruptionId: duplicate.id,
      issues: [
        {
          field: 'duplicate',
          message: `An active disruption (${duplicate.id}) already exists for ${flight.flightNumber} with the same type or reason. Resolve or edit ${duplicate.id} instead.`,
        },
      ],
    };
  }

  const reservedDisruptionIds = new Set(existingDisruptions.map((d) => d.id));
  const reservedLogIds = new Set(existingDetectionHistory.map((h) => h.id));
  const disruptionId = allocateUniqueId('DIS', 6001, reservedDisruptionIds);
  const logId = allocateUniqueId('DET', 9001, reservedLogIds);
  const routeLabel = resolveRoute(flight, airportsById);
  const typeLabel = DISRUPTION_TYPE_LABELS[input.disruptionType];
  const severityLabel = DISRUPTION_SEVERITY_LABELS[input.severity];

  const description = [
    `Manual simulation on ${flight.flightNumber} (${routeLabel}): ${trimmedReason}.`,
    `Category: ${typeLabel}. Severity: ${severityLabel}.`,
    `Delay duration: ${delayDurationMinutes} min.`,
  ].join(' ');

  const disruption: Disruption = {
    id: disruptionId,
    disruptionType: input.disruptionType,
    severity: input.severity,
    affectedFlightIds: [flight.id],
    rootCause: trimmedReason,
    description,
    status: DisruptionStatus.DETECTED,
    reportedAt: nowIso,
    updatedAt: nowIso,
    flightNumber: flight.flightNumber,
    originAirportId: flight.originAirportId,
    destinationAirportId: flight.destinationAirportId,
    delayDurationMinutes,
    detectionReason: trimmedReason,
    detectionRuleCode: DetectionRuleCode.MANUAL_SIMULATION,
    detectedByEngine: false,
  };

  const historyEntry: DetectionHistoryEntry = {
    id: logId,
    ruleCode: DetectionRuleCode.MANUAL_SIMULATION,
    ruleLabel: DETECTION_RULE_LABELS[DetectionRuleCode.MANUAL_SIMULATION],
    flightId: flight.id,
    flightNumber: flight.flightNumber,
    disruptionId,
    action: 'MANUAL_SIMULATED',
    detectionReason: `Manual simulation (${typeLabel}, ${severityLabel}): ${trimmedReason}`,
    delayMinutes: delayDurationMinutes,
    timestamp: nowIso,
  };

  return {
    ok: true,
    disruption,
    historyEntry,
  };
}
