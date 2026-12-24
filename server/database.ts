import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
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
} from '../src/db/models.ts';
import { createSeedState } from '../src/db/seed.ts';
import type { NotificationRecord } from './commandCentre.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_ROOT = path.resolve(__dirname, '..');
const BACKEND_DIR = path.join(PROJECT_ROOT, 'backend');
const DEFAULT_SQLITE_PATH = path.join(BACKEND_DIR, 'instance', 'aeronexus.db');
const MIGRATIONS_DIR = path.join(BACKEND_DIR, 'migrations_sql');

export interface DatabaseHealthSummary {
  connected: boolean;
  engine: 'sqlite' | 'external' | 'unavailable';
  migrationVersion: string | null;
  appliedMigrationsCount: number;
  airportsCount: number;
  flightsCount: number;
  gatesCount: number;
  baggageCount: number;
  crewCount: number;
  disruptionsCount: number;
  error: string | null;
}

export interface HydratedDbSnapshot {
  airports: Airport[];
  flights: Flight[];
  passengers: Passenger[];
  bookings: Booking[];
  gates: Gate[];
  baggage: Baggage[];
  crew: Crew[];
  disruptions: Disruption[];
  recoveryPlans: RecoveryPlan[];
  operationalHistory: OperationalHistory[];
  notifications: NotificationRecord[];
}

let dbInstance: DatabaseSync | null = null;
let initError: string | null = null;
let migrationVersion: string | null = null;
let appliedMigrationsCount = 0;

function resolveSqlitePath(): { mode: 'sqlite' | 'external' | 'error'; sqlitePath: string | null; message?: string } {
  const raw = (process.env.DATABASE_URL ?? '').trim();
  if (!raw) {
    return { mode: 'sqlite', sqlitePath: DEFAULT_SQLITE_PATH };
  }

  const lowered = raw.toLowerCase();
  if (lowered.startsWith('postgres://') || lowered.startsWith('postgresql')) {
    return {
      mode: 'external',
      sqlitePath: null,
      message: 'External PostgreSQL DATABASE_URL detected; use the Flask backend for direct PostgreSQL access.',
    };
  }

  if (!lowered.startsWith('sqlite:')) {
    const scheme = raw.split(':', 1)[0] || 'unknown';
    return {
      mode: 'error',
      sqlitePath: null,
      message: `Unsupported DATABASE_URL scheme '${scheme}'. Expected sqlite:///... or postgresql://...`,
    };
  }

  if (raw === 'sqlite:///:memory:' || raw === 'sqlite://') {
    return { mode: 'sqlite', sqlitePath: ':memory:' };
  }

  if (raw.startsWith('sqlite:////')) {
    return { mode: 'sqlite', sqlitePath: `/${raw.slice('sqlite:////'.length)}` };
  }

  if (raw.startsWith('sqlite:///')) {
    const relOrAbs = raw.slice('sqlite:///'.length);
    const resolved = path.isAbsolute(relOrAbs) ? relOrAbs : path.resolve(BACKEND_DIR, relOrAbs);
    return { mode: 'sqlite', sqlitePath: resolved };
  }

  return {
    mode: 'error',
    sqlitePath: null,
    message: 'Invalid SQLite DATABASE_URL format. Use sqlite:///path/to/aeronexus.db.',
  };
}

function applyMigrations(db: DatabaseSync): void {
  if (!fs.existsSync(MIGRATIONS_DIR)) {
    throw new Error('SQL migrations directory (backend/migrations_sql) is missing.');
  }

  const files = fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  if (files.length === 0) {
    throw new Error('No SQL migration files found in backend/migrations_sql.');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version VARCHAR(64) NOT NULL PRIMARY KEY,
      name VARCHAR(160) NOT NULL,
      checksum VARCHAR(64) NOT NULL,
      applied_at DATETIME NOT NULL
    )
  `);

  const appliedRows = db.prepare('SELECT version FROM schema_migrations').all() as Array<{ version: string }>;
  const appliedSet = new Set(appliedRows.map((r) => r.version));

  const insertMigration = db.prepare(
    'INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)'
  );

  for (const file of files) {
    const version = file.split('_', 1)[0];
    if (appliedSet.has(version)) {
      continue;
    }
    const sqlText = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const checksum = crypto.createHash('sha256').update(sqlText, 'utf8').digest('hex');

    db.exec('BEGIN');
    try {
      db.exec(sqlText);
      insertMigration.run(version, file, checksum, new Date().toISOString());
      db.exec('COMMIT');
      appliedSet.add(version);
    } catch (err) {
      db.exec('ROLLBACK');
      const reason = err instanceof Error ? err.message : 'Unknown migration error';
      throw new Error(`Migration '${file}' failed: ${reason}`);
    }
  }

  db.exec('PRAGMA foreign_keys = ON');
  appliedMigrationsCount = appliedSet.size;
  migrationVersion = files[files.length - 1].split('_', 1)[0];
}

function seedIfAbsent(db: DatabaseSync): void {
  const seed = createSeedState();
  const nowIso = new Date().toISOString();

  const findAirport = db.prepare(
    'SELECT 1 FROM airports WHERE id = ? OR UPPER(iata_code) = UPPER(?)'
  );
  const insertAirport = db.prepare(
    'INSERT INTO airports (id, name, iata_code, city, country) VALUES (?, ?, ?, ?, ?)'
  );
  const insertFlight = db.prepare(`
    INSERT OR IGNORE INTO flights (
      id, flight_number, origin_airport_id, destination_airport_id,
      scheduled_departure_time, estimated_departure_time,
      scheduled_arrival_time, estimated_arrival_time, status
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPassenger = db.prepare(`
    INSERT OR IGNORE INTO passengers (
      id, full_name, email, phone_number, identification_number, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const insertBooking = db.prepare(`
    INSERT OR IGNORE INTO bookings (
      id, booking_reference, passenger_id, flight_id, booking_date,
      seat_number, booking_status, travel_status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertGate = db.prepare(`
    INSERT OR IGNORE INTO gates (
      id, airport_id, terminal, gate_code, status, assigned_flight_id, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertBaggage = db.prepare(`
    INSERT OR IGNORE INTO baggage (
      id, tag_number, booking_id, passenger_id, flight_id,
      weight_kg, baggage_type, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertCrew = db.prepare(`
    INSERT OR IGNORE INTO crew (
      id, employee_code, full_name, role, base_airport_id, assigned_flight_id,
      email, phone_number, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertDisruption = db.prepare(`
    INSERT OR IGNORE INTO disruptions (
      id, disruption_type, severity, root_cause, description,
      status, reported_at, updated_at, detected_by_engine
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertDisruptionFlight = db.prepare(
    'INSERT OR IGNORE INTO disruption_flights (disruption_id, flight_id) VALUES (?, ?)'
  );
  const insertRecoveryPlan = db.prepare(`
    INSERT OR IGNORE INTO recovery_plans (
      id, disruption_id, recovery_strategy, action_description, assigned_team,
      priority, estimated_recovery_time, status, created_at, completed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertHistory = db.prepare(`
    INSERT OR IGNORE INTO operational_history (
      id, disruption_id, flight_id, event_description, action_taken,
      previous_status, new_status, timestamp
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertThreshold = db.prepare(`
    INSERT OR IGNORE INTO detection_thresholds (
      id, delay_threshold_minutes, significant_delay_threshold_minutes,
      major_delay_threshold_minutes, updated_at
    ) VALUES (?, ?, ?, ?, ?)
  `);
  const insertNotification = db.prepare(`
    INSERT OR IGNORE INTO notifications (
      id, title, message, severity, category, status,
      related_entity_type, related_entity_id, created_at, read_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec('BEGIN');
  try {
    for (const apt of seed.airports) {
      if (!findAirport.get(apt.id, apt.iataCode)) {
        insertAirport.run(apt.id, apt.name, apt.iataCode, apt.city, apt.country);
      }
    }
    for (const f of seed.flights) {
      insertFlight.run(
        f.id,
        f.flightNumber,
        f.originAirportId,
        f.destinationAirportId,
        f.scheduledDepartureTime,
        f.estimatedDepartureTime,
        f.scheduledArrivalTime,
        f.estimatedArrivalTime,
        f.status
      );
    }
    for (const p of seed.passengers) {
      insertPassenger.run(
        p.id,
        p.fullName,
        p.email,
        p.phoneNumber,
        p.identificationNumber,
        p.createdAt,
        p.updatedAt
      );
    }
    for (const b of seed.bookings) {
      insertBooking.run(
        b.id,
        b.bookingReference,
        b.passengerId,
        b.flightId,
        b.bookingDate,
        b.seatNumber,
        b.bookingStatus,
        b.travelStatus,
        b.createdAt,
        b.updatedAt
      );
    }
    for (const g of seed.gates) {
      insertGate.run(
        g.id,
        g.airportId,
        g.terminal,
        g.gateCode,
        g.status,
        g.assignedFlightId,
        g.createdAt,
        g.updatedAt
      );
    }
    for (const bag of seed.baggage) {
      insertBaggage.run(
        bag.id,
        bag.tagNumber,
        bag.bookingId,
        bag.passengerId,
        bag.flightId,
        bag.weightKg,
        bag.baggageType,
        bag.status,
        bag.createdAt,
        bag.updatedAt
      );
    }
    for (const c of seed.crew) {
      insertCrew.run(
        c.id,
        c.employeeCode,
        c.fullName,
        c.role,
        c.baseAirportId,
        c.assignedFlightId,
        c.email,
        c.phoneNumber,
        c.status,
        c.createdAt,
        c.updatedAt
      );
    }
    for (const d of seed.disruptions) {
      insertDisruption.run(
        d.id,
        d.disruptionType,
        d.severity,
        d.rootCause,
        d.description,
        d.status,
        d.reportedAt,
        d.updatedAt,
        0
      );
      for (const fid of d.affectedFlightIds) {
        insertDisruptionFlight.run(d.id, fid);
      }
    }
    for (const rp of seed.recoveryPlans) {
      insertRecoveryPlan.run(
        rp.id,
        rp.disruptionId,
        rp.recoveryStrategy,
        rp.actionDescription,
        rp.assignedTeam,
        rp.priority,
        rp.estimatedRecoveryTime,
        rp.status,
        rp.createdAt,
        rp.completedAt
      );
    }
    for (const h of seed.operationalHistory) {
      insertHistory.run(
        h.id,
        h.disruptionId,
        h.flightId,
        h.eventDescription,
        h.actionTaken,
        h.previousStatus,
        h.newStatus,
        h.timestamp
      );
    }
    insertThreshold.run(1, 15, 30, 60, nowIso);
    insertNotification.run(
      'NTF-9001',
      'Critical technical fault on AN815',
      'Hydraulic actuator fault grounded flight AN815 (SIN to DXB). Engineering review and passenger rebooking are required.',
      'CRITICAL',
      'DISRUPTION',
      'UNREAD',
      'disruption',
      'DIS-6002',
      '2026-12-21T12:12:00.000Z',
      null
    );
    insertNotification.run(
      'NTF-9002',
      'Weather slot restriction affecting AN312',
      'Crosswinds near FRA and DXB activated ATC flow restrictions impacting AN312. Gate Z18 is being held for revised slot.',
      'HIGH',
      'DISRUPTION',
      'UNREAD',
      'disruption',
      'DIS-6001',
      '2026-12-21T18:56:00.000Z',
      null
    );
    insertNotification.run(
      'NTF-9003',
      'Minor ATC delay on AN101',
      'North Atlantic track congestion added a 5-minute departure delay on flight AN101 (JFK to LHR).',
      'WARNING',
      'DISRUPTION',
      'READ',
      'disruption',
      'DIS-6003',
      '2026-12-21T14:06:00.000Z',
      '2026-12-21T14:20:00.000Z'
    );
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    const reason = err instanceof Error ? err.message : 'Unknown seed error';
    throw new Error(`Failed seeding demo airport database: ${reason}`);
  }
}

export function initAirportDatabase(): DatabaseHealthSummary {
  if (dbInstance) {
    return getDatabaseHealthSummary();
  }

  const target = resolveSqlitePath();
  if (target.mode !== 'sqlite' || !target.sqlitePath) {
    initError = target.message ?? 'Unable to resolve database target.';
    console.warn(`[db] ${initError}`);
    return getDatabaseHealthSummary();
  }

  try {
    if (target.sqlitePath !== ':memory:') {
      fs.mkdirSync(path.dirname(target.sqlitePath), { recursive: true });
    }
    const db = new DatabaseSync(target.sqlitePath);
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA busy_timeout = 5000');
    applyMigrations(db);
    seedIfAbsent(db);
    db.prepare('SELECT 1 AS ok').get();
    dbInstance = db;
    initError = null;
  } catch (err) {
    initError = err instanceof Error ? err.message : 'Unknown database initialization error.';
    console.error(`[db] Initialization failed: ${initError}`);
    dbInstance = null;
  }

  return getDatabaseHealthSummary();
}

function safeCount(db: DatabaseSync, table: string): number {
  const row = db.prepare(`SELECT COUNT(*) AS cnt FROM ${table}`).get() as { cnt: number } | undefined;
  return Number(row?.cnt ?? 0);
}

export function getDatabaseHealthSummary(): DatabaseHealthSummary {
  if (!dbInstance) {
    const target = resolveSqlitePath();
    return {
      connected: false,
      engine: target.mode === 'external' ? 'external' : 'unavailable',
      migrationVersion,
      appliedMigrationsCount,
      airportsCount: 0,
      flightsCount: 0,
      gatesCount: 0,
      baggageCount: 0,
      crewCount: 0,
      disruptionsCount: 0,
      error: initError ?? 'Database not initialized.',
    };
  }

  try {
    dbInstance.prepare('SELECT 1 AS ok').get();
    return {
      connected: true,
      engine: 'sqlite',
      migrationVersion,
      appliedMigrationsCount,
      airportsCount: safeCount(dbInstance, 'airports'),
      flightsCount: safeCount(dbInstance, 'flights'),
      gatesCount: safeCount(dbInstance, 'gates'),
      baggageCount: safeCount(dbInstance, 'baggage'),
      crewCount: safeCount(dbInstance, 'crew'),
      disruptionsCount: safeCount(dbInstance, 'disruptions'),
      error: null,
    };
  } catch (err) {
    return {
      connected: false,
      engine: 'unavailable',
      migrationVersion,
      appliedMigrationsCount,
      airportsCount: 0,
      flightsCount: 0,
      gatesCount: 0,
      baggageCount: 0,
      crewCount: 0,
      disruptionsCount: 0,
      error: err instanceof Error ? err.message : 'Database connectivity check failed.',
    };
  }
}

export function loadHydratedSnapshotFromDb(): HydratedDbSnapshot | null {
  if (!dbInstance) return null;

  try {
    const airports = (
      dbInstance
        .prepare('SELECT id, name, iata_code, city, country FROM airports ORDER BY iata_code ASC')
        .all() as Array<Record<string, string>>
    ).map((r) => ({
      id: r.id,
      name: r.name,
      iataCode: r.iata_code,
      city: r.city,
      country: r.country,
    }));

    const flights = (
      dbInstance
        .prepare(
          `SELECT id, flight_number, origin_airport_id, destination_airport_id,
                  scheduled_departure_time, estimated_departure_time,
                  scheduled_arrival_time, estimated_arrival_time, status
           FROM flights ORDER BY scheduled_departure_time ASC`
        )
        .all() as Array<Record<string, string>>
    ).map((r) => ({
      id: r.id,
      flightNumber: r.flight_number,
      originAirportId: r.origin_airport_id,
      destinationAirportId: r.destination_airport_id,
      scheduledDepartureTime: r.scheduled_departure_time,
      estimatedDepartureTime: r.estimated_departure_time,
      scheduledArrivalTime: r.scheduled_arrival_time,
      estimatedArrivalTime: r.estimated_arrival_time,
      status: r.status as Flight['status'],
    }));

    const passengers = (
      dbInstance
        .prepare(
          `SELECT id, full_name, email, phone_number, identification_number, created_at, updated_at
           FROM passengers ORDER BY full_name ASC`
        )
        .all() as Array<Record<string, string>>
    ).map((r) => ({
      id: r.id,
      fullName: r.full_name,
      email: r.email,
      phoneNumber: r.phone_number,
      identificationNumber: r.identification_number,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));

    const bookings = (
      dbInstance
        .prepare(
          `SELECT id, booking_reference, passenger_id, flight_id, booking_date,
                  seat_number, booking_status, travel_status, created_at, updated_at
           FROM bookings ORDER BY booking_date DESC`
        )
        .all() as Array<Record<string, string>>
    ).map((r) => ({
      id: r.id,
      bookingReference: r.booking_reference,
      passengerId: r.passenger_id,
      flightId: r.flight_id,
      bookingDate: r.booking_date,
      seatNumber: r.seat_number,
      bookingStatus: r.booking_status as Booking['bookingStatus'],
      travelStatus: r.travel_status as Booking['travelStatus'],
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    }));

    const gates = (
      dbInstance
        .prepare(
          `SELECT id, airport_id, terminal, gate_code, status, assigned_flight_id, created_at, updated_at
           FROM gates ORDER BY airport_id ASC, gate_code ASC`
        )
        .all() as Array<Record<string, string | null>>
    ).map((r) => ({
      id: String(r.id),
      airportId: String(r.airport_id),
      terminal: String(r.terminal),
      gateCode: String(r.gate_code),
      status: String(r.status) as Gate['status'],
      assignedFlightId: r.assigned_flight_id ? String(r.assigned_flight_id) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));

    const baggage = (
      dbInstance
        .prepare(
          `SELECT id, tag_number, booking_id, passenger_id, flight_id,
                  weight_kg, baggage_type, status, created_at, updated_at
           FROM baggage ORDER BY created_at DESC`
        )
        .all() as Array<Record<string, string | number>>
    ).map((r) => ({
      id: String(r.id),
      tagNumber: String(r.tag_number),
      bookingId: String(r.booking_id),
      passengerId: String(r.passenger_id),
      flightId: String(r.flight_id),
      weightKg: Number(r.weight_kg),
      baggageType: String(r.baggage_type) as Baggage['baggageType'],
      status: String(r.status) as Baggage['status'],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));

    const crew = (
      dbInstance
        .prepare(
          `SELECT id, employee_code, full_name, role, base_airport_id, assigned_flight_id,
                  email, phone_number, status, created_at, updated_at
           FROM crew ORDER BY employee_code ASC`
        )
        .all() as Array<Record<string, string | null>>
    ).map((r) => ({
      id: String(r.id),
      employeeCode: String(r.employee_code),
      fullName: String(r.full_name),
      role: String(r.role) as Crew['role'],
      baseAirportId: String(r.base_airport_id),
      assignedFlightId: r.assigned_flight_id ? String(r.assigned_flight_id) : null,
      email: String(r.email),
      phoneNumber: String(r.phone_number),
      status: String(r.status) as Crew['status'],
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }));

    const dfRows = dbInstance
      .prepare('SELECT disruption_id, flight_id FROM disruption_flights')
      .all() as Array<{ disruption_id: string; flight_id: string }>;
    const affectedMap = new Map<string, string[]>();
    for (const row of dfRows) {
      const list = affectedMap.get(row.disruption_id) ?? [];
      list.push(row.flight_id);
      affectedMap.set(row.disruption_id, list);
    }

    const disruptions = (
      dbInstance
        .prepare(
          `SELECT id, disruption_type, severity, root_cause, description,
                  status, reported_at, updated_at
           FROM disruptions ORDER BY reported_at DESC`
        )
        .all() as Array<Record<string, string>>
    ).map((r) => ({
      id: r.id,
      disruptionType: r.disruption_type as Disruption['disruptionType'],
      severity: r.severity as Disruption['severity'],
      affectedFlightIds: affectedMap.get(r.id) ?? [],
      rootCause: r.root_cause,
      description: r.description,
      status: r.status as Disruption['status'],
      reportedAt: r.reported_at,
      updatedAt: r.updated_at,
    }));

    const recoveryPlans = (
      dbInstance
        .prepare(
          `SELECT id, disruption_id, recovery_strategy, action_description, assigned_team,
                  priority, estimated_recovery_time, status, created_at, completed_at
           FROM recovery_plans ORDER BY created_at DESC`
        )
        .all() as Array<Record<string, string | null>>
    ).map((r) => ({
      id: String(r.id),
      disruptionId: String(r.disruption_id),
      recoveryStrategy: String(r.recovery_strategy),
      actionDescription: String(r.action_description),
      assignedTeam: String(r.assigned_team),
      priority: String(r.priority) as RecoveryPlan['priority'],
      estimatedRecoveryTime: String(r.estimated_recovery_time),
      status: String(r.status) as RecoveryPlan['status'],
      createdAt: String(r.created_at),
      completedAt: r.completed_at ? String(r.completed_at) : null,
    }));

    const operationalHistory = (
      dbInstance
        .prepare(
          `SELECT id, disruption_id, flight_id, event_description, action_taken,
                  previous_status, new_status, timestamp
           FROM operational_history ORDER BY timestamp DESC`
        )
        .all() as Array<Record<string, string | null>>
    ).map((r) => ({
      id: String(r.id),
      disruptionId: String(r.disruption_id),
      flightId: String(r.flight_id),
      eventDescription: String(r.event_description),
      actionTaken: String(r.action_taken),
      previousStatus: r.previous_status ? String(r.previous_status) : null,
      newStatus: String(r.new_status),
      timestamp: String(r.timestamp),
    }));

    const notifications = (
      dbInstance
        .prepare(
          `SELECT id, title, message, severity, category, status,
                  related_entity_type, related_entity_id, created_at, read_at
           FROM notifications ORDER BY created_at DESC LIMIT 100`
        )
        .all() as Array<Record<string, string | null>>
    ).map((r) => ({
      id: String(r.id),
      title: String(r.title),
      message: String(r.message),
      severity: String(r.severity) as NotificationRecord['severity'],
      category: String(r.category) as NotificationRecord['category'],
      status: String(r.status) as NotificationRecord['status'],
      relatedEntityType: r.related_entity_type ? String(r.related_entity_type) : null,
      relatedEntityId: r.related_entity_id ? String(r.related_entity_id) : null,
      createdAt: String(r.created_at),
      readAt: r.read_at ? String(r.read_at) : null,
    }));

    return {
      airports,
      flights,
      passengers,
      bookings,
      gates,
      baggage,
      crew,
      disruptions,
      recoveryPlans,
      operationalHistory,
      notifications,
    };
  } catch (err) {
    console.error(
      '[db] Failed to read hydrated snapshot:',
      err instanceof Error ? err.message : 'Unknown error'
    );
    return null;
  }
}

export function listAirportsFromDb(search?: string, country?: string): Airport[] | null {
  if (!dbInstance) return null;
  const clauses: string[] = [];
  const params: string[] = [];

  if (country && country.trim()) {
    clauses.push('LOWER(country) = LOWER(?)');
    params.push(country.trim());
  }
  if (search && search.trim()) {
    const pattern = `%${search.trim().toLowerCase()}%`;
    clauses.push(
      '(LOWER(id) LIKE ? OR LOWER(name) LIKE ? OR LOWER(iata_code) LIKE ? OR LOWER(city) LIKE ? OR LOWER(country) LIKE ?)'
    );
    params.push(pattern, pattern, pattern, pattern, pattern);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = dbInstance
    .prepare(`SELECT id, name, iata_code, city, country FROM airports ${where} ORDER BY iata_code ASC`)
    .all(...params) as Array<Record<string, string>>;

  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    iataCode: r.iata_code,
    city: r.city,
    country: r.country,
  }));
}

export function getAirportByIdFromDb(idOrCode: string): Airport | null {
  if (!dbInstance) return null;
  const cleaned = idOrCode.trim().toUpperCase();
  const row = dbInstance
    .prepare('SELECT id, name, iata_code, city, country FROM airports WHERE id = ? OR UPPER(iata_code) = ?')
    .get(cleaned, cleaned) as Record<string, string> | undefined;
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    iataCode: row.iata_code,
    city: row.city,
    country: row.country,
  };
}
