import { DisruptionSeverity, FlightStatus } from '../db/models.ts';
import { DetectionRuleCode } from './detectionTypes.ts';

/**
 * Duration boundaries (in minutes) for Subtask 2.2.2 severity classification.
 */
export const SEVERITY_DURATION_BOUNDARIES = {
  HIGH_MIN_MINUTES: 60,
  CRITICAL_MIN_MINUTES: 180,
} as const;

export interface SeverityClassificationInput {
  /** Flight status (e.g., CANCELLED, DIVERTED, DELAYED). */
  flightStatus?: FlightStatus;
  /** Optional triggered rule code from threshold evaluation. */
  ruleCode?: DetectionRuleCode | null;
  /** Departure delay in minutes (negative/non-finite values normalize to 0). */
  delayMinutes?: number;
}

export interface SeverityClassificationRuleSpec {
  id: string;
  condition: string;
  severity: DisruptionSeverity;
  rationale: string;
}

export const SEVERITY_CLASSIFICATION_RULES: SeverityClassificationRuleSpec[] = [
  {
    id: 'SEV-CANCELLED',
    condition: 'Flight status = CANCELLED',
    severity: DisruptionSeverity.CRITICAL,
    rationale: 'Cancelled flights are automatically classified as CRITICAL.',
  },
  {
    id: 'SEV-DIVERTED',
    condition: 'Flight status = DIVERTED',
    severity: DisruptionSeverity.CRITICAL,
    rationale: 'Diverted flights require immediate operational rerouting.',
  },
  {
    id: 'SEV-DELAY-180',
    condition: `Delay ≥ ${SEVERITY_DURATION_BOUNDARIES.CRITICAL_MIN_MINUTES} min`,
    severity: DisruptionSeverity.CRITICAL,
    rationale: 'Delays of 180 minutes or more are classified as CRITICAL.',
  },
  {
    id: 'SEV-DELAY-60',
    condition: `${SEVERITY_DURATION_BOUNDARIES.HIGH_MIN_MINUTES} min ≤ Delay < ${SEVERITY_DURATION_BOUNDARIES.CRITICAL_MIN_MINUTES} min`,
    severity: DisruptionSeverity.HIGH,
    rationale: 'Delays of 60 to 179 minutes are classified as HIGH.',
  },
  {
    id: 'SEV-DELAY-UNDER-60',
    condition: `Delay < ${SEVERITY_DURATION_BOUNDARIES.HIGH_MIN_MINUTES} min`,
    severity: DisruptionSeverity.MEDIUM,
    rationale: 'Detected delays below 60 minutes are classified as MEDIUM.',
  },
];

/**
 * Reusable disruption severity classifier for Subtask 2.2.2.
 *
 * Classification rules:
 * - Cancelled flight -> CRITICAL
 * - Diverted flight  -> CRITICAL
 * - Delay >= 180 min -> CRITICAL
 * - Delay >= 60 min and < 180 min -> HIGH
 * - Delay < 60 min -> MEDIUM
 */
export function classifyDisruptionSeverity(
  input: SeverityClassificationInput
): DisruptionSeverity {
  if (
    input.flightStatus === FlightStatus.CANCELLED ||
    input.ruleCode === DetectionRuleCode.FLIGHT_CANCELLED
  ) {
    return DisruptionSeverity.CRITICAL;
  }

  if (
    input.flightStatus === FlightStatus.DIVERTED ||
    input.ruleCode === DetectionRuleCode.FLIGHT_DIVERTED
  ) {
    return DisruptionSeverity.CRITICAL;
  }

  const normalizedDelay =
    typeof input.delayMinutes === 'number' && Number.isFinite(input.delayMinutes)
      ? Math.max(0, Math.round(input.delayMinutes))
      : 0;

  if (normalizedDelay >= SEVERITY_DURATION_BOUNDARIES.CRITICAL_MIN_MINUTES) {
    return DisruptionSeverity.CRITICAL;
  }

  if (normalizedDelay >= SEVERITY_DURATION_BOUNDARIES.HIGH_MIN_MINUTES) {
    return DisruptionSeverity.HIGH;
  }

  return DisruptionSeverity.MEDIUM;
}

/**
 * Short human-readable basis explaining why a finding received its severity label.
 */
export function describeSeverityBasis(input: SeverityClassificationInput): string {
  if (
    input.flightStatus === FlightStatus.CANCELLED ||
    input.ruleCode === DetectionRuleCode.FLIGHT_CANCELLED
  ) {
    return 'Cancelled flight';
  }
  if (
    input.flightStatus === FlightStatus.DIVERTED ||
    input.ruleCode === DetectionRuleCode.FLIGHT_DIVERTED
  ) {
    return 'Diverted flight';
  }

  const normalizedDelay =
    typeof input.delayMinutes === 'number' && Number.isFinite(input.delayMinutes)
      ? Math.max(0, Math.round(input.delayMinutes))
      : 0;

  if (normalizedDelay >= SEVERITY_DURATION_BOUNDARIES.CRITICAL_MIN_MINUTES) {
    return `Delay ≥ ${SEVERITY_DURATION_BOUNDARIES.CRITICAL_MIN_MINUTES}m`;
  }
  if (normalizedDelay >= SEVERITY_DURATION_BOUNDARIES.HIGH_MIN_MINUTES) {
    return `Delay ${SEVERITY_DURATION_BOUNDARIES.HIGH_MIN_MINUTES}–${SEVERITY_DURATION_BOUNDARIES.CRITICAL_MIN_MINUTES - 1}m`;
  }
  return `Delay < ${SEVERITY_DURATION_BOUNDARIES.HIGH_MIN_MINUTES}m`;
}
