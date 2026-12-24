import {
  type Airport,
  type Disruption,
  DisruptionSeverity,
  DisruptionStatus,
  DisruptionType,
  type Flight,
  FlightStatus,
  type FlightWithAirports,
  type ValidationIssue,
} from '../db/models.ts';
import {
  DEFAULT_DETECTION_THRESHOLDS,
  DETECTION_RULE_LABELS,
  type DetectionFinding,
  type DetectionHistoryEntry,
  type DetectionPlan,
  DetectionRuleCode,
  type DetectionTestCase,
  type DetectionTestResult,
  type DetectionThresholds,
  type ThresholdValidationResult,
} from './detectionTypes.ts';
import {
  classifyDisruptionSeverity,
  describeSeverityBasis,
} from './severityClassifier.ts';

const MAX_THRESHOLD_MINUTES = 1440;

/**
 * Validates configurable threshold values ensuring strict ascending order:
 * 0 < delayThresholdMinutes < significantDelayThresholdMinutes < majorDelayThresholdMinutes <= 1440
 */
export function validateThresholds(
  input: Partial<DetectionThresholds>
): ThresholdValidationResult {
  const issues: ValidationIssue[] = [];

  const minor = Number(input.delayThresholdMinutes);
  const sig = Number(input.significantDelayThresholdMinutes);
  const major = Number(input.majorDelayThresholdMinutes);

  if (!Number.isInteger(minor) || minor < 1 || minor > MAX_THRESHOLD_MINUTES) {
    issues.push({
      field: 'delayThresholdMinutes',
      message: 'Delay threshold must be a whole number between 1 and 1440 minutes.',
    });
  }

  if (!Number.isInteger(sig) || sig < 2 || sig > MAX_THRESHOLD_MINUTES) {
    issues.push({
      field: 'significantDelayThresholdMinutes',
      message:
        'Significant delay threshold must be a whole number between 2 and 1440 minutes.',
    });
  }

  if (!Number.isInteger(major) || major < 3 || major > MAX_THRESHOLD_MINUTES) {
    issues.push({
      field: 'majorDelayThresholdMinutes',
      message:
        'Major delay threshold must be a whole number between 3 and 1440 minutes.',
    });
  }

  if (Number.isInteger(minor) && Number.isInteger(sig) && sig <= minor) {
    issues.push({
      field: 'significantDelayThresholdMinutes',
      message: 'Significant delay threshold must exceed the initial delay threshold.',
    });
  }

  if (Number.isInteger(sig) && Number.isInteger(major) && major <= sig) {
    issues.push({
      field: 'majorDelayThresholdMinutes',
      message: 'Major delay threshold must exceed the significant delay threshold.',
    });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }

  return {
    ok: true,
    value: {
      delayThresholdMinutes: minor,
      significantDelayThresholdMinutes: sig,
      majorDelayThresholdMinutes: major,
    },
    issues: [],
  };
}

/**
 * Computes departure, arrival, and effective departure delay in rounded minutes.
 * Subtask 2.2.1 compares scheduledDepartureTime with estimatedDepartureTime for
 * threshold evaluation; negative values indicate early departures (clamped >= 0).
 */
export function computeFlightDelayMinutes(flight: Flight): {
  departureDelayMinutes: number;
  arrivalDelayMinutes: number;
  effectiveDelayMinutes: number;
} {
  const schedDep = Date.parse(flight.scheduledDepartureTime);
  const estDep = Date.parse(flight.estimatedDepartureTime);
  const schedArr = Date.parse(flight.scheduledArrivalTime);
  const estArr = Date.parse(flight.estimatedArrivalTime);

  const depDiff =
    Number.isFinite(schedDep) && Number.isFinite(estDep)
      ? Math.round((estDep - schedDep) / 60000)
      : 0;
  const arrDiff =
    Number.isFinite(schedArr) && Number.isFinite(estArr)
      ? Math.round((estArr - schedArr) / 60000)
      : 0;

  return {
    departureDelayMinutes: depDiff,
    arrivalDelayMinutes: arrDiff,
    effectiveDelayMinutes: Math.max(0, depDiff),
  };
}

/**
 * Backward-compatible wrapper delegating to classifyDisruptionSeverity() (Subtask 2.2.2).
 * Maps rule codes when delay duration is unavailable.
 */
export function resolveBaselineSeverity(
  ruleCode: DetectionRuleCode,
  delayMinutes?: number
): DisruptionSeverity {
  if (typeof delayMinutes === 'number') {
    return classifyDisruptionSeverity({ ruleCode, delayMinutes });
  }
  switch (ruleCode) {
    case DetectionRuleCode.FLIGHT_CANCELLED:
      return classifyDisruptionSeverity({
        flightStatus: FlightStatus.CANCELLED,
        ruleCode,
      });
    case DetectionRuleCode.FLIGHT_DIVERTED:
      return classifyDisruptionSeverity({
        flightStatus: FlightStatus.DIVERTED,
        ruleCode,
      });
    case DetectionRuleCode.DELAY_MAJOR:
      return classifyDisruptionSeverity({ ruleCode, delayMinutes: 61 });
    case DetectionRuleCode.DELAY_SIGNIFICANT:
      return classifyDisruptionSeverity({ ruleCode, delayMinutes: 31 });
    case DetectionRuleCode.DELAY_MINOR:
    default:
      return classifyDisruptionSeverity({ ruleCode, delayMinutes: 16 });
  }
}

function resolveRouteLabel(
  flight: Flight | FlightWithAirports,
  airportsById?: Map<string, Airport>
): string {
  if ('originAirport' in flight && 'destinationAirport' in flight) {
    return `${flight.originAirport.iataCode} → ${flight.destinationAirport.iataCode}`;
  }
  const origin = airportsById?.get(flight.originAirportId)?.iataCode ?? flight.originAirportId;
  const dest =
    airportsById?.get(flight.destinationAirportId)?.iataCode ??
    flight.destinationAirportId;
  return `${origin} → ${dest}`;
}

/**
 * Evaluates a single Flight record against configurable threshold rules.
 * Returns a DetectionFinding when a rule triggers, or null when operations are normal.
 */
export function evaluateFlight(
  flight: Flight | FlightWithAirports,
  thresholds: DetectionThresholds = DEFAULT_DETECTION_THRESHOLDS,
  nowIso: string = new Date().toISOString(),
  airportsById?: Map<string, Airport>
): DetectionFinding | null {
  const { departureDelayMinutes, arrivalDelayMinutes, effectiveDelayMinutes } =
    computeFlightDelayMinutes(flight);
  const routeLabel = resolveRouteLabel(flight, airportsById);

  let ruleCode: DetectionRuleCode | null = null;
  let disruptionType: DisruptionType = DisruptionType.AIR_TRAFFIC;
  let detectionReason = '';

  if (flight.status === FlightStatus.CANCELLED) {
    ruleCode = DetectionRuleCode.FLIGHT_CANCELLED;
    disruptionType = DisruptionType.OTHER;
    detectionReason = `Flight ${flight.flightNumber} (${routeLabel}) status is CANCELLED.`;
  } else if (flight.status === FlightStatus.DIVERTED) {
    ruleCode = DetectionRuleCode.FLIGHT_DIVERTED;
    disruptionType = DisruptionType.AIR_TRAFFIC;
    detectionReason = `Flight ${flight.flightNumber} (${routeLabel}) status is DIVERTED from planned destination.`;
  } else if (effectiveDelayMinutes > thresholds.majorDelayThresholdMinutes) {
    ruleCode = DetectionRuleCode.DELAY_MAJOR;
    disruptionType = DisruptionType.AIR_TRAFFIC;
    detectionReason = `Departure delay of ${effectiveDelayMinutes} min exceeds major delay threshold (>${thresholds.majorDelayThresholdMinutes} min) on ${flight.flightNumber} (${routeLabel}).`;
  } else if (effectiveDelayMinutes > thresholds.significantDelayThresholdMinutes) {
    ruleCode = DetectionRuleCode.DELAY_SIGNIFICANT;
    disruptionType = DisruptionType.AIR_TRAFFIC;
    detectionReason = `Departure delay of ${effectiveDelayMinutes} min exceeds significant delay threshold (>${thresholds.significantDelayThresholdMinutes} min) on ${flight.flightNumber} (${routeLabel}).`;
  } else if (effectiveDelayMinutes > thresholds.delayThresholdMinutes) {
    ruleCode = DetectionRuleCode.DELAY_MINOR;
    disruptionType = DisruptionType.AIR_TRAFFIC;
    detectionReason = `Departure delay of ${effectiveDelayMinutes} min exceeds delay threshold (>${thresholds.delayThresholdMinutes} min) on ${flight.flightNumber} (${routeLabel}).`;
  }

  if (!ruleCode) return null;

  return {
    ruleCode,
    ruleLabel: DETECTION_RULE_LABELS[ruleCode],
    flightId: flight.id,
    flightNumber: flight.flightNumber,
    routeLabel,
    originAirportId: flight.originAirportId,
    destinationAirportId: flight.destinationAirportId,
    disruptionType,
    detectionReason,
    delayMinutes: effectiveDelayMinutes,
    departureDelayMinutes,
    arrivalDelayMinutes,
    flightStatus: flight.status,
    severity: classifyDisruptionSeverity({
      flightStatus: flight.status,
      ruleCode,
      delayMinutes: effectiveDelayMinutes,
    }),
    detectedAt: nowIso,
  };
}

/**
 * Evaluates all monitored flights and returns triggered findings sorted by urgency.
 */
export function evaluateAllFlights(
  flights: Array<Flight | FlightWithAirports>,
  thresholds: DetectionThresholds = DEFAULT_DETECTION_THRESHOLDS,
  nowIso: string = new Date().toISOString(),
  airportsById?: Map<string, Airport>
): DetectionFinding[] {
  const rank: Record<DetectionRuleCode, number> = {
    [DetectionRuleCode.FLIGHT_CANCELLED]: 0,
    [DetectionRuleCode.FLIGHT_DIVERTED]: 1,
    [DetectionRuleCode.DELAY_MAJOR]: 2,
    [DetectionRuleCode.DELAY_SIGNIFICANT]: 3,
    [DetectionRuleCode.DELAY_MINOR]: 4,
    [DetectionRuleCode.MANUAL_SIMULATION]: 5,
  };

  return flights
    .map((flight) => evaluateFlight(flight, thresholds, nowIso, airportsById))
    .filter((item): item is DetectionFinding => item !== null)
    .sort((a, b) => rank[a.ruleCode] - rank[b.ruleCode] || b.delayMinutes - a.delayMinutes);
}

function allocateNextId(prefix: string, start: number, reserved: Set<string>): string {
  let num = start;
  let candidate = `${prefix}-${num}`;
  while (reserved.has(candidate)) {
    num += 1;
    candidate = `${prefix}-${num}`;
  }
  reserved.add(candidate);
  return candidate;
}

const ENGINE_RULE_LABEL_SET = new Set<string>(Object.values(DETECTION_RULE_LABELS));

function isEngineManagedDisruption(disruption: Disruption): boolean {
  if (disruption.detectedByEngine === false) return false;
  if (disruption.detectionRuleCode === DetectionRuleCode.MANUAL_SIMULATION) {
    return false;
  }
  if (disruption.detectedByEngine === true) return true;
  if (typeof disruption.detectionRuleCode === 'string' && disruption.detectionRuleCode.trim()) {
    return true;
  }
  return ENGINE_RULE_LABEL_SET.has(disruption.rootCause);
}

function parseRuleCodeFromDisruption(disruption: Disruption): DetectionRuleCode {
  const candidate = disruption.detectionRuleCode;
  if (candidate && candidate in DETECTION_RULE_LABELS) {
    return candidate as DetectionRuleCode;
  }
  for (const [code, label] of Object.entries(DETECTION_RULE_LABELS)) {
    if (disruption.rootCause === label) return code as DetectionRuleCode;
  }
  return DetectionRuleCode.DELAY_MINOR;
}

/**
 * Primary Subtask 2.2.1 detection entry point.
 * Compares each flight's scheduledDepartureTime against estimatedDepartureTime,
 * evaluates status rules (CANCELLED, DIVERTED), prevents duplicate active disruptions,
 * updates existing records when severity or delay conditions change, and resolves
 * engine-managed disruptions when the affected flight returns within threshold.
 */
export function scan_and_detect_disruptions(
  flights: Array<Flight | FlightWithAirports>,
  existingDisruptions: Disruption[],
  existingDetectionHistory: DetectionHistoryEntry[],
  thresholds: DetectionThresholds = DEFAULT_DETECTION_THRESHOLDS,
  nowIso: string = new Date().toISOString(),
  airportsById?: Map<string, Airport>
): DetectionPlan {
  const findings = evaluateAllFlights(flights, thresholds, nowIso, airportsById);
  const findingsByFlightId = new Map(findings.map((f) => [f.flightId, f]));
  const flightsById = new Map(flights.map((f) => [f.id, f]));
  const reservedDisruptionIds = new Set(existingDisruptions.map((d) => d.id));
  const reservedLogIds = new Set(existingDetectionHistory.map((h) => h.id));

  const newDisruptions: Partial<Disruption>[] = [];
  const updatedDisruptions: Array<{ originalId: string; patch: Partial<Disruption> }> = [];
  const resolvedDisruptions: Array<{
    originalId: string;
    flightId: string;
    flightNumber: string;
    patch: Partial<Disruption>;
  }> = [];
  const historyEntries: DetectionHistoryEntry[] = [];
  let skippedDuplicateCount = 0;

  for (const finding of findings) {
    // Match the highest-severity existing non-resolved disruption already tracking
    // this exact flight to prevent duplicate active disruptions and avoid falsely
    // escalating a shared multi-flight record when a dedicated critical record exists.
    const matchingActive = existingDisruptions
      .filter(
        (disruption) =>
          disruption.status !== DisruptionStatus.RESOLVED &&
          disruption.affectedFlightIds.includes(finding.flightId)
      )
      .sort((a, b) => severityRank(b.severity) - severityRank(a.severity));
    const existingActive = matchingActive[0];

    if (existingActive) {
      const escalationNeeded =
        severityRank(finding.severity) > severityRank(existingActive.severity);
      const engineConditionChanged =
        isEngineManagedDisruption(existingActive) &&
        (existingActive.detectionRuleCode !== finding.ruleCode ||
          existingActive.severity !== finding.severity ||
          (existingActive.delayDurationMinutes ?? -1) !== finding.delayMinutes);

      if (escalationNeeded || engineConditionChanged) {
        const directionLabel = escalationNeeded
          ? 'Escalated'
          : severityRank(finding.severity) < severityRank(existingActive.severity)
            ? 'Adjusted'
            : 'Updated';
        const patch: Partial<Disruption> = {
          disruptionType: finding.disruptionType,
          severity: finding.severity,
          rootCause: finding.ruleLabel,
          description: `${finding.detectionReason} (${directionLabel} by Disruption Engine from ${existingActive.severity} to ${finding.severity}.)`,
          updatedAt: nowIso,
          flightNumber: finding.flightNumber,
          originAirportId: finding.originAirportId,
          destinationAirportId: finding.destinationAirportId,
          delayDurationMinutes: finding.delayMinutes,
          detectionReason: finding.detectionReason,
          detectionRuleCode: finding.ruleCode,
          detectedByEngine: true,
        };
        updatedDisruptions.push({ originalId: existingActive.id, patch });
        historyEntries.push({
          id: allocateNextId('DET', 9001, reservedLogIds),
          ruleCode: finding.ruleCode,
          ruleLabel: finding.ruleLabel,
          flightId: finding.flightId,
          flightNumber: finding.flightNumber,
          disruptionId: existingActive.id,
          action: 'UPDATED',
          detectionReason: `${directionLabel}: ${finding.detectionReason}`,
          delayMinutes: finding.delayMinutes,
          timestamp: nowIso,
        });
      } else {
        skippedDuplicateCount += 1;
        historyEntries.push({
          id: allocateNextId('DET', 9001, reservedLogIds),
          ruleCode: finding.ruleCode,
          ruleLabel: finding.ruleLabel,
          flightId: finding.flightId,
          flightNumber: finding.flightNumber,
          disruptionId: existingActive.id,
          action: 'SKIPPED_DUPLICATE',
          detectionReason: `Active disruption ${existingActive.id} already tracks ${finding.flightNumber}; duplicate suppressed.`,
          delayMinutes: finding.delayMinutes,
          timestamp: nowIso,
        });
      }
      continue;
    }

    const newId = allocateNextId('DIS', 6001, reservedDisruptionIds);
    newDisruptions.push({
      id: newId,
      disruptionType: finding.disruptionType,
      severity: finding.severity,
      affectedFlightIds: [finding.flightId],
      rootCause: finding.ruleLabel,
      description: `${finding.detectionReason} Detected automatically by rule ${finding.ruleCode}.`,
      status: DisruptionStatus.DETECTED,
      reportedAt: nowIso,
      updatedAt: nowIso,
      flightNumber: finding.flightNumber,
      originAirportId: finding.originAirportId,
      destinationAirportId: finding.destinationAirportId,
      delayDurationMinutes: finding.delayMinutes,
      detectionReason: finding.detectionReason,
      detectionRuleCode: finding.ruleCode,
      detectedByEngine: true,
    });
    historyEntries.push({
      id: allocateNextId('DET', 9001, reservedLogIds),
      ruleCode: finding.ruleCode,
      ruleLabel: finding.ruleLabel,
      flightId: finding.flightId,
      flightNumber: finding.flightNumber,
      disruptionId: newId,
      action: 'CREATED',
      detectionReason: finding.detectionReason,
      delayMinutes: finding.delayMinutes,
      timestamp: nowIso,
    });
  }

  // Auto-resolve engine-managed active disruptions when all linked flights
  // return within the configured delay threshold and are no longer CANCELLED/DIVERTED.
  // Manually created disruptions are intentionally left under operator control.
  for (const disruption of existingDisruptions) {
    if (disruption.status === DisruptionStatus.RESOLVED) continue;
    if (!isEngineManagedDisruption(disruption)) continue;

    const allFlightsRecovered =
      disruption.affectedFlightIds.length > 0 &&
      disruption.affectedFlightIds.every(
        (fid) => flightsById.has(fid) && !findingsByFlightId.has(fid)
      );

    if (!allFlightsRecovered) continue;

    const primaryFlightId = disruption.affectedFlightIds[0];
    const primaryFlight = flightsById.get(primaryFlightId);
    if (!primaryFlight) continue;

    const { effectiveDelayMinutes } = computeFlightDelayMinutes(primaryFlight);
    const ruleCode = parseRuleCodeFromDisruption(disruption);
    const resolutionReason = `Flight ${primaryFlight.flightNumber} returned within normal threshold (${effectiveDelayMinutes} min departure delay, status ${primaryFlight.status}). Disruption auto-resolved.`;

    const patch: Partial<Disruption> = {
      status: DisruptionStatus.RESOLVED,
      delayDurationMinutes: effectiveDelayMinutes,
      detectionReason: resolutionReason,
      description: `${disruption.description} ${resolutionReason}`,
      updatedAt: nowIso,
    };

    resolvedDisruptions.push({
      originalId: disruption.id,
      flightId: primaryFlight.id,
      flightNumber: primaryFlight.flightNumber,
      patch,
    });

    historyEntries.push({
      id: allocateNextId('DET', 9001, reservedLogIds),
      ruleCode,
      ruleLabel: DETECTION_RULE_LABELS[ruleCode],
      flightId: primaryFlight.id,
      flightNumber: primaryFlight.flightNumber,
      disruptionId: disruption.id,
      action: 'RESOLVED',
      detectionReason: resolutionReason,
      delayMinutes: effectiveDelayMinutes,
      timestamp: nowIso,
    });
  }

  return {
    runAt: nowIso,
    monitoredFlightCount: flights.length,
    findings,
    newDisruptions,
    updatedDisruptions,
    resolvedDisruptions,
    historyEntries,
    skippedDuplicateCount,
    resolvedCount: resolvedDisruptions.length,
  };
}

/**
 * Backward-compatible alias retained for existing callers.
 */
export const planDetectionCycle = scan_and_detect_disruptions;

function severityRank(severity: DisruptionSeverity): number {
  switch (severity) {
    case DisruptionSeverity.CRITICAL:
      return 4;
    case DisruptionSeverity.HIGH:
      return 3;
    case DisruptionSeverity.MEDIUM:
      return 2;
    case DisruptionSeverity.LOW:
    default:
      return 1;
  }
}

/**
 * Isolated 8-case verification suite covering all Subtask 2.2.1 requirements:
 * 1) Normal flight with no delay
 * 2) Delayed by 20 min (>15m -> Minor)
 * 3) Delayed by 45 min (>30m -> Significant)
 * 4) Delayed by 75 min (>60m -> Major)
 * 5) Cancelled flight
 * 6) Diverted flight
 * 7) Repeated scan without duplicate records
 * 8) Resolved disruption when flight returns within threshold
 */
export function buildDetectionTestCases(): DetectionTestCase[] {
  return [
    {
      id: 'TC-01',
      label: 'Normal Flight (No Delay)',
      description: 'Departure delay of 0 min stays below or equal to the 15 min threshold.',
      kind: 'rule',
      expectedRule: null,
      expectedOutcome: 'NONE (Normal)',
      flight: {
        id: 'TST-9001',
        flightNumber: 'AN900',
        originAirportId: 'APT-JFK-001',
        destinationAirportId: 'APT-LHR-002',
        scheduledDepartureTime: '2026-12-21T10:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T10:00:00.000Z',
        scheduledArrivalTime: '2026-12-21T17:10:00.000Z',
        estimatedArrivalTime: '2026-12-21T17:10:00.000Z',
        status: FlightStatus.SCHEDULED,
      },
    },
    {
      id: 'TC-02',
      label: 'Delay of 20 Minutes',
      description: 'Departure delay of +20 min exceeds 15 min threshold (Minor delay).',
      kind: 'rule',
      expectedRule: DetectionRuleCode.DELAY_MINOR,
      expectedOutcome: 'DELAY_MINOR',
      flight: {
        id: 'TST-9002',
        flightNumber: 'AN901',
        originAirportId: 'APT-LHR-002',
        destinationAirportId: 'APT-FRA-003',
        scheduledDepartureTime: '2026-12-21T11:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T11:20:00.000Z',
        scheduledArrivalTime: '2026-12-21T12:40:00.000Z',
        estimatedArrivalTime: '2026-12-21T13:00:00.000Z',
        status: FlightStatus.DELAYED,
      },
    },
    {
      id: 'TC-03',
      label: 'Delay of 45 Minutes',
      description: 'Departure delay of +45 min exceeds 30 min threshold (Significant delay).',
      kind: 'rule',
      expectedRule: DetectionRuleCode.DELAY_SIGNIFICANT,
      expectedOutcome: 'DELAY_SIGNIFICANT',
      flight: {
        id: 'TST-9003',
        flightNumber: 'AN902',
        originAirportId: 'APT-FRA-003',
        destinationAirportId: 'APT-DXB-004',
        scheduledDepartureTime: '2026-12-21T12:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T12:45:00.000Z',
        scheduledArrivalTime: '2026-12-21T18:20:00.000Z',
        estimatedArrivalTime: '2026-12-21T19:05:00.000Z',
        status: FlightStatus.DELAYED,
      },
    },
    {
      id: 'TC-04',
      label: 'Delay of 75 Minutes',
      description: 'Departure delay of +75 min exceeds 60 min threshold (Major delay).',
      kind: 'rule',
      expectedRule: DetectionRuleCode.DELAY_MAJOR,
      expectedOutcome: 'DELAY_MAJOR',
      flight: {
        id: 'TST-9004',
        flightNumber: 'AN903',
        originAirportId: 'APT-DXB-004',
        destinationAirportId: 'APT-SIN-005',
        scheduledDepartureTime: '2026-12-21T08:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T09:15:00.000Z',
        scheduledArrivalTime: '2026-12-21T15:30:00.000Z',
        estimatedArrivalTime: '2026-12-21T16:45:00.000Z',
        status: FlightStatus.DELAYED,
      },
    },
    {
      id: 'TC-05',
      label: 'Cancelled Flight',
      description: 'Flight status CANCELLED triggers a cancellation disruption.',
      kind: 'rule',
      expectedRule: DetectionRuleCode.FLIGHT_CANCELLED,
      expectedOutcome: 'FLIGHT_CANCELLED',
      flight: {
        id: 'TST-9005',
        flightNumber: 'AN904',
        originAirportId: 'APT-SIN-005',
        destinationAirportId: 'APT-DXB-004',
        scheduledDepartureTime: '2026-12-21T13:45:00.000Z',
        estimatedDepartureTime: '2026-12-21T13:45:00.000Z',
        scheduledArrivalTime: '2026-12-21T21:20:00.000Z',
        estimatedArrivalTime: '2026-12-21T21:20:00.000Z',
        status: FlightStatus.CANCELLED,
      },
    },
    {
      id: 'TC-06',
      label: 'Diverted Flight',
      description: 'Flight status DIVERTED triggers a diversion disruption.',
      kind: 'rule',
      expectedRule: DetectionRuleCode.FLIGHT_DIVERTED,
      expectedOutcome: 'FLIGHT_DIVERTED',
      flight: {
        id: 'TST-9006',
        flightNumber: 'AN905',
        originAirportId: 'APT-HND-006',
        destinationAirportId: 'APT-JFK-001',
        scheduledDepartureTime: '2026-12-21T14:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T14:15:00.000Z',
        scheduledArrivalTime: '2026-12-22T02:45:00.000Z',
        estimatedArrivalTime: '2026-12-22T04:10:00.000Z',
        status: FlightStatus.DIVERTED,
      },
    },
    {
      id: 'TC-07',
      label: 'Repeated Scan (No Duplicates)',
      description: 'Second scan on an active +45 min delayed flight skips duplicate creation.',
      kind: 'deduplication',
      expectedRule: DetectionRuleCode.DELAY_SIGNIFICANT,
      expectedOutcome: 'SKIPPED_DUPLICATE (0 new)',
      flight: {
        id: 'TST-9007',
        flightNumber: 'AN906',
        originAirportId: 'APT-FRA-003',
        destinationAirportId: 'APT-LHR-002',
        scheduledDepartureTime: '2026-12-21T15:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T15:45:00.000Z',
        scheduledArrivalTime: '2026-12-21T16:40:00.000Z',
        estimatedArrivalTime: '2026-12-21T17:25:00.000Z',
        status: FlightStatus.DELAYED,
      },
    },
    {
      id: 'TC-08',
      label: 'Resolved Disruption',
      description: 'Active engine disruption auto-resolves when flight returns to 0 min delay.',
      kind: 'resolution',
      expectedRule: null,
      expectedOutcome: 'RESOLVED',
      flight: {
        id: 'TST-9008',
        flightNumber: 'AN907',
        originAirportId: 'APT-JFK-001',
        destinationAirportId: 'APT-SIN-005',
        scheduledDepartureTime: '2026-12-21T16:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T16:00:00.000Z',
        scheduledArrivalTime: '2026-12-22T10:30:00.000Z',
        estimatedArrivalTime: '2026-12-22T10:30:00.000Z',
        status: FlightStatus.SCHEDULED,
      },
    },
    {
      id: 'TC-09',
      label: 'Severity: Cancelled Flight',
      description: 'Cancelled flights are classified as CRITICAL.',
      kind: 'severity',
      expectedRule: DetectionRuleCode.FLIGHT_CANCELLED,
      expectedOutcome: 'CRITICAL',
      flight: {
        id: 'TST-9009',
        flightNumber: 'AN908',
        originAirportId: 'APT-SIN-005',
        destinationAirportId: 'APT-DXB-004',
        scheduledDepartureTime: '2026-12-21T10:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T10:00:00.000Z',
        scheduledArrivalTime: '2026-12-21T17:30:00.000Z',
        estimatedArrivalTime: '2026-12-21T17:30:00.000Z',
        status: FlightStatus.CANCELLED,
      },
    },
    {
      id: 'TC-10',
      label: 'Severity: 30-Minute Delay',
      description: 'Delays below 60 minutes are classified as MEDIUM.',
      kind: 'severity',
      expectedRule: DetectionRuleCode.DELAY_MINOR,
      expectedOutcome: 'MEDIUM',
      flight: {
        id: 'TST-9010',
        flightNumber: 'AN909',
        originAirportId: 'APT-LHR-002',
        destinationAirportId: 'APT-FRA-003',
        scheduledDepartureTime: '2026-12-21T10:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T10:30:00.000Z',
        scheduledArrivalTime: '2026-12-21T11:40:00.000Z',
        estimatedArrivalTime: '2026-12-21T12:10:00.000Z',
        status: FlightStatus.DELAYED,
      },
    },
    {
      id: 'TC-11',
      label: 'Severity: 60-Minute Delay',
      description: 'Delays of 60 to 179 minutes are classified as HIGH.',
      kind: 'severity',
      expectedRule: DetectionRuleCode.DELAY_SIGNIFICANT,
      expectedOutcome: 'HIGH',
      flight: {
        id: 'TST-9011',
        flightNumber: 'AN910T',
        originAirportId: 'APT-FRA-003',
        destinationAirportId: 'APT-DXB-004',
        scheduledDepartureTime: '2026-12-21T10:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T11:00:00.000Z',
        scheduledArrivalTime: '2026-12-21T16:20:00.000Z',
        estimatedArrivalTime: '2026-12-21T17:20:00.000Z',
        status: FlightStatus.DELAYED,
      },
    },
    {
      id: 'TC-12',
      label: 'Severity: 120-Minute Delay',
      description: 'Delays of 60 to 179 minutes are classified as HIGH.',
      kind: 'severity',
      expectedRule: DetectionRuleCode.DELAY_MAJOR,
      expectedOutcome: 'HIGH',
      flight: {
        id: 'TST-9012',
        flightNumber: 'AN911',
        originAirportId: 'APT-DXB-004',
        destinationAirportId: 'APT-SIN-005',
        scheduledDepartureTime: '2026-12-21T10:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T12:00:00.000Z',
        scheduledArrivalTime: '2026-12-21T17:30:00.000Z',
        estimatedArrivalTime: '2026-12-21T19:30:00.000Z',
        status: FlightStatus.DELAYED,
      },
    },
    {
      id: 'TC-13',
      label: 'Severity: 180-Minute Delay',
      description: 'Delays of 180 minutes or more are classified as CRITICAL.',
      kind: 'severity',
      expectedRule: DetectionRuleCode.DELAY_MAJOR,
      expectedOutcome: 'CRITICAL',
      flight: {
        id: 'TST-9013',
        flightNumber: 'AN912',
        originAirportId: 'APT-HND-006',
        destinationAirportId: 'APT-JFK-001',
        scheduledDepartureTime: '2026-12-21T10:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T13:00:00.000Z',
        scheduledArrivalTime: '2026-12-21T22:45:00.000Z',
        estimatedArrivalTime: '2026-12-22T01:45:00.000Z',
        status: FlightStatus.DELAYED,
      },
    },
    {
      id: 'TC-14',
      label: 'Severity: >180-Minute Delay (240m)',
      description: 'Delays exceeding 180 minutes are classified as CRITICAL.',
      kind: 'severity',
      expectedRule: DetectionRuleCode.DELAY_MAJOR,
      expectedOutcome: 'CRITICAL',
      flight: {
        id: 'TST-9014',
        flightNumber: 'AN913',
        originAirportId: 'APT-JFK-001',
        destinationAirportId: 'APT-LHR-002',
        scheduledDepartureTime: '2026-12-21T10:00:00.000Z',
        estimatedDepartureTime: '2026-12-21T14:00:00.000Z',
        scheduledArrivalTime: '2026-12-21T17:10:00.000Z',
        estimatedArrivalTime: '2026-12-21T21:10:00.000Z',
        status: FlightStatus.DELAYED,
      },
    },
  ];
}

export function runDetectionTestSuite(
  thresholds: DetectionThresholds = DEFAULT_DETECTION_THRESHOLDS,
  airportsById?: Map<string, Airport>
): DetectionTestResult[] {
  const cases = buildDetectionTestCases();
  const nowIso = new Date().toISOString();

  return cases.map((testCase) => {
    const { effectiveDelayMinutes } = computeFlightDelayMinutes(testCase.flight);

    if (testCase.kind === 'deduplication') {
      const scan1 = scan_and_detect_disruptions(
        [testCase.flight],
        [],
        [],
        thresholds,
        nowIso,
        airportsById
      );
      const seededDisruptions = scan1.newDisruptions.map((d) => ({
        id: d.id ?? 'DIS-9901',
        disruptionType: d.disruptionType ?? DisruptionType.AIR_TRAFFIC,
        severity: d.severity ?? DisruptionSeverity.MEDIUM,
        affectedFlightIds: d.affectedFlightIds ?? [testCase.flight.id],
        rootCause: d.rootCause ?? 'Significant Delay Alert',
        description: d.description ?? '',
        status: DisruptionStatus.DETECTED,
        reportedAt: nowIso,
        updatedAt: nowIso,
        flightNumber: d.flightNumber,
        originAirportId: d.originAirportId,
        destinationAirportId: d.destinationAirportId,
        delayDurationMinutes: d.delayDurationMinutes,
        detectionReason: d.detectionReason,
        detectionRuleCode: d.detectionRuleCode,
        detectedByEngine: d.detectedByEngine,
      }));
      const scan2 = scan_and_detect_disruptions(
        [testCase.flight],
        seededDisruptions,
        scan1.historyEntries,
        thresholds,
        nowIso,
        airportsById
      );
      const actualRule = scan1.findings[0]?.ruleCode ?? null;
      const passed =
        actualRule === testCase.expectedRule &&
        scan1.newDisruptions.length === 1 &&
        scan2.newDisruptions.length === 0 &&
        scan2.updatedDisruptions.length === 0 &&
        scan2.skippedDuplicateCount === 1;
      return {
        testCase,
        actualRule,
        actualOutcome:
          scan2.newDisruptions.length === 0 && scan2.skippedDuplicateCount === 1
            ? 'SKIPPED_DUPLICATE (0 new)'
            : `UNEXPECTED (${scan2.newDisruptions.length} new)`,
        delayMinutes: effectiveDelayMinutes,
        detectionReason:
          scan2.historyEntries[0]?.detectionReason ??
          scan1.findings[0]?.detectionReason ??
          null,
        passed,
      };
    }

    if (testCase.kind === 'resolution') {
      const activeDisruption: Disruption = {
        id: 'DIS-9902',
        disruptionType: DisruptionType.AIR_TRAFFIC,
        severity: DisruptionSeverity.MEDIUM,
        affectedFlightIds: [testCase.flight.id],
        rootCause: DETECTION_RULE_LABELS[DetectionRuleCode.DELAY_SIGNIFICANT],
        description: 'Prior +45 min departure delay detected by Disruption Engine.',
        status: DisruptionStatus.ACTIVE,
        reportedAt: nowIso,
        updatedAt: nowIso,
        flightNumber: testCase.flight.flightNumber,
        originAirportId: testCase.flight.originAirportId,
        destinationAirportId: testCase.flight.destinationAirportId,
        delayDurationMinutes: 45,
        detectionRuleCode: DetectionRuleCode.DELAY_SIGNIFICANT,
        detectedByEngine: true,
      };
      const scan = scan_and_detect_disruptions(
        [testCase.flight],
        [activeDisruption],
        [],
        thresholds,
        nowIso,
        airportsById
      );
      const resolved =
        scan.resolvedDisruptions.length === 1 &&
        scan.resolvedDisruptions[0].patch.status === DisruptionStatus.RESOLVED &&
        scan.historyEntries.some((h) => h.action === 'RESOLVED');
      return {
        testCase,
        actualRule: scan.findings[0]?.ruleCode ?? null,
        actualOutcome: resolved ? 'RESOLVED' : 'NOT_RESOLVED',
        delayMinutes: effectiveDelayMinutes,
        detectionReason:
          scan.historyEntries[0]?.detectionReason ??
          'Flight remained above threshold.',
        passed: resolved,
      };
    }

    if (testCase.kind === 'severity') {
      const finding = evaluateFlight(testCase.flight, thresholds, nowIso, airportsById);
      const actualSeverity = classifyDisruptionSeverity({
        flightStatus: testCase.flight.status,
        ruleCode: finding?.ruleCode ?? null,
        delayMinutes: effectiveDelayMinutes,
      });
      const basis = describeSeverityBasis({
        flightStatus: testCase.flight.status,
        ruleCode: finding?.ruleCode ?? null,
        delayMinutes: effectiveDelayMinutes,
      });
      const passed =
        actualSeverity === testCase.expectedOutcome &&
        (finding ? finding.severity === actualSeverity : true);
      return {
        testCase,
        actualRule: finding?.ruleCode ?? null,
        actualOutcome: actualSeverity,
        delayMinutes: effectiveDelayMinutes,
        detectionReason: `Classified as ${actualSeverity} (${basis}).`,
        passed,
      };
    }

    const finding = evaluateFlight(testCase.flight, thresholds, nowIso, airportsById);
    const actualRule = finding?.ruleCode ?? null;
    return {
      testCase,
      actualRule,
      actualOutcome: actualRule ?? 'NONE (Normal)',
      delayMinutes: effectiveDelayMinutes,
      detectionReason: finding?.detectionReason ?? null,
      passed: actualRule === testCase.expectedRule,
    };
  });
}
