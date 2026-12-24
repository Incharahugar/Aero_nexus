export const FlightStatus = {
  SCHEDULED: 'SCHEDULED',
  BOARDING: 'BOARDING',
  DEPARTED: 'DEPARTED',
  IN_AIR: 'IN_AIR',
  ARRIVED: 'ARRIVED',
  DELAYED: 'DELAYED',
  CANCELLED: 'CANCELLED',
  DIVERTED: 'DIVERTED',
} as const;
export type FlightStatus = (typeof FlightStatus)[keyof typeof FlightStatus];

export const FLIGHT_STATUS_LABELS: Record<FlightStatus, string> = {
  [FlightStatus.SCHEDULED]: 'Scheduled',
  [FlightStatus.BOARDING]: 'Boarding',
  [FlightStatus.DEPARTED]: 'Departed',
  [FlightStatus.IN_AIR]: 'In Air',
  [FlightStatus.ARRIVED]: 'Arrived',
  [FlightStatus.DELAYED]: 'Delayed',
  [FlightStatus.CANCELLED]: 'Cancelled',
  [FlightStatus.DIVERTED]: 'Diverted',
};

export interface Airport {
  /** Unique primary key identifier (e.g., "APT-JFK-001"). */
  id: string;
  /** Official full name of the airport. */
  name: string;
  /** Unique 3-letter uppercase IATA airport code (e.g., "JFK"). */
  iataCode: string;
  /** Primary city served by the airport. */
  city: string;
  /** Country where the airport is located. */
  country: string;
}

export interface Flight {
  /** Unique primary key identifier (e.g., "FLT-1001"). */
  id: string;
  /** Commercial flight designator (e.g., "AN101"). */
  flightNumber: string;
  /** Foreign key referencing Airport.id for departure. */
  originAirportId: string;
  /** Foreign key referencing Airport.id for arrival. */
  destinationAirportId: string;
  /** ISO-8601 UTC timestamp for scheduled departure. */
  scheduledDepartureTime: string;
  /** ISO-8601 UTC timestamp for estimated departure. */
  estimatedDepartureTime: string;
  /** ISO-8601 UTC timestamp for scheduled arrival. */
  scheduledArrivalTime: string;
  /** ISO-8601 UTC timestamp for estimated arrival. */
  estimatedArrivalTime: string;
  /** Current operational status of the flight. */
  status: FlightStatus;
}

export const BookingStatus = {
  CONFIRMED: 'CONFIRMED',
  PENDING: 'PENDING',
  CANCELLED: 'CANCELLED',
  COMPLETED: 'COMPLETED',
} as const;
export type BookingStatus = (typeof BookingStatus)[keyof typeof BookingStatus];

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  [BookingStatus.CONFIRMED]: 'Confirmed',
  [BookingStatus.PENDING]: 'Pending',
  [BookingStatus.CANCELLED]: 'Cancelled',
  [BookingStatus.COMPLETED]: 'Completed',
};

export const TravelStatus = {
  UPCOMING: 'UPCOMING',
  CHECKED_IN: 'CHECKED_IN',
  BOARDED: 'BOARDED',
  COMPLETED: 'COMPLETED',
} as const;
export type TravelStatus = (typeof TravelStatus)[keyof typeof TravelStatus];

export const TRAVEL_STATUS_LABELS: Record<TravelStatus, string> = {
  [TravelStatus.UPCOMING]: 'Upcoming',
  [TravelStatus.CHECKED_IN]: 'Checked-in',
  [TravelStatus.BOARDED]: 'Boarded',
  [TravelStatus.COMPLETED]: 'Completed',
};

export interface Passenger {
  /** Unique primary key identifier (e.g., "PAX-2001"). */
  id: string;
  /** Full legal name of the passenger. */
  fullName: string;
  /** Unique contact email address. */
  email: string;
  /** Contact phone number. */
  phoneNumber: string;
  /** Passport or government-issued identification details. */
  identificationNumber: string;
  /** ISO-8601 UTC timestamp when the record was created. */
  createdAt: string;
  /** ISO-8601 UTC timestamp when the record was last updated. */
  updatedAt: string;
}

export interface Booking {
  /** Unique primary key identifier (e.g., "BKG-3001"). */
  id: string;
  /** Unique 6-character alphanumeric booking reference / PNR (e.g., "ANX7K2"). */
  bookingReference: string;
  /** Foreign key referencing Passenger.id. */
  passengerId: string;
  /** Foreign key referencing Flight.id. */
  flightId: string;
  /** ISO-8601 UTC timestamp when the booking was made. */
  bookingDate: string;
  /** Assigned cabin seat number (e.g., "12A"). */
  seatNumber: string;
  /** Commercial reservation status. */
  bookingStatus: BookingStatus;
  /** Passenger boarding / journey status for this flight. */
  travelStatus: TravelStatus;
  /** ISO-8601 UTC timestamp when the record was created. */
  createdAt: string;
  /** ISO-8601 UTC timestamp when the record was last updated. */
  updatedAt: string;
}

export const GateStatus = {
  AVAILABLE: 'AVAILABLE',
  OCCUPIED: 'OCCUPIED',
  BOARDING: 'BOARDING',
  MAINTENANCE: 'MAINTENANCE',
  CLOSED: 'CLOSED',
} as const;
export type GateStatus = (typeof GateStatus)[keyof typeof GateStatus];

export const GATE_STATUS_LABELS: Record<GateStatus, string> = {
  [GateStatus.AVAILABLE]: 'Available',
  [GateStatus.OCCUPIED]: 'Occupied',
  [GateStatus.BOARDING]: 'Boarding',
  [GateStatus.MAINTENANCE]: 'Maintenance',
  [GateStatus.CLOSED]: 'Closed',
};

export const BaggageType = {
  CHECKED: 'CHECKED',
  CABIN: 'CABIN',
  SPECIAL: 'SPECIAL',
  OVERSIZED: 'OVERSIZED',
} as const;
export type BaggageType = (typeof BaggageType)[keyof typeof BaggageType];

export const BAGGAGE_TYPE_LABELS: Record<BaggageType, string> = {
  [BaggageType.CHECKED]: 'Checked',
  [BaggageType.CABIN]: 'Cabin',
  [BaggageType.SPECIAL]: 'Special',
  [BaggageType.OVERSIZED]: 'Oversized',
};

export const BaggageStatus = {
  CHECKED_IN: 'CHECKED_IN',
  SCREENED: 'SCREENED',
  LOADED: 'LOADED',
  IN_TRANSIT: 'IN_TRANSIT',
  ARRIVED: 'ARRIVED',
  CLAIMED: 'CLAIMED',
  DELAYED: 'DELAYED',
  LOST: 'LOST',
} as const;
export type BaggageStatus = (typeof BaggageStatus)[keyof typeof BaggageStatus];

export const BAGGAGE_STATUS_LABELS: Record<BaggageStatus, string> = {
  [BaggageStatus.CHECKED_IN]: 'Checked-in',
  [BaggageStatus.SCREENED]: 'Screened',
  [BaggageStatus.LOADED]: 'Loaded',
  [BaggageStatus.IN_TRANSIT]: 'In Transit',
  [BaggageStatus.ARRIVED]: 'Arrived',
  [BaggageStatus.CLAIMED]: 'Claimed',
  [BaggageStatus.DELAYED]: 'Delayed',
  [BaggageStatus.LOST]: 'Lost',
};

export const CrewRole = {
  CAPTAIN: 'CAPTAIN',
  FIRST_OFFICER: 'FIRST_OFFICER',
  PURSER: 'PURSER',
  FLIGHT_ATTENDANT: 'FLIGHT_ATTENDANT',
  FLIGHT_ENGINEER: 'FLIGHT_ENGINEER',
  GROUND_CREW: 'GROUND_CREW',
} as const;
export type CrewRole = (typeof CrewRole)[keyof typeof CrewRole];

export const CREW_ROLE_LABELS: Record<CrewRole, string> = {
  [CrewRole.CAPTAIN]: 'Captain',
  [CrewRole.FIRST_OFFICER]: 'First Officer',
  [CrewRole.PURSER]: 'Purser',
  [CrewRole.FLIGHT_ATTENDANT]: 'Flight Attendant',
  [CrewRole.FLIGHT_ENGINEER]: 'Flight Engineer',
  [CrewRole.GROUND_CREW]: 'Ground Crew',
};

export const CrewStatus = {
  ACTIVE: 'ACTIVE',
  ON_DUTY: 'ON_DUTY',
  STANDBY: 'STANDBY',
  OFF_DUTY: 'OFF_DUTY',
  ON_LEAVE: 'ON_LEAVE',
} as const;
export type CrewStatus = (typeof CrewStatus)[keyof typeof CrewStatus];

export const CREW_STATUS_LABELS: Record<CrewStatus, string> = {
  [CrewStatus.ACTIVE]: 'Active',
  [CrewStatus.ON_DUTY]: 'On Duty',
  [CrewStatus.STANDBY]: 'Standby',
  [CrewStatus.OFF_DUTY]: 'Off Duty',
  [CrewStatus.ON_LEAVE]: 'On Leave',
};

export interface Gate {
  /** Unique primary key identifier (e.g., "GTE-JFK-B12"). */
  id: string;
  /** Foreign key referencing Airport.id. */
  airportId: string;
  /** Terminal name or number (e.g., "Terminal 4"). */
  terminal: string;
  /** Gate code unique within the airport (e.g., "B12"). */
  gateCode: string;
  /** Current operational status of the gate. */
  status: GateStatus;
  /** Optional foreign key referencing Flight.id currently assigned to the gate. */
  assignedFlightId: string | null;
  /** ISO-8601 UTC timestamp when the record was created. */
  createdAt: string;
  /** ISO-8601 UTC timestamp when the record was last updated. */
  updatedAt: string;
}

export interface Baggage {
  /** Unique primary key identifier (e.g., "BAG-4001"). */
  id: string;
  /** Unique baggage tag identifier (e.g., "ANX-884012"). */
  tagNumber: string;
  /** Foreign key referencing Booking.id. */
  bookingId: string;
  /** Foreign key referencing Passenger.id (must match booking.passengerId). */
  passengerId: string;
  /** Foreign key referencing Flight.id (must match booking.flightId). */
  flightId: string;
  /** Weight of the baggage item in kilograms. */
  weightKg: number;
  /** Category of baggage. */
  baggageType: BaggageType;
  /** Current handling status. */
  status: BaggageStatus;
  /** ISO-8601 UTC timestamp when the record was created. */
  createdAt: string;
  /** ISO-8601 UTC timestamp when the record was last updated. */
  updatedAt: string;
}

export interface Crew {
  /** Unique primary key identifier (e.g., "CRW-5001"). */
  id: string;
  /** Unique airline employee code (e.g., "EMP-1042"). */
  employeeCode: string;
  /** Full name of the crew member. */
  fullName: string;
  /** Assigned aviation or ground role. */
  role: CrewRole;
  /** Foreign key referencing Airport.id for home base. */
  baseAirportId: string;
  /** Optional foreign key referencing Flight.id currently assigned. */
  assignedFlightId: string | null;
  /** Unique work email address. */
  email: string;
  /** Contact phone number. */
  phoneNumber: string;
  /** Current roster status. */
  status: CrewStatus;
  /** ISO-8601 UTC timestamp when the record was created. */
  createdAt: string;
  /** ISO-8601 UTC timestamp when the record was last updated. */
  updatedAt: string;
}

export const DisruptionType = {
  WEATHER: 'WEATHER',
  TECHNICAL: 'TECHNICAL',
  SECURITY: 'SECURITY',
  RUNWAY: 'RUNWAY',
  AIR_TRAFFIC: 'AIR_TRAFFIC',
  OTHER: 'OTHER',
} as const;
export type DisruptionType = (typeof DisruptionType)[keyof typeof DisruptionType];

export const DISRUPTION_TYPE_LABELS: Record<DisruptionType, string> = {
  [DisruptionType.WEATHER]: 'Weather',
  [DisruptionType.TECHNICAL]: 'Technical',
  [DisruptionType.SECURITY]: 'Security',
  [DisruptionType.RUNWAY]: 'Runway',
  [DisruptionType.AIR_TRAFFIC]: 'Air Traffic',
  [DisruptionType.OTHER]: 'Other',
};

export const DisruptionSeverity = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL',
} as const;
export type DisruptionSeverity = (typeof DisruptionSeverity)[keyof typeof DisruptionSeverity];

export const DISRUPTION_SEVERITY_LABELS: Record<DisruptionSeverity, string> = {
  [DisruptionSeverity.LOW]: 'Low',
  [DisruptionSeverity.MEDIUM]: 'Medium',
  [DisruptionSeverity.HIGH]: 'High',
  [DisruptionSeverity.CRITICAL]: 'Critical',
};

export const DisruptionStatus = {
  DETECTED: 'DETECTED',
  INVESTIGATING: 'INVESTIGATING',
  ACTIVE: 'ACTIVE',
  RESOLVED: 'RESOLVED',
} as const;
export type DisruptionStatus = (typeof DisruptionStatus)[keyof typeof DisruptionStatus];

export const DISRUPTION_STATUS_LABELS: Record<DisruptionStatus, string> = {
  [DisruptionStatus.DETECTED]: 'Detected',
  [DisruptionStatus.INVESTIGATING]: 'Investigating',
  [DisruptionStatus.ACTIVE]: 'Active',
  [DisruptionStatus.RESOLVED]: 'Resolved',
};

export const RecoveryPriority = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL',
} as const;
export type RecoveryPriority = (typeof RecoveryPriority)[keyof typeof RecoveryPriority];

export const RECOVERY_PRIORITY_LABELS: Record<RecoveryPriority, string> = {
  [RecoveryPriority.LOW]: 'Low',
  [RecoveryPriority.MEDIUM]: 'Medium',
  [RecoveryPriority.HIGH]: 'High',
  [RecoveryPriority.CRITICAL]: 'Critical',
};

export const RecoveryStatus = {
  PENDING: 'PENDING',
  IN_PROGRESS: 'IN_PROGRESS',
  COMPLETED: 'COMPLETED',
} as const;
export type RecoveryStatus = (typeof RecoveryStatus)[keyof typeof RecoveryStatus];

export const RECOVERY_STATUS_LABELS: Record<RecoveryStatus, string> = {
  [RecoveryStatus.PENDING]: 'Pending',
  [RecoveryStatus.IN_PROGRESS]: 'In Progress',
  [RecoveryStatus.COMPLETED]: 'Completed',
};

export interface Disruption {
  /** Unique primary key identifier (e.g., "DIS-6001"). */
  id: string;
  /** Category of operational disruption. */
  disruptionType: DisruptionType;
  /** Severity classification level. */
  severity: DisruptionSeverity;
  /** One or more foreign keys referencing Flight.id (disruption_flights join table). */
  affectedFlightIds: string[];
  /** Concise identified root cause. */
  rootCause: string;
  /** Detailed description of the disruption event. */
  description: string;
  /** Current lifecycle status. */
  status: DisruptionStatus;
  /** ISO-8601 UTC timestamp when the disruption was reported. */
  reportedAt: string;
  /** ISO-8601 UTC timestamp when the record was last updated. */
  updatedAt: string;
  /** Optional primary flight number recorded by the Disruption Engine (Subtask 2.2.1). */
  flightNumber?: string;
  /** Optional origin airport ID recorded by the Disruption Engine. */
  originAirportId?: string;
  /** Optional destination airport ID recorded by the Disruption Engine. */
  destinationAirportId?: string;
  /** Optional departure delay duration in minutes at detection time. */
  delayDurationMinutes?: number;
  /** Optional rule evaluation reason recorded at detection time. */
  detectionReason?: string;
  /** Optional rule code that triggered or updated this disruption record. */
  detectionRuleCode?: string;
  /** Flag marking records created/managed by the automated Disruption Engine. */
  detectedByEngine?: boolean;
}

export interface RecoveryPlan {
  /** Unique primary key identifier (e.g., "RCP-7001"). */
  id: string;
  /** Foreign key referencing Disruption.id. */
  disruptionId: string;
  /** High-level recovery strategy name. */
  recoveryStrategy: string;
  /** Detailed operational action description. */
  actionDescription: string;
  /** Responsible team or unit. */
  assignedTeam: string;
  /** Execution priority level. */
  priority: RecoveryPriority;
  /** Estimated recovery duration (e.g., "90 min", "2h 30m"). */
  estimatedRecoveryTime: string;
  /** Current execution status of the plan. */
  status: RecoveryStatus;
  /** ISO-8601 UTC timestamp when the plan was created. */
  createdAt: string;
  /** ISO-8601 UTC timestamp when completed, or null if incomplete. */
  completedAt: string | null;
}

export interface OperationalHistory {
  /** Unique primary key identifier (e.g., "HIS-8001"). */
  id: string;
  /** Foreign key referencing Disruption.id. */
  disruptionId: string;
  /** Foreign key referencing Flight.id. */
  flightId: string;
  /** Summary of the recorded operational event. */
  eventDescription: string;
  /** Operational action executed. */
  actionTaken: string;
  /** Prior lifecycle status label (nullable on initial creation). */
  previousStatus: string | null;
  /** New lifecycle status label after the event. */
  newStatus: string;
  /** ISO-8601 UTC timestamp of the event. */
  timestamp: string;
}

/** Flight record hydrated with its referenced Airport entities. */
export interface FlightWithAirports extends Flight {
  originAirport: Airport;
  destinationAirport: Airport;
}

/** Airport record hydrated with its outbound and inbound Flight relations. */
export interface AirportWithFlights extends Airport {
  departingFlights: Flight[];
  arrivingFlights: Flight[];
}

/** Booking record hydrated with its referenced Passenger and Flight (with Airports). */
export interface BookingWithRelations extends Booking {
  passenger: Passenger;
  flight: FlightWithAirports;
}

/** Passenger record hydrated with associated Booking records. */
export interface PassengerWithBookings extends Passenger {
  bookings: Booking[];
}

/** Gate record hydrated with Airport and optional assigned Flight. */
export interface GateWithRelations extends Gate {
  airport: Airport;
  assignedFlight: FlightWithAirports | null;
}

/** Baggage record hydrated with Booking, Passenger, and Flight (with Airports). */
export interface BaggageWithRelations extends Baggage {
  booking: Booking;
  passenger: Passenger;
  flight: FlightWithAirports;
}

/** Crew record hydrated with base Airport and optional assigned Flight. */
export interface CrewWithRelations extends Crew {
  baseAirport: Airport;
  assignedFlight: FlightWithAirports | null;
}

/** Disruption record hydrated with affected Flights, Recovery Plans, and Operational History. */
export interface DisruptionWithRelations extends Disruption {
  affectedFlights: FlightWithAirports[];
  recoveryPlans: RecoveryPlan[];
  historyRecords: OperationalHistory[];
}

/** Recovery plan hydrated with its associated Disruption and affected Flights. */
export interface RecoveryPlanWithRelations extends RecoveryPlan {
  disruption: Disruption;
  affectedFlights: FlightWithAirports[];
}

/** Operational history record hydrated with its associated Disruption and Flight. */
export interface OperationalHistoryWithRelations extends OperationalHistory {
  disruption: Disruption;
  flight: FlightWithAirports;
}

export interface DatabaseState {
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
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; issues: ValidationIssue[] };

export interface DeleteResult {
  ok: boolean;
  message?: string;
  referencingFlights?: Flight[];
  referencingBookings?: Booking[];
  referencingGates?: Gate[];
  referencingBaggage?: Baggage[];
  referencingCrew?: Crew[];
  referencingDisruptions?: Disruption[];
  referencingRecoveryPlans?: RecoveryPlan[];
  referencingHistory?: OperationalHistory[];
}
