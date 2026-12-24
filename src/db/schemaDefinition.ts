import {
  BaggageStatus,
  BaggageType,
  BookingStatus,
  CrewRole,
  CrewStatus,
  DisruptionSeverity,
  DisruptionStatus,
  DisruptionType,
  FlightStatus,
  GateStatus,
  RecoveryPriority,
  RecoveryStatus,
  TravelStatus,
} from './models';
import { SCHEMA_CONSTRAINTS } from './validators';

export interface FieldSpec {
  name: string;
  sqlColumn: string;
  type: string;
  constraints: string;
  description: string;
  keyType?: 'PK' | 'FK' | 'UQ';
}

export const AIRPORT_FIELDS: FieldSpec[] = [
  {
    name: 'id',
    sqlColumn: 'id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.airportId.maxLength})`,
    constraints: `PRIMARY KEY, NOT NULL, CHECK (id ~ '${SCHEMA_CONSTRAINTS.airportId.patternText}')`,
    description: 'Unique airport identifier.',
    keyType: 'PK',
  },
  {
    name: 'name',
    sqlColumn: 'name',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.airportName.maxLength})`,
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.airportName.minLength}–${SCHEMA_CONSTRAINTS.airportName.maxLength}`,
    description: 'Official full name of the airport.',
  },
  {
    name: 'iataCode',
    sqlColumn: 'iata_code',
    type: `CHAR(${SCHEMA_CONSTRAINTS.iataCode.length})`,
    constraints: `UNIQUE, NOT NULL, CHECK (iata_code ~ '${SCHEMA_CONSTRAINTS.iataCode.patternText}')`,
    description: 'Standard 3-letter uppercase IATA airport code.',
    keyType: 'UQ',
  },
  {
    name: 'city',
    sqlColumn: 'city',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.city.maxLength})`,
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.city.minLength}–${SCHEMA_CONSTRAINTS.city.maxLength}`,
    description: 'City served by the airport.',
  },
  {
    name: 'country',
    sqlColumn: 'country',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.country.maxLength})`,
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.country.minLength}–${SCHEMA_CONSTRAINTS.country.maxLength}`,
    description: 'Country where the airport is located.',
  },
];

export const FLIGHT_FIELDS: FieldSpec[] = [
  {
    name: 'id',
    sqlColumn: 'id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength})`,
    constraints: `PRIMARY KEY, NOT NULL, CHECK (id ~ '${SCHEMA_CONSTRAINTS.flightId.patternText}')`,
    description: 'Unique flight identifier.',
    keyType: 'PK',
  },
  {
    name: 'flightNumber',
    sqlColumn: 'flight_number',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.flightNumber.maxLength})`,
    constraints: `NOT NULL, CHECK (flight_number ~ '${SCHEMA_CONSTRAINTS.flightNumber.patternText}')`,
    description: 'Commercial flight designator.',
  },
  {
    name: 'originAirportId',
    sqlColumn: 'origin_airport_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.airportId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → airports(id) ON DELETE RESTRICT',
    description: 'References the departure airport.',
    keyType: 'FK',
  },
  {
    name: 'destinationAirportId',
    sqlColumn: 'destination_airport_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.airportId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → airports(id) ON DELETE RESTRICT, <> origin_airport_id',
    description: 'References the arrival airport.',
    keyType: 'FK',
  },
  {
    name: 'scheduledDepartureTime',
    sqlColumn: 'scheduled_departure_time',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, ISO-8601 UTC',
    description: 'Planned departure date and time.',
  },
  {
    name: 'estimatedDepartureTime',
    sqlColumn: 'estimated_departure_time',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, ISO-8601 UTC',
    description: 'Estimated departure date and time.',
  },
  {
    name: 'scheduledArrivalTime',
    sqlColumn: 'scheduled_arrival_time',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, > scheduled_departure_time',
    description: 'Planned arrival date and time.',
  },
  {
    name: 'estimatedArrivalTime',
    sqlColumn: 'estimated_arrival_time',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, > estimated_departure_time',
    description: 'Estimated arrival date and time.',
  },
  {
    name: 'status',
    sqlColumn: 'status',
    type: 'flight_status',
    constraints: `NOT NULL, ENUM (${Object.values(FlightStatus).join(', ')})`,
    description: 'Current status of the flight.',
  },
];

export const PASSENGER_FIELDS: FieldSpec[] = [
  {
    name: 'id',
    sqlColumn: 'id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.passengerId.maxLength})`,
    constraints: `PRIMARY KEY, NOT NULL, CHECK (id ~ '${SCHEMA_CONSTRAINTS.passengerId.patternText}')`,
    description: 'Unique passenger identifier.',
    keyType: 'PK',
  },
  {
    name: 'fullName',
    sqlColumn: 'full_name',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.fullName.maxLength})`,
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.fullName.minLength}–${SCHEMA_CONSTRAINTS.fullName.maxLength}`,
    description: 'Full legal name of the passenger.',
  },
  {
    name: 'email',
    sqlColumn: 'email',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.email.maxLength})`,
    constraints: `UNIQUE, NOT NULL, CHECK (email ~ '${SCHEMA_CONSTRAINTS.email.patternText}')`,
    description: 'Unique contact email address.',
    keyType: 'UQ',
  },
  {
    name: 'phoneNumber',
    sqlColumn: 'phone_number',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.phoneNumber.maxLength})`,
    constraints: `NOT NULL, CHECK (phone_number ~ '${SCHEMA_CONSTRAINTS.phoneNumber.patternText}')`,
    description: 'Contact phone number.',
  },
  {
    name: 'identificationNumber',
    sqlColumn: 'identification_number',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.identificationNumber.maxLength})`,
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.identificationNumber.minLength}–${SCHEMA_CONSTRAINTS.identificationNumber.maxLength}`,
    description: 'Passport or government-issued identification details.',
  },
  {
    name: 'createdAt',
    sqlColumn: 'created_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, ISO-8601 UTC',
    description: 'Timestamp when the passenger record was created.',
  },
  {
    name: 'updatedAt',
    sqlColumn: 'updated_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, >= created_at',
    description: 'Timestamp when the passenger record was last updated.',
  },
];

export const BOOKING_FIELDS: FieldSpec[] = [
  {
    name: 'id',
    sqlColumn: 'id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.bookingId.maxLength})`,
    constraints: `PRIMARY KEY, NOT NULL, CHECK (id ~ '${SCHEMA_CONSTRAINTS.bookingId.patternText}')`,
    description: 'Unique booking identifier.',
    keyType: 'PK',
  },
  {
    name: 'bookingReference',
    sqlColumn: 'booking_reference',
    type: `CHAR(${SCHEMA_CONSTRAINTS.bookingReference.length})`,
    constraints: `UNIQUE, NOT NULL, CHECK (booking_reference ~ '${SCHEMA_CONSTRAINTS.bookingReference.patternText}')`,
    description: 'Unique 6-character alphanumeric PNR reference.',
    keyType: 'UQ',
  },
  {
    name: 'passengerId',
    sqlColumn: 'passenger_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.passengerId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → passengers(id) ON DELETE RESTRICT',
    description: 'References the passenger holding the booking.',
    keyType: 'FK',
  },
  {
    name: 'flightId',
    sqlColumn: 'flight_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → flights(id) ON DELETE RESTRICT',
    description: 'References the booked flight.',
    keyType: 'FK',
  },
  {
    name: 'bookingDate',
    sqlColumn: 'booking_date',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, ISO-8601 UTC',
    description: 'Date and time the reservation was made.',
  },
  {
    name: 'seatNumber',
    sqlColumn: 'seat_number',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.seatNumber.maxLength})`,
    constraints: `NOT NULL, CHECK (seat_number ~ '${SCHEMA_CONSTRAINTS.seatNumber.patternText}'), UNIQUE per active flight`,
    description: 'Assigned cabin seat number.',
  },
  {
    name: 'bookingStatus',
    sqlColumn: 'booking_status',
    type: 'booking_status',
    constraints: `NOT NULL, ENUM (${Object.values(BookingStatus).join(', ')})`,
    description: 'Reservation status of the booking.',
  },
  {
    name: 'travelStatus',
    sqlColumn: 'travel_status',
    type: 'travel_status',
    constraints: `NOT NULL, ENUM (${Object.values(TravelStatus).join(', ')})`,
    description: 'Passenger journey status for this flight.',
  },
  {
    name: 'createdAt',
    sqlColumn: 'created_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, ISO-8601 UTC',
    description: 'Timestamp when the booking record was created.',
  },
  {
    name: 'updatedAt',
    sqlColumn: 'updated_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, >= created_at',
    description: 'Timestamp when the booking record was last updated.',
  },
];

export const GATE_FIELDS: FieldSpec[] = [
  {
    name: 'id',
    sqlColumn: 'id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.gateId.maxLength})`,
    constraints: `PRIMARY KEY, NOT NULL, CHECK (id ~ '${SCHEMA_CONSTRAINTS.gateId.patternText}')`,
    description: 'Unique gate identifier.',
    keyType: 'PK',
  },
  {
    name: 'airportId',
    sqlColumn: 'airport_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.airportId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → airports(id) ON DELETE RESTRICT',
    description: 'References the airport where the gate is located.',
    keyType: 'FK',
  },
  {
    name: 'terminal',
    sqlColumn: 'terminal',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.terminal.maxLength})`,
    constraints: `NOT NULL, LENGTH 1–${SCHEMA_CONSTRAINTS.terminal.maxLength}`,
    description: 'Terminal building name or number.',
  },
  {
    name: 'gateCode',
    sqlColumn: 'gate_code',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.gateCode.maxLength})`,
    constraints: 'NOT NULL, UNIQUE (airport_id, gate_code)',
    description: 'Gate code unique within the airport.',
    keyType: 'UQ',
  },
  {
    name: 'status',
    sqlColumn: 'status',
    type: 'gate_status',
    constraints: `NOT NULL, ENUM (${Object.values(GateStatus).join(', ')})`,
    description: 'Operational status of the gate.',
  },
  {
    name: 'assignedFlightId',
    sqlColumn: 'assigned_flight_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength})`,
    constraints: 'NULLABLE, FOREIGN KEY → flights(id) ON DELETE RESTRICT',
    description: 'Optional flight assigned to this gate (origin or destination must match airport).',
    keyType: 'FK',
  },
  {
    name: 'createdAt',
    sqlColumn: 'created_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, ISO-8601 UTC',
    description: 'Timestamp when the gate record was created.',
  },
  {
    name: 'updatedAt',
    sqlColumn: 'updated_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, >= created_at',
    description: 'Timestamp when the gate record was last updated.',
  },
];

export const BAGGAGE_FIELDS: FieldSpec[] = [
  {
    name: 'id',
    sqlColumn: 'id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.baggageId.maxLength})`,
    constraints: `PRIMARY KEY, NOT NULL, CHECK (id ~ '${SCHEMA_CONSTRAINTS.baggageId.patternText}')`,
    description: 'Unique baggage item identifier.',
    keyType: 'PK',
  },
  {
    name: 'tagNumber',
    sqlColumn: 'tag_number',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.tagNumber.maxLength})`,
    constraints: 'UNIQUE, NOT NULL',
    description: 'Unique baggage tracking tag code.',
    keyType: 'UQ',
  },
  {
    name: 'bookingId',
    sqlColumn: 'booking_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.bookingId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → bookings(id) ON DELETE RESTRICT',
    description: 'References the associated booking.',
    keyType: 'FK',
  },
  {
    name: 'passengerId',
    sqlColumn: 'passenger_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.passengerId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → passengers(id) ON DELETE RESTRICT',
    description: 'References the owning passenger (matches booking.passenger_id).',
    keyType: 'FK',
  },
  {
    name: 'flightId',
    sqlColumn: 'flight_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → flights(id) ON DELETE RESTRICT',
    description: 'References the assigned flight (matches booking.flight_id).',
    keyType: 'FK',
  },
  {
    name: 'weightKg',
    sqlColumn: 'weight_kg',
    type: 'NUMERIC(5,1)',
    constraints: `NOT NULL, CHECK (weight_kg BETWEEN ${SCHEMA_CONSTRAINTS.weightKg.min} AND ${SCHEMA_CONSTRAINTS.weightKg.max})`,
    description: 'Baggage weight in kilograms.',
  },
  {
    name: 'baggageType',
    sqlColumn: 'baggage_type',
    type: 'baggage_type',
    constraints: `NOT NULL, ENUM (${Object.values(BaggageType).join(', ')})`,
    description: 'Category of the baggage item.',
  },
  {
    name: 'status',
    sqlColumn: 'status',
    type: 'baggage_status',
    constraints: `NOT NULL, ENUM (${Object.values(BaggageStatus).join(', ')})`,
    description: 'Current baggage handling status.',
  },
  {
    name: 'createdAt',
    sqlColumn: 'created_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, ISO-8601 UTC',
    description: 'Timestamp when the baggage record was created.',
  },
  {
    name: 'updatedAt',
    sqlColumn: 'updated_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, >= created_at',
    description: 'Timestamp when the baggage record was last updated.',
  },
];

export const CREW_FIELDS: FieldSpec[] = [
  {
    name: 'id',
    sqlColumn: 'id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.crewId.maxLength})`,
    constraints: `PRIMARY KEY, NOT NULL, CHECK (id ~ '${SCHEMA_CONSTRAINTS.crewId.patternText}')`,
    description: 'Unique crew member identifier.',
    keyType: 'PK',
  },
  {
    name: 'employeeCode',
    sqlColumn: 'employee_code',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.employeeCode.maxLength})`,
    constraints: 'UNIQUE, NOT NULL',
    description: 'Unique airline employee code.',
    keyType: 'UQ',
  },
  {
    name: 'fullName',
    sqlColumn: 'full_name',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.fullName.maxLength})`,
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.fullName.minLength}–${SCHEMA_CONSTRAINTS.fullName.maxLength}`,
    description: 'Full name of the crew member.',
  },
  {
    name: 'role',
    sqlColumn: 'role',
    type: 'crew_role',
    constraints: `NOT NULL, ENUM (${Object.values(CrewRole).join(', ')})`,
    description: 'Assigned flight or ground role.',
  },
  {
    name: 'baseAirportId',
    sqlColumn: 'base_airport_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.airportId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → airports(id) ON DELETE RESTRICT',
    description: 'References the crew member home base airport.',
    keyType: 'FK',
  },
  {
    name: 'assignedFlightId',
    sqlColumn: 'assigned_flight_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength})`,
    constraints: 'NULLABLE, FOREIGN KEY → flights(id) ON DELETE RESTRICT',
    description: 'Optional flight assignment for the crew member.',
    keyType: 'FK',
  },
  {
    name: 'email',
    sqlColumn: 'email',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.email.maxLength})`,
    constraints: 'UNIQUE, NOT NULL',
    description: 'Unique staff email address.',
    keyType: 'UQ',
  },
  {
    name: 'phoneNumber',
    sqlColumn: 'phone_number',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.phoneNumber.maxLength})`,
    constraints: 'NOT NULL',
    description: 'Contact phone number.',
  },
  {
    name: 'status',
    sqlColumn: 'status',
    type: 'crew_status',
    constraints: `NOT NULL, ENUM (${Object.values(CrewStatus).join(', ')})`,
    description: 'Current roster availability status.',
  },
  {
    name: 'createdAt',
    sqlColumn: 'created_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, ISO-8601 UTC',
    description: 'Timestamp when the crew record was created.',
  },
  {
    name: 'updatedAt',
    sqlColumn: 'updated_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, >= created_at',
    description: 'Timestamp when the crew record was last updated.',
  },
];

export const DISRUPTION_FIELDS: FieldSpec[] = [
  {
    name: 'id',
    sqlColumn: 'id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.disruptionId.maxLength})`,
    constraints: `PRIMARY KEY, NOT NULL, CHECK (id ~ '${SCHEMA_CONSTRAINTS.disruptionId.patternText}')`,
    description: 'Unique disruption identifier.',
    keyType: 'PK',
  },
  {
    name: 'disruptionType',
    sqlColumn: 'disruption_type',
    type: 'disruption_type',
    constraints: `NOT NULL, ENUM (${Object.values(DisruptionType).join(', ')})`,
    description: 'Category of disruption event.',
  },
  {
    name: 'severity',
    sqlColumn: 'severity',
    type: 'disruption_severity',
    constraints: `NOT NULL, ENUM (${Object.values(DisruptionSeverity).join(', ')})`,
    description: 'Severity level assigned to the disruption.',
  },
  {
    name: 'affectedFlightIds',
    sqlColumn: 'disruption_flights.flight_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength})[]`,
    constraints: 'NOT NULL (min 1), FK → flights(id) ON DELETE RESTRICT via junction table',
    description: 'One or more flights affected by this disruption.',
    keyType: 'FK',
  },
  {
    name: 'rootCause',
    sqlColumn: 'root_cause',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.rootCause.maxLength})`,
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.rootCause.minLength}–${SCHEMA_CONSTRAINTS.rootCause.maxLength}`,
    description: 'Concise identified root cause.',
  },
  {
    name: 'description',
    sqlColumn: 'description',
    type: 'TEXT',
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.description.minLength}–${SCHEMA_CONSTRAINTS.description.maxLength}`,
    description: 'Detailed operational description of the disruption.',
  },
  {
    name: 'status',
    sqlColumn: 'status',
    type: 'disruption_status',
    constraints: `NOT NULL, ENUM (${Object.values(DisruptionStatus).join(', ')})`,
    description: 'Current lifecycle status.',
  },
  {
    name: 'reportedAt',
    sqlColumn: 'reported_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, ISO-8601 UTC',
    description: 'Date and time the disruption was reported.',
  },
  {
    name: 'updatedAt',
    sqlColumn: 'updated_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, >= reported_at',
    description: 'Date and time the record was last updated.',
  },
];

export const RECOVERY_PLAN_FIELDS: FieldSpec[] = [
  {
    name: 'id',
    sqlColumn: 'id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.recoveryPlanId.maxLength})`,
    constraints: `PRIMARY KEY, NOT NULL, CHECK (id ~ '${SCHEMA_CONSTRAINTS.recoveryPlanId.patternText}')`,
    description: 'Unique recovery plan identifier.',
    keyType: 'PK',
  },
  {
    name: 'disruptionId',
    sqlColumn: 'disruption_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.disruptionId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → disruptions(id) ON DELETE RESTRICT',
    description: 'References the associated disruption.',
    keyType: 'FK',
  },
  {
    name: 'recoveryStrategy',
    sqlColumn: 'recovery_strategy',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.recoveryStrategy.maxLength})`,
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.recoveryStrategy.minLength}–${SCHEMA_CONSTRAINTS.recoveryStrategy.maxLength}`,
    description: 'High-level recovery strategy.',
  },
  {
    name: 'actionDescription',
    sqlColumn: 'action_description',
    type: 'TEXT',
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.actionDescription.minLength}–${SCHEMA_CONSTRAINTS.actionDescription.maxLength}`,
    description: 'Detailed action steps for the recovery team.',
  },
  {
    name: 'assignedTeam',
    sqlColumn: 'assigned_team',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.assignedTeam.maxLength})`,
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.assignedTeam.minLength}–${SCHEMA_CONSTRAINTS.assignedTeam.maxLength}`,
    description: 'Responsible operational team.',
  },
  {
    name: 'priority',
    sqlColumn: 'priority',
    type: 'recovery_priority',
    constraints: `NOT NULL, ENUM (${Object.values(RecoveryPriority).join(', ')})`,
    description: 'Execution priority level.',
  },
  {
    name: 'estimatedRecoveryTime',
    sqlColumn: 'estimated_recovery_time',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.estimatedRecoveryTime.maxLength})`,
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.estimatedRecoveryTime.minLength}–${SCHEMA_CONSTRAINTS.estimatedRecoveryTime.maxLength}`,
    description: 'Estimated duration to complete recovery.',
  },
  {
    name: 'status',
    sqlColumn: 'status',
    type: 'recovery_status',
    constraints: `NOT NULL, ENUM (${Object.values(RecoveryStatus).join(', ')})`,
    description: 'Execution status of the recovery plan.',
  },
  {
    name: 'createdAt',
    sqlColumn: 'created_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, ISO-8601 UTC',
    description: 'Timestamp when the plan was created.',
  },
  {
    name: 'completedAt',
    sqlColumn: 'completed_at',
    type: 'TIMESTAMPTZ',
    constraints: 'NULLABLE, >= created_at when set',
    description: 'Timestamp when the recovery plan was completed.',
  },
];

export const OPERATIONAL_HISTORY_FIELDS: FieldSpec[] = [
  {
    name: 'id',
    sqlColumn: 'id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.historyId.maxLength})`,
    constraints: `PRIMARY KEY, NOT NULL, CHECK (id ~ '${SCHEMA_CONSTRAINTS.historyId.patternText}')`,
    description: 'Unique operational history entry identifier.',
    keyType: 'PK',
  },
  {
    name: 'disruptionId',
    sqlColumn: 'disruption_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.disruptionId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → disruptions(id) ON DELETE RESTRICT',
    description: 'References the associated disruption.',
    keyType: 'FK',
  },
  {
    name: 'flightId',
    sqlColumn: 'flight_id',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength})`,
    constraints: 'NOT NULL, FOREIGN KEY → flights(id) ON DELETE RESTRICT',
    description: 'References the associated flight.',
    keyType: 'FK',
  },
  {
    name: 'eventDescription',
    sqlColumn: 'event_description',
    type: 'TEXT',
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.eventDescription.minLength}–${SCHEMA_CONSTRAINTS.eventDescription.maxLength}`,
    description: 'Summary of the recorded operational event.',
  },
  {
    name: 'actionTaken',
    sqlColumn: 'action_taken',
    type: 'TEXT',
    constraints: `NOT NULL, LENGTH ${SCHEMA_CONSTRAINTS.actionTaken.minLength}–${SCHEMA_CONSTRAINTS.actionTaken.maxLength}`,
    description: 'Action executed in response to the event.',
  },
  {
    name: 'previousStatus',
    sqlColumn: 'previous_status',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.statusLabel.maxLength})`,
    constraints: 'NULLABLE',
    description: 'Prior status before the recorded transition.',
  },
  {
    name: 'newStatus',
    sqlColumn: 'new_status',
    type: `VARCHAR(${SCHEMA_CONSTRAINTS.statusLabel.maxLength})`,
    constraints: 'NOT NULL',
    description: 'New status following the recorded transition.',
  },
  {
    name: 'timestamp',
    sqlColumn: 'timestamp',
    type: 'TIMESTAMPTZ',
    constraints: 'NOT NULL, ISO-8601 UTC',
    description: 'Timestamp when the event occurred.',
  },
];

export const SQL_DDL = `-- AeroNexus Relational Database Schema (PostgreSQL compatible)

CREATE TYPE flight_status AS ENUM (
  ${Object.values(FlightStatus).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE booking_status AS ENUM (
  ${Object.values(BookingStatus).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE travel_status AS ENUM (
  ${Object.values(TravelStatus).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE gate_status AS ENUM (
  ${Object.values(GateStatus).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE baggage_type AS ENUM (
  ${Object.values(BaggageType).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE baggage_status AS ENUM (
  ${Object.values(BaggageStatus).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE crew_role AS ENUM (
  ${Object.values(CrewRole).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE crew_status AS ENUM (
  ${Object.values(CrewStatus).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE disruption_type AS ENUM (
  ${Object.values(DisruptionType).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE disruption_severity AS ENUM (
  ${Object.values(DisruptionSeverity).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE disruption_status AS ENUM (
  ${Object.values(DisruptionStatus).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE recovery_priority AS ENUM (
  ${Object.values(RecoveryPriority).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TYPE recovery_status AS ENUM (
  ${Object.values(RecoveryStatus).map((v) => `'${v}'`).join(',\n  ')}
);

CREATE TABLE airports (
  id         VARCHAR(${SCHEMA_CONSTRAINTS.airportId.maxLength}) PRIMARY KEY,
  name       VARCHAR(${SCHEMA_CONSTRAINTS.airportName.maxLength}) NOT NULL,
  iata_code  CHAR(${SCHEMA_CONSTRAINTS.iataCode.length}) NOT NULL UNIQUE,
  city       VARCHAR(${SCHEMA_CONSTRAINTS.city.maxLength}) NOT NULL,
  country    VARCHAR(${SCHEMA_CONSTRAINTS.country.maxLength}) NOT NULL
);

CREATE TABLE flights (
  id                       VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength}) PRIMARY KEY,
  flight_number            VARCHAR(${SCHEMA_CONSTRAINTS.flightNumber.maxLength}) NOT NULL,
  origin_airport_id        VARCHAR(${SCHEMA_CONSTRAINTS.airportId.maxLength}) NOT NULL REFERENCES airports (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  destination_airport_id   VARCHAR(${SCHEMA_CONSTRAINTS.airportId.maxLength}) NOT NULL REFERENCES airports (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  scheduled_departure_time TIMESTAMPTZ NOT NULL,
  estimated_departure_time TIMESTAMPTZ NOT NULL,
  scheduled_arrival_time   TIMESTAMPTZ NOT NULL,
  estimated_arrival_time   TIMESTAMPTZ NOT NULL,
  status                   flight_status NOT NULL DEFAULT 'SCHEDULED',
  CONSTRAINT chk_flights_distinct_airports CHECK (origin_airport_id <> destination_airport_id),
  CONSTRAINT chk_flights_scheduled_window CHECK (scheduled_arrival_time > scheduled_departure_time),
  CONSTRAINT chk_flights_estimated_window CHECK (estimated_arrival_time > estimated_departure_time)
);

CREATE TABLE passengers (
  id                    VARCHAR(${SCHEMA_CONSTRAINTS.passengerId.maxLength}) PRIMARY KEY,
  full_name             VARCHAR(${SCHEMA_CONSTRAINTS.fullName.maxLength}) NOT NULL,
  email                 VARCHAR(${SCHEMA_CONSTRAINTS.email.maxLength}) NOT NULL UNIQUE,
  phone_number          VARCHAR(${SCHEMA_CONSTRAINTS.phoneNumber.maxLength}) NOT NULL,
  identification_number VARCHAR(${SCHEMA_CONSTRAINTS.identificationNumber.maxLength}) NOT NULL,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_passengers_timestamps CHECK (updated_at >= created_at)
);

CREATE TABLE bookings (
  id                VARCHAR(${SCHEMA_CONSTRAINTS.bookingId.maxLength}) PRIMARY KEY,
  booking_reference CHAR(${SCHEMA_CONSTRAINTS.bookingReference.length}) NOT NULL UNIQUE,
  passenger_id      VARCHAR(${SCHEMA_CONSTRAINTS.passengerId.maxLength}) NOT NULL REFERENCES passengers (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  flight_id         VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength}) NOT NULL REFERENCES flights (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  booking_date      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  seat_number       VARCHAR(${SCHEMA_CONSTRAINTS.seatNumber.maxLength}) NOT NULL,
  booking_status    booking_status NOT NULL DEFAULT 'CONFIRMED',
  travel_status     travel_status NOT NULL DEFAULT 'UPCOMING',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_bookings_timestamps CHECK (updated_at >= created_at)
);

CREATE TABLE gates (
  id                 VARCHAR(${SCHEMA_CONSTRAINTS.gateId.maxLength}) PRIMARY KEY,
  airport_id         VARCHAR(${SCHEMA_CONSTRAINTS.airportId.maxLength}) NOT NULL REFERENCES airports (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  terminal           VARCHAR(${SCHEMA_CONSTRAINTS.terminal.maxLength}) NOT NULL,
  gate_code          VARCHAR(${SCHEMA_CONSTRAINTS.gateCode.maxLength}) NOT NULL,
  status             gate_status NOT NULL DEFAULT 'AVAILABLE',
  assigned_flight_id VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength}) NULL REFERENCES flights (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_gates_airport_code UNIQUE (airport_id, gate_code),
  CONSTRAINT chk_gates_timestamps CHECK (updated_at >= created_at)
);

CREATE TABLE baggage (
  id           VARCHAR(${SCHEMA_CONSTRAINTS.baggageId.maxLength}) PRIMARY KEY,
  tag_number   VARCHAR(${SCHEMA_CONSTRAINTS.tagNumber.maxLength}) NOT NULL UNIQUE,
  booking_id   VARCHAR(${SCHEMA_CONSTRAINTS.bookingId.maxLength}) NOT NULL REFERENCES bookings (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  passenger_id VARCHAR(${SCHEMA_CONSTRAINTS.passengerId.maxLength}) NOT NULL REFERENCES passengers (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  flight_id    VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength}) NOT NULL REFERENCES flights (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  weight_kg    NUMERIC(5,1) NOT NULL CHECK (weight_kg BETWEEN ${SCHEMA_CONSTRAINTS.weightKg.min} AND ${SCHEMA_CONSTRAINTS.weightKg.max}),
  baggage_type baggage_type NOT NULL DEFAULT 'CHECKED',
  status       baggage_status NOT NULL DEFAULT 'CHECKED_IN',
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_baggage_timestamps CHECK (updated_at >= created_at)
);

CREATE TABLE crew (
  id                 VARCHAR(${SCHEMA_CONSTRAINTS.crewId.maxLength}) PRIMARY KEY,
  employee_code      VARCHAR(${SCHEMA_CONSTRAINTS.employeeCode.maxLength}) NOT NULL UNIQUE,
  full_name          VARCHAR(${SCHEMA_CONSTRAINTS.fullName.maxLength}) NOT NULL,
  role               crew_role NOT NULL,
  base_airport_id    VARCHAR(${SCHEMA_CONSTRAINTS.airportId.maxLength}) NOT NULL REFERENCES airports (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  assigned_flight_id VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength}) NULL REFERENCES flights (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  email              VARCHAR(${SCHEMA_CONSTRAINTS.email.maxLength}) NOT NULL UNIQUE,
  phone_number       VARCHAR(${SCHEMA_CONSTRAINTS.phoneNumber.maxLength}) NOT NULL,
  status             crew_status NOT NULL DEFAULT 'ACTIVE',
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_crew_timestamps CHECK (updated_at >= created_at)
);

CREATE TABLE disruptions (
  id              VARCHAR(${SCHEMA_CONSTRAINTS.disruptionId.maxLength}) PRIMARY KEY,
  disruption_type disruption_type NOT NULL,
  severity        disruption_severity NOT NULL,
  root_cause      VARCHAR(${SCHEMA_CONSTRAINTS.rootCause.maxLength}) NOT NULL,
  description     TEXT NOT NULL,
  status          disruption_status NOT NULL DEFAULT 'DETECTED',
  reported_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_disruptions_timestamps CHECK (updated_at >= reported_at)
);

-- Many-to-many join linking one disruption to one or more existing flights.
CREATE TABLE disruption_flights (
  disruption_id VARCHAR(${SCHEMA_CONSTRAINTS.disruptionId.maxLength}) NOT NULL REFERENCES disruptions (id) ON UPDATE CASCADE ON DELETE CASCADE,
  flight_id     VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength}) NOT NULL REFERENCES flights (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  PRIMARY KEY (disruption_id, flight_id)
);

CREATE TABLE recovery_plans (
  id                      VARCHAR(${SCHEMA_CONSTRAINTS.recoveryPlanId.maxLength}) PRIMARY KEY,
  disruption_id           VARCHAR(${SCHEMA_CONSTRAINTS.disruptionId.maxLength}) NOT NULL REFERENCES disruptions (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  recovery_strategy       VARCHAR(${SCHEMA_CONSTRAINTS.recoveryStrategy.maxLength}) NOT NULL,
  action_description      TEXT NOT NULL,
  assigned_team           VARCHAR(${SCHEMA_CONSTRAINTS.assignedTeam.maxLength}) NOT NULL,
  priority                recovery_priority NOT NULL DEFAULT 'MEDIUM',
  estimated_recovery_time VARCHAR(${SCHEMA_CONSTRAINTS.estimatedRecoveryTime.maxLength}) NOT NULL,
  status                  recovery_status NOT NULL DEFAULT 'PENDING',
  created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at            TIMESTAMPTZ NULL,
  CONSTRAINT chk_recovery_plans_timestamps CHECK (completed_at IS NULL OR completed_at >= created_at)
);

CREATE TABLE operational_history (
  id                VARCHAR(${SCHEMA_CONSTRAINTS.historyId.maxLength}) PRIMARY KEY,
  disruption_id     VARCHAR(${SCHEMA_CONSTRAINTS.disruptionId.maxLength}) NOT NULL REFERENCES disruptions (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  flight_id         VARCHAR(${SCHEMA_CONSTRAINTS.flightId.maxLength}) NOT NULL REFERENCES flights (id) ON UPDATE CASCADE ON DELETE RESTRICT,
  event_description TEXT NOT NULL,
  action_taken      TEXT NOT NULL,
  previous_status   VARCHAR(${SCHEMA_CONSTRAINTS.statusLabel.maxLength}) NULL,
  new_status        VARCHAR(${SCHEMA_CONSTRAINTS.statusLabel.maxLength}) NOT NULL,
  timestamp         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX idx_flights_origin_airport ON flights (origin_airport_id);
CREATE INDEX idx_flights_destination_airport ON flights (destination_airport_id);
CREATE INDEX idx_bookings_passenger ON bookings (passenger_id);
CREATE INDEX idx_bookings_flight ON bookings (flight_id);
CREATE UNIQUE INDEX idx_bookings_active_seat_per_flight
  ON bookings (flight_id, seat_number)
  WHERE booking_status <> 'CANCELLED';
CREATE INDEX idx_gates_airport ON gates (airport_id);
CREATE INDEX idx_gates_assigned_flight ON gates (assigned_flight_id);
CREATE INDEX idx_baggage_booking ON baggage (booking_id);
CREATE INDEX idx_baggage_passenger ON baggage (passenger_id);
CREATE INDEX idx_baggage_flight ON baggage (flight_id);
CREATE INDEX idx_crew_base_airport ON crew (base_airport_id);
CREATE INDEX idx_crew_assigned_flight ON crew (assigned_flight_id);
CREATE INDEX idx_disruption_flights_flight ON disruption_flights (flight_id);
CREATE INDEX idx_recovery_plans_disruption ON recovery_plans (disruption_id);
CREATE INDEX idx_operational_history_disruption ON operational_history (disruption_id);
CREATE INDEX idx_operational_history_flight ON operational_history (flight_id);
`;

export const JSON_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'AeroNexus Database Models',
  type: 'object',
  required: [
    'airports',
    'flights',
    'passengers',
    'bookings',
    'gates',
    'baggage',
    'crew',
    'disruptions',
    'recoveryPlans',
    'operationalHistory',
  ],
  properties: {
    airports: { type: 'array', items: { $ref: '#/$defs/Airport' } },
    flights: { type: 'array', items: { $ref: '#/$defs/Flight' } },
    passengers: { type: 'array', items: { $ref: '#/$defs/Passenger' } },
    bookings: { type: 'array', items: { $ref: '#/$defs/Booking' } },
    gates: { type: 'array', items: { $ref: '#/$defs/Gate' } },
    baggage: { type: 'array', items: { $ref: '#/$defs/Baggage' } },
    crew: { type: 'array', items: { $ref: '#/$defs/Crew' } },
    disruptions: { type: 'array', items: { $ref: '#/$defs/Disruption' } },
    recoveryPlans: { type: 'array', items: { $ref: '#/$defs/RecoveryPlan' } },
    operationalHistory: { type: 'array', items: { $ref: '#/$defs/OperationalHistory' } },
  },
  $defs: {
    Airport: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'name', 'iataCode', 'city', 'country'],
      properties: {
        id: { type: 'string', maxLength: SCHEMA_CONSTRAINTS.airportId.maxLength, pattern: SCHEMA_CONSTRAINTS.airportId.patternText },
        name: { type: 'string', minLength: SCHEMA_CONSTRAINTS.airportName.minLength, maxLength: SCHEMA_CONSTRAINTS.airportName.maxLength },
        iataCode: { type: 'string', minLength: 3, maxLength: 3, pattern: SCHEMA_CONSTRAINTS.iataCode.patternText },
        city: { type: 'string', minLength: 2, maxLength: 80 },
        country: { type: 'string', minLength: 2, maxLength: 80 },
      },
    },
    Flight: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'flightNumber', 'originAirportId', 'destinationAirportId', 'scheduledDepartureTime', 'estimatedDepartureTime', 'scheduledArrivalTime', 'estimatedArrivalTime', 'status'],
      properties: {
        id: { type: 'string', maxLength: SCHEMA_CONSTRAINTS.flightId.maxLength, pattern: SCHEMA_CONSTRAINTS.flightId.patternText },
        flightNumber: { type: 'string', maxLength: SCHEMA_CONSTRAINTS.flightNumber.maxLength, pattern: SCHEMA_CONSTRAINTS.flightNumber.patternText },
        originAirportId: { type: 'string' },
        destinationAirportId: { type: 'string' },
        scheduledDepartureTime: { type: 'string', format: 'date-time' },
        estimatedDepartureTime: { type: 'string', format: 'date-time' },
        scheduledArrivalTime: { type: 'string', format: 'date-time' },
        estimatedArrivalTime: { type: 'string', format: 'date-time' },
        status: { type: 'string', enum: Object.values(FlightStatus) },
      },
    },
    Passenger: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'fullName', 'email', 'phoneNumber', 'identificationNumber', 'createdAt', 'updatedAt'],
      properties: {
        id: { type: 'string', maxLength: SCHEMA_CONSTRAINTS.passengerId.maxLength },
        fullName: { type: 'string', minLength: 2, maxLength: 120 },
        email: { type: 'string', maxLength: 120, pattern: SCHEMA_CONSTRAINTS.email.patternText },
        phoneNumber: { type: 'string', maxLength: 24, pattern: SCHEMA_CONSTRAINTS.phoneNumber.patternText },
        identificationNumber: { type: 'string', minLength: 5, maxLength: 40 },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    },
    Booking: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'bookingReference', 'passengerId', 'flightId', 'bookingDate', 'seatNumber', 'bookingStatus', 'travelStatus', 'createdAt', 'updatedAt'],
      properties: {
        id: { type: 'string', maxLength: SCHEMA_CONSTRAINTS.bookingId.maxLength },
        bookingReference: { type: 'string', minLength: 6, maxLength: 6, pattern: SCHEMA_CONSTRAINTS.bookingReference.patternText },
        passengerId: { type: 'string' },
        flightId: { type: 'string' },
        bookingDate: { type: 'string', format: 'date-time' },
        seatNumber: { type: 'string', maxLength: 4, pattern: SCHEMA_CONSTRAINTS.seatNumber.patternText },
        bookingStatus: { type: 'string', enum: Object.values(BookingStatus) },
        travelStatus: { type: 'string', enum: Object.values(TravelStatus) },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    },
    Gate: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'airportId', 'terminal', 'gateCode', 'status', 'assignedFlightId', 'createdAt', 'updatedAt'],
      properties: {
        id: { type: 'string', maxLength: SCHEMA_CONSTRAINTS.gateId.maxLength },
        airportId: { type: 'string' },
        terminal: { type: 'string', minLength: 1, maxLength: 40 },
        gateCode: { type: 'string', maxLength: 8, pattern: SCHEMA_CONSTRAINTS.gateCode.patternText },
        status: { type: 'string', enum: Object.values(GateStatus) },
        assignedFlightId: { type: ['string', 'null'] },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    },
    Baggage: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'tagNumber', 'bookingId', 'passengerId', 'flightId', 'weightKg', 'baggageType', 'status', 'createdAt', 'updatedAt'],
      properties: {
        id: { type: 'string', maxLength: SCHEMA_CONSTRAINTS.baggageId.maxLength },
        tagNumber: { type: 'string', minLength: 6, maxLength: 16, pattern: SCHEMA_CONSTRAINTS.tagNumber.patternText },
        bookingId: { type: 'string' },
        passengerId: { type: 'string' },
        flightId: { type: 'string' },
        weightKg: { type: 'number', minimum: SCHEMA_CONSTRAINTS.weightKg.min, maximum: SCHEMA_CONSTRAINTS.weightKg.max },
        baggageType: { type: 'string', enum: Object.values(BaggageType) },
        status: { type: 'string', enum: Object.values(BaggageStatus) },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    },
    Crew: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'employeeCode', 'fullName', 'role', 'baseAirportId', 'assignedFlightId', 'email', 'phoneNumber', 'status', 'createdAt', 'updatedAt'],
      properties: {
        id: { type: 'string', maxLength: SCHEMA_CONSTRAINTS.crewId.maxLength },
        employeeCode: { type: 'string', minLength: 4, maxLength: 20, pattern: SCHEMA_CONSTRAINTS.employeeCode.patternText },
        fullName: { type: 'string', minLength: 2, maxLength: 120 },
        role: { type: 'string', enum: Object.values(CrewRole) },
        baseAirportId: { type: 'string' },
        assignedFlightId: { type: ['string', 'null'] },
        email: { type: 'string', maxLength: 120, pattern: SCHEMA_CONSTRAINTS.email.patternText },
        phoneNumber: { type: 'string', maxLength: 24, pattern: SCHEMA_CONSTRAINTS.phoneNumber.patternText },
        status: { type: 'string', enum: Object.values(CrewStatus) },
        createdAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    },
    Disruption: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'disruptionType', 'severity', 'affectedFlightIds', 'rootCause', 'description', 'status', 'reportedAt', 'updatedAt'],
      properties: {
        id: { type: 'string', maxLength: SCHEMA_CONSTRAINTS.disruptionId.maxLength, pattern: SCHEMA_CONSTRAINTS.disruptionId.patternText },
        disruptionType: { type: 'string', enum: Object.values(DisruptionType) },
        severity: { type: 'string', enum: Object.values(DisruptionSeverity) },
        affectedFlightIds: { type: 'array', minItems: 1, uniqueItems: true, items: { type: 'string' } },
        rootCause: { type: 'string', minLength: SCHEMA_CONSTRAINTS.rootCause.minLength, maxLength: SCHEMA_CONSTRAINTS.rootCause.maxLength },
        description: { type: 'string', minLength: SCHEMA_CONSTRAINTS.description.minLength, maxLength: SCHEMA_CONSTRAINTS.description.maxLength },
        status: { type: 'string', enum: Object.values(DisruptionStatus) },
        reportedAt: { type: 'string', format: 'date-time' },
        updatedAt: { type: 'string', format: 'date-time' },
      },
    },
    RecoveryPlan: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'disruptionId', 'recoveryStrategy', 'actionDescription', 'assignedTeam', 'priority', 'estimatedRecoveryTime', 'status', 'createdAt', 'completedAt'],
      properties: {
        id: { type: 'string', maxLength: SCHEMA_CONSTRAINTS.recoveryPlanId.maxLength, pattern: SCHEMA_CONSTRAINTS.recoveryPlanId.patternText },
        disruptionId: { type: 'string' },
        recoveryStrategy: { type: 'string', minLength: SCHEMA_CONSTRAINTS.recoveryStrategy.minLength, maxLength: SCHEMA_CONSTRAINTS.recoveryStrategy.maxLength },
        actionDescription: { type: 'string', minLength: SCHEMA_CONSTRAINTS.actionDescription.minLength, maxLength: SCHEMA_CONSTRAINTS.actionDescription.maxLength },
        assignedTeam: { type: 'string', minLength: SCHEMA_CONSTRAINTS.assignedTeam.minLength, maxLength: SCHEMA_CONSTRAINTS.assignedTeam.maxLength },
        priority: { type: 'string', enum: Object.values(RecoveryPriority) },
        estimatedRecoveryTime: { type: 'string', minLength: SCHEMA_CONSTRAINTS.estimatedRecoveryTime.minLength, maxLength: SCHEMA_CONSTRAINTS.estimatedRecoveryTime.maxLength },
        status: { type: 'string', enum: Object.values(RecoveryStatus) },
        createdAt: { type: 'string', format: 'date-time' },
        completedAt: { type: ['string', 'null'], format: 'date-time' },
      },
    },
    OperationalHistory: {
      type: 'object',
      additionalProperties: false,
      required: ['id', 'disruptionId', 'flightId', 'eventDescription', 'actionTaken', 'previousStatus', 'newStatus', 'timestamp'],
      properties: {
        id: { type: 'string', maxLength: SCHEMA_CONSTRAINTS.historyId.maxLength, pattern: SCHEMA_CONSTRAINTS.historyId.patternText },
        disruptionId: { type: 'string' },
        flightId: { type: 'string' },
        eventDescription: { type: 'string', minLength: SCHEMA_CONSTRAINTS.eventDescription.minLength, maxLength: SCHEMA_CONSTRAINTS.eventDescription.maxLength },
        actionTaken: { type: 'string', minLength: SCHEMA_CONSTRAINTS.actionTaken.minLength, maxLength: SCHEMA_CONSTRAINTS.actionTaken.maxLength },
        previousStatus: { type: ['string', 'null'], maxLength: SCHEMA_CONSTRAINTS.statusLabel.maxLength },
        newStatus: { type: 'string', minLength: SCHEMA_CONSTRAINTS.statusLabel.minLength, maxLength: SCHEMA_CONSTRAINTS.statusLabel.maxLength },
        timestamp: { type: 'string', format: 'date-time' },
      },
    },
  },
};
