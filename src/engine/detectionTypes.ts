import {
  type Disruption,
  DisruptionSeverity,
  DisruptionType,
  type Flight,
  FlightStatus,
  type ValidationIssue,
} from '../db/models.ts';

export const DetectionRuleCode = {
  DELAY_MINOR: 'DELAY_MINOR',
  DELAY_SIGNIFICANT: 'DELAY_SIGNIFICANT',
  DELAY_MAJOR: 'DELAY_MAJOR',
  FLIGHT_CANCELLED: 'FLIGHT_CANCELLED',
  FLIGHT_DIVERTED: 'FLIGHT_DIVERTED',
  MANUAL_SIMULATION: 'MANUAL_SIMULATION',
} as const;
export type DetectionRuleCode = (typeof DetectionRuleCode)[keyof typeof DetectionRuleCode];

export const DETECTION_RULE_LABELS: Record<DetectionRuleCode, string> = {
  [DetectionRuleCode.DELAY_MINOR]: 'Delay Alert',
  [DetectionRuleCode.DELAY_SIGNIFICANT]: 'Significant Delay Alert',
  [DetectionRuleCode.DELAY_MAJOR]: 'Major Delay Alert',
  [DetectionRuleCode.FLIGHT_CANCELLED]: 'Cancellation Disruption',
  [DetectionRuleCode.FLIGHT_DIVERTED]: 'Diversion Disruption',
  [DetectionRuleCode.MANUAL_SIMULATION]: 'Manual Simulation',
};

export interface DetectionThresholds {
  /** Flight delay exceeding this value triggers a delay disruption (default: 15 min). */
  delayThresholdMinutes: number;
  /** Flight delay exceeding this value triggers a significant delay alert (default: 30 min). */
  significantDelayThresholdMinutes: number;
  /** Flight delay exceeding this value triggers a major delay alert (default: 60 min). */
  majorDelayThresholdMinutes: number;
}

export const DEFAULT_DETECTION_THRESHOLDS: DetectionThresholds = {
  delayThresholdMinutes: 15,
  significantDelayThresholdMinutes: 30,
  majorDelayThresholdMinutes: 60,
};

export interface DetectionFinding {
  ruleCode: DetectionRuleCode;
  ruleLabel: string;
  flightId: string;
  flightNumber: string;
  routeLabel: string;
  originAirportId: string;
  destinationAirportId: string;
  disruptionType: DisruptionType;
  detectionReason: string;
  delayMinutes: number;
  departureDelayMinutes: number;
  arrivalDelayMinutes: number;
  flightStatus: FlightStatus;
  /** Severity assigned by classifyDisruptionSeverity() (Subtask 2.2.2). */
  severity: DisruptionSeverity;
  detectedAt: string;
}

export type DetectionHistoryAction =
  | 'CREATED'
  | 'UPDATED'
  | 'SKIPPED_DUPLICATE'
  | 'RESOLVED'
  | 'MANUAL_SIMULATED';

export interface DetectionHistoryEntry {
  id: string;
  ruleCode: DetectionRuleCode;
  ruleLabel: string;
  flightId: string;
  flightNumber: string;
  disruptionId: string;
  action: DetectionHistoryAction;
  detectionReason: string;
  delayMinutes: number;
  timestamp: string;
}

export interface DetectionPlan {
  runAt: string;
  monitoredFlightCount: number;
  findings: DetectionFinding[];
  newDisruptions: Partial<Disruption>[];
  updatedDisruptions: Array<{
    originalId: string;
    patch: Partial<Disruption>;
  }>;
  resolvedDisruptions: Array<{
    originalId: string;
    flightId: string;
    flightNumber: string;
    patch: Partial<Disruption>;
  }>;
  historyEntries: DetectionHistoryEntry[];
  skippedDuplicateCount: number;
  resolvedCount: number;
}

export interface ThresholdValidationResult {
  ok: boolean;
  value?: DetectionThresholds;
  issues: ValidationIssue[];
}

export interface DetectionTestCase {
  id: string;
  label: string;
  description: string;
  kind: 'rule' | 'deduplication' | 'resolution' | 'severity';
  expectedRule: DetectionRuleCode | null;
  expectedOutcome: string;
  flight: Flight;
}

export interface DetectionTestResult {
  testCase: DetectionTestCase;
  actualRule: DetectionRuleCode | null;
  actualOutcome: string;
  delayMinutes: number;
  detectionReason: string | null;
  passed: boolean;
}
