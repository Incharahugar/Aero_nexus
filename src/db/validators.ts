import {
  type Airport,
  type Baggage,
  BaggageStatus,
  BaggageType,
  type Booking,
  BookingStatus,
  type Crew,
  CrewRole,
  CrewStatus,
  type DatabaseState,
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
  RecoveryPriority,
  RecoveryStatus,
  TravelStatus,
  type ValidationIssue,
  type ValidationResult,
} from './models';

export const SCHEMA_CONSTRAINTS = {
  airportId: {
    pattern: /^[A-Z0-9][A-Z0-9_-]{2,31}$/,
    patternText: '^[A-Z0-9][A-Z0-9_-]{2,31}$',
    maxLength: 32,
  },
  airportName: {
    minLength: 3,
    maxLength: 120,
  },
  iataCode: {
    pattern: /^[A-Z]{3}$/,
    patternText: '^[A-Z]{3}$',
    length: 3,
  },
  city: {
    minLength: 2,
    maxLength: 80,
  },
  country: {
    minLength: 2,
    maxLength: 80,
  },
  flightId: {
    pattern: /^[A-Z0-9][A-Z0-9_-]{2,31}$/,
    patternText: '^[A-Z0-9][A-Z0-9_-]{2,31}$',
    maxLength: 32,
  },
  flightNumber: {
    pattern: /^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$/,
    patternText: '^[A-Z0-9]{2,3}\\d{1,4}[A-Z]?$',
    maxLength: 8,
  },
  passengerId: {
    pattern: /^[A-Z0-9][A-Z0-9_-]{2,31}$/,
    patternText: '^[A-Z0-9][A-Z0-9_-]{2,31}$',
    maxLength: 32,
  },
  fullName: {
    minLength: 2,
    maxLength: 120,
  },
  email: {
    pattern: /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/,
    patternText: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$',
    maxLength: 120,
  },
  phoneNumber: {
    pattern: /^\+?[0-9][0-9\s\-()]{6,22}$/,
    patternText: '^\\+?[0-9][0-9\\s\\-()]{6,22}$',
    maxLength: 24,
  },
  identificationNumber: {
    pattern: /^[A-Z0-9][A-Z0-9\-\s/]{4,39}$/,
    patternText: '^[A-Z0-9][A-Z0-9\\-\\s/]{4,39}$',
    minLength: 5,
    maxLength: 40,
  },
  bookingId: {
    pattern: /^[A-Z0-9][A-Z0-9_-]{2,31}$/,
    patternText: '^[A-Z0-9][A-Z0-9_-]{2,31}$',
    maxLength: 32,
  },
  bookingReference: {
    pattern: /^[A-Z0-9]{6}$/,
    patternText: '^[A-Z0-9]{6}$',
    length: 6,
  },
  seatNumber: {
    pattern: /^[1-9]\d{0,2}[A-K]$/,
    patternText: '^[1-9]\\d{0,2}[A-K]$',
    maxLength: 4,
  },
  gateId: {
    pattern: /^[A-Z0-9][A-Z0-9_-]{2,31}$/,
    patternText: '^[A-Z0-9][A-Z0-9_-]{2,31}$',
    maxLength: 32,
  },
  terminal: {
    minLength: 1,
    maxLength: 40,
  },
  gateCode: {
    pattern: /^[A-Z0-9][A-Z0-9-]{0,7}$/,
    patternText: '^[A-Z0-9][A-Z0-9-]{0,7}$',
    maxLength: 8,
  },
  baggageId: {
    pattern: /^[A-Z0-9][A-Z0-9_-]{2,31}$/,
    patternText: '^[A-Z0-9][A-Z0-9_-]{2,31}$',
    maxLength: 32,
  },
  tagNumber: {
    pattern: /^[A-Z0-9][A-Z0-9-]{5,15}$/,
    patternText: '^[A-Z0-9][A-Z0-9-]{5,15}$',
    minLength: 6,
    maxLength: 16,
  },
  weightKg: {
    min: 0.1,
    max: 100,
  },
  crewId: {
    pattern: /^[A-Z0-9][A-Z0-9_-]{2,31}$/,
    patternText: '^[A-Z0-9][A-Z0-9_-]{2,31}$',
    maxLength: 32,
  },
  employeeCode: {
    pattern: /^[A-Z0-9][A-Z0-9-]{3,19}$/,
    patternText: '^[A-Z0-9][A-Z0-9-]{3,19}$',
    minLength: 4,
    maxLength: 20,
  },
  disruptionId: {
    pattern: /^[A-Z0-9][A-Z0-9_-]{2,31}$/,
    patternText: '^[A-Z0-9][A-Z0-9_-]{2,31}$',
    maxLength: 32,
  },
  rootCause: {
    minLength: 3,
    maxLength: 160,
  },
  description: {
    minLength: 5,
    maxLength: 1000,
  },
  recoveryPlanId: {
    pattern: /^[A-Z0-9][A-Z0-9_-]{2,31}$/,
    patternText: '^[A-Z0-9][A-Z0-9_-]{2,31}$',
    maxLength: 32,
  },
  recoveryStrategy: {
    minLength: 3,
    maxLength: 140,
  },
  actionDescription: {
    minLength: 5,
    maxLength: 1000,
  },
  assignedTeam: {
    minLength: 2,
    maxLength: 100,
  },
  estimatedRecoveryTime: {
    minLength: 2,
    maxLength: 60,
  },
  historyId: {
    pattern: /^[A-Z0-9][A-Z0-9_-]{2,31}$/,
    patternText: '^[A-Z0-9][A-Z0-9_-]{2,31}$',
    maxLength: 32,
  },
  eventDescription: {
    minLength: 4,
    maxLength: 400,
  },
  actionTaken: {
    minLength: 3,
    maxLength: 400,
  },
  statusLabel: {
    minLength: 2,
    maxLength: 40,
  },
} as const;

const ISO_TIMESTAMP_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

const VALID_STATUS_VALUES = new Set<string>(Object.values(FlightStatus));
const VALID_BOOKING_STATUS_VALUES = new Set<string>(Object.values(BookingStatus));
const VALID_TRAVEL_STATUS_VALUES = new Set<string>(Object.values(TravelStatus));
const VALID_GATE_STATUS_VALUES = new Set<string>(Object.values(GateStatus));
const VALID_BAGGAGE_TYPE_VALUES = new Set<string>(Object.values(BaggageType));
const VALID_BAGGAGE_STATUS_VALUES = new Set<string>(Object.values(BaggageStatus));
const VALID_CREW_ROLE_VALUES = new Set<string>(Object.values(CrewRole));
const VALID_CREW_STATUS_VALUES = new Set<string>(Object.values(CrewStatus));
const VALID_DISRUPTION_TYPE_VALUES = new Set<string>(Object.values(DisruptionType));
const VALID_DISRUPTION_SEVERITY_VALUES = new Set<string>(Object.values(DisruptionSeverity));
const VALID_DISRUPTION_STATUS_VALUES = new Set<string>(Object.values(DisruptionStatus));
const VALID_RECOVERY_PRIORITY_VALUES = new Set<string>(Object.values(RecoveryPriority));
const VALID_RECOVERY_STATUS_VALUES = new Set<string>(Object.values(RecoveryStatus));

export function normalizeAirportInput(input: Partial<Airport>): Airport {
  return {
    id: (input.id ?? '').trim().toUpperCase(),
    name: (input.name ?? '').trim(),
    iataCode: (input.iataCode ?? '').trim().toUpperCase(),
    city: (input.city ?? '').trim(),
    country: (input.country ?? '').trim(),
  };
}

export function normalizeFlightInput(input: Partial<Flight>): Flight {
  return {
    id: (input.id ?? '').trim().toUpperCase(),
    flightNumber: (input.flightNumber ?? '').trim().toUpperCase(),
    originAirportId: (input.originAirportId ?? '').trim().toUpperCase(),
    destinationAirportId: (input.destinationAirportId ?? '').trim().toUpperCase(),
    scheduledDepartureTime: normalizeTimestamp(input.scheduledDepartureTime ?? ''),
    estimatedDepartureTime: normalizeTimestamp(input.estimatedDepartureTime ?? ''),
    scheduledArrivalTime: normalizeTimestamp(input.scheduledArrivalTime ?? ''),
    estimatedArrivalTime: normalizeTimestamp(input.estimatedArrivalTime ?? ''),
    status: (input.status ?? FlightStatus.SCHEDULED) as FlightStatus,
  };
}

function normalizeTimestamp(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (ISO_TIMESTAMP_REGEX.test(trimmed)) {
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? trimmed : parsed.toISOString();
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString();
  }
  return trimmed;
}

function isValidIsoTimestamp(value: string): boolean {
  if (!ISO_TIMESTAMP_REGEX.test(value)) return false;
  return !Number.isNaN(new Date(value).getTime());
}

export function validateAirport(
  input: Partial<Airport>,
  existingAirports: Airport[],
  originalId?: string
): ValidationResult<Airport> {
  const normalized = normalizeAirportInput(input);
  const issues: ValidationIssue[] = [];

  if (!normalized.id) {
    issues.push({ field: 'id', message: 'Airport ID is required.' });
  } else if (!SCHEMA_CONSTRAINTS.airportId.pattern.test(normalized.id)) {
    issues.push({
      field: 'id',
      message:
        'Airport ID must be 3–32 characters using uppercase letters, digits, hyphens, or underscores.',
    });
  } else {
    const duplicateId = existingAirports.find(
      (a) => a.id === normalized.id && a.id !== originalId
    );
    if (duplicateId) {
      issues.push({
        field: 'id',
        message: `Airport ID "${normalized.id}" already exists.`,
      });
    }
  }

  if (!normalized.name) {
    issues.push({ field: 'name', message: 'Airport name is required.' });
  } else if (
    normalized.name.length < SCHEMA_CONSTRAINTS.airportName.minLength ||
    normalized.name.length > SCHEMA_CONSTRAINTS.airportName.maxLength
  ) {
    issues.push({
      field: 'name',
      message: `Airport name must be between ${SCHEMA_CONSTRAINTS.airportName.minLength} and ${SCHEMA_CONSTRAINTS.airportName.maxLength} characters.`,
    });
  }

  if (!normalized.iataCode) {
    issues.push({ field: 'iataCode', message: 'IATA airport code is required.' });
  } else if (!SCHEMA_CONSTRAINTS.iataCode.pattern.test(normalized.iataCode)) {
    issues.push({
      field: 'iataCode',
      message: 'IATA code must be exactly 3 uppercase letters (e.g., JFK).',
    });
  } else {
    const duplicateCode = existingAirports.find(
      (a) => a.iataCode === normalized.iataCode && a.id !== originalId
    );
    if (duplicateCode) {
      issues.push({
        field: 'iataCode',
        message: `IATA code "${normalized.iataCode}" is already assigned to ${duplicateCode.name}.`,
      });
    }
  }

  if (!normalized.city) {
    issues.push({ field: 'city', message: 'City is required.' });
  } else if (
    normalized.city.length < SCHEMA_CONSTRAINTS.city.minLength ||
    normalized.city.length > SCHEMA_CONSTRAINTS.city.maxLength
  ) {
    issues.push({
      field: 'city',
      message: `City must be between ${SCHEMA_CONSTRAINTS.city.minLength} and ${SCHEMA_CONSTRAINTS.city.maxLength} characters.`,
    });
  }

  if (!normalized.country) {
    issues.push({ field: 'country', message: 'Country is required.' });
  } else if (
    normalized.country.length < SCHEMA_CONSTRAINTS.country.minLength ||
    normalized.country.length > SCHEMA_CONSTRAINTS.country.maxLength
  ) {
    issues.push({
      field: 'country',
      message: `Country must be between ${SCHEMA_CONSTRAINTS.country.minLength} and ${SCHEMA_CONSTRAINTS.country.maxLength} characters.`,
    });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, value: normalized };
}

export function validateFlight(
  input: Partial<Flight>,
  existingFlights: Flight[],
  existingAirports: Airport[],
  originalId?: string
): ValidationResult<Flight> {
  const normalized = normalizeFlightInput(input);
  const issues: ValidationIssue[] = [];
  const airportIds = new Set(existingAirports.map((a) => a.id));

  if (!normalized.id) {
    issues.push({ field: 'id', message: 'Flight ID is required.' });
  } else if (!SCHEMA_CONSTRAINTS.flightId.pattern.test(normalized.id)) {
    issues.push({
      field: 'id',
      message:
        'Flight ID must be 3–32 characters using uppercase letters, digits, hyphens, or underscores.',
    });
  } else {
    const duplicateId = existingFlights.find(
      (f) => f.id === normalized.id && f.id !== originalId
    );
    if (duplicateId) {
      issues.push({
        field: 'id',
        message: `Flight ID "${normalized.id}" already exists.`,
      });
    }
  }

  if (!normalized.flightNumber) {
    issues.push({ field: 'flightNumber', message: 'Flight number is required.' });
  } else if (!SCHEMA_CONSTRAINTS.flightNumber.pattern.test(normalized.flightNumber)) {
    issues.push({
      field: 'flightNumber',
      message: 'Flight number must follow standard format (e.g., AN101 or BA117).',
    });
  }

  if (!normalized.originAirportId) {
    issues.push({
      field: 'originAirportId',
      message: 'Origin airport reference is required.',
    });
  } else if (!airportIds.has(normalized.originAirportId)) {
    issues.push({
      field: 'originAirportId',
      message: `Origin airport ID "${normalized.originAirportId}" does not exist in airports.`,
    });
  }

  if (!normalized.destinationAirportId) {
    issues.push({
      field: 'destinationAirportId',
      message: 'Destination airport reference is required.',
    });
  } else if (!airportIds.has(normalized.destinationAirportId)) {
    issues.push({
      field: 'destinationAirportId',
      message: `Destination airport ID "${normalized.destinationAirportId}" does not exist in airports.`,
    });
  }

  if (
    normalized.originAirportId &&
    normalized.destinationAirportId &&
    normalized.originAirportId === normalized.destinationAirportId
  ) {
    issues.push({
      field: 'destinationAirportId',
      message: 'Destination airport must differ from the origin airport.',
    });
  }

  const depSchedOk = isValidIsoTimestamp(normalized.scheduledDepartureTime);
  const depEstOk = isValidIsoTimestamp(normalized.estimatedDepartureTime);
  const arrSchedOk = isValidIsoTimestamp(normalized.scheduledArrivalTime);
  const arrEstOk = isValidIsoTimestamp(normalized.estimatedArrivalTime);

  if (!normalized.scheduledDepartureTime) {
    issues.push({
      field: 'scheduledDepartureTime',
      message: 'Scheduled departure time is required.',
    });
  } else if (!depSchedOk) {
    issues.push({
      field: 'scheduledDepartureTime',
      message: 'Scheduled departure time must be a valid ISO-8601 timestamp.',
    });
  }

  if (!normalized.estimatedDepartureTime) {
    issues.push({
      field: 'estimatedDepartureTime',
      message: 'Estimated departure time is required.',
    });
  } else if (!depEstOk) {
    issues.push({
      field: 'estimatedDepartureTime',
      message: 'Estimated departure time must be a valid ISO-8601 timestamp.',
    });
  }

  if (!normalized.scheduledArrivalTime) {
    issues.push({
      field: 'scheduledArrivalTime',
      message: 'Scheduled arrival time is required.',
    });
  } else if (!arrSchedOk) {
    issues.push({
      field: 'scheduledArrivalTime',
      message: 'Scheduled arrival time must be a valid ISO-8601 timestamp.',
    });
  }

  if (!normalized.estimatedArrivalTime) {
    issues.push({
      field: 'estimatedArrivalTime',
      message: 'Estimated arrival time is required.',
    });
  } else if (!arrEstOk) {
    issues.push({
      field: 'estimatedArrivalTime',
      message: 'Estimated arrival time must be a valid ISO-8601 timestamp.',
    });
  }

  if (depSchedOk && arrSchedOk) {
    if (
      new Date(normalized.scheduledArrivalTime).getTime() <=
      new Date(normalized.scheduledDepartureTime).getTime()
    ) {
      issues.push({
        field: 'scheduledArrivalTime',
        message: 'Scheduled arrival time must be after scheduled departure time.',
      });
    }
  }

  if (depEstOk && arrEstOk) {
    if (
      new Date(normalized.estimatedArrivalTime).getTime() <=
      new Date(normalized.estimatedDepartureTime).getTime()
    ) {
      issues.push({
        field: 'estimatedArrivalTime',
        message: 'Estimated arrival time must be after estimated departure time.',
      });
    }
  }

  if (!VALID_STATUS_VALUES.has(normalized.status)) {
    issues.push({
      field: 'status',
      message: `Flight status must be one of: ${Array.from(VALID_STATUS_VALUES).join(', ')}.`,
    });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, value: normalized };
}

export function normalizePassengerInput(
  input: Partial<Passenger>,
  fallbackNow?: string
): Passenger {
  const now = fallbackNow ?? new Date().toISOString();
  return {
    id: (input.id ?? '').trim().toUpperCase(),
    fullName: (input.fullName ?? '').trim(),
    email: (input.email ?? '').trim().toLowerCase(),
    phoneNumber: (input.phoneNumber ?? '').trim(),
    identificationNumber: (input.identificationNumber ?? '').trim().toUpperCase(),
    createdAt: normalizeTimestamp(input.createdAt ?? now),
    updatedAt: normalizeTimestamp(input.updatedAt ?? now),
  };
}

export function normalizeBookingInput(
  input: Partial<Booking>,
  fallbackNow?: string
): Booking {
  const now = fallbackNow ?? new Date().toISOString();
  return {
    id: (input.id ?? '').trim().toUpperCase(),
    bookingReference: (input.bookingReference ?? '').trim().toUpperCase(),
    passengerId: (input.passengerId ?? '').trim().toUpperCase(),
    flightId: (input.flightId ?? '').trim().toUpperCase(),
    bookingDate: normalizeTimestamp(input.bookingDate ?? now),
    seatNumber: (input.seatNumber ?? '').trim().toUpperCase(),
    bookingStatus: (input.bookingStatus ?? BookingStatus.CONFIRMED) as BookingStatus,
    travelStatus: (input.travelStatus ?? TravelStatus.UPCOMING) as TravelStatus,
    createdAt: normalizeTimestamp(input.createdAt ?? now),
    updatedAt: normalizeTimestamp(input.updatedAt ?? now),
  };
}

export function validatePassenger(
  input: Partial<Passenger>,
  existingPassengers: Passenger[],
  originalId?: string
): ValidationResult<Passenger> {
  const normalized = normalizePassengerInput(input);
  const issues: ValidationIssue[] = [];

  if (!normalized.id) {
    issues.push({ field: 'id', message: 'Passenger ID is required.' });
  } else if (!SCHEMA_CONSTRAINTS.passengerId.pattern.test(normalized.id)) {
    issues.push({
      field: 'id',
      message:
        'Passenger ID must be 3–32 characters using uppercase letters, digits, hyphens, or underscores.',
    });
  } else {
    const duplicateId = existingPassengers.find(
      (p) => p.id === normalized.id && p.id !== originalId
    );
    if (duplicateId) {
      issues.push({
        field: 'id',
        message: `Passenger ID "${normalized.id}" already exists.`,
      });
    }
  }

  if (!normalized.fullName) {
    issues.push({ field: 'fullName', message: 'Full name is required.' });
  } else if (
    normalized.fullName.length < SCHEMA_CONSTRAINTS.fullName.minLength ||
    normalized.fullName.length > SCHEMA_CONSTRAINTS.fullName.maxLength
  ) {
    issues.push({
      field: 'fullName',
      message: `Full name must be between ${SCHEMA_CONSTRAINTS.fullName.minLength} and ${SCHEMA_CONSTRAINTS.fullName.maxLength} characters.`,
    });
  }

  if (!normalized.email) {
    issues.push({ field: 'email', message: 'Email address is required.' });
  } else if (
    normalized.email.length > SCHEMA_CONSTRAINTS.email.maxLength ||
    !SCHEMA_CONSTRAINTS.email.pattern.test(normalized.email)
  ) {
    issues.push({
      field: 'email',
      message: 'Enter a valid email address (e.g., alex.morgan@example.com).',
    });
  } else {
    const duplicateEmail = existingPassengers.find(
      (p) => p.email.toLowerCase() === normalized.email && p.id !== originalId
    );
    if (duplicateEmail) {
      issues.push({
        field: 'email',
        message: `Email "${normalized.email}" is already registered to ${duplicateEmail.fullName}.`,
      });
    }
  }

  if (!normalized.phoneNumber) {
    issues.push({ field: 'phoneNumber', message: 'Phone number is required.' });
  } else if (
    normalized.phoneNumber.length > SCHEMA_CONSTRAINTS.phoneNumber.maxLength ||
    !SCHEMA_CONSTRAINTS.phoneNumber.pattern.test(normalized.phoneNumber)
  ) {
    issues.push({
      field: 'phoneNumber',
      message: 'Enter a valid phone number (7–24 characters, e.g., +1 212 555 0194).',
    });
  }

  if (!normalized.identificationNumber) {
    issues.push({
      field: 'identificationNumber',
      message: 'Passport or identification number is required.',
    });
  } else if (
    normalized.identificationNumber.length <
      SCHEMA_CONSTRAINTS.identificationNumber.minLength ||
    normalized.identificationNumber.length >
      SCHEMA_CONSTRAINTS.identificationNumber.maxLength ||
    !SCHEMA_CONSTRAINTS.identificationNumber.pattern.test(
      normalized.identificationNumber
    )
  ) {
    issues.push({
      field: 'identificationNumber',
      message:
        'Identification details must be 5–40 uppercase alphanumeric characters (hyphens, spaces, or slashes allowed).',
    });
  }

  const createdOk = isValidIsoTimestamp(normalized.createdAt);
  const updatedOk = isValidIsoTimestamp(normalized.updatedAt);

  if (!createdOk) {
    issues.push({
      field: 'createdAt',
      message: 'Created timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (!updatedOk) {
    issues.push({
      field: 'updatedAt',
      message: 'Updated timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (
    createdOk &&
    updatedOk &&
    new Date(normalized.updatedAt).getTime() < new Date(normalized.createdAt).getTime()
  ) {
    issues.push({
      field: 'updatedAt',
      message: 'Updated timestamp cannot be earlier than created timestamp.',
    });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, value: normalized };
}

export function validateBooking(
  input: Partial<Booking>,
  existingBookings: Booking[],
  existingPassengers: Passenger[],
  existingFlights: Flight[],
  originalId?: string
): ValidationResult<Booking> {
  const normalized = normalizeBookingInput(input);
  const issues: ValidationIssue[] = [];
  const passengerIds = new Set(existingPassengers.map((p) => p.id));
  const flightIds = new Set(existingFlights.map((f) => f.id));

  if (!normalized.id) {
    issues.push({ field: 'id', message: 'Booking ID is required.' });
  } else if (!SCHEMA_CONSTRAINTS.bookingId.pattern.test(normalized.id)) {
    issues.push({
      field: 'id',
      message:
        'Booking ID must be 3–32 characters using uppercase letters, digits, hyphens, or underscores.',
    });
  } else {
    const duplicateId = existingBookings.find(
      (b) => b.id === normalized.id && b.id !== originalId
    );
    if (duplicateId) {
      issues.push({
        field: 'id',
        message: `Booking ID "${normalized.id}" already exists.`,
      });
    }
  }

  if (!normalized.bookingReference) {
    issues.push({
      field: 'bookingReference',
      message: 'Booking reference is required.',
    });
  } else if (
    !SCHEMA_CONSTRAINTS.bookingReference.pattern.test(normalized.bookingReference)
  ) {
    issues.push({
      field: 'bookingReference',
      message:
        'Booking reference must be exactly 6 uppercase letters or digits (e.g., ANX7K2).',
    });
  } else {
    const duplicateRef = existingBookings.find(
      (b) =>
        b.bookingReference === normalized.bookingReference && b.id !== originalId
    );
    if (duplicateRef) {
      issues.push({
        field: 'bookingReference',
        message: `Booking reference "${normalized.bookingReference}" is already assigned to booking ${duplicateRef.id}.`,
      });
    }
  }

  if (!normalized.passengerId) {
    issues.push({
      field: 'passengerId',
      message: 'Passenger reference is required.',
    });
  } else if (!passengerIds.has(normalized.passengerId)) {
    issues.push({
      field: 'passengerId',
      message: `Passenger ID "${normalized.passengerId}" does not exist in passengers.`,
    });
  }

  if (!normalized.flightId) {
    issues.push({
      field: 'flightId',
      message: 'Flight reference is required.',
    });
  } else if (!flightIds.has(normalized.flightId)) {
    issues.push({
      field: 'flightId',
      message: `Flight ID "${normalized.flightId}" does not exist in flights.`,
    });
  }

  if (!normalized.bookingDate) {
    issues.push({ field: 'bookingDate', message: 'Booking date is required.' });
  } else if (!isValidIsoTimestamp(normalized.bookingDate)) {
    issues.push({
      field: 'bookingDate',
      message: 'Booking date must be a valid ISO-8601 UTC timestamp.',
    });
  }

  if (!normalized.seatNumber) {
    issues.push({ field: 'seatNumber', message: 'Seat number is required.' });
  } else if (!SCHEMA_CONSTRAINTS.seatNumber.pattern.test(normalized.seatNumber)) {
    issues.push({
      field: 'seatNumber',
      message: 'Seat number must be a row number followed by A–K (e.g., 12A).',
    });
  } else if (
    normalized.flightId &&
    normalized.bookingStatus !== BookingStatus.CANCELLED
  ) {
    const seatConflict = existingBookings.find(
      (b) =>
        b.id !== originalId &&
        b.flightId === normalized.flightId &&
        b.seatNumber === normalized.seatNumber &&
        b.bookingStatus !== BookingStatus.CANCELLED
    );
    if (seatConflict) {
      issues.push({
        field: 'seatNumber',
        message: `Seat ${normalized.seatNumber} is already reserved on ${normalized.flightId} (booking ${seatConflict.bookingReference}).`,
      });
    }
  }

  if (!VALID_BOOKING_STATUS_VALUES.has(normalized.bookingStatus)) {
    issues.push({
      field: 'bookingStatus',
      message: `Booking status must be one of: ${Array.from(
        VALID_BOOKING_STATUS_VALUES
      ).join(', ')}.`,
    });
  }

  if (!VALID_TRAVEL_STATUS_VALUES.has(normalized.travelStatus)) {
    issues.push({
      field: 'travelStatus',
      message: `Travel status must be one of: ${Array.from(
        VALID_TRAVEL_STATUS_VALUES
      ).join(', ')}.`,
    });
  }

  const createdOk = isValidIsoTimestamp(normalized.createdAt);
  const updatedOk = isValidIsoTimestamp(normalized.updatedAt);

  if (!createdOk) {
    issues.push({
      field: 'createdAt',
      message: 'Created timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (!updatedOk) {
    issues.push({
      field: 'updatedAt',
      message: 'Updated timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (
    createdOk &&
    updatedOk &&
    new Date(normalized.updatedAt).getTime() < new Date(normalized.createdAt).getTime()
  ) {
    issues.push({
      field: 'updatedAt',
      message: 'Updated timestamp cannot be earlier than created timestamp.',
    });
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return { ok: true, value: normalized };
}

export function normalizeGateInput(input: Partial<Gate>, fallbackNow?: string): Gate {
  const now = fallbackNow ?? new Date().toISOString();
  const rawFlight = input.assignedFlightId;
  return {
    id: (input.id ?? '').trim().toUpperCase(),
    airportId: (input.airportId ?? '').trim().toUpperCase(),
    terminal: (input.terminal ?? '').trim(),
    gateCode: (input.gateCode ?? '').trim().toUpperCase(),
    status: (input.status ?? GateStatus.AVAILABLE) as GateStatus,
    assignedFlightId:
      typeof rawFlight === 'string' && rawFlight.trim()
        ? rawFlight.trim().toUpperCase()
        : null,
    createdAt: normalizeTimestamp(input.createdAt ?? now),
    updatedAt: normalizeTimestamp(input.updatedAt ?? now),
  };
}

export function validateGate(
  input: Partial<Gate>,
  existingGates: Gate[],
  existingAirports: Airport[],
  existingFlights: Flight[],
  originalId?: string
): ValidationResult<Gate> {
  const normalized = normalizeGateInput(input);
  const issues: ValidationIssue[] = [];
  const airportIds = new Set(existingAirports.map((a) => a.id));
  const flightsById = new Map(existingFlights.map((f) => [f.id, f]));

  if (!normalized.id) {
    issues.push({ field: 'id', message: 'Gate ID is required.' });
  } else if (!SCHEMA_CONSTRAINTS.gateId.pattern.test(normalized.id)) {
    issues.push({
      field: 'id',
      message:
        'Gate ID must be 3–32 characters using uppercase letters, digits, hyphens, or underscores.',
    });
  } else {
    const dupId = existingGates.find(
      (g) => g.id === normalized.id && g.id !== originalId
    );
    if (dupId) {
      issues.push({ field: 'id', message: `Gate ID "${normalized.id}" already exists.` });
    }
  }

  if (!normalized.airportId) {
    issues.push({ field: 'airportId', message: 'Airport reference is required.' });
  } else if (!airportIds.has(normalized.airportId)) {
    issues.push({
      field: 'airportId',
      message: `Airport ID "${normalized.airportId}" does not exist in airports.`,
    });
  }

  if (!normalized.terminal) {
    issues.push({ field: 'terminal', message: 'Terminal is required.' });
  } else if (normalized.terminal.length > SCHEMA_CONSTRAINTS.terminal.maxLength) {
    issues.push({
      field: 'terminal',
      message: `Terminal must be at most ${SCHEMA_CONSTRAINTS.terminal.maxLength} characters.`,
    });
  }

  if (!normalized.gateCode) {
    issues.push({ field: 'gateCode', message: 'Gate code is required.' });
  } else if (!SCHEMA_CONSTRAINTS.gateCode.pattern.test(normalized.gateCode)) {
    issues.push({
      field: 'gateCode',
      message: 'Gate code must be 1–8 uppercase letters, digits, or hyphens (e.g., B12).',
    });
  } else if (normalized.airportId) {
    const dupCode = existingGates.find(
      (g) =>
        g.id !== originalId &&
        g.airportId === normalized.airportId &&
        g.gateCode === normalized.gateCode
    );
    if (dupCode) {
      issues.push({
        field: 'gateCode',
        message: `Gate "${normalized.gateCode}" already exists at ${normalized.airportId}.`,
      });
    }
  }

  if (!VALID_GATE_STATUS_VALUES.has(normalized.status)) {
    issues.push({
      field: 'status',
      message: `Gate status must be one of: ${Array.from(VALID_GATE_STATUS_VALUES).join(', ')}.`,
    });
  }

  if (normalized.assignedFlightId !== null) {
    const flight = flightsById.get(normalized.assignedFlightId);
    if (!flight) {
      issues.push({
        field: 'assignedFlightId',
        message: `Flight ID "${normalized.assignedFlightId}" does not exist in flights.`,
      });
    } else if (
      normalized.airportId &&
      flight.originAirportId !== normalized.airportId &&
      flight.destinationAirportId !== normalized.airportId
    ) {
      issues.push({
        field: 'assignedFlightId',
        message: `Flight ${flight.flightNumber} does not depart from or arrive at ${normalized.airportId}.`,
      });
    }
  }

  const createdOk = isValidIsoTimestamp(normalized.createdAt);
  const updatedOk = isValidIsoTimestamp(normalized.updatedAt);
  if (!createdOk) {
    issues.push({
      field: 'createdAt',
      message: 'Created timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (!updatedOk) {
    issues.push({
      field: 'updatedAt',
      message: 'Updated timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (
    createdOk &&
    updatedOk &&
    new Date(normalized.updatedAt).getTime() < new Date(normalized.createdAt).getTime()
  ) {
    issues.push({
      field: 'updatedAt',
      message: 'Updated timestamp cannot be earlier than created timestamp.',
    });
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: normalized };
}

export function normalizeBaggageInput(
  input: Partial<Baggage>,
  fallbackNow?: string
): Baggage {
  const now = fallbackNow ?? new Date().toISOString();
  const parsedWeight =
    typeof input.weightKg === 'number'
      ? input.weightKg
      : Number.parseFloat(String(input.weightKg ?? ''));
  return {
    id: (input.id ?? '').trim().toUpperCase(),
    tagNumber: (input.tagNumber ?? '').trim().toUpperCase(),
    bookingId: (input.bookingId ?? '').trim().toUpperCase(),
    passengerId: (input.passengerId ?? '').trim().toUpperCase(),
    flightId: (input.flightId ?? '').trim().toUpperCase(),
    weightKg: Number.isFinite(parsedWeight) ? Math.round(parsedWeight * 10) / 10 : NaN,
    baggageType: (input.baggageType ?? BaggageType.CHECKED) as BaggageType,
    status: (input.status ?? BaggageStatus.CHECKED_IN) as BaggageStatus,
    createdAt: normalizeTimestamp(input.createdAt ?? now),
    updatedAt: normalizeTimestamp(input.updatedAt ?? now),
  };
}

export function validateBaggage(
  input: Partial<Baggage>,
  existingBaggage: Baggage[],
  existingBookings: Booking[],
  existingPassengers: Passenger[],
  existingFlights: Flight[],
  originalId?: string
): ValidationResult<Baggage> {
  const normalized = normalizeBaggageInput(input);
  const issues: ValidationIssue[] = [];
  const bookingsById = new Map(existingBookings.map((b) => [b.id, b]));
  const passengerIds = new Set(existingPassengers.map((p) => p.id));
  const flightIds = new Set(existingFlights.map((f) => f.id));

  if (!normalized.id) {
    issues.push({ field: 'id', message: 'Baggage ID is required.' });
  } else if (!SCHEMA_CONSTRAINTS.baggageId.pattern.test(normalized.id)) {
    issues.push({
      field: 'id',
      message:
        'Baggage ID must be 3–32 characters using uppercase letters, digits, hyphens, or underscores.',
    });
  } else {
    const dupId = existingBaggage.find(
      (b) => b.id === normalized.id && b.id !== originalId
    );
    if (dupId) {
      issues.push({
        field: 'id',
        message: `Baggage ID "${normalized.id}" already exists.`,
      });
    }
  }

  if (!normalized.tagNumber) {
    issues.push({ field: 'tagNumber', message: 'Tag number is required.' });
  } else if (!SCHEMA_CONSTRAINTS.tagNumber.pattern.test(normalized.tagNumber)) {
    issues.push({
      field: 'tagNumber',
      message: 'Tag number must be 6–16 uppercase alphanumeric characters or hyphens (e.g., ANX-884012).',
    });
  } else {
    const dupTag = existingBaggage.find(
      (b) => b.tagNumber === normalized.tagNumber && b.id !== originalId
    );
    if (dupTag) {
      issues.push({
        field: 'tagNumber',
        message: `Tag number "${normalized.tagNumber}" is already assigned to ${dupTag.id}.`,
      });
    }
  }

  const booking = bookingsById.get(normalized.bookingId);
  if (!normalized.bookingId) {
    issues.push({ field: 'bookingId', message: 'Booking reference is required.' });
  } else if (!booking) {
    issues.push({
      field: 'bookingId',
      message: `Booking ID "${normalized.bookingId}" does not exist in bookings.`,
    });
  }

  if (!normalized.passengerId) {
    issues.push({ field: 'passengerId', message: 'Passenger reference is required.' });
  } else if (!passengerIds.has(normalized.passengerId)) {
    issues.push({
      field: 'passengerId',
      message: `Passenger ID "${normalized.passengerId}" does not exist in passengers.`,
    });
  } else if (booking && booking.passengerId !== normalized.passengerId) {
    issues.push({
      field: 'passengerId',
      message: `Passenger ID "${normalized.passengerId}" does not match booking ${booking.bookingReference} (${booking.passengerId}).`,
    });
  }

  if (!normalized.flightId) {
    issues.push({ field: 'flightId', message: 'Flight reference is required.' });
  } else if (!flightIds.has(normalized.flightId)) {
    issues.push({
      field: 'flightId',
      message: `Flight ID "${normalized.flightId}" does not exist in flights.`,
    });
  } else if (booking && booking.flightId !== normalized.flightId) {
    issues.push({
      field: 'flightId',
      message: `Flight ID "${normalized.flightId}" does not match booking ${booking.bookingReference} (${booking.flightId}).`,
    });
  }

  if (
    !Number.isFinite(normalized.weightKg) ||
    normalized.weightKg < SCHEMA_CONSTRAINTS.weightKg.min ||
    normalized.weightKg > SCHEMA_CONSTRAINTS.weightKg.max
  ) {
    issues.push({
      field: 'weightKg',
      message: `Weight must be between ${SCHEMA_CONSTRAINTS.weightKg.min} and ${SCHEMA_CONSTRAINTS.weightKg.max} kg.`,
    });
  }

  if (!VALID_BAGGAGE_TYPE_VALUES.has(normalized.baggageType)) {
    issues.push({
      field: 'baggageType',
      message: `Baggage type must be one of: ${Array.from(VALID_BAGGAGE_TYPE_VALUES).join(', ')}.`,
    });
  }

  if (!VALID_BAGGAGE_STATUS_VALUES.has(normalized.status)) {
    issues.push({
      field: 'status',
      message: `Baggage status must be one of: ${Array.from(VALID_BAGGAGE_STATUS_VALUES).join(', ')}.`,
    });
  }

  const createdOk = isValidIsoTimestamp(normalized.createdAt);
  const updatedOk = isValidIsoTimestamp(normalized.updatedAt);
  if (!createdOk) {
    issues.push({
      field: 'createdAt',
      message: 'Created timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (!updatedOk) {
    issues.push({
      field: 'updatedAt',
      message: 'Updated timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (
    createdOk &&
    updatedOk &&
    new Date(normalized.updatedAt).getTime() < new Date(normalized.createdAt).getTime()
  ) {
    issues.push({
      field: 'updatedAt',
      message: 'Updated timestamp cannot be earlier than created timestamp.',
    });
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: normalized };
}

export function normalizeCrewInput(input: Partial<Crew>, fallbackNow?: string): Crew {
  const now = fallbackNow ?? new Date().toISOString();
  const rawFlight = input.assignedFlightId;
  return {
    id: (input.id ?? '').trim().toUpperCase(),
    employeeCode: (input.employeeCode ?? '').trim().toUpperCase(),
    fullName: (input.fullName ?? '').trim(),
    role: (input.role ?? CrewRole.FLIGHT_ATTENDANT) as CrewRole,
    baseAirportId: (input.baseAirportId ?? '').trim().toUpperCase(),
    assignedFlightId:
      typeof rawFlight === 'string' && rawFlight.trim()
        ? rawFlight.trim().toUpperCase()
        : null,
    email: (input.email ?? '').trim().toLowerCase(),
    phoneNumber: (input.phoneNumber ?? '').trim(),
    status: (input.status ?? CrewStatus.ACTIVE) as CrewStatus,
    createdAt: normalizeTimestamp(input.createdAt ?? now),
    updatedAt: normalizeTimestamp(input.updatedAt ?? now),
  };
}

export function validateCrew(
  input: Partial<Crew>,
  existingCrew: Crew[],
  existingAirports: Airport[],
  existingFlights: Flight[],
  originalId?: string
): ValidationResult<Crew> {
  const normalized = normalizeCrewInput(input);
  const issues: ValidationIssue[] = [];
  const airportIds = new Set(existingAirports.map((a) => a.id));
  const flightIds = new Set(existingFlights.map((f) => f.id));

  if (!normalized.id) {
    issues.push({ field: 'id', message: 'Crew ID is required.' });
  } else if (!SCHEMA_CONSTRAINTS.crewId.pattern.test(normalized.id)) {
    issues.push({
      field: 'id',
      message:
        'Crew ID must be 3–32 characters using uppercase letters, digits, hyphens, or underscores.',
    });
  } else {
    const dupId = existingCrew.find(
      (c) => c.id === normalized.id && c.id !== originalId
    );
    if (dupId) {
      issues.push({ field: 'id', message: `Crew ID "${normalized.id}" already exists.` });
    }
  }

  if (!normalized.employeeCode) {
    issues.push({ field: 'employeeCode', message: 'Employee code is required.' });
  } else if (!SCHEMA_CONSTRAINTS.employeeCode.pattern.test(normalized.employeeCode)) {
    issues.push({
      field: 'employeeCode',
      message:
        'Employee code must be 4–20 uppercase alphanumeric characters or hyphens (e.g., EMP-1042).',
    });
  } else {
    const dupCode = existingCrew.find(
      (c) => c.employeeCode === normalized.employeeCode && c.id !== originalId
    );
    if (dupCode) {
      issues.push({
        field: 'employeeCode',
        message: `Employee code "${normalized.employeeCode}" is already assigned to ${dupCode.fullName}.`,
      });
    }
  }

  if (!normalized.fullName) {
    issues.push({ field: 'fullName', message: 'Full name is required.' });
  } else if (
    normalized.fullName.length < SCHEMA_CONSTRAINTS.fullName.minLength ||
    normalized.fullName.length > SCHEMA_CONSTRAINTS.fullName.maxLength
  ) {
    issues.push({
      field: 'fullName',
      message: `Full name must be between ${SCHEMA_CONSTRAINTS.fullName.minLength} and ${SCHEMA_CONSTRAINTS.fullName.maxLength} characters.`,
    });
  }

  if (!VALID_CREW_ROLE_VALUES.has(normalized.role)) {
    issues.push({
      field: 'role',
      message: `Role must be one of: ${Array.from(VALID_CREW_ROLE_VALUES).join(', ')}.`,
    });
  }

  if (!normalized.baseAirportId) {
    issues.push({
      field: 'baseAirportId',
      message: 'Base airport reference is required.',
    });
  } else if (!airportIds.has(normalized.baseAirportId)) {
    issues.push({
      field: 'baseAirportId',
      message: `Base airport ID "${normalized.baseAirportId}" does not exist in airports.`,
    });
  }

  if (normalized.assignedFlightId !== null && !flightIds.has(normalized.assignedFlightId)) {
    issues.push({
      field: 'assignedFlightId',
      message: `Flight ID "${normalized.assignedFlightId}" does not exist in flights.`,
    });
  }

  if (!normalized.email) {
    issues.push({ field: 'email', message: 'Email address is required.' });
  } else if (
    normalized.email.length > SCHEMA_CONSTRAINTS.email.maxLength ||
    !SCHEMA_CONSTRAINTS.email.pattern.test(normalized.email)
  ) {
    issues.push({
      field: 'email',
      message: 'Enter a valid email address (e.g., captain.smith@aeronexus.aero).',
    });
  } else {
    const dupEmail = existingCrew.find(
      (c) => c.email.toLowerCase() === normalized.email && c.id !== originalId
    );
    if (dupEmail) {
      issues.push({
        field: 'email',
        message: `Email "${normalized.email}" is already assigned to ${dupEmail.fullName}.`,
      });
    }
  }

  if (!normalized.phoneNumber) {
    issues.push({ field: 'phoneNumber', message: 'Phone number is required.' });
  } else if (
    normalized.phoneNumber.length > SCHEMA_CONSTRAINTS.phoneNumber.maxLength ||
    !SCHEMA_CONSTRAINTS.phoneNumber.pattern.test(normalized.phoneNumber)
  ) {
    issues.push({
      field: 'phoneNumber',
      message: 'Enter a valid phone number (7–24 characters, e.g., +1 212 555 0194).',
    });
  }

  if (!VALID_CREW_STATUS_VALUES.has(normalized.status)) {
    issues.push({
      field: 'status',
      message: `Crew status must be one of: ${Array.from(VALID_CREW_STATUS_VALUES).join(', ')}.`,
    });
  }

  const createdOk = isValidIsoTimestamp(normalized.createdAt);
  const updatedOk = isValidIsoTimestamp(normalized.updatedAt);
  if (!createdOk) {
    issues.push({
      field: 'createdAt',
      message: 'Created timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (!updatedOk) {
    issues.push({
      field: 'updatedAt',
      message: 'Updated timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (
    createdOk &&
    updatedOk &&
    new Date(normalized.updatedAt).getTime() < new Date(normalized.createdAt).getTime()
  ) {
    issues.push({
      field: 'updatedAt',
      message: 'Updated timestamp cannot be earlier than created timestamp.',
    });
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: normalized };
}

export function normalizeDisruptionInput(
  input: Partial<Disruption>,
  fallbackNow?: string
): Disruption {
  const now = fallbackNow ?? new Date().toISOString();
  const rawFlights = Array.isArray(input.affectedFlightIds)
    ? input.affectedFlightIds
    : [];
  const normalizedFlightIds = Array.from(
    new Set(
      rawFlights
        .filter((fid): fid is string => typeof fid === 'string')
        .map((fid) => fid.trim().toUpperCase())
        .filter(Boolean)
    )
  );
  return {
    id: (input.id ?? '').trim().toUpperCase(),
    disruptionType: (input.disruptionType ?? DisruptionType.OTHER) as DisruptionType,
    severity: (input.severity ?? DisruptionSeverity.MEDIUM) as DisruptionSeverity,
    affectedFlightIds: normalizedFlightIds,
    rootCause: (input.rootCause ?? '').trim(),
    description: (input.description ?? '').trim(),
    status: (input.status ?? DisruptionStatus.DETECTED) as DisruptionStatus,
    reportedAt: normalizeTimestamp(input.reportedAt ?? now),
    updatedAt: normalizeTimestamp(input.updatedAt ?? now),
    ...(typeof input.flightNumber === 'string' && input.flightNumber.trim()
      ? { flightNumber: input.flightNumber.trim().toUpperCase() }
      : {}),
    ...(typeof input.originAirportId === 'string' && input.originAirportId.trim()
      ? { originAirportId: input.originAirportId.trim().toUpperCase() }
      : {}),
    ...(typeof input.destinationAirportId === 'string' &&
    input.destinationAirportId.trim()
      ? { destinationAirportId: input.destinationAirportId.trim().toUpperCase() }
      : {}),
    ...(typeof input.delayDurationMinutes === 'number' &&
    Number.isFinite(input.delayDurationMinutes)
      ? { delayDurationMinutes: Math.max(0, Math.round(input.delayDurationMinutes)) }
      : {}),
    ...(typeof input.detectionReason === 'string' && input.detectionReason.trim()
      ? { detectionReason: input.detectionReason.trim() }
      : {}),
    ...(typeof input.detectionRuleCode === 'string' && input.detectionRuleCode.trim()
      ? { detectionRuleCode: input.detectionRuleCode.trim().toUpperCase() }
      : {}),
    ...(input.detectedByEngine === true ? { detectedByEngine: true } : {}),
  };
}

export function validateDisruption(
  input: Partial<Disruption>,
  existingDisruptions: Disruption[],
  existingFlights: Flight[],
  originalId?: string
): ValidationResult<Disruption> {
  const normalized = normalizeDisruptionInput(input);
  const issues: ValidationIssue[] = [];
  const flightIds = new Set(existingFlights.map((f) => f.id));

  if (!normalized.id) {
    issues.push({ field: 'id', message: 'Disruption ID is required.' });
  } else if (!SCHEMA_CONSTRAINTS.disruptionId.pattern.test(normalized.id)) {
    issues.push({
      field: 'id',
      message:
        'Disruption ID must be 3–32 characters using uppercase letters, digits, hyphens, or underscores.',
    });
  } else {
    const dupId = existingDisruptions.find(
      (d) => d.id === normalized.id && d.id !== originalId
    );
    if (dupId) {
      issues.push({
        field: 'id',
        message: `Disruption ID "${normalized.id}" already exists.`,
      });
    }
  }

  if (!VALID_DISRUPTION_TYPE_VALUES.has(normalized.disruptionType)) {
    issues.push({
      field: 'disruptionType',
      message: `Disruption type must be one of: ${Array.from(VALID_DISRUPTION_TYPE_VALUES).join(', ')}.`,
    });
  }

  if (!VALID_DISRUPTION_SEVERITY_VALUES.has(normalized.severity)) {
    issues.push({
      field: 'severity',
      message: `Severity must be one of: ${Array.from(VALID_DISRUPTION_SEVERITY_VALUES).join(', ')}.`,
    });
  }

  if (normalized.affectedFlightIds.length === 0) {
    issues.push({
      field: 'affectedFlightIds',
      message: 'Select at least one affected flight.',
    });
  } else {
    const missing = normalized.affectedFlightIds.filter((fid) => !flightIds.has(fid));
    if (missing.length > 0) {
      issues.push({
        field: 'affectedFlightIds',
        message: `Unknown flight ID${missing.length === 1 ? '' : 's'}: ${missing.join(', ')}.`,
      });
    }
  }

  if (!normalized.rootCause) {
    issues.push({ field: 'rootCause', message: 'Root cause is required.' });
  } else if (
    normalized.rootCause.length < SCHEMA_CONSTRAINTS.rootCause.minLength ||
    normalized.rootCause.length > SCHEMA_CONSTRAINTS.rootCause.maxLength
  ) {
    issues.push({
      field: 'rootCause',
      message: `Root cause must be between ${SCHEMA_CONSTRAINTS.rootCause.minLength} and ${SCHEMA_CONSTRAINTS.rootCause.maxLength} characters.`,
    });
  }

  if (!normalized.description) {
    issues.push({ field: 'description', message: 'Description is required.' });
  } else if (
    normalized.description.length < SCHEMA_CONSTRAINTS.description.minLength ||
    normalized.description.length > SCHEMA_CONSTRAINTS.description.maxLength
  ) {
    issues.push({
      field: 'description',
      message: `Description must be between ${SCHEMA_CONSTRAINTS.description.minLength} and ${SCHEMA_CONSTRAINTS.description.maxLength} characters.`,
    });
  }

  if (!VALID_DISRUPTION_STATUS_VALUES.has(normalized.status)) {
    issues.push({
      field: 'status',
      message: `Status must be one of: ${Array.from(VALID_DISRUPTION_STATUS_VALUES).join(', ')}.`,
    });
  }

  const reportedOk = isValidIsoTimestamp(normalized.reportedAt);
  const updatedOk = isValidIsoTimestamp(normalized.updatedAt);
  if (!reportedOk) {
    issues.push({
      field: 'reportedAt',
      message: 'Reported date and time must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (!updatedOk) {
    issues.push({
      field: 'updatedAt',
      message: 'Last updated timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }
  if (
    reportedOk &&
    updatedOk &&
    new Date(normalized.updatedAt).getTime() < new Date(normalized.reportedAt).getTime()
  ) {
    issues.push({
      field: 'updatedAt',
      message: 'Last updated timestamp cannot be earlier than reported time.',
    });
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: normalized };
}

export function normalizeRecoveryPlanInput(
  input: Partial<RecoveryPlan>,
  fallbackNow?: string
): RecoveryPlan {
  const now = fallbackNow ?? new Date().toISOString();
  const status = (input.status ?? RecoveryStatus.PENDING) as RecoveryStatus;
  const rawCompleted = input.completedAt;
  const completedAt =
    typeof rawCompleted === 'string' && rawCompleted.trim()
      ? normalizeTimestamp(rawCompleted)
      : status === RecoveryStatus.COMPLETED
        ? now
        : null;

  return {
    id: (input.id ?? '').trim().toUpperCase(),
    disruptionId: (input.disruptionId ?? '').trim().toUpperCase(),
    recoveryStrategy: (input.recoveryStrategy ?? '').trim(),
    actionDescription: (input.actionDescription ?? '').trim(),
    assignedTeam: (input.assignedTeam ?? '').trim(),
    priority: (input.priority ?? RecoveryPriority.MEDIUM) as RecoveryPriority,
    estimatedRecoveryTime: (input.estimatedRecoveryTime ?? '').trim(),
    status,
    createdAt: normalizeTimestamp(input.createdAt ?? now),
    completedAt,
  };
}

export function validateRecoveryPlan(
  input: Partial<RecoveryPlan>,
  existingPlans: RecoveryPlan[],
  existingDisruptions: Disruption[],
  originalId?: string
): ValidationResult<RecoveryPlan> {
  const normalized = normalizeRecoveryPlanInput(input);
  const issues: ValidationIssue[] = [];
  const disruptionIds = new Set(existingDisruptions.map((d) => d.id));

  if (!normalized.id) {
    issues.push({ field: 'id', message: 'Recovery Plan ID is required.' });
  } else if (!SCHEMA_CONSTRAINTS.recoveryPlanId.pattern.test(normalized.id)) {
    issues.push({
      field: 'id',
      message:
        'Recovery Plan ID must be 3–32 characters using uppercase letters, digits, hyphens, or underscores.',
    });
  } else {
    const dupId = existingPlans.find(
      (p) => p.id === normalized.id && p.id !== originalId
    );
    if (dupId) {
      issues.push({
        field: 'id',
        message: `Recovery Plan ID "${normalized.id}" already exists.`,
      });
    }
  }

  if (!normalized.disruptionId) {
    issues.push({
      field: 'disruptionId',
      message: 'Associated disruption reference is required.',
    });
  } else if (!disruptionIds.has(normalized.disruptionId)) {
    issues.push({
      field: 'disruptionId',
      message: `Disruption ID "${normalized.disruptionId}" does not exist.`,
    });
  }

  if (!normalized.recoveryStrategy) {
    issues.push({
      field: 'recoveryStrategy',
      message: 'Recovery strategy is required.',
    });
  } else if (
    normalized.recoveryStrategy.length < SCHEMA_CONSTRAINTS.recoveryStrategy.minLength ||
    normalized.recoveryStrategy.length > SCHEMA_CONSTRAINTS.recoveryStrategy.maxLength
  ) {
    issues.push({
      field: 'recoveryStrategy',
      message: `Recovery strategy must be between ${SCHEMA_CONSTRAINTS.recoveryStrategy.minLength} and ${SCHEMA_CONSTRAINTS.recoveryStrategy.maxLength} characters.`,
    });
  }

  if (!normalized.actionDescription) {
    issues.push({
      field: 'actionDescription',
      message: 'Action description is required.',
    });
  } else if (
    normalized.actionDescription.length <
      SCHEMA_CONSTRAINTS.actionDescription.minLength ||
    normalized.actionDescription.length > SCHEMA_CONSTRAINTS.actionDescription.maxLength
  ) {
    issues.push({
      field: 'actionDescription',
      message: `Action description must be between ${SCHEMA_CONSTRAINTS.actionDescription.minLength} and ${SCHEMA_CONSTRAINTS.actionDescription.maxLength} characters.`,
    });
  }

  if (!normalized.assignedTeam) {
    issues.push({ field: 'assignedTeam', message: 'Assigned team is required.' });
  } else if (
    normalized.assignedTeam.length < SCHEMA_CONSTRAINTS.assignedTeam.minLength ||
    normalized.assignedTeam.length > SCHEMA_CONSTRAINTS.assignedTeam.maxLength
  ) {
    issues.push({
      field: 'assignedTeam',
      message: `Assigned team must be between ${SCHEMA_CONSTRAINTS.assignedTeam.minLength} and ${SCHEMA_CONSTRAINTS.assignedTeam.maxLength} characters.`,
    });
  }

  if (!VALID_RECOVERY_PRIORITY_VALUES.has(normalized.priority)) {
    issues.push({
      field: 'priority',
      message: `Priority must be one of: ${Array.from(VALID_RECOVERY_PRIORITY_VALUES).join(', ')}.`,
    });
  }

  if (!normalized.estimatedRecoveryTime) {
    issues.push({
      field: 'estimatedRecoveryTime',
      message: 'Estimated recovery time is required.',
    });
  } else if (
    normalized.estimatedRecoveryTime.length <
      SCHEMA_CONSTRAINTS.estimatedRecoveryTime.minLength ||
    normalized.estimatedRecoveryTime.length >
      SCHEMA_CONSTRAINTS.estimatedRecoveryTime.maxLength
  ) {
    issues.push({
      field: 'estimatedRecoveryTime',
      message: `Estimated recovery time must be between ${SCHEMA_CONSTRAINTS.estimatedRecoveryTime.minLength} and ${SCHEMA_CONSTRAINTS.estimatedRecoveryTime.maxLength} characters.`,
    });
  }

  if (!VALID_RECOVERY_STATUS_VALUES.has(normalized.status)) {
    issues.push({
      field: 'status',
      message: `Recovery status must be one of: ${Array.from(VALID_RECOVERY_STATUS_VALUES).join(', ')}.`,
    });
  }

  const createdOk = isValidIsoTimestamp(normalized.createdAt);
  if (!createdOk) {
    issues.push({
      field: 'createdAt',
      message: 'Created timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }

  if (normalized.completedAt !== null) {
    const completedOk = isValidIsoTimestamp(normalized.completedAt);
    if (!completedOk) {
      issues.push({
        field: 'completedAt',
        message: 'Completion timestamp must be a valid ISO-8601 UTC timestamp.',
      });
    } else if (
      createdOk &&
      new Date(normalized.completedAt).getTime() < new Date(normalized.createdAt).getTime()
    ) {
      issues.push({
        field: 'completedAt',
        message: 'Completion timestamp cannot be earlier than created timestamp.',
      });
    }
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: normalized };
}

export function normalizeOperationalHistoryInput(
  input: Partial<OperationalHistory>,
  fallbackNow?: string
): OperationalHistory {
  const now = fallbackNow ?? new Date().toISOString();
  const prevRaw = input.previousStatus;
  return {
    id: (input.id ?? '').trim().toUpperCase(),
    disruptionId: (input.disruptionId ?? '').trim().toUpperCase(),
    flightId: (input.flightId ?? '').trim().toUpperCase(),
    eventDescription: (input.eventDescription ?? '').trim(),
    actionTaken: (input.actionTaken ?? '').trim(),
    previousStatus:
      typeof prevRaw === 'string' && prevRaw.trim() ? prevRaw.trim() : null,
    newStatus: (input.newStatus ?? '').trim(),
    timestamp: normalizeTimestamp(input.timestamp ?? now),
  };
}

export function validateOperationalHistory(
  input: Partial<OperationalHistory>,
  existingHistory: OperationalHistory[],
  existingDisruptions: Disruption[],
  existingFlights: Flight[],
  originalId?: string
): ValidationResult<OperationalHistory> {
  const normalized = normalizeOperationalHistoryInput(input);
  const issues: ValidationIssue[] = [];
  const disruptionIds = new Set(existingDisruptions.map((d) => d.id));
  const flightIds = new Set(existingFlights.map((f) => f.id));

  if (!normalized.id) {
    issues.push({ field: 'id', message: 'History ID is required.' });
  } else if (!SCHEMA_CONSTRAINTS.historyId.pattern.test(normalized.id)) {
    issues.push({
      field: 'id',
      message:
        'History ID must be 3–32 characters using uppercase letters, digits, hyphens, or underscores.',
    });
  } else {
    const dupId = existingHistory.find(
      (h) => h.id === normalized.id && h.id !== originalId
    );
    if (dupId) {
      issues.push({
        field: 'id',
        message: `History ID "${normalized.id}" already exists.`,
      });
    }
  }

  if (!normalized.disruptionId) {
    issues.push({
      field: 'disruptionId',
      message: 'Associated disruption reference is required.',
    });
  } else if (!disruptionIds.has(normalized.disruptionId)) {
    issues.push({
      field: 'disruptionId',
      message: `Disruption ID "${normalized.disruptionId}" does not exist.`,
    });
  }

  if (!normalized.flightId) {
    issues.push({
      field: 'flightId',
      message: 'Associated flight reference is required.',
    });
  } else if (!flightIds.has(normalized.flightId)) {
    issues.push({
      field: 'flightId',
      message: `Flight ID "${normalized.flightId}" does not exist.`,
    });
  }

  if (!normalized.eventDescription) {
    issues.push({
      field: 'eventDescription',
      message: 'Event description is required.',
    });
  } else if (
    normalized.eventDescription.length <
      SCHEMA_CONSTRAINTS.eventDescription.minLength ||
    normalized.eventDescription.length > SCHEMA_CONSTRAINTS.eventDescription.maxLength
  ) {
    issues.push({
      field: 'eventDescription',
      message: `Event description must be between ${SCHEMA_CONSTRAINTS.eventDescription.minLength} and ${SCHEMA_CONSTRAINTS.eventDescription.maxLength} characters.`,
    });
  }

  if (!normalized.actionTaken) {
    issues.push({ field: 'actionTaken', message: 'Action taken is required.' });
  } else if (
    normalized.actionTaken.length < SCHEMA_CONSTRAINTS.actionTaken.minLength ||
    normalized.actionTaken.length > SCHEMA_CONSTRAINTS.actionTaken.maxLength
  ) {
    issues.push({
      field: 'actionTaken',
      message: `Action taken must be between ${SCHEMA_CONSTRAINTS.actionTaken.minLength} and ${SCHEMA_CONSTRAINTS.actionTaken.maxLength} characters.`,
    });
  }

  if (
    normalized.previousStatus !== null &&
    normalized.previousStatus.length > SCHEMA_CONSTRAINTS.statusLabel.maxLength
  ) {
    issues.push({
      field: 'previousStatus',
      message: `Previous status must be at most ${SCHEMA_CONSTRAINTS.statusLabel.maxLength} characters.`,
    });
  }

  if (!normalized.newStatus) {
    issues.push({ field: 'newStatus', message: 'New status is required.' });
  } else if (normalized.newStatus.length > SCHEMA_CONSTRAINTS.statusLabel.maxLength) {
    issues.push({
      field: 'newStatus',
      message: `New status must be at most ${SCHEMA_CONSTRAINTS.statusLabel.maxLength} characters.`,
    });
  }

  if (!isValidIsoTimestamp(normalized.timestamp)) {
    issues.push({
      field: 'timestamp',
      message: 'Timestamp must be a valid ISO-8601 UTC timestamp.',
    });
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, value: normalized };
}

export function validateDatabaseState(raw: unknown): ValidationResult<DatabaseState> {
  if (!raw || typeof raw !== 'object') {
    return {
      ok: false,
      issues: [{ field: 'database', message: 'Database payload must be a JSON object.' }],
    };
  }

  const candidate = raw as {
    airports?: unknown;
    flights?: unknown;
    passengers?: unknown;
    bookings?: unknown;
    gates?: unknown;
    baggage?: unknown;
    crew?: unknown;
    disruptions?: unknown;
    recoveryPlans?: unknown;
    operationalHistory?: unknown;
  };
  if (!Array.isArray(candidate.airports) || !Array.isArray(candidate.flights)) {
    return {
      ok: false,
      issues: [
        {
          field: 'database',
          message: 'Database payload must include "airports" and "flights" arrays.',
        },
      ],
    };
  }

  const issues: ValidationIssue[] = [];
  const validAirports: Airport[] = [];
  candidate.airports.forEach((item, index) => {
    const result = validateAirport((item ?? {}) as Partial<Airport>, validAirports);
    if (!result.ok) {
      result.issues.forEach((issue) =>
        issues.push({ field: `airports[${index}].${issue.field}`, message: issue.message })
      );
    } else {
      validAirports.push(result.value);
    }
  });

  const validFlights: Flight[] = [];
  candidate.flights.forEach((item, index) => {
    const result = validateFlight(
      (item ?? {}) as Partial<Flight>,
      validFlights,
      validAirports
    );
    if (!result.ok) {
      result.issues.forEach((issue) =>
        issues.push({ field: `flights[${index}].${issue.field}`, message: issue.message })
      );
    } else {
      validFlights.push(result.value);
    }
  });

  const validPassengers: Passenger[] = [];
  if (candidate.passengers !== undefined) {
    if (!Array.isArray(candidate.passengers)) {
      issues.push({
        field: 'passengers',
        message: '"passengers" must be an array when provided.',
      });
    } else {
      candidate.passengers.forEach((item, index) => {
        const result = validatePassenger(
          (item ?? {}) as Partial<Passenger>,
          validPassengers
        );
        if (!result.ok) {
          result.issues.forEach((issue) =>
            issues.push({
              field: `passengers[${index}].${issue.field}`,
              message: issue.message,
            })
          );
        } else {
          validPassengers.push(result.value);
        }
      });
    }
  }

  const validBookings: Booking[] = [];
  if (candidate.bookings !== undefined) {
    if (!Array.isArray(candidate.bookings)) {
      issues.push({
        field: 'bookings',
        message: '"bookings" must be an array when provided.',
      });
    } else {
      candidate.bookings.forEach((item, index) => {
        const result = validateBooking(
          (item ?? {}) as Partial<Booking>,
          validBookings,
          validPassengers,
          validFlights
        );
        if (!result.ok) {
          result.issues.forEach((issue) =>
            issues.push({
              field: `bookings[${index}].${issue.field}`,
              message: issue.message,
            })
          );
        } else {
          validBookings.push(result.value);
        }
      });
    }
  }

  const validGates: Gate[] = [];
  if (candidate.gates !== undefined) {
    if (!Array.isArray(candidate.gates)) {
      issues.push({
        field: 'gates',
        message: '"gates" must be an array when provided.',
      });
    } else {
      candidate.gates.forEach((item, index) => {
        const result = validateGate(
          (item ?? {}) as Partial<Gate>,
          validGates,
          validAirports,
          validFlights
        );
        if (!result.ok) {
          result.issues.forEach((issue) =>
            issues.push({
              field: `gates[${index}].${issue.field}`,
              message: issue.message,
            })
          );
        } else {
          validGates.push(result.value);
        }
      });
    }
  }

  const validBaggage: Baggage[] = [];
  if (candidate.baggage !== undefined) {
    if (!Array.isArray(candidate.baggage)) {
      issues.push({
        field: 'baggage',
        message: '"baggage" must be an array when provided.',
      });
    } else {
      candidate.baggage.forEach((item, index) => {
        const result = validateBaggage(
          (item ?? {}) as Partial<Baggage>,
          validBaggage,
          validBookings,
          validPassengers,
          validFlights
        );
        if (!result.ok) {
          result.issues.forEach((issue) =>
            issues.push({
              field: `baggage[${index}].${issue.field}`,
              message: issue.message,
            })
          );
        } else {
          validBaggage.push(result.value);
        }
      });
    }
  }

  const validCrew: Crew[] = [];
  if (candidate.crew !== undefined) {
    if (!Array.isArray(candidate.crew)) {
      issues.push({
        field: 'crew',
        message: '"crew" must be an array when provided.',
      });
    } else {
      candidate.crew.forEach((item, index) => {
        const result = validateCrew(
          (item ?? {}) as Partial<Crew>,
          validCrew,
          validAirports,
          validFlights
        );
        if (!result.ok) {
          result.issues.forEach((issue) =>
            issues.push({
              field: `crew[${index}].${issue.field}`,
              message: issue.message,
            })
          );
        } else {
          validCrew.push(result.value);
        }
      });
    }
  }

  const validDisruptions: Disruption[] = [];
  if (candidate.disruptions !== undefined) {
    if (!Array.isArray(candidate.disruptions)) {
      issues.push({
        field: 'disruptions',
        message: '"disruptions" must be an array when provided.',
      });
    } else {
      candidate.disruptions.forEach((item, index) => {
        const result = validateDisruption(
          (item ?? {}) as Partial<Disruption>,
          validDisruptions,
          validFlights
        );
        if (!result.ok) {
          result.issues.forEach((issue) =>
            issues.push({
              field: `disruptions[${index}].${issue.field}`,
              message: issue.message,
            })
          );
        } else {
          validDisruptions.push(result.value);
        }
      });
    }
  }

  const validRecoveryPlans: RecoveryPlan[] = [];
  if (candidate.recoveryPlans !== undefined) {
    if (!Array.isArray(candidate.recoveryPlans)) {
      issues.push({
        field: 'recoveryPlans',
        message: '"recoveryPlans" must be an array when provided.',
      });
    } else {
      candidate.recoveryPlans.forEach((item, index) => {
        const result = validateRecoveryPlan(
          (item ?? {}) as Partial<RecoveryPlan>,
          validRecoveryPlans,
          validDisruptions
        );
        if (!result.ok) {
          result.issues.forEach((issue) =>
            issues.push({
              field: `recoveryPlans[${index}].${issue.field}`,
              message: issue.message,
            })
          );
        } else {
          validRecoveryPlans.push(result.value);
        }
      });
    }
  }

  const validOperationalHistory: OperationalHistory[] = [];
  if (candidate.operationalHistory !== undefined) {
    if (!Array.isArray(candidate.operationalHistory)) {
      issues.push({
        field: 'operationalHistory',
        message: '"operationalHistory" must be an array when provided.',
      });
    } else {
      candidate.operationalHistory.forEach((item, index) => {
        const result = validateOperationalHistory(
          (item ?? {}) as Partial<OperationalHistory>,
          validOperationalHistory,
          validDisruptions,
          validFlights
        );
        if (!result.ok) {
          result.issues.forEach((issue) =>
            issues.push({
              field: `operationalHistory[${index}].${issue.field}`,
              message: issue.message,
            })
          );
        } else {
          validOperationalHistory.push(result.value);
        }
      });
    }
  }

  if (issues.length > 0) {
    return { ok: false, issues };
  }
  return {
    ok: true,
    value: {
      airports: validAirports,
      flights: validFlights,
      passengers: validPassengers,
      bookings: validBookings,
      gates: validGates,
      baggage: validBaggage,
      crew: validCrew,
      disruptions: validDisruptions,
      recoveryPlans: validRecoveryPlans,
      operationalHistory: validOperationalHistory,
    },
  };
}
