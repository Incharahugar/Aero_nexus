import {
  type Airport,
  type AirportWithFlights,
  type Baggage,
  type BaggageWithRelations,
  type Booking,
  type BookingWithRelations,
  type Crew,
  type CrewWithRelations,
  type DatabaseState,
  type DeleteResult,
  type Disruption,
  type DisruptionWithRelations,
  type Flight,
  type FlightWithAirports,
  type Gate,
  type GateWithRelations,
  type OperationalHistory,
  type OperationalHistoryWithRelations,
  type Passenger,
  type PassengerWithBookings,
  type RecoveryPlan,
  type RecoveryPlanWithRelations,
  RecoveryStatus,
  type ValidationResult,
} from './models';
import {
  createSeedState,
  SAMPLE_BAGGAGE,
  SAMPLE_BOOKINGS,
  SAMPLE_CREW,
  SAMPLE_DISRUPTIONS,
  SAMPLE_GATES,
  SAMPLE_OPERATIONAL_HISTORY,
  SAMPLE_PASSENGERS,
  SAMPLE_RECOVERY_PLANS,
} from './seed';
import {
  validateAirport,
  validateBaggage,
  validateBooking,
  validateCrew,
  validateDatabaseState,
  validateDisruption,
  validateFlight,
  validateGate,
  validateOperationalHistory,
  validatePassenger,
  validateRecoveryPlan,
} from './validators';

const STORAGE_KEY = 'aeronexus.database.v1';

/**
 * Storage adapter interface so AeroNexusDatabase can later swap localStorage
 * for a remote API, SQLite, PostgreSQL, or Firestore backend without changing callers.
 */
export interface StorageAdapter {
  load(): DatabaseState | null;
  save(state: DatabaseState): void;
  clear(): void;
}

class LocalStorageAdapter implements StorageAdapter {
  load(): DatabaseState | null {
    if (typeof window === 'undefined' || !window.localStorage) {
      return null;
    }
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      const result = validateDatabaseState(parsed);
      if (!result.ok) return null;

      // Seamless upgrade path from Subtask 2.1.1 / 2.1.2 local storage.
      const candidate = parsed as Partial<DatabaseState>;
      let mutated = false;

      let passengers = result.value.passengers;
      let bookings = result.value.bookings;
      let gates = result.value.gates;
      let baggage = result.value.baggage;
      let crew = result.value.crew;
      let disruptions = result.value.disruptions;
      let recoveryPlans = result.value.recoveryPlans;
      let operationalHistory = result.value.operationalHistory;

      const airportIds = new Set(result.value.airports.map((a) => a.id));
      const flightIds = new Set(result.value.flights.map((f) => f.id));

      if (candidate.passengers === undefined) {
        passengers = SAMPLE_PASSENGERS.map((p) => ({ ...p }));
        mutated = true;
      }
      if (candidate.bookings === undefined) {
        const paxIds = new Set(passengers.map((p) => p.id));
        bookings = SAMPLE_BOOKINGS.filter(
          (b) => flightIds.has(b.flightId) && paxIds.has(b.passengerId)
        ).map((b) => ({ ...b }));
        mutated = true;
      }

      const paxIds = new Set(passengers.map((p) => p.id));
      const bookingIds = new Set(bookings.map((b) => b.id));

      if (candidate.gates === undefined) {
        gates = SAMPLE_GATES.filter((g) => airportIds.has(g.airportId)).map((g) => ({
          ...g,
          assignedFlightId:
            g.assignedFlightId && flightIds.has(g.assignedFlightId)
              ? g.assignedFlightId
              : null,
        }));
        mutated = true;
      }

      if (candidate.baggage === undefined) {
        baggage = SAMPLE_BAGGAGE.filter(
          (item) =>
            bookingIds.has(item.bookingId) &&
            paxIds.has(item.passengerId) &&
            flightIds.has(item.flightId)
        ).map((item) => ({ ...item }));
        mutated = true;
      }

      if (candidate.crew === undefined) {
        crew = SAMPLE_CREW.filter((member) => airportIds.has(member.baseAirportId)).map(
          (member) => ({
            ...member,
            assignedFlightId:
              member.assignedFlightId && flightIds.has(member.assignedFlightId)
                ? member.assignedFlightId
                : null,
          })
        );
        mutated = true;
      }

      if (candidate.disruptions === undefined) {
        disruptions = SAMPLE_DISRUPTIONS.map((item) => ({
          ...item,
          affectedFlightIds: item.affectedFlightIds.filter((fid) => flightIds.has(fid)),
        })).filter((item) => item.affectedFlightIds.length > 0);
        mutated = true;
      }

      const disruptionIds = new Set(disruptions.map((d) => d.id));

      if (candidate.recoveryPlans === undefined) {
        recoveryPlans = SAMPLE_RECOVERY_PLANS.filter((plan) =>
          disruptionIds.has(plan.disruptionId)
        ).map((plan) => ({ ...plan }));
        mutated = true;
      }

      if (candidate.operationalHistory === undefined) {
        operationalHistory = SAMPLE_OPERATIONAL_HISTORY.filter(
          (entry) =>
            disruptionIds.has(entry.disruptionId) && flightIds.has(entry.flightId)
        ).map((entry) => ({ ...entry }));
        mutated = true;
      }

      const upgraded: DatabaseState = {
        airports: result.value.airports,
        flights: result.value.flights,
        passengers,
        bookings,
        gates,
        baggage,
        crew,
        disruptions,
        recoveryPlans,
        operationalHistory,
      };
      if (mutated) {
        this.save(upgraded);
      }
      return upgraded;
    } catch {
      return null;
    }
  }

  save(state: DatabaseState): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors in restricted browsing contexts.
    }
  }

  clear(): void {
    if (typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    window.localStorage.removeItem(STORAGE_KEY);
  }
}

export class AeroNexusDatabase {
  private adapter: StorageAdapter;
  private state: DatabaseState;

  constructor(adapter: StorageAdapter = new LocalStorageAdapter()) {
    this.adapter = adapter;
    const loaded = this.adapter.load();
    if (loaded) {
      this.state = loaded;
    } else {
      this.state = createSeedState();
      this.adapter.save(this.state);
    }
  }

  getState(): DatabaseState {
    return {
      airports: this.state.airports.map((a) => ({ ...a })),
      flights: this.state.flights.map((f) => ({ ...f })),
      passengers: this.state.passengers.map((p) => ({ ...p })),
      bookings: this.state.bookings.map((b) => ({ ...b })),
      gates: this.state.gates.map((g) => ({ ...g })),
      baggage: this.state.baggage.map((item) => ({ ...item })),
      crew: this.state.crew.map((member) => ({ ...member })),
      disruptions: this.state.disruptions.map((item) => ({
        ...item,
        affectedFlightIds: [...item.affectedFlightIds],
      })),
      recoveryPlans: this.state.recoveryPlans.map((plan) => ({ ...plan })),
      operationalHistory: this.state.operationalHistory.map((entry) => ({ ...entry })),
    };
  }

  private persist(): void {
    this.adapter.save(this.state);
  }

  // ---- Airport queries ----

  getAirports(): Airport[] {
    return this.state.airports.map((a) => ({ ...a }));
  }

  getAirportById(id: string): Airport | null {
    const found = this.state.airports.find((a) => a.id === id.trim().toUpperCase());
    return found ? { ...found } : null;
  }

  getAirportWithFlights(id: string): AirportWithFlights | null {
    const airport = this.getAirportById(id);
    if (!airport) return null;
    return {
      ...airport,
      departingFlights: this.state.flights
        .filter((f) => f.originAirportId === airport.id)
        .map((f) => ({ ...f })),
      arrivingFlights: this.state.flights
        .filter((f) => f.destinationAirportId === airport.id)
        .map((f) => ({ ...f })),
    };
  }

  getAllAirportsWithFlights(): AirportWithFlights[] {
    return this.state.airports.map((airport) => ({
      ...airport,
      departingFlights: this.state.flights
        .filter((f) => f.originAirportId === airport.id)
        .map((f) => ({ ...f })),
      arrivingFlights: this.state.flights
        .filter((f) => f.destinationAirportId === airport.id)
        .map((f) => ({ ...f })),
    }));
  }

  // ---- Flight queries ----

  getFlights(): Flight[] {
    return this.state.flights.map((f) => ({ ...f }));
  }

  getFlightById(id: string): Flight | null {
    const found = this.state.flights.find((f) => f.id === id.trim().toUpperCase());
    return found ? { ...found } : null;
  }

  getAllFlightsWithAirports(): FlightWithAirports[] {
    const byId = new Map(this.state.airports.map((a) => [a.id, a]));
    return this.state.flights
      .map((flight) => {
        const originAirport = byId.get(flight.originAirportId);
        const destinationAirport = byId.get(flight.destinationAirportId);
        if (!originAirport || !destinationAirport) {
          return null;
        }
        return {
          ...flight,
          originAirport: { ...originAirport },
          destinationAirport: { ...destinationAirport },
        };
      })
      .filter((item): item is FlightWithAirports => item !== null);
  }

  private getFlightWithAirportsById(
    flightId: string | null,
    airportsById: Map<string, Airport>,
    flightsById: Map<string, Flight>
  ): FlightWithAirports | null {
    if (!flightId) return null;
    const flight = flightsById.get(flightId);
    if (!flight) return null;
    const originAirport = airportsById.get(flight.originAirportId);
    const destinationAirport = airportsById.get(flight.destinationAirportId);
    if (!originAirport || !destinationAirport) return null;
    return {
      ...flight,
      originAirport: { ...originAirport },
      destinationAirport: { ...destinationAirport },
    };
  }

  // ---- Passenger queries ----

  getPassengers(): Passenger[] {
    return this.state.passengers.map((p) => ({ ...p }));
  }

  getPassengerById(id: string): Passenger | null {
    const found = this.state.passengers.find((p) => p.id === id.trim().toUpperCase());
    return found ? { ...found } : null;
  }

  getPassengerWithBookings(id: string): PassengerWithBookings | null {
    const passenger = this.getPassengerById(id);
    if (!passenger) return null;
    return {
      ...passenger,
      bookings: this.state.bookings
        .filter((b) => b.passengerId === passenger.id)
        .map((b) => ({ ...b })),
    };
  }

  getAllPassengersWithBookings(): PassengerWithBookings[] {
    return this.state.passengers.map((passenger) => ({
      ...passenger,
      bookings: this.state.bookings
        .filter((b) => b.passengerId === passenger.id)
        .map((b) => ({ ...b })),
    }));
  }

  // ---- Booking queries ----

  getBookings(): Booking[] {
    return this.state.bookings.map((b) => ({ ...b }));
  }

  getBookingById(id: string): Booking | null {
    const found = this.state.bookings.find((b) => b.id === id.trim().toUpperCase());
    return found ? { ...found } : null;
  }

  getBookingsByFlight(flightId: string): Booking[] {
    const key = flightId.trim().toUpperCase();
    return this.state.bookings
      .filter((b) => b.flightId === key)
      .map((b) => ({ ...b }));
  }

  getBookingsByPassenger(passengerId: string): Booking[] {
    const key = passengerId.trim().toUpperCase();
    return this.state.bookings
      .filter((b) => b.passengerId === key)
      .map((b) => ({ ...b }));
  }

  getAllBookingsWithRelations(): BookingWithRelations[] {
    const airportsById = new Map(this.state.airports.map((a) => [a.id, a]));
    const passengersById = new Map(this.state.passengers.map((p) => [p.id, p]));
    const flightsById = new Map(this.state.flights.map((f) => [f.id, f]));

    return this.state.bookings
      .map((booking) => {
        const passenger = passengersById.get(booking.passengerId);
        const flight = this.getFlightWithAirportsById(
          booking.flightId,
          airportsById,
          flightsById
        );
        if (!passenger || !flight) return null;

        return {
          ...booking,
          passenger: { ...passenger },
          flight,
        };
      })
      .filter((item): item is BookingWithRelations => item !== null);
  }

  // ---- Gate queries ----

  getGates(): Gate[] {
    return this.state.gates.map((g) => ({ ...g }));
  }

  getGateById(id: string): Gate | null {
    const found = this.state.gates.find((g) => g.id === id.trim().toUpperCase());
    return found ? { ...found } : null;
  }

  getAllGatesWithRelations(): GateWithRelations[] {
    const airportsById = new Map(this.state.airports.map((a) => [a.id, a]));
    const flightsById = new Map(this.state.flights.map((f) => [f.id, f]));

    return this.state.gates
      .map((gate) => {
        const airport = airportsById.get(gate.airportId);
        if (!airport) return null;
        return {
          ...gate,
          airport: { ...airport },
          assignedFlight: this.getFlightWithAirportsById(
            gate.assignedFlightId,
            airportsById,
            flightsById
          ),
        };
      })
      .filter((item): item is GateWithRelations => item !== null);
  }

  // ---- Baggage queries ----

  getBaggage(): Baggage[] {
    return this.state.baggage.map((item) => ({ ...item }));
  }

  getBaggageById(id: string): Baggage | null {
    const found = this.state.baggage.find((item) => item.id === id.trim().toUpperCase());
    return found ? { ...found } : null;
  }

  getAllBaggageWithRelations(): BaggageWithRelations[] {
    const airportsById = new Map(this.state.airports.map((a) => [a.id, a]));
    const flightsById = new Map(this.state.flights.map((f) => [f.id, f]));
    const passengersById = new Map(this.state.passengers.map((p) => [p.id, p]));
    const bookingsById = new Map(this.state.bookings.map((b) => [b.id, b]));

    return this.state.baggage
      .map((item) => {
        const booking = bookingsById.get(item.bookingId);
        const passenger = passengersById.get(item.passengerId);
        const flight = this.getFlightWithAirportsById(
          item.flightId,
          airportsById,
          flightsById
        );
        if (!booking || !passenger || !flight) return null;
        return {
          ...item,
          booking: { ...booking },
          passenger: { ...passenger },
          flight,
        };
      })
      .filter((item): item is BaggageWithRelations => item !== null);
  }

  // ---- Crew queries ----

  getCrew(): Crew[] {
    return this.state.crew.map((member) => ({ ...member }));
  }

  getCrewById(id: string): Crew | null {
    const found = this.state.crew.find((member) => member.id === id.trim().toUpperCase());
    return found ? { ...found } : null;
  }

  getAllCrewWithRelations(): CrewWithRelations[] {
    const airportsById = new Map(this.state.airports.map((a) => [a.id, a]));
    const flightsById = new Map(this.state.flights.map((f) => [f.id, f]));

    return this.state.crew
      .map((member) => {
        const baseAirport = airportsById.get(member.baseAirportId);
        if (!baseAirport) return null;
        return {
          ...member,
          baseAirport: { ...baseAirport },
          assignedFlight: this.getFlightWithAirportsById(
            member.assignedFlightId,
            airportsById,
            flightsById
          ),
        };
      })
      .filter((item): item is CrewWithRelations => item !== null);
  }

  // ---- Disruption, Recovery Plan, and Operational History queries ----

  getDisruptions(): Disruption[] {
    return this.state.disruptions.map((d) => ({
      ...d,
      affectedFlightIds: [...d.affectedFlightIds],
    }));
  }

  getDisruptionById(id: string): Disruption | null {
    const found = this.state.disruptions.find((d) => d.id === id.trim().toUpperCase());
    return found
      ? { ...found, affectedFlightIds: [...found.affectedFlightIds] }
      : null;
  }

  getAllDisruptionsWithRelations(): DisruptionWithRelations[] {
    const airportsById = new Map(this.state.airports.map((a) => [a.id, a]));
    const flightsById = new Map(this.state.flights.map((f) => [f.id, f]));

    return this.state.disruptions
      .map((disruption) => {
        const affectedFlights = disruption.affectedFlightIds
          .map((fid) => this.getFlightWithAirportsById(fid, airportsById, flightsById))
          .filter((item): item is FlightWithAirports => item !== null);
        const recoveryPlans = this.state.recoveryPlans
          .filter((plan) => plan.disruptionId === disruption.id)
          .map((plan) => ({ ...plan }));
        const historyRecords = this.state.operationalHistory
          .filter((entry) => entry.disruptionId === disruption.id)
          .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
          .map((entry) => ({ ...entry }));

        return {
          ...disruption,
          affectedFlightIds: [...disruption.affectedFlightIds],
          affectedFlights,
          recoveryPlans,
          historyRecords,
        };
      })
      .sort(
        (a, b) => new Date(b.reportedAt).getTime() - new Date(a.reportedAt).getTime()
      );
  }

  getRecoveryPlans(): RecoveryPlan[] {
    return this.state.recoveryPlans.map((plan) => ({ ...plan }));
  }

  getRecoveryPlanById(id: string): RecoveryPlan | null {
    const found = this.state.recoveryPlans.find((p) => p.id === id.trim().toUpperCase());
    return found ? { ...found } : null;
  }

  getRecoveryPlansByDisruption(disruptionId: string): RecoveryPlan[] {
    const key = disruptionId.trim().toUpperCase();
    return this.state.recoveryPlans
      .filter((plan) => plan.disruptionId === key)
      .map((plan) => ({ ...plan }));
  }

  getAllRecoveryPlansWithRelations(): RecoveryPlanWithRelations[] {
    const airportsById = new Map(this.state.airports.map((a) => [a.id, a]));
    const flightsById = new Map(this.state.flights.map((f) => [f.id, f]));
    const disruptionsById = new Map(this.state.disruptions.map((d) => [d.id, d]));

    return this.state.recoveryPlans
      .map((plan) => {
        const disruption = disruptionsById.get(plan.disruptionId);
        if (!disruption) return null;
        const affectedFlights = disruption.affectedFlightIds
          .map((fid) => this.getFlightWithAirportsById(fid, airportsById, flightsById))
          .filter((item): item is FlightWithAirports => item !== null);
        return {
          ...plan,
          disruption: {
            ...disruption,
            affectedFlightIds: [...disruption.affectedFlightIds],
          },
          affectedFlights,
        };
      })
      .filter((item): item is RecoveryPlanWithRelations => item !== null)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  getOperationalHistory(): OperationalHistory[] {
    return this.state.operationalHistory
      .map((entry) => ({ ...entry }))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  getOperationalHistoryById(id: string): OperationalHistory | null {
    const found = this.state.operationalHistory.find(
      (entry) => entry.id === id.trim().toUpperCase()
    );
    return found ? { ...found } : null;
  }

  getOperationalHistoryByDisruption(disruptionId: string): OperationalHistory[] {
    const key = disruptionId.trim().toUpperCase();
    return this.state.operationalHistory
      .filter((entry) => entry.disruptionId === key)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .map((entry) => ({ ...entry }));
  }

  getAllOperationalHistoryWithRelations(): OperationalHistoryWithRelations[] {
    const airportsById = new Map(this.state.airports.map((a) => [a.id, a]));
    const flightsById = new Map(this.state.flights.map((f) => [f.id, f]));
    const disruptionsById = new Map(this.state.disruptions.map((d) => [d.id, d]));

    return this.state.operationalHistory
      .map((entry) => {
        const disruption = disruptionsById.get(entry.disruptionId);
        const flight = this.getFlightWithAirportsById(
          entry.flightId,
          airportsById,
          flightsById
        );
        if (!disruption || !flight) return null;
        return {
          ...entry,
          disruption: {
            ...disruption,
            affectedFlightIds: [...disruption.affectedFlightIds],
          },
          flight,
        };
      })
      .filter((item): item is OperationalHistoryWithRelations => item !== null)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }

  // ---- Airport mutations ----

  createAirport(input: Partial<Airport>): ValidationResult<Airport> {
    const validation = validateAirport(input, this.state.airports);
    if (!validation.ok) return validation;

    this.state.airports = [...this.state.airports, validation.value];
    this.persist();
    return validation;
  }

  updateAirport(originalId: string, input: Partial<Airport>): ValidationResult<Airport> {
    const index = this.state.airports.findIndex((a) => a.id === originalId);
    if (index === -1) {
      return {
        ok: false,
        issues: [{ field: 'id', message: `Airport "${originalId}" was not found.` }],
      };
    }

    const validation = validateAirport(input, this.state.airports, originalId);
    if (!validation.ok) return validation;

    const updated = validation.value;
    const nextAirports = [...this.state.airports];
    nextAirports[index] = updated;
    this.state.airports = nextAirports;

    // ON UPDATE CASCADE for referencing flights, gates, and crew.
    if (updated.id !== originalId) {
      this.state.flights = this.state.flights.map((flight) => ({
        ...flight,
        originAirportId:
          flight.originAirportId === originalId ? updated.id : flight.originAirportId,
        destinationAirportId:
          flight.destinationAirportId === originalId
            ? updated.id
            : flight.destinationAirportId,
      }));
      this.state.gates = this.state.gates.map((gate) =>
        gate.airportId === originalId ? { ...gate, airportId: updated.id } : gate
      );
      this.state.crew = this.state.crew.map((member) =>
        member.baseAirportId === originalId
          ? { ...member, baseAirportId: updated.id }
          : member
      );
    }

    this.persist();
    return validation;
  }

  deleteAirport(id: string): DeleteResult {
    const target = this.state.airports.find((a) => a.id === id);
    if (!target) {
      return { ok: false, message: `Airport "${id}" was not found.` };
    }

    const referencingFlights = this.state.flights.filter(
      (f) => f.originAirportId === id || f.destinationAirportId === id
    );
    const referencingGates = this.state.gates.filter((g) => g.airportId === id);
    const referencingCrew = this.state.crew.filter((c) => c.baseAirportId === id);

    if (
      referencingFlights.length > 0 ||
      referencingGates.length > 0 ||
      referencingCrew.length > 0
    ) {
      const parts: string[] = [];
      if (referencingFlights.length > 0) {
        parts.push(
          `${referencingFlights.length} flight${
            referencingFlights.length === 1 ? '' : 's'
          } (${referencingFlights.map((f) => f.flightNumber).join(', ')})`
        );
      }
      if (referencingGates.length > 0) {
        parts.push(
          `${referencingGates.length} gate${
            referencingGates.length === 1 ? '' : 's'
          } (${referencingGates.map((g) => g.gateCode).join(', ')})`
        );
      }
      if (referencingCrew.length > 0) {
        parts.push(
          `${referencingCrew.length} crew member${
            referencingCrew.length === 1 ? '' : 's'
          } (${referencingCrew.map((c) => c.employeeCode).join(', ')})`
        );
      }
      return {
        ok: false,
        referencingFlights,
        referencingGates,
        referencingCrew,
        message: `Cannot delete ${target.iataCode} (${target.id}) because it is referenced by ${parts.join(', ')}.`,
      };
    }

    this.state.airports = this.state.airports.filter((a) => a.id !== id);
    this.persist();
    return { ok: true };
  }

  // ---- Flight mutations ----

  createFlight(input: Partial<Flight>): ValidationResult<Flight> {
    const validation = validateFlight(input, this.state.flights, this.state.airports);
    if (!validation.ok) return validation;

    this.state.flights = [...this.state.flights, validation.value];
    this.persist();
    return validation;
  }

  updateFlight(originalId: string, input: Partial<Flight>): ValidationResult<Flight> {
    const index = this.state.flights.findIndex((f) => f.id === originalId);
    if (index === -1) {
      return {
        ok: false,
        issues: [{ field: 'id', message: `Flight "${originalId}" was not found.` }],
      };
    }

    const validation = validateFlight(
      input,
      this.state.flights,
      this.state.airports,
      originalId
    );
    if (!validation.ok) return validation;

    const updated = validation.value;
    const nextFlights = [...this.state.flights];
    nextFlights[index] = updated;
    this.state.flights = nextFlights;

    // ON UPDATE CASCADE for referencing bookings, baggage, gates, crew, disruptions, and history.
    if (updated.id !== originalId) {
      this.state.bookings = this.state.bookings.map((booking) =>
        booking.flightId === originalId ? { ...booking, flightId: updated.id } : booking
      );
      this.state.baggage = this.state.baggage.map((item) =>
        item.flightId === originalId ? { ...item, flightId: updated.id } : item
      );
      this.state.gates = this.state.gates.map((gate) =>
        gate.assignedFlightId === originalId
          ? { ...gate, assignedFlightId: updated.id }
          : gate
      );
      this.state.crew = this.state.crew.map((member) =>
        member.assignedFlightId === originalId
          ? { ...member, assignedFlightId: updated.id }
          : member
      );
      this.state.disruptions = this.state.disruptions.map((disruption) => ({
        ...disruption,
        affectedFlightIds: disruption.affectedFlightIds.map((fid) =>
          fid === originalId ? updated.id : fid
        ),
      }));
      this.state.operationalHistory = this.state.operationalHistory.map((entry) =>
        entry.flightId === originalId ? { ...entry, flightId: updated.id } : entry
      );
    }

    this.persist();
    return validation;
  }

  deleteFlight(id: string): DeleteResult {
    const target = this.state.flights.find((f) => f.id === id);
    if (!target) {
      return { ok: false, message: `Flight "${id}" was not found.` };
    }

    const referencingBookings = this.state.bookings.filter((b) => b.flightId === id);
    const referencingGates = this.state.gates.filter((g) => g.assignedFlightId === id);
    const referencingBaggage = this.state.baggage.filter((b) => b.flightId === id);
    const referencingCrew = this.state.crew.filter((c) => c.assignedFlightId === id);
    const referencingDisruptions = this.state.disruptions.filter((d) =>
      d.affectedFlightIds.includes(id)
    );
    const referencingHistory = this.state.operationalHistory.filter(
      (h) => h.flightId === id
    );

    if (
      referencingBookings.length > 0 ||
      referencingGates.length > 0 ||
      referencingBaggage.length > 0 ||
      referencingCrew.length > 0 ||
      referencingDisruptions.length > 0 ||
      referencingHistory.length > 0
    ) {
      const parts: string[] = [];
      if (referencingBookings.length > 0) {
        parts.push(
          `${referencingBookings.length} booking${
            referencingBookings.length === 1 ? '' : 's'
          } (${referencingBookings.map((b) => b.bookingReference).join(', ')})`
        );
      }
      if (referencingGates.length > 0) {
        parts.push(
          `${referencingGates.length} gate${
            referencingGates.length === 1 ? '' : 's'
          } (${referencingGates.map((g) => g.gateCode).join(', ')})`
        );
      }
      if (referencingBaggage.length > 0) {
        parts.push(
          `${referencingBaggage.length} baggage item${
            referencingBaggage.length === 1 ? '' : 's'
          } (${referencingBaggage.map((b) => b.tagNumber).join(', ')})`
        );
      }
      if (referencingCrew.length > 0) {
        parts.push(
          `${referencingCrew.length} crew member${
            referencingCrew.length === 1 ? '' : 's'
          } (${referencingCrew.map((c) => c.employeeCode).join(', ')})`
        );
      }
      if (referencingDisruptions.length > 0) {
        parts.push(
          `${referencingDisruptions.length} disruption${
            referencingDisruptions.length === 1 ? '' : 's'
          } (${referencingDisruptions.map((d) => d.id).join(', ')})`
        );
      }
      if (referencingHistory.length > 0) {
        parts.push(
          `${referencingHistory.length} operational history record${
            referencingHistory.length === 1 ? '' : 's'
          } (${referencingHistory.map((h) => h.id).join(', ')})`
        );
      }
      return {
        ok: false,
        referencingBookings,
        referencingGates,
        referencingBaggage,
        referencingCrew,
        referencingDisruptions,
        referencingHistory,
        message: `Cannot delete ${target.flightNumber} (${target.id}) because it is referenced by ${parts.join(', ')}.`,
      };
    }

    this.state.flights = this.state.flights.filter((f) => f.id !== id);
    this.persist();
    return { ok: true };
  }

  // ---- Passenger mutations ----

  createPassenger(input: Partial<Passenger>): ValidationResult<Passenger> {
    const now = new Date().toISOString();
    const validation = validatePassenger(
      { ...input, createdAt: input.createdAt ?? now, updatedAt: input.updatedAt ?? now },
      this.state.passengers
    );
    if (!validation.ok) return validation;

    this.state.passengers = [...this.state.passengers, validation.value];
    this.persist();
    return validation;
  }

  updatePassenger(
    originalId: string,
    input: Partial<Passenger>
  ): ValidationResult<Passenger> {
    const index = this.state.passengers.findIndex((p) => p.id === originalId);
    if (index === -1) {
      return {
        ok: false,
        issues: [{ field: 'id', message: `Passenger "${originalId}" was not found.` }],
      };
    }

    const existing = this.state.passengers[index];
    const now = new Date().toISOString();
    const validation = validatePassenger(
      {
        ...existing,
        ...input,
        createdAt: input.createdAt ?? existing.createdAt,
        updatedAt: input.updatedAt ?? now,
      },
      this.state.passengers,
      originalId
    );
    if (!validation.ok) return validation;

    const updated = validation.value;
    const nextPassengers = [...this.state.passengers];
    nextPassengers[index] = updated;
    this.state.passengers = nextPassengers;

    if (updated.id !== originalId) {
      this.state.bookings = this.state.bookings.map((booking) =>
        booking.passengerId === originalId
          ? { ...booking, passengerId: updated.id }
          : booking
      );
      this.state.baggage = this.state.baggage.map((item) =>
        item.passengerId === originalId ? { ...item, passengerId: updated.id } : item
      );
    }

    this.persist();
    return validation;
  }

  deletePassenger(id: string): DeleteResult {
    const target = this.state.passengers.find((p) => p.id === id);
    if (!target) {
      return { ok: false, message: `Passenger "${id}" was not found.` };
    }

    const referencingBookings = this.state.bookings.filter((b) => b.passengerId === id);
    const referencingBaggage = this.state.baggage.filter((b) => b.passengerId === id);
    if (referencingBookings.length > 0 || referencingBaggage.length > 0) {
      const parts: string[] = [];
      if (referencingBookings.length > 0) {
        parts.push(
          `${referencingBookings.length} booking${
            referencingBookings.length === 1 ? '' : 's'
          } (${referencingBookings.map((b) => b.bookingReference).join(', ')})`
        );
      }
      if (referencingBaggage.length > 0) {
        parts.push(
          `${referencingBaggage.length} baggage item${
            referencingBaggage.length === 1 ? '' : 's'
          } (${referencingBaggage.map((b) => b.tagNumber).join(', ')})`
        );
      }
      return {
        ok: false,
        referencingBookings,
        referencingBaggage,
        message: `Cannot delete ${target.fullName} (${target.id}) because it is referenced by ${parts.join(', ')}.`,
      };
    }

    this.state.passengers = this.state.passengers.filter((p) => p.id !== id);
    this.persist();
    return { ok: true };
  }

  // ---- Booking mutations ----

  createBooking(input: Partial<Booking>): ValidationResult<Booking> {
    const now = new Date().toISOString();
    const validation = validateBooking(
      {
        ...input,
        bookingDate: input.bookingDate ?? now,
        createdAt: input.createdAt ?? now,
        updatedAt: input.updatedAt ?? now,
      },
      this.state.bookings,
      this.state.passengers,
      this.state.flights
    );
    if (!validation.ok) return validation;

    this.state.bookings = [...this.state.bookings, validation.value];
    this.persist();
    return validation;
  }

  updateBooking(originalId: string, input: Partial<Booking>): ValidationResult<Booking> {
    const index = this.state.bookings.findIndex((b) => b.id === originalId);
    if (index === -1) {
      return {
        ok: false,
        issues: [{ field: 'id', message: `Booking "${originalId}" was not found.` }],
      };
    }

    const existing = this.state.bookings[index];
    const now = new Date().toISOString();
    const validation = validateBooking(
      {
        ...existing,
        ...input,
        createdAt: input.createdAt ?? existing.createdAt,
        updatedAt: input.updatedAt ?? now,
      },
      this.state.bookings,
      this.state.passengers,
      this.state.flights,
      originalId
    );
    if (!validation.ok) return validation;

    const updated = validation.value;
    const nextBookings = [...this.state.bookings];
    nextBookings[index] = updated;
    this.state.bookings = nextBookings;

    if (updated.id !== originalId) {
      this.state.baggage = this.state.baggage.map((item) =>
        item.bookingId === originalId ? { ...item, bookingId: updated.id } : item
      );
    }

    this.persist();
    return validation;
  }

  deleteBooking(id: string): DeleteResult {
    const target = this.state.bookings.find((b) => b.id === id);
    if (!target) {
      return { ok: false, message: `Booking "${id}" was not found.` };
    }

    const referencingBaggage = this.state.baggage.filter((b) => b.bookingId === id);
    if (referencingBaggage.length > 0) {
      const tags = referencingBaggage.map((b) => b.tagNumber).join(', ');
      return {
        ok: false,
        referencingBaggage,
        message: `Cannot delete booking ${target.bookingReference} (${target.id}) because ${referencingBaggage.length} baggage item${
          referencingBaggage.length === 1 ? '' : 's'
        } reference it: ${tags}.`,
      };
    }

    this.state.bookings = this.state.bookings.filter((b) => b.id !== id);
    this.persist();
    return { ok: true };
  }

  // ---- Gate mutations ----

  createGate(input: Partial<Gate>): ValidationResult<Gate> {
    const now = new Date().toISOString();
    const validation = validateGate(
      { ...input, createdAt: input.createdAt ?? now, updatedAt: input.updatedAt ?? now },
      this.state.gates,
      this.state.airports,
      this.state.flights
    );
    if (!validation.ok) return validation;

    this.state.gates = [...this.state.gates, validation.value];
    this.persist();
    return validation;
  }

  updateGate(originalId: string, input: Partial<Gate>): ValidationResult<Gate> {
    const index = this.state.gates.findIndex((g) => g.id === originalId);
    if (index === -1) {
      return {
        ok: false,
        issues: [{ field: 'id', message: `Gate "${originalId}" was not found.` }],
      };
    }

    const existing = this.state.gates[index];
    const now = new Date().toISOString();
    const validation = validateGate(
      {
        ...existing,
        ...input,
        createdAt: input.createdAt ?? existing.createdAt,
        updatedAt: input.updatedAt ?? now,
      },
      this.state.gates,
      this.state.airports,
      this.state.flights,
      originalId
    );
    if (!validation.ok) return validation;

    const nextGates = [...this.state.gates];
    nextGates[index] = validation.value;
    this.state.gates = nextGates;
    this.persist();
    return validation;
  }

  deleteGate(id: string): DeleteResult {
    const exists = this.state.gates.some((g) => g.id === id);
    if (!exists) {
      return { ok: false, message: `Gate "${id}" was not found.` };
    }
    this.state.gates = this.state.gates.filter((g) => g.id !== id);
    this.persist();
    return { ok: true };
  }

  // ---- Baggage mutations ----

  createBaggage(input: Partial<Baggage>): ValidationResult<Baggage> {
    const now = new Date().toISOString();
    const validation = validateBaggage(
      { ...input, createdAt: input.createdAt ?? now, updatedAt: input.updatedAt ?? now },
      this.state.baggage,
      this.state.bookings,
      this.state.passengers,
      this.state.flights
    );
    if (!validation.ok) return validation;

    this.state.baggage = [...this.state.baggage, validation.value];
    this.persist();
    return validation;
  }

  updateBaggage(originalId: string, input: Partial<Baggage>): ValidationResult<Baggage> {
    const index = this.state.baggage.findIndex((item) => item.id === originalId);
    if (index === -1) {
      return {
        ok: false,
        issues: [{ field: 'id', message: `Baggage "${originalId}" was not found.` }],
      };
    }

    const existing = this.state.baggage[index];
    const now = new Date().toISOString();
    const validation = validateBaggage(
      {
        ...existing,
        ...input,
        createdAt: input.createdAt ?? existing.createdAt,
        updatedAt: input.updatedAt ?? now,
      },
      this.state.baggage,
      this.state.bookings,
      this.state.passengers,
      this.state.flights,
      originalId
    );
    if (!validation.ok) return validation;

    const nextBaggage = [...this.state.baggage];
    nextBaggage[index] = validation.value;
    this.state.baggage = nextBaggage;
    this.persist();
    return validation;
  }

  deleteBaggage(id: string): DeleteResult {
    const exists = this.state.baggage.some((item) => item.id === id);
    if (!exists) {
      return { ok: false, message: `Baggage "${id}" was not found.` };
    }
    this.state.baggage = this.state.baggage.filter((item) => item.id !== id);
    this.persist();
    return { ok: true };
  }

  // ---- Crew mutations ----

  createCrew(input: Partial<Crew>): ValidationResult<Crew> {
    const now = new Date().toISOString();
    const validation = validateCrew(
      { ...input, createdAt: input.createdAt ?? now, updatedAt: input.updatedAt ?? now },
      this.state.crew,
      this.state.airports,
      this.state.flights
    );
    if (!validation.ok) return validation;

    this.state.crew = [...this.state.crew, validation.value];
    this.persist();
    return validation;
  }

  updateCrew(originalId: string, input: Partial<Crew>): ValidationResult<Crew> {
    const index = this.state.crew.findIndex((member) => member.id === originalId);
    if (index === -1) {
      return {
        ok: false,
        issues: [{ field: 'id', message: `Crew member "${originalId}" was not found.` }],
      };
    }

    const existing = this.state.crew[index];
    const now = new Date().toISOString();
    const validation = validateCrew(
      {
        ...existing,
        ...input,
        createdAt: input.createdAt ?? existing.createdAt,
        updatedAt: input.updatedAt ?? now,
      },
      this.state.crew,
      this.state.airports,
      this.state.flights,
      originalId
    );
    if (!validation.ok) return validation;

    const nextCrew = [...this.state.crew];
    nextCrew[index] = validation.value;
    this.state.crew = nextCrew;
    this.persist();
    return validation;
  }

  deleteCrew(id: string): DeleteResult {
    const exists = this.state.crew.some((member) => member.id === id);
    if (!exists) {
      return { ok: false, message: `Crew member "${id}" was not found.` };
    }
    this.state.crew = this.state.crew.filter((member) => member.id !== id);
    this.persist();
    return { ok: true };
  }

  // ---- Disruption, Recovery Plan, and Operational History mutations ----

  private generateNextHistoryId(): string {
    const existingIds = new Set(this.state.operationalHistory.map((h) => h.id));
    let nextNum = 8001;
    while (existingIds.has(`HIS-${nextNum}`)) {
      nextNum += 1;
    }
    return `HIS-${nextNum}`;
  }

  createDisruption(input: Partial<Disruption>): ValidationResult<Disruption> {
    const now = new Date().toISOString();
    const validation = validateDisruption(
      {
        ...input,
        reportedAt: input.reportedAt ?? now,
        updatedAt: input.updatedAt ?? input.reportedAt ?? now,
      },
      this.state.disruptions,
      this.state.flights
    );
    if (!validation.ok) return validation;

    const created = validation.value;
    this.state.disruptions = [...this.state.disruptions, created];

    // Record an initial operational history audit entry for the primary affected flight.
    const primaryFlightId = created.affectedFlightIds[0];
    if (primaryFlightId) {
      const historyEntry: OperationalHistory = {
        id: this.generateNextHistoryId(),
        disruptionId: created.id,
        flightId: primaryFlightId,
        eventDescription: `Disruption recorded: ${created.rootCause}`,
        actionTaken: 'Initial disruption record logged in Disruption Management.',
        previousStatus: null,
        newStatus: created.status,
        timestamp: created.reportedAt,
      };
      this.state.operationalHistory = [...this.state.operationalHistory, historyEntry];
    }

    this.persist();
    return validation;
  }

  updateDisruption(
    originalId: string,
    input: Partial<Disruption>
  ): ValidationResult<Disruption> {
    const index = this.state.disruptions.findIndex((d) => d.id === originalId);
    if (index === -1) {
      return {
        ok: false,
        issues: [{ field: 'id', message: `Disruption "${originalId}" was not found.` }],
      };
    }

    const existing = this.state.disruptions[index];
    const now = new Date().toISOString();
    const validation = validateDisruption(
      {
        ...existing,
        ...input,
        reportedAt: input.reportedAt ?? existing.reportedAt,
        updatedAt: input.updatedAt ?? now,
      },
      this.state.disruptions,
      this.state.flights,
      originalId
    );
    if (!validation.ok) return validation;

    const updated = validation.value;
    const nextDisruptions = [...this.state.disruptions];
    nextDisruptions[index] = updated;
    this.state.disruptions = nextDisruptions;

    // ON UPDATE CASCADE for recovery plans and operational history.
    if (updated.id !== originalId) {
      this.state.recoveryPlans = this.state.recoveryPlans.map((plan) =>
        plan.disruptionId === originalId ? { ...plan, disruptionId: updated.id } : plan
      );
      this.state.operationalHistory = this.state.operationalHistory.map((entry) =>
        entry.disruptionId === originalId
          ? { ...entry, disruptionId: updated.id }
          : entry
      );
    }

    // Automatically log status transitions to Operational History.
    if (updated.status !== existing.status && updated.affectedFlightIds.length > 0) {
      const historyEntry: OperationalHistory = {
        id: this.generateNextHistoryId(),
        disruptionId: updated.id,
        flightId: updated.affectedFlightIds[0],
        eventDescription: `Disruption status changed from ${existing.status} to ${updated.status}.`,
        actionTaken: `Updated disruption record ${updated.id}.`,
        previousStatus: existing.status,
        newStatus: updated.status,
        timestamp: updated.updatedAt,
      };
      this.state.operationalHistory = [...this.state.operationalHistory, historyEntry];
    }

    this.persist();
    return validation;
  }

  deleteDisruption(id: string): DeleteResult {
    const target = this.state.disruptions.find((d) => d.id === id);
    if (!target) {
      return { ok: false, message: `Disruption "${id}" was not found.` };
    }

    const referencingRecoveryPlans = this.state.recoveryPlans.filter(
      (plan) => plan.disruptionId === id
    );
    const referencingHistory = this.state.operationalHistory.filter(
      (entry) => entry.disruptionId === id
    );

    if (referencingRecoveryPlans.length > 0 || referencingHistory.length > 0) {
      const parts: string[] = [];
      if (referencingRecoveryPlans.length > 0) {
        parts.push(
          `${referencingRecoveryPlans.length} recovery plan${
            referencingRecoveryPlans.length === 1 ? '' : 's'
          } (${referencingRecoveryPlans.map((p) => p.id).join(', ')})`
        );
      }
      if (referencingHistory.length > 0) {
        parts.push(
          `${referencingHistory.length} history record${
            referencingHistory.length === 1 ? '' : 's'
          } (${referencingHistory.map((h) => h.id).join(', ')})`
        );
      }
      return {
        ok: false,
        referencingRecoveryPlans,
        referencingHistory,
        message: `Cannot delete disruption ${target.id} because it is referenced by ${parts.join(', ')}. Delete those records first to preserve foreign-key integrity.`,
      };
    }

    this.state.disruptions = this.state.disruptions.filter((d) => d.id !== id);
    this.persist();
    return { ok: true };
  }

  createRecoveryPlan(input: Partial<RecoveryPlan>): ValidationResult<RecoveryPlan> {
    const now = new Date().toISOString();
    const status = input.status ?? RecoveryStatus.PENDING;
    const completedAt =
      input.completedAt !== undefined
        ? input.completedAt
        : status === RecoveryStatus.COMPLETED
          ? now
          : null;

    const validation = validateRecoveryPlan(
      {
        ...input,
        createdAt: input.createdAt ?? now,
        completedAt,
      },
      this.state.recoveryPlans,
      this.state.disruptions
    );
    if (!validation.ok) return validation;

    this.state.recoveryPlans = [...this.state.recoveryPlans, validation.value];
    this.persist();
    return validation;
  }

  updateRecoveryPlan(
    originalId: string,
    input: Partial<RecoveryPlan>
  ): ValidationResult<RecoveryPlan> {
    const index = this.state.recoveryPlans.findIndex((p) => p.id === originalId);
    if (index === -1) {
      return {
        ok: false,
        issues: [{ field: 'id', message: `Recovery plan "${originalId}" was not found.` }],
      };
    }

    const existing = this.state.recoveryPlans[index];
    const now = new Date().toISOString();
    const nextStatus = input.status ?? existing.status;
    let nextCompletedAt: string | null =
      input.completedAt !== undefined ? input.completedAt : existing.completedAt;
    if (nextStatus === RecoveryStatus.COMPLETED && !nextCompletedAt) {
      nextCompletedAt = now;
    } else if (nextStatus !== RecoveryStatus.COMPLETED && input.completedAt === undefined) {
      nextCompletedAt = null;
    }

    const validation = validateRecoveryPlan(
      {
        ...existing,
        ...input,
        createdAt: input.createdAt ?? existing.createdAt,
        completedAt: nextCompletedAt,
      },
      this.state.recoveryPlans,
      this.state.disruptions,
      originalId
    );
    if (!validation.ok) return validation;

    const nextPlans = [...this.state.recoveryPlans];
    nextPlans[index] = validation.value;
    this.state.recoveryPlans = nextPlans;
    this.persist();
    return validation;
  }

  deleteRecoveryPlan(id: string): DeleteResult {
    const exists = this.state.recoveryPlans.some((p) => p.id === id);
    if (!exists) {
      return { ok: false, message: `Recovery plan "${id}" was not found.` };
    }
    this.state.recoveryPlans = this.state.recoveryPlans.filter((p) => p.id !== id);
    this.persist();
    return { ok: true };
  }

  createOperationalHistory(
    input: Partial<OperationalHistory>
  ): ValidationResult<OperationalHistory> {
    const now = new Date().toISOString();
    const validation = validateOperationalHistory(
      {
        ...input,
        timestamp: input.timestamp ?? now,
      },
      this.state.operationalHistory,
      this.state.disruptions,
      this.state.flights
    );
    if (!validation.ok) return validation;

    this.state.operationalHistory = [...this.state.operationalHistory, validation.value];
    this.persist();
    return validation;
  }

  updateOperationalHistory(
    originalId: string,
    input: Partial<OperationalHistory>
  ): ValidationResult<OperationalHistory> {
    const index = this.state.operationalHistory.findIndex((h) => h.id === originalId);
    if (index === -1) {
      return {
        ok: false,
        issues: [{ field: 'id', message: `History record "${originalId}" was not found.` }],
      };
    }

    const existing = this.state.operationalHistory[index];
    const validation = validateOperationalHistory(
      {
        ...existing,
        ...input,
        timestamp: input.timestamp ?? existing.timestamp,
      },
      this.state.operationalHistory,
      this.state.disruptions,
      this.state.flights,
      originalId
    );
    if (!validation.ok) return validation;

    const nextHistory = [...this.state.operationalHistory];
    nextHistory[index] = validation.value;
    this.state.operationalHistory = nextHistory;
    this.persist();
    return validation;
  }

  deleteOperationalHistory(id: string): DeleteResult {
    const exists = this.state.operationalHistory.some((h) => h.id === id);
    if (!exists) {
      return { ok: false, message: `History record "${id}" was not found.` };
    }
    this.state.operationalHistory = this.state.operationalHistory.filter(
      (h) => h.id !== id
    );
    this.persist();
    return { ok: true };
  }

  // ---- Lifecycle helpers ----

  resetToSampleData(): DatabaseState {
    this.state = createSeedState();
    this.persist();
    return this.getState();
  }

  replaceState(nextState: DatabaseState, persistToStorage = false): void {
    this.state = nextState;
    if (persistToStorage) {
      this.persist();
    }
  }

  reloadFromStorage(): void {
    const loaded = this.adapter.load();
    this.state = loaded ?? createSeedState();
  }

  exportJson(): string {
    return JSON.stringify(this.state, null, 2);
  }

  importJson(jsonText: string): ValidationResult<DatabaseState> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(jsonText);
    } catch {
      return {
        ok: false,
        issues: [{ field: 'json', message: 'Invalid JSON syntax.' }],
      };
    }
    const validation = validateDatabaseState(parsed);
    if (!validation.ok) return validation;

    this.state = validation.value;
    this.persist();
    return validation;
  }
}

export const aeroNexusDb = new AeroNexusDatabase();
