import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import {
  type Airport,
  type Booking,
  type Disruption,
  DisruptionSeverity,
  DisruptionStatus,
  DisruptionType,
  type Flight,
  FlightStatus,
  type Gate,
  GateStatus,
  type OperationalHistory,
  type Passenger,
  type RecoveryPlan,
} from '../src/db/models.ts';
import { createSeedState } from '../src/db/seed.ts';
import {
  DEFAULT_DETECTION_THRESHOLDS,
  type DetectionHistoryEntry,
  DetectionRuleCode,
} from '../src/engine/detectionTypes.ts';
import { computeFlightDelayMinutes } from '../src/engine/detectionEngine.ts';
import { classifyDisruptionSeverity } from '../src/engine/severityClassifier.ts';
import {
  DisruptionAiError,
  GEMINI_DISRUPTION_MODEL,
  analyzeDisruptionWithGemini,
} from './disruptionAi.ts';
import { getPipelineRunMetrics } from './langgraphPipeline.ts';
import {
  getAirportByIdFromDb,
  getDatabaseHealthSummary,
  initAirportDatabase,
  listAirportsFromDb,
  loadHydratedSnapshotFromDb,
} from './database.ts';

export type NotificationSeverity = 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';
export type NotificationCategory = 'DISRUPTION' | 'SIMULATION' | 'AGENT' | 'RECOVERY' | 'SYSTEM';
export type NotificationStatus = 'UNREAD' | 'READ' | 'ACKNOWLEDGED';

export interface NotificationRecord {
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

export type SimulationScenario =
  | 'DELAY_SPIKE'
  | 'WEATHER_HOLD'
  | 'GATE_OUTAGE'
  | 'CANCEL_FLIGHT'
  | 'DIVERT_FLIGHT'
  | 'AIRPORT_DISRUPTION'
  | 'CUSTOM';

const SIMULATION_SCENARIOS: Record<
  SimulationScenario,
  { disruptionType: DisruptionType; defaultDelay: number; defaultReason: string }
> = {
  DELAY_SPIKE: {
    disruptionType: DisruptionType.AIR_TRAFFIC,
    defaultDelay: 90,
    defaultReason: 'Simulated departure delay spike due to airspace flow restriction.',
  },
  WEATHER_HOLD: {
    disruptionType: DisruptionType.WEATHER,
    defaultDelay: 75,
    defaultReason: 'Simulated severe weather cell holding inbound and outbound slots.',
  },
  GATE_OUTAGE: {
    disruptionType: DisruptionType.TECHNICAL,
    defaultDelay: 45,
    defaultReason: 'Simulated jet-bridge outage forcing gate reassignment.',
  },
  CANCEL_FLIGHT: {
    disruptionType: DisruptionType.TECHNICAL,
    defaultDelay: 0,
    defaultReason: 'Simulated aircraft unserviceability requiring flight cancellation.',
  },
  DIVERT_FLIGHT: {
    disruptionType: DisruptionType.WEATHER,
    defaultDelay: 120,
    defaultReason: 'Simulated low-visibility diversion to alternate airport.',
  },
  AIRPORT_DISRUPTION: {
    disruptionType: DisruptionType.RUNWAY,
    defaultDelay: 60,
    defaultReason: 'Simulated airport-wide runway/terminal disruption impacting active flights.',
  },
  CUSTOM: {
    disruptionType: DisruptionType.OTHER,
    defaultDelay: 30,
    defaultReason: 'Simulated custom airport disruption event.',
  },
};

const VALID_NOTIFICATION_SEVERITIES = new Set<NotificationSeverity>([
  'INFO',
  'WARNING',
  'HIGH',
  'CRITICAL',
]);
const VALID_NOTIFICATION_CATEGORIES = new Set<NotificationCategory>([
  'DISRUPTION',
  'SIMULATION',
  'AGENT',
  'RECOVERY',
  'SYSTEM',
]);
const VALID_NOTIFICATION_STATUSES = new Set<NotificationStatus>([
  'UNREAD',
  'READ',
  'ACKNOWLEDGED',
]);

function shortId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function mapDisruptionToNotificationSeverity(sev: DisruptionSeverity): NotificationSeverity {
  if (sev === DisruptionSeverity.CRITICAL) return 'CRITICAL';
  if (sev === DisruptionSeverity.HIGH) return 'HIGH';
  if (sev === DisruptionSeverity.MEDIUM) return 'WARNING';
  return 'INFO';
}

function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY ?? '').trim();
  return Boolean(key && !key.startsWith('MY_GEMINI'));
}

// Initialize SQLite database safely (creates/migrates/seeds if absent without dropping data).
const dbInitStatus = initAirportDatabase();
const dbSnapshot = loadHydratedSnapshotFromDb();
const fallbackSeed = createSeedState();
const initialDb = dbSnapshot ?? fallbackSeed;
const activeDataSource = dbSnapshot ? 'sqlite' : 'express-runtime';
if (dbInitStatus.connected) {
  console.log(
    `[db] Connected (migration ${dbInitStatus.migrationVersion ?? 'none'}, airports=${dbInitStatus.airportsCount}, flights=${dbInitStatus.flightsCount})`
  );
}

export function getPipelineOperationalSnapshot() {
  return {
    airports: state.airports.map((a) => ({ ...a })),
    flights: state.flights.map((f) => ({ ...f })),
    passengers: state.passengers.map((p) => ({ ...p })),
    bookings: state.bookings.map((b) => ({ ...b })),
    gates: state.gates.map((g) => ({ ...g })),
    baggage: initialDb.baggage.map((b) => ({ ...b })),
    crew: initialDb.crew.map((c) => ({ ...c })),
    disruptions: state.disruptions.map((d) => ({
      ...d,
      affectedFlightIds: [...d.affectedFlightIds],
    })),
    recoveryPlans: state.recoveryPlans.map((r) => ({ ...r })),
    thresholds: { ...DEFAULT_DETECTION_THRESHOLDS },
  };
}

export function getRuntimeCommsContext() {
  return {
    airports: state.airports,
    flights: state.flights,
    passengers: state.passengers,
    bookings: state.bookings,
    disruptions: state.disruptions,
    recoveryPlans: state.recoveryPlans,
  };
}

export function pushRuntimeNotification(input: {
  title: string;
  message: string;
  severity: NotificationSeverity;
  category: NotificationCategory;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
}): NotificationRecord {
  const record: NotificationRecord = {
    id: shortId('NTF'),
    title: input.title,
    message: input.message,
    severity: input.severity,
    category: input.category,
    status: 'UNREAD',
    relatedEntityType: input.relatedEntityType ?? null,
    relatedEntityId: input.relatedEntityId ?? null,
    createdAt: nowIso(),
    readAt: null,
  };
  state.notifications.unshift(record);
  if (state.notifications.length > 100) state.notifications.length = 100;
  return record;
}

interface RuntimeState {
  airports: Airport[];
  flights: Flight[];
  passengers: Passenger[];
  bookings: Booking[];
  passengersCount: number;
  bookingsCount: number;
  gates: Gate[];
  baggageCount: number;
  crewCount: number;
  disruptions: Disruption[];
  recoveryPlans: RecoveryPlan[];
  operationalHistory: OperationalHistory[];
  detectionHistory: DetectionHistoryEntry[];
  notifications: NotificationRecord[];
}

const state: RuntimeState = {
  airports: initialDb.airports.map((a) => ({ ...a })),
  flights: initialDb.flights.map((f) => ({ ...f })),
  passengers: initialDb.passengers.map((p) => ({ ...p })),
  bookings: initialDb.bookings.map((b) => ({ ...b })),
  passengersCount: initialDb.passengers.length,
  bookingsCount: initialDb.bookings.length,
  gates: initialDb.gates.map((g) => ({ ...g })),
  baggageCount: initialDb.baggage.length,
  crewCount: initialDb.crew.length,
  disruptions: initialDb.disruptions.map((d) => ({
    ...d,
    affectedFlightIds: [...d.affectedFlightIds],
  })),
  recoveryPlans: initialDb.recoveryPlans.map((r) => ({ ...r })),
  operationalHistory: initialDb.operationalHistory.map((h) => ({ ...h })),
  detectionHistory: [],
  notifications: dbSnapshot
    ? dbSnapshot.notifications
    : [
        {
          id: 'NTF-9001',
          title: 'Critical technical fault on AN815',
          message:
            'Hydraulic actuator fault grounded flight AN815 (SIN to DXB). Engineering review and passenger rebooking are required.',
          severity: 'CRITICAL',
          category: 'DISRUPTION',
          status: 'UNREAD',
          relatedEntityType: 'disruption',
          relatedEntityId: 'DIS-6002',
          createdAt: '2026-12-21T12:12:00.000Z',
          readAt: null,
        },
        {
          id: 'NTF-9002',
          title: 'Weather slot restriction affecting AN312',
          message:
            'Crosswinds near FRA and DXB activated ATC flow restrictions impacting AN312. Gate Z18 is being held for revised slot.',
          severity: 'HIGH',
          category: 'DISRUPTION',
          status: 'UNREAD',
          relatedEntityType: 'disruption',
          relatedEntityId: 'DIS-6001',
          createdAt: '2026-12-21T18:56:00.000Z',
          readAt: null,
        },
        {
          id: 'NTF-9003',
          title: 'Minor ATC delay on AN101',
          message:
            'North Atlantic track congestion added a 5-minute departure delay on flight AN101 (JFK to LHR).',
          severity: 'WARNING',
          category: 'DISRUPTION',
          status: 'READ',
          relatedEntityType: 'disruption',
          relatedEntityId: 'DIS-6003',
          createdAt: '2026-12-21T14:06:00.000Z',
          readAt: '2026-12-21T14:20:00.000Z',
        },
      ],
};

function countByKey<T>(items: T[], getKey: (item: T) => string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const item of items) {
    const key = getKey(item);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function unreadCount(): number {
  return state.notifications.filter((n) => n.status === 'UNREAD').length;
}

function buildOverviewSnapshot() {
  const activeDisruptions = state.disruptions.filter(
    (d) => d.status !== DisruptionStatus.RESOLVED
  );
  const hasCritical =
    activeDisruptions.some((d) => d.severity === DisruptionSeverity.CRITICAL) ||
    state.flights.some(
      (f) => f.status === FlightStatus.CANCELLED || f.status === FlightStatus.DIVERTED
    );
  const hasDelayed = state.flights.some((f) => f.status === FlightStatus.DELAYED);

  let overallStatus: 'NORMAL' | 'DELAYED' | 'DISRUPTED' | 'CRITICAL' = 'NORMAL';
  if (hasCritical) overallStatus = 'CRITICAL';
  else if (activeDisruptions.length > 0) overallStatus = 'DISRUPTED';
  else if (hasDelayed) overallStatus = 'DELAYED';

  const airports = state.airports
    .slice()
    .sort((a, b) => a.iataCode.localeCompare(b.iataCode))
    .map((apt) => {
      const aptFlights = state.flights.filter(
        (f) => f.originAirportId === apt.id || f.destinationAirportId === apt.id
      );
      const delayedFlights = aptFlights.filter((f) => f.status === FlightStatus.DELAYED).length;
      const cancelledOrDivertedFlights = aptFlights.filter(
        (f) => f.status === FlightStatus.CANCELLED || f.status === FlightStatus.DIVERTED
      ).length;
      const aptGates = state.gates.filter((g) => g.airportId === apt.id);
      const availableGates = aptGates.filter((g) => g.status === GateStatus.AVAILABLE).length;
      const maintenanceOrClosedGates = aptGates.filter(
        (g) => g.status === GateStatus.MAINTENANCE || g.status === GateStatus.CLOSED
      ).length;
      const flightIds = new Set(aptFlights.map((f) => f.id));
      const aptActiveDis = activeDisruptions.filter((d) =>
        d.affectedFlightIds.some((fid) => flightIds.has(fid))
      );

      let healthStatus: 'NORMAL' | 'DELAYED' | 'DISRUPTED' | 'CRITICAL' = 'NORMAL';
      if (
        cancelledOrDivertedFlights > 0 ||
        aptActiveDis.some((d) => d.severity === DisruptionSeverity.CRITICAL)
      ) {
        healthStatus = 'CRITICAL';
      } else if (aptActiveDis.length > 0 || maintenanceOrClosedGates > 0) {
        healthStatus = 'DISRUPTED';
      } else if (delayedFlights > 0) {
        healthStatus = 'DELAYED';
      }

      return {
        ...apt,
        flightCount: aptFlights.length,
        delayedFlights,
        cancelledOrDivertedFlights,
        gateCount: aptGates.length,
        availableGates,
        maintenanceOrClosedGates,
        activeDisruptions: aptActiveDis.length,
        healthStatus,
      };
    });

  const sortedNotifications = state.notifications
    .slice()
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, 30);

  const recentOperationalHistory = state.operationalHistory
    .slice()
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .slice(0, 12);

  const baggageByStatus = countByKey(initialDb.baggage, (b) => b.status);
  const crewByStatus = countByKey(initialDb.crew, (c) => c.status);
  const delayedFlightsCount = state.flights.filter((f) => f.status === FlightStatus.DELAYED).length;
  const availableGatesCount = state.gates.filter((g) => g.status === GateStatus.AVAILABLE).length;
  const availableCrewCount =
    (crewByStatus.ACTIVE ?? 0) + (crewByStatus.STANDBY ?? 0);
  const delayedOrLostBaggageCount =
    (baggageByStatus.DELAYED ?? 0) + (baggageByStatus.LOST ?? 0);

  return {
    ok: true,
    dataSource: activeDataSource,
    generatedAt: nowIso(),
    overallStatus,
    counts: {
      airports: state.airports.length,
      flights: state.flights.length,
      delayedFlights: delayedFlightsCount,
      passengers: state.passengersCount,
      bookings: state.bookingsCount,
      gates: state.gates.length,
      availableGates: availableGatesCount,
      baggage: state.baggageCount,
      delayedOrLostBaggage: delayedOrLostBaggageCount,
      crew: state.crewCount,
      availableCrew: availableCrewCount,
      disruptions: state.disruptions.length,
      activeDisruptions: activeDisruptions.length,
      recoveryPlans: state.recoveryPlans.length,
      operationalHistory: state.operationalHistory.length,
      unreadNotifications: unreadCount(),
    },
    breakdowns: {
      flightsByStatus: countByKey(state.flights, (f) => f.status),
      gatesByStatus: countByKey(state.gates, (g) => g.status),
      baggageByStatus,
      crewByStatus,
      disruptionsByStatus: countByKey(state.disruptions, (d) => d.status),
      disruptionsBySeverity: countByKey(state.disruptions, (d) => d.severity),
      recoveryPlansByStatus: countByKey(state.recoveryPlans, (r) => r.status),
    },
    airports,
    flights: state.flights.slice().sort((a, b) =>
      a.scheduledDepartureTime.localeCompare(b.scheduledDepartureTime)
    ),
    gates: state.gates.slice().sort((a, b) => a.gateCode.localeCompare(b.gateCode)),
    disruptions: state.disruptions
      .slice()
      .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    recoveryPlans: state.recoveryPlans
      .slice()
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
    recentOperationalHistory,
    notifications: sortedNotifications,
    unreadNotificationsCount: unreadCount(),
  };
}

function executeExpressDetectionScan() {
  const now = nowIso();
  const thresholds = DEFAULT_DETECTION_THRESHOLDS;
  const activeEngine = state.disruptions.filter(
    (d) => d.detectedByEngine && d.status !== DisruptionStatus.RESOLVED
  );
  const activeByKey = new Map<string, Disruption>();
  for (const dis of activeEngine) {
    for (const fid of dis.affectedFlightIds) {
      if (dis.detectionRuleCode) {
        activeByKey.set(`${fid}::${dis.detectionRuleCode}`, dis);
      }
    }
  }

  let created = 0;
  let updated = 0;
  let resolved = 0;
  const seenKeys = new Set<string>();

  for (const flight of state.flights) {
    const { departureDelayMinutes } = computeFlightDelayMinutes(flight);
    let ruleCode: DetectionRuleCode | null = null;
    let ruleLabel = '';
    let dtype: DisruptionType = DisruptionType.AIR_TRAFFIC;
    let reason = '';

    if (flight.status === FlightStatus.CANCELLED) {
      ruleCode = DetectionRuleCode.FLIGHT_CANCELLED;
      ruleLabel = 'Cancelled Flight';
      dtype = DisruptionType.OTHER;
      reason = `Flight ${flight.flightNumber} status is CANCELLED.`;
    } else if (flight.status === FlightStatus.DIVERTED) {
      ruleCode = DetectionRuleCode.FLIGHT_DIVERTED;
      ruleLabel = 'Diverted Flight';
      dtype = DisruptionType.OTHER;
      reason = `Flight ${flight.flightNumber} status is DIVERTED.`;
    } else if (departureDelayMinutes >= thresholds.majorDelayThresholdMinutes) {
      ruleCode = DetectionRuleCode.DELAY_MAJOR;
      ruleLabel = 'Major Departure Delay';
      reason = `Flight ${flight.flightNumber} delay (${departureDelayMinutes} min) exceeded major threshold (${thresholds.majorDelayThresholdMinutes} min).`;
    } else if (departureDelayMinutes >= thresholds.significantDelayThresholdMinutes) {
      ruleCode = DetectionRuleCode.DELAY_SIGNIFICANT;
      ruleLabel = 'Significant Departure Delay';
      reason = `Flight ${flight.flightNumber} delay (${departureDelayMinutes} min) exceeded significant threshold (${thresholds.significantDelayThresholdMinutes} min).`;
    } else if (departureDelayMinutes >= thresholds.delayThresholdMinutes) {
      ruleCode = DetectionRuleCode.DELAY_MINOR;
      ruleLabel = 'Threshold Delay Exceeded';
      reason = `Flight ${flight.flightNumber} delay (${departureDelayMinutes} min) exceeded delay threshold (${thresholds.delayThresholdMinutes} min).`;
    }

    if (!ruleCode) continue;

    const severity = classifyDisruptionSeverity({
      flightStatus: flight.status,
      ruleCode,
      delayMinutes: departureDelayMinutes,
    });
    const key = `${flight.id}::${ruleCode}`;
    seenKeys.add(key);

    const existing = activeByKey.get(key);
    if (existing) {
      if (
        existing.severity !== severity ||
        existing.delayDurationMinutes !== departureDelayMinutes
      ) {
        existing.severity = severity;
        existing.delayDurationMinutes = departureDelayMinutes;
        existing.detectionReason = reason;
        existing.updatedAt = now;
        updated += 1;
      }
      continue;
    }

    const disruptionId = shortId('DIS-ENG');
    const dis: Disruption = {
      id: disruptionId,
      disruptionType: dtype,
      severity,
      affectedFlightIds: [flight.id],
      rootCause: ruleLabel,
      description: reason,
      status: DisruptionStatus.DETECTED,
      reportedAt: now,
      updatedAt: now,
      flightNumber: flight.flightNumber,
      originAirportId: flight.originAirportId,
      destinationAirportId: flight.destinationAirportId,
      delayDurationMinutes: departureDelayMinutes,
      detectionReason: reason,
      detectionRuleCode: ruleCode,
      detectedByEngine: true,
    };
    state.disruptions.unshift(dis);
    state.detectionHistory.unshift({
      id: shortId('DET-ENG'),
      ruleCode,
      ruleLabel,
      flightId: flight.id,
      flightNumber: flight.flightNumber,
      disruptionId,
      action: 'CREATED',
      detectionReason: reason,
      delayMinutes: departureDelayMinutes,
      timestamp: now,
    });
    created += 1;
  }

  for (const [key, existing] of activeByKey.entries()) {
    if (!seenKeys.has(key)) {
      existing.status = DisruptionStatus.RESOLVED;
      existing.updatedAt = now;
      resolved += 1;
    }
  }

  return {
    flightsScanned: state.flights.length,
    created,
    updated,
    resolved,
    timestamp: now,
  };
}

function getAgentCatalog() {
  return [
    {
      id: 'disruption-detection-agent',
      name: 'Disruption Detection Agent',
      description:
        'Evaluates flights against active delay/cancellation/diversion thresholds, syncs disruptions, and logs detection history.',
      configured: true,
      requiresParameters: false,
      sampleParameters: {},
    },
    {
      id: 'gemini-recovery-advisor',
      name: 'Gemini Recovery Advisor Agent',
      description: `Uses Gemini (${GEMINI_DISRUPTION_MODEL}) to analyze a flight disruption and return structured recovery actions.`,
      configured: isGeminiConfigured(),
      requiresParameters: true,
      sampleParameters: { disruptionId: 'DIS-6001' },
    },
    {
      id: 'notification-dispatch-agent',
      name: 'Notification Dispatch Agent',
      description:
        'Scans active CRITICAL and HIGH disruptions and dispatches unread operational notifications for any unalerted events.',
      configured: true,
      requiresParameters: false,
      sampleParameters: {},
    },
  ];
}

export function registerCommandCentreRoutes(app: Express): void {
  // Operational data endpoints (Express runtime mirror of Flask API)
  app.get('/api/dashboard/overview', (_req: Request, res: Response) => {
    res.json(buildOverviewSnapshot());
  });

  app.get('/api/dashboard/summary', (_req: Request, res: Response) => {
    const snap = buildOverviewSnapshot();
    res.json({
      ok: true,
      dataSource: snap.dataSource,
      counts: {
        ...snap.counts,
        detectionHistory: state.detectionHistory.length,
        notifications: state.notifications.length,
      },
      breakdowns: snap.breakdowns,
      recentOperationalHistory: snap.recentOperationalHistory,
    });
  });

  app.get('/api/health', (_req: Request, res: Response) => {
    const db = getDatabaseHealthSummary();
    const ok = db.connected;
    res.status(ok ? 200 : 503).json({
      ok,
      service: 'aeronexus-express',
      database: ok ? 'connected' : 'unavailable',
      migrations: {
        latestVersion: db.migrationVersion,
        appliedCount: db.appliedMigrationsCount,
      },
      counts: {
        airports: db.airportsCount,
        flights: db.flightsCount,
        gates: db.gatesCount,
        baggage: db.baggageCount,
        crew: db.crewCount,
        disruptions: db.disruptionsCount,
      },
      ...(db.error ? { error: db.error } : {}),
    });
  });

  app.get('/api/airports', (req: Request, res: Response) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const country = typeof req.query.country === 'string' ? req.query.country.trim() : '';
    const dbRows = listAirportsFromDb(search, country);
    if (dbRows) {
      res.json({ ok: true, dataSource: 'sqlite', items: dbRows });
      return;
    }
    let items = state.airports.slice().sort((a, b) => a.iataCode.localeCompare(b.iataCode));
    if (country) {
      const target = country.toLowerCase();
      items = items.filter((a) => a.country.toLowerCase() === target);
    }
    if (search) {
      const q = search.toLowerCase();
      items = items.filter(
        (a) =>
          a.id.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          a.iataCode.toLowerCase().includes(q) ||
          a.city.toLowerCase().includes(q) ||
          a.country.toLowerCase().includes(q)
      );
    }
    res.json({ ok: true, dataSource: activeDataSource, items });
  });

  app.get('/api/airports/:airportId', (req: Request, res: Response) => {
    const key = String(req.params.airportId ?? '').trim().toUpperCase();
    const airport =
      getAirportByIdFromDb(key) ??
      state.airports.find((a) => a.id.toUpperCase() === key || a.iataCode.toUpperCase() === key) ??
      null;
    if (!airport) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Airport not found.' });
      return;
    }
    const snap = buildOverviewSnapshot();
    const enriched = snap.airports.find((a) => a.id === airport.id);
    const linkedFlights = state.flights.filter(
      (f) => f.originAirportId === airport.id || f.destinationAirportId === airport.id
    );
    const linkedGates = state.gates.filter((g) => g.airportId === airport.id);
    const linkedCrewCount = initialDb.crew.filter((c) => c.baseAirportId === airport.id).length;
    res.json({
      ok: true,
      dataSource: activeDataSource,
      item: {
        ...airport,
        healthStatus: enriched?.healthStatus ?? 'NORMAL',
        flightCount: linkedFlights.length,
        gateCount: linkedGates.length,
        availableGates: enriched?.availableGates ?? 0,
        activeDisruptions: enriched?.activeDisruptions ?? 0,
        crewCount: linkedCrewCount,
      },
      flights: linkedFlights,
      gates: linkedGates,
    });
  });

  app.get('/api/flights', (req: Request, res: Response) => {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    const originFilter =
      typeof req.query.originAirportId === 'string' ? req.query.originAirportId.trim().toUpperCase() : '';
    const destFilter =
      typeof req.query.destinationAirportId === 'string'
        ? req.query.destinationAirportId.trim().toUpperCase()
        : '';
    const airportFilter =
      typeof req.query.airportId === 'string' ? req.query.airportId.trim().toUpperCase() : '';

    let items = state.flights;
    if (statusFilter) {
      items = items.filter((f) => f.status === statusFilter);
    }
    if (originFilter) {
      items = items.filter((f) => f.originAirportId.toUpperCase() === originFilter);
    }
    if (destFilter) {
      items = items.filter((f) => f.destinationAirportId.toUpperCase() === destFilter);
    }
    if (airportFilter) {
      items = items.filter(
        (f) =>
          f.originAirportId.toUpperCase() === airportFilter ||
          f.destinationAirportId.toUpperCase() === airportFilter
      );
    }
    res.json({ ok: true, dataSource: activeDataSource, items });
  });

  app.get('/api/gates', (_req: Request, res: Response) => {
    res.json({ ok: true, dataSource: 'express-runtime', items: state.gates });
  });

  app.get('/api/disruptions', (req: Request, res: Response) => {
    const sevFilter = typeof req.query.severity === 'string' ? req.query.severity.toUpperCase() : '';
    const items = sevFilter
      ? state.disruptions.filter((d) => d.severity === sevFilter)
      : state.disruptions;
    res.json({ ok: true, dataSource: 'express-runtime', items });
  });

  app.get('/api/recovery-plans', (_req: Request, res: Response) => {
    res.json({ ok: true, dataSource: 'express-runtime', items: state.recoveryPlans });
  });

  app.get('/api/operational-history', (_req: Request, res: Response) => {
    res.json({ ok: true, dataSource: 'express-runtime', items: state.operationalHistory });
  });

  app.get('/api/reports/analytics', (req: Request, res: Response) => {
    const rawAirportId =
      typeof req.query.airportId === 'string' ? req.query.airportId.trim().toUpperCase() : '';
    const rawDateFrom = typeof req.query.dateFrom === 'string' ? req.query.dateFrom.trim() : '';
    const rawDateTo = typeof req.query.dateTo === 'string' ? req.query.dateTo.trim() : '';

    if (rawAirportId && !state.airports.some((a) => a.id === rawAirportId)) {
      res.status(404).json({
        ok: false,
        code: 'NOT_FOUND',
        error: `Airport '${rawAirportId}' not found.`,
      });
      return;
    }

    const parseBound = (raw: string, endOfDay: boolean): number | null | 'INVALID' => {
      if (!raw) return null;
      const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw)
        ? `${raw}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}Z`
        : raw;
      const ms = Date.parse(normalized);
      return Number.isFinite(ms) ? ms : 'INVALID';
    };

    const dateFromMs = parseBound(rawDateFrom, false);
    const dateToMs = parseBound(rawDateTo, true);
    if (dateFromMs === 'INVALID') {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'dateFrom must be a valid ISO date (YYYY-MM-DD or ISO-8601 timestamp).',
      });
      return;
    }
    if (dateToMs === 'INVALID') {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'dateTo must be a valid ISO date (YYYY-MM-DD or ISO-8601 timestamp).',
      });
      return;
    }
    if (dateFromMs !== null && dateToMs !== null && dateFromMs > dateToMs) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'dateFrom cannot be later than dateTo.',
      });
      return;
    }

    const inDateRange = (iso: string | null | undefined): boolean => {
      if (dateFromMs === null && dateToMs === null) return true;
      if (!iso) return false;
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms)) return false;
      if (dateFromMs !== null && ms < dateFromMs) return false;
      if (dateToMs !== null && ms > dateToMs) return false;
      return true;
    };

    const filteredFlights = state.flights.filter((f) => {
      if (
        rawAirportId &&
        f.originAirportId !== rawAirportId &&
        f.destinationAirportId !== rawAirportId
      ) {
        return false;
      }
      return inDateRange(f.scheduledDepartureTime);
    });
    const filteredFlightIds = new Set(filteredFlights.map((f) => f.id));

    const delayedFlights = filteredFlights.filter((f) => f.status === FlightStatus.DELAYED);
    const cancelledFlights = filteredFlights.filter((f) => f.status === FlightStatus.CANCELLED);
    const divertedFlights = filteredFlights.filter((f) => f.status === FlightStatus.DIVERTED);
    const onTimeCount = filteredFlights.filter(
      (f) =>
        f.status !== FlightStatus.DELAYED &&
        f.status !== FlightStatus.CANCELLED &&
        f.status !== FlightStatus.DIVERTED
    ).length;
    const onTimeRatePct =
      filteredFlights.length > 0
        ? Math.round((onTimeCount / filteredFlights.length) * 1000) / 10
        : 0;
    const delaySamples = filteredFlights.map(
      (f) => Math.max(0, computeFlightDelayMinutes(f).effectiveDelayMinutes)
    );
    const avgDelayMinutes =
      delaySamples.length > 0
        ? Math.round((delaySamples.reduce((a, b) => a + b, 0) / delaySamples.length) * 10) / 10
        : 0;

    const filteredDisruptions = state.disruptions.filter((d) => {
      if (rawAirportId) {
        const matchesAirport =
          d.originAirportId === rawAirportId ||
          d.destinationAirportId === rawAirportId ||
          d.affectedFlightIds.some((fid) => filteredFlightIds.has(fid));
        if (!matchesAirport) return false;
      }
      return inDateRange(d.reportedAt);
    });
    const filteredDisruptionIds = new Set(filteredDisruptions.map((d) => d.id));
    const activeDisruptionsCount = filteredDisruptions.filter(
      (d) => d.status !== DisruptionStatus.RESOLVED
    ).length;
    const resolvedDisruptionsCount = filteredDisruptions.filter(
      (d) => d.status === DisruptionStatus.RESOLVED
    ).length;

    const filteredGates = state.gates.filter((g) => !rawAirportId || g.airportId === rawAirportId);
    const filteredBaggage = initialDb.baggage.filter(
      (b) => !rawAirportId || filteredFlightIds.has(b.flightId)
    );
    const filteredCrew = initialDb.crew.filter(
      (c) => !rawAirportId || !c.assignedFlightId || filteredFlightIds.has(c.assignedFlightId)
    );

    const filteredPlans = state.recoveryPlans.filter((p) => {
      if (rawAirportId && !filteredDisruptionIds.has(p.disruptionId)) return false;
      return inDateRange(p.createdAt);
    });
    const completedPlans = filteredPlans.filter((p) => p.status === 'COMPLETED').length;
    const inProgressPlans = filteredPlans.filter((p) => p.status === 'IN_PROGRESS').length;
    const pendingPlans = filteredPlans.filter((p) => p.status === 'PENDING').length;
    const completionRatePct =
      filteredPlans.length > 0
        ? Math.round((completedPlans / filteredPlans.length) * 1000) / 10
        : 0;

    const pipelineMetrics = getPipelineRunMetrics(dateFromMs, dateToMs);

    const airportList = rawAirportId
      ? state.airports.filter((a) => a.id === rawAirportId)
      : state.airports.slice().sort((a, b) => a.iataCode.localeCompare(b.iataCode));

    const airportPerformance = airportList.map((apt) => {
      const departures = filteredFlights.filter((f) => f.originAirportId === apt.id).length;
      const arrivals = filteredFlights.filter((f) => f.destinationAirportId === apt.id).length;
      const aptFlights = filteredFlights.filter(
        (f) => f.originAirportId === apt.id || f.destinationAirportId === apt.id
      );
      const aptDelayed = aptFlights.filter((f) => f.status === FlightStatus.DELAYED).length;
      const aptCancelDivert = aptFlights.filter(
        (f) => f.status === FlightStatus.CANCELLED || f.status === FlightStatus.DIVERTED
      ).length;
      const aptGates = state.gates.filter((g) => g.airportId === apt.id);
      const availableGates = aptGates.filter((g) => g.status === GateStatus.AVAILABLE).length;
      const maintenanceOrClosedGates = aptGates.filter(
        (g) => g.status === GateStatus.MAINTENANCE || g.status === GateStatus.CLOSED
      ).length;
      const aptFlightIdSet = new Set(aptFlights.map((f) => f.id));
      const aptActiveDis = filteredDisruptions.filter(
        (d) =>
          d.status !== DisruptionStatus.RESOLVED &&
          (d.originAirportId === apt.id ||
            d.destinationAirportId === apt.id ||
            d.affectedFlightIds.some((fid) => aptFlightIdSet.has(fid)))
      );

      let healthStatus: 'NORMAL' | 'DELAYED' | 'DISRUPTED' | 'CRITICAL' = 'NORMAL';
      if (
        aptCancelDivert > 0 ||
        aptActiveDis.some((d) => d.severity === DisruptionSeverity.CRITICAL)
      ) {
        healthStatus = 'CRITICAL';
      } else if (aptActiveDis.length > 0 || maintenanceOrClosedGates > 0) {
        healthStatus = 'DISRUPTED';
      } else if (aptDelayed > 0) {
        healthStatus = 'DELAYED';
      }

      return {
        airportId: apt.id,
        iataCode: apt.iataCode,
        name: apt.name,
        city: apt.city,
        departures,
        arrivals,
        totalFlights: aptFlights.length,
        delayed: aptDelayed,
        cancelledOrDiverted: aptCancelDivert,
        availableGates,
        gateCount: aptGates.length,
        activeDisruptions: aptActiveDis.length,
        healthStatus,
      };
    });

    const baggageByStatus = countByKey(filteredBaggage, (b) => b.status);
    const crewByStatus = countByKey(filteredCrew, (c) => c.status);

    res.json({
      ok: true,
      dataSource: 'express-runtime',
      generatedAt: nowIso(),
      filters: {
        airportId: rawAirportId || null,
        dateFrom: rawDateFrom || null,
        dateTo: rawDateTo || null,
      },
      flightPerformance: {
        total: filteredFlights.length,
        onTimeCount,
        onTimeRatePct,
        delayed: delayedFlights.length,
        cancelled: cancelledFlights.length,
        diverted: divertedFlights.length,
        avgDelayMinutes,
      },
      airportPerformance,
      disruptionSummary: {
        total: filteredDisruptions.length,
        active: activeDisruptionsCount,
        resolved: resolvedDisruptionsCount,
        bySeverity: countByKey(filteredDisruptions, (d) => d.severity),
        byStatus: countByKey(filteredDisruptions, (d) => d.status),
        byType: countByKey(filteredDisruptions, (d) => d.disruptionType),
      },
      baggageSummary: {
        total: filteredBaggage.length,
        delayedOrLost: (baggageByStatus.DELAYED ?? 0) + (baggageByStatus.LOST ?? 0),
        byStatus: baggageByStatus,
      },
      crewSummary: {
        total: filteredCrew.length,
        available: (crewByStatus.ACTIVE ?? 0) + (crewByStatus.STANDBY ?? 0),
        byStatus: crewByStatus,
      },
      recoveryPerformance: {
        totalPlans: filteredPlans.length,
        completed: completedPlans,
        inProgress: inProgressPlans,
        pending: pendingPlans,
        completionRatePct,
        pipelineRunsCount: pipelineMetrics.pipelineRunsCount,
        avgPipelineDurationMs: pipelineMetrics.avgPipelineDurationMs,
      },
      breakdowns: {
        flightsByStatus: countByKey(filteredFlights, (f) => f.status),
        gatesByStatus: countByKey(filteredGates, (g) => g.status),
        baggageByStatus,
        crewByStatus,
        disruptionsByStatus: countByKey(filteredDisruptions, (d) => d.status),
        disruptionsBySeverity: countByKey(filteredDisruptions, (d) => d.severity),
        disruptionsByType: countByKey(filteredDisruptions, (d) => d.disruptionType),
        recoveryPlansByStatus: countByKey(filteredPlans, (r) => r.status),
      },
    });
  });

  // Simulation management
  app.get('/api/simulations', (_req: Request, res: Response) => {
    const items = state.detectionHistory.filter(
      (h) => h.ruleCode === DetectionRuleCode.MANUAL_SIMULATION
    );
    res.json({
      ok: true,
      backend: 'express',
      scenarios: Object.keys(SIMULATION_SCENARIOS),
      items,
    });
  });

  app.post('/api/simulations/trigger', (req: Request, res: Response) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_JSON',
        error: 'Request body must be a JSON object.',
      });
      return;
    }

    const rawScenario = String(body.scenario ?? '').trim().toUpperCase();
    if (!(rawScenario in SIMULATION_SCENARIOS)) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: `scenario must be one of: ${Object.keys(SIMULATION_SCENARIOS).join(', ')}.`,
      });
      return;
    }
    const scenario = rawScenario as SimulationScenario;
    const spec = SIMULATION_SCENARIOS[scenario];

    const rawAirportId = String(body.airportId ?? '').trim().toUpperCase();
    const selectedAirport = rawAirportId
      ? state.airports.find((a) => a.id === rawAirportId) ?? null
      : null;
    if (rawAirportId && !selectedAirport) {
      res.status(404).json({
        ok: false,
        code: 'NOT_FOUND',
        error: `Airport '${rawAirportId}' not found.`,
      });
      return;
    }

    const flightId = String(body.flightId ?? '').trim().toUpperCase();
    let flight = flightId ? state.flights.find((f) => f.id === flightId) ?? null : null;
    if (flightId && !flight) {
      res.status(404).json({
        ok: false,
        code: 'NOT_FOUND',
        error: `Flight '${flightId}' not found.`,
      });
      return;
    }

    if (scenario === 'AIRPORT_DISRUPTION') {
      const targetAirportId = selectedAirport?.id ?? flight?.originAirportId ?? '';
      if (!targetAirportId) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'airportId or flightId is required for AIRPORT_DISRUPTION.',
        });
        return;
      }
      if (!flight) {
        flight =
          state.flights.find(
            (f) => f.originAirportId === targetAirportId || f.destinationAirportId === targetAirportId
          ) ?? null;
      }
      if (!flight) {
        res.status(404).json({
          ok: false,
          code: 'NOT_FOUND',
          error: `No flights found for airport '${targetAirportId}'.`,
        });
        return;
      }
    } else if (!flight) {
      res.status(404).json({
        ok: false,
        code: 'NOT_FOUND',
        error: 'flightId is required.',
      });
      return;
    }

    let delayMinutes = spec.defaultDelay;
    if (body.delayMinutes !== undefined && body.delayMinutes !== null && body.delayMinutes !== '') {
      const parsedDelay = Number(body.delayMinutes);
      if (!Number.isInteger(parsedDelay) || parsedDelay < 0 || parsedDelay > 1440) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'delayMinutes must be an integer between 0 and 1440.',
        });
        return;
      }
      delayMinutes = parsedDelay;
    }

    let disruptionType: DisruptionType = spec.disruptionType;
    if (body.disruptionType !== undefined) {
      const rawType = String(body.disruptionType).trim().toUpperCase();
      if (!Object.values(DisruptionType).includes(rawType as DisruptionType)) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: `disruptionType must be one of: ${Object.values(DisruptionType).join(', ')}.`,
        });
        return;
      }
      disruptionType = rawType as DisruptionType;
    }

    let reason = spec.defaultReason;
    if (body.reason !== undefined && String(body.reason).trim()) {
      const trimmed = String(body.reason).trim();
      if (trimmed.length < 5 || trimmed.length > 500) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'reason must be between 5 and 500 characters.',
        });
        return;
      }
      reason = trimmed;
    }

    let affectedGate: Gate | null = null;
    if (body.gateId !== undefined && String(body.gateId).trim()) {
      const gateId = String(body.gateId).trim().toUpperCase();
      const foundGate = state.gates.find((g) => g.id === gateId);
      if (!foundGate) {
        res.status(404).json({
          ok: false,
          code: 'NOT_FOUND',
          error: `Gate '${gateId}' not found.`,
        });
        return;
      }
      affectedGate = foundGate;
    }

    const now = nowIso();
    let affectedFlights: Flight[] = [flight];
    let targetAirportCode: string | null = null;

    if (scenario === 'CANCEL_FLIGHT') {
      flight.status = FlightStatus.CANCELLED;
    } else if (scenario === 'DIVERT_FLIGHT') {
      flight.status = FlightStatus.DIVERTED;
    } else if ((scenario === 'DELAY_SPIKE' || scenario === 'WEATHER_HOLD') && delayMinutes > 0) {
      flight.status = FlightStatus.DELAYED;
      const depMs = Date.parse(flight.scheduledDepartureTime);
      const arrMs = Date.parse(flight.scheduledArrivalTime);
      if (Number.isFinite(depMs)) {
        flight.estimatedDepartureTime = new Date(depMs + delayMinutes * 60000).toISOString();
      }
      if (Number.isFinite(arrMs)) {
        flight.estimatedArrivalTime = new Date(arrMs + delayMinutes * 60000).toISOString();
      }
    } else if (scenario === 'GATE_OUTAGE') {
      if (!affectedGate) {
        affectedGate = state.gates.find((g) => g.airportId === flight!.originAirportId) ?? null;
      }
      if (affectedGate) {
        affectedGate.status = GateStatus.MAINTENANCE;
        affectedGate.updatedAt = now;
      }
      if (
        delayMinutes > 0 &&
        flight.status !== FlightStatus.CANCELLED &&
        flight.status !== FlightStatus.DIVERTED
      ) {
        flight.status = FlightStatus.DELAYED;
        const depMs = Date.parse(flight.scheduledDepartureTime);
        const arrMs = Date.parse(flight.scheduledArrivalTime);
        if (Number.isFinite(depMs)) {
          flight.estimatedDepartureTime = new Date(depMs + delayMinutes * 60000).toISOString();
        }
        if (Number.isFinite(arrMs)) {
          flight.estimatedArrivalTime = new Date(arrMs + delayMinutes * 60000).toISOString();
        }
      }
    } else if (scenario === 'AIRPORT_DISRUPTION') {
      const targetAirportId = selectedAirport?.id ?? flight.originAirportId;
      const aptObj = state.airports.find((a) => a.id === targetAirportId);
      targetAirportCode = aptObj?.iataCode ?? targetAirportId;
      affectedFlights = state.flights.filter(
        (f) => f.originAirportId === targetAirportId || f.destinationAirportId === targetAirportId
      );
      if (delayMinutes > 0) {
        for (const af of affectedFlights) {
          if (af.status !== FlightStatus.CANCELLED && af.status !== FlightStatus.DIVERTED) {
            af.status = FlightStatus.DELAYED;
            const depMs = Date.parse(af.scheduledDepartureTime);
            const arrMs = Date.parse(af.scheduledArrivalTime);
            if (Number.isFinite(depMs)) {
              af.estimatedDepartureTime = new Date(depMs + delayMinutes * 60000).toISOString();
            }
            if (Number.isFinite(arrMs)) {
              af.estimatedArrivalTime = new Date(arrMs + delayMinutes * 60000).toISOString();
            }
          }
        }
      }
    }

    let severity: DisruptionSeverity;
    if (body.severity !== undefined && body.severity !== null && String(body.severity).trim() !== '') {
      const rawSev = String(body.severity).trim().toUpperCase();
      if (!Object.values(DisruptionSeverity).includes(rawSev as DisruptionSeverity)) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: `severity must be one of: ${Object.values(DisruptionSeverity).join(', ')}.`,
        });
        return;
      }
      severity = rawSev as DisruptionSeverity;
    } else if (scenario === 'AIRPORT_DISRUPTION') {
      severity =
        delayMinutes >= 90 || affectedFlights.length >= 3
          ? DisruptionSeverity.CRITICAL
          : DisruptionSeverity.HIGH;
    } else {
      severity = classifyDisruptionSeverity({
        flightStatus: flight.status,
        delayMinutes,
      });
    }

    const simId = shortId('SIM');
    const disruptionId = shortId('DIS-SIM');
    const affectedIds = affectedFlights.map((f) => f.id);
    const labelTarget =
      scenario === 'AIRPORT_DISRUPTION'
        ? `airport ${targetAirportCode} (${affectedFlights.length} flight${affectedFlights.length === 1 ? '' : 's'})`
        : `flight ${flight.flightNumber}`;
    const disruption: Disruption = {
      id: disruptionId,
      disruptionType,
      severity,
      affectedFlightIds: affectedIds,
      rootCause: `[${scenario}] ${reason}`.slice(0, 160),
      description: reason,
      status: DisruptionStatus.ACTIVE,
      reportedAt: now,
      updatedAt: now,
      flightNumber:
        scenario === 'AIRPORT_DISRUPTION' ? `${targetAirportCode} HUB` : flight.flightNumber,
      originAirportId:
        scenario === 'AIRPORT_DISRUPTION'
          ? selectedAirport?.id ?? flight.originAirportId
          : flight.originAirportId,
      destinationAirportId: flight.destinationAirportId,
      delayDurationMinutes: delayMinutes,
      detectionReason: `Triggered simulation ${simId} (${scenario}) on ${labelTarget}: ${reason}`,
      detectionRuleCode: DetectionRuleCode.MANUAL_SIMULATION,
      detectedByEngine: false,
    };

    const historyEntry: DetectionHistoryEntry = {
      id: shortId('DET-SIM'),
      ruleCode: DetectionRuleCode.MANUAL_SIMULATION,
      ruleLabel: `Simulation: ${scenario}`,
      flightId: flight.id,
      flightNumber:
        scenario === 'AIRPORT_DISRUPTION' ? `${targetAirportCode} HUB` : flight.flightNumber,
      disruptionId,
      action: 'MANUAL_SIMULATED',
      detectionReason: `${simId} (${labelTarget}) - ${reason}`,
      delayMinutes,
      timestamp: now,
    };

    const notification: NotificationRecord = {
      id: shortId('NTF'),
      title: `Simulation triggered: ${scenario} on ${labelTarget}`,
      message: `${reason} (Severity: ${severity}, delay: ${delayMinutes} min).`,
      severity: mapDisruptionToNotificationSeverity(severity),
      category: 'SIMULATION',
      status: 'UNREAD',
      relatedEntityType: 'disruption',
      relatedEntityId: disruptionId,
      createdAt: now,
      readAt: null,
    };

    state.disruptions.unshift(disruption);
    state.detectionHistory.unshift(historyEntry);
    state.notifications.unshift(notification);
    state.operationalHistory.unshift({
      id: shortId('HIS'),
      disruptionId,
      flightId: flight.id,
      eventDescription: `Simulation ${simId} (${scenario}) triggered for ${labelTarget}.`,
      actionTaken: reason,
      previousStatus: null,
      newStatus: DisruptionStatus.ACTIVE,
      timestamp: now,
    });

    res.status(201).json({
      ok: true,
      backend: 'express',
      simulationId: simId,
      scenario,
      status: 'COMPLETED',
      summary: `Simulated ${scenario} for ${labelTarget} (${severity}).`,
      affectedFlight: flight,
      affectedFlights,
      affectedGate,
      disruption,
      notification,
      historyEntry,
      timestamp: now,
    });
  });

  // AI agent execution
  app.get('/api/agents', (_req: Request, res: Response) => {
    res.json({ ok: true, backend: 'express', agents: getAgentCatalog() });
  });

  app.post('/api/agents/execute', async (req: Request, res: Response) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_JSON',
        error: 'Request body must be a JSON object.',
      });
      return;
    }

    const agentId = String(body.agentId ?? '').trim().toLowerCase();
    const params = body.parameters ?? {};
    if (!params || typeof params !== 'object' || Array.isArray(params)) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'parameters must be a JSON object.',
      });
      return;
    }

    const executionId = shortId('AGT');
    const executedAt = nowIso();

    if (agentId === 'disruption-detection-agent') {
      const summary = executeExpressDetectionScan();
      let notification: NotificationRecord | null = null;
      if (summary.created > 0) {
        notification = {
          id: shortId('NTF'),
          title: `Detection agent flagged ${summary.created} new disruption(s)`,
          message: `Scanned ${summary.flightsScanned} flights: ${summary.created} created, ${summary.updated} updated, ${summary.resolved} resolved.`,
          severity: 'HIGH',
          category: 'AGENT',
          status: 'UNREAD',
          relatedEntityType: 'agent',
          relatedEntityId: executionId,
          createdAt: executedAt,
          readAt: null,
        };
        state.notifications.unshift(notification);
      }

      res.json({
        ok: true,
        backend: 'express',
        executionId,
        agentId,
        status: 'COMPLETED',
        result: { summary, notification },
        executedAt,
      });
      return;
    }

    if (agentId === 'notification-dispatch-agent') {
      const activeHigh = state.disruptions.filter(
        (d) =>
          d.status !== DisruptionStatus.RESOLVED &&
          (d.severity === DisruptionSeverity.CRITICAL || d.severity === DisruptionSeverity.HIGH)
      );
      const existingUnreadIds = new Set(
        state.notifications
          .filter(
            (n) =>
              n.relatedEntityType === 'disruption' &&
              n.status === 'UNREAD' &&
              n.relatedEntityId !== null
          )
          .map((n) => n.relatedEntityId as string)
      );

      const dispatched: NotificationRecord[] = [];
      for (const dis of activeHigh) {
        if (existingUnreadIds.has(dis.id)) continue;
        const notif: NotificationRecord = {
          id: shortId('NTF'),
          title: `${dis.severity} disruption alert: ${dis.id}`,
          message: `${dis.rootCause} (Status: ${dis.status}).`,
          severity: mapDisruptionToNotificationSeverity(dis.severity),
          category: 'AGENT',
          status: 'UNREAD',
          relatedEntityType: 'disruption',
          relatedEntityId: dis.id,
          createdAt: executedAt,
          readAt: null,
        };
        state.notifications.unshift(notif);
        dispatched.push(notif);
      }

      res.json({
        ok: true,
        backend: 'express',
        executionId,
        agentId,
        status: 'COMPLETED',
        result: {
          evaluatedDisruptions: activeHigh.length,
          dispatchedCount: dispatched.length,
          notifications: dispatched,
        },
        executedAt,
      });
      return;
    }

    if (agentId === 'gemini-recovery-advisor') {
      let aiPayload: Record<string, unknown> = { ...(params as Record<string, unknown>) };
      const disId = String(aiPayload.disruptionId ?? '').trim().toUpperCase();
      if (
        disId &&
        (!aiPayload.disruptionType ||
          !aiPayload.severity ||
          !aiPayload.rootCause ||
          !aiPayload.description)
      ) {
        const dis = state.disruptions.find((d) => d.id === disId);
        if (!dis) {
          res.status(404).json({
            ok: false,
            code: 'NOT_FOUND',
            error: `Disruption '${disId}' not found.`,
          });
          return;
        }
        const affectedFlights = dis.affectedFlightIds.map((fid) => {
          const fl = state.flights.find((f) => f.id === fid);
          return fl
            ? `${fl.flightNumber} (${fl.originAirportId}->${fl.destinationAirportId})`
            : fid;
        });
        aiPayload = {
          disruptionId: dis.id,
          disruptionType: dis.disruptionType,
          severity: dis.severity,
          rootCause: dis.rootCause,
          description: dis.description,
          delayDurationMinutes: dis.delayDurationMinutes ?? null,
          affectedFlights,
        };
      }

      try {
        const result = await analyzeDisruptionWithGemini(aiPayload);
        res.json({
          ok: true,
          backend: 'express',
          executionId,
          agentId,
          status: 'COMPLETED',
          model: result.model,
          result: result.analysis,
          executedAt,
        });
      } catch (error) {
        if (error instanceof DisruptionAiError) {
          res.status(error.statusCode).json({
            ok: false,
            code: error.code,
            error: error.message,
          });
          return;
        }
        res.status(500).json({
          ok: false,
          code: 'INTERNAL_ERROR',
          error: 'Unexpected error while executing Gemini Recovery Advisor agent.',
        });
      }
      return;
    }

    res.status(400).json({
      ok: false,
      code: 'VALIDATION_ERROR',
      error: `agentId must be one of: ${getAgentCatalog().map((a) => a.id).join(', ')}.`,
    });
  });

  // Notifications CRUD
  app.get('/api/notifications', (req: Request, res: Response) => {
    let items = state.notifications.slice();

    if (typeof req.query.status === 'string' && req.query.status.trim()) {
      const st = req.query.status.trim().toUpperCase() as NotificationStatus;
      if (!VALID_NOTIFICATION_STATUSES.has(st)) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'status must be one of: UNREAD, READ, ACKNOWLEDGED.',
        });
        return;
      }
      items = items.filter((n) => n.status === st);
    }

    if (typeof req.query.severity === 'string' && req.query.severity.trim()) {
      const sev = req.query.severity.trim().toUpperCase() as NotificationSeverity;
      if (!VALID_NOTIFICATION_SEVERITIES.has(sev)) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'severity must be one of: INFO, WARNING, HIGH, CRITICAL.',
        });
        return;
      }
      items = items.filter((n) => n.severity === sev);
    }

    if (typeof req.query.category === 'string' && req.query.category.trim()) {
      const cat = req.query.category.trim().toUpperCase() as NotificationCategory;
      if (!VALID_NOTIFICATION_CATEGORIES.has(cat)) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'category must be one of: DISRUPTION, SIMULATION, AGENT, RECOVERY, SYSTEM.',
        });
        return;
      }
      items = items.filter((n) => n.category === cat);
    }

    items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    let limit = 50;
    if (req.query.limit !== undefined) {
      const parsed = Number(req.query.limit);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > 200) {
        res.status(400).json({
          ok: false,
          code: 'VALIDATION_ERROR',
          error: 'limit must be an integer between 1 and 200.',
        });
        return;
      }
      limit = parsed;
    }

    res.json({
      ok: true,
      dataSource: 'express-runtime',
      items: items.slice(0, limit),
      unreadCount: unreadCount(),
      totalCount: items.length,
    });
  });

  app.post('/api/notifications', (req: Request, res: Response) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_JSON',
        error: 'Request body must be a JSON object.',
      });
      return;
    }

    const title = String(body.title ?? '').trim();
    const message = String(body.message ?? '').trim();
    if (title.length < 3 || title.length > 160) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'title must be between 3 and 160 characters.',
      });
      return;
    }
    if (message.length < 5 || message.length > 1000) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'message must be between 5 and 1000 characters.',
      });
      return;
    }

    const severity = (
      body.severity !== undefined ? String(body.severity).trim().toUpperCase() : 'INFO'
    ) as NotificationSeverity;
    if (!VALID_NOTIFICATION_SEVERITIES.has(severity)) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'severity must be one of: INFO, WARNING, HIGH, CRITICAL.',
      });
      return;
    }

    const category = (
      body.category !== undefined ? String(body.category).trim().toUpperCase() : 'SYSTEM'
    ) as NotificationCategory;
    if (!VALID_NOTIFICATION_CATEGORIES.has(category)) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'category must be one of: DISRUPTION, SIMULATION, AGENT, RECOVERY, SYSTEM.',
      });
      return;
    }

    const record: NotificationRecord = {
      id: shortId('NTF'),
      title,
      message,
      severity,
      category,
      status: 'UNREAD',
      relatedEntityType:
        typeof body.relatedEntityType === 'string' && body.relatedEntityType.trim()
          ? body.relatedEntityType.trim().slice(0, 40)
          : null,
      relatedEntityId:
        typeof body.relatedEntityId === 'string' && body.relatedEntityId.trim()
          ? body.relatedEntityId.trim().slice(0, 40)
          : null,
      createdAt: nowIso(),
      readAt: null,
    };
    state.notifications.unshift(record);
    res.status(201).json({
      ok: true,
      dataSource: 'express-runtime',
      item: record,
      unreadCount: unreadCount(),
    });
  });

  app.post('/api/notifications/mark-all-read', (_req: Request, res: Response) => {
    const now = nowIso();
    let updatedCount = 0;
    for (const item of state.notifications) {
      if (item.status === 'UNREAD') {
        item.status = 'READ';
        item.readAt = now;
        updatedCount += 1;
      }
    }
    res.json({ ok: true, updatedCount, unreadCount: 0 });
  });

  app.patch('/api/notifications/:id', (req: Request, res: Response) => {
    const id = String(req.params.id ?? '').trim().toUpperCase();
    const item = state.notifications.find((n) => n.id === id);
    if (!item) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Notification not found.' });
      return;
    }
    const status = String(req.body?.status ?? '').trim().toUpperCase() as NotificationStatus;
    if (!VALID_NOTIFICATION_STATUSES.has(status)) {
      res.status(400).json({
        ok: false,
        code: 'VALIDATION_ERROR',
        error: 'status must be one of: UNREAD, READ, ACKNOWLEDGED.',
      });
      return;
    }
    item.status = status;
    item.readAt = status === 'UNREAD' ? null : item.readAt ?? nowIso();
    res.json({ ok: true, item, unreadCount: unreadCount() });
  });

  app.delete('/api/notifications/:id', (req: Request, res: Response) => {
    const id = String(req.params.id ?? '').trim().toUpperCase();
    const idx = state.notifications.findIndex((n) => n.id === id);
    if (idx === -1) {
      res.status(404).json({ ok: false, code: 'NOT_FOUND', error: 'Notification not found.' });
      return;
    }
    state.notifications.splice(idx, 1);
    res.json({ ok: true, deleted: true, unreadCount: unreadCount() });
  });
}
