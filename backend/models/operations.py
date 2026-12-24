"""Core airport operations SQLAlchemy models (SQLite & PostgreSQL compatible)."""

from __future__ import annotations

from sqlalchemy import CheckConstraint, Index, UniqueConstraint

from extensions import db
from models.enums import (
    BaggageStatus,
    BaggageType,
    BookingStatus,
    CrewRole,
    CrewStatus,
    FlightStatus,
    GateStatus,
    TravelStatus,
)
from models.user import format_iso_utc, utcnow


class Airport(db.Model):
    __tablename__ = "airports"

    id = db.Column(db.String(32), primary_key=True)
    name = db.Column(db.String(120), nullable=False)
    iata_code = db.Column(db.String(3), unique=True, nullable=False)
    city = db.Column(db.String(80), nullable=False)
    country = db.Column(db.String(80), nullable=False)

    departing_flights = db.relationship(
        "Flight",
        foreign_keys="Flight.origin_airport_id",
        back_populates="origin_airport",
        passive_deletes="all",
    )
    arriving_flights = db.relationship(
        "Flight",
        foreign_keys="Flight.destination_airport_id",
        back_populates="destination_airport",
        passive_deletes="all",
    )
    gates = db.relationship("Gate", back_populates="airport", passive_deletes="all")
    crew_members = db.relationship("Crew", back_populates="base_airport", passive_deletes="all")

    def to_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "name": self.name,
            "iataCode": self.iata_code,
            "city": self.city,
            "country": self.country,
        }


class Flight(db.Model):
    __tablename__ = "flights"
    __table_args__ = (
        CheckConstraint(
            "origin_airport_id <> destination_airport_id",
            name="chk_flights_distinct_airports",
        ),
        CheckConstraint(
            "scheduled_arrival_time > scheduled_departure_time",
            name="chk_flights_scheduled_window",
        ),
        CheckConstraint(
            "estimated_arrival_time > estimated_departure_time",
            name="chk_flights_estimated_window",
        ),
        Index("idx_flights_origin_airport", "origin_airport_id"),
        Index("idx_flights_destination_airport", "destination_airport_id"),
    )

    id = db.Column(db.String(32), primary_key=True)
    flight_number = db.Column(db.String(16), nullable=False)
    origin_airport_id = db.Column(
        db.String(32),
        db.ForeignKey("airports.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    destination_airport_id = db.Column(
        db.String(32),
        db.ForeignKey("airports.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    scheduled_departure_time = db.Column(db.DateTime(timezone=True), nullable=False)
    estimated_departure_time = db.Column(db.DateTime(timezone=True), nullable=False)
    scheduled_arrival_time = db.Column(db.DateTime(timezone=True), nullable=False)
    estimated_arrival_time = db.Column(db.DateTime(timezone=True), nullable=False)
    status = db.Column(
        db.Enum(FlightStatus, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
        default=FlightStatus.SCHEDULED,
    )

    origin_airport = db.relationship(
        "Airport", foreign_keys=[origin_airport_id], back_populates="departing_flights"
    )
    destination_airport = db.relationship(
        "Airport", foreign_keys=[destination_airport_id], back_populates="arriving_flights"
    )
    bookings = db.relationship("Booking", back_populates="flight", passive_deletes="all")
    gates = db.relationship("Gate", back_populates="assigned_flight", passive_deletes="all")
    baggage_items = db.relationship("Baggage", back_populates="flight", passive_deletes="all")
    crew_members = db.relationship("Crew", back_populates="assigned_flight", passive_deletes="all")

    def to_dict(self) -> dict[str, object]:
        status_val = self.status.value if isinstance(self.status, FlightStatus) else str(self.status)
        return {
            "id": self.id,
            "flightNumber": self.flight_number,
            "originAirportId": self.origin_airport_id,
            "destinationAirportId": self.destination_airport_id,
            "scheduledDepartureTime": format_iso_utc(self.scheduled_departure_time),
            "estimatedDepartureTime": format_iso_utc(self.estimated_departure_time),
            "scheduledArrivalTime": format_iso_utc(self.scheduled_arrival_time),
            "estimatedArrivalTime": format_iso_utc(self.estimated_arrival_time),
            "status": status_val,
        }


class Passenger(db.Model):
    __tablename__ = "passengers"
    __table_args__ = (
        CheckConstraint("updated_at >= created_at", name="chk_passengers_timestamps"),
    )

    id = db.Column(db.String(32), primary_key=True)
    full_name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False)
    phone_number = db.Column(db.String(24), nullable=False)
    identification_number = db.Column(db.String(40), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    bookings = db.relationship("Booking", back_populates="passenger", passive_deletes="all")
    baggage_items = db.relationship("Baggage", back_populates="passenger", passive_deletes="all")

    def to_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "fullName": self.full_name,
            "email": self.email,
            "phoneNumber": self.phone_number,
            "identificationNumber": self.identification_number,
            "createdAt": format_iso_utc(self.created_at),
            "updatedAt": format_iso_utc(self.updated_at),
        }


class Booking(db.Model):
    __tablename__ = "bookings"
    __table_args__ = (
        CheckConstraint("updated_at >= created_at", name="chk_bookings_timestamps"),
        Index("idx_bookings_passenger", "passenger_id"),
        Index("idx_bookings_flight", "flight_id"),
        Index(
            "idx_bookings_active_seat_per_flight",
            "flight_id",
            "seat_number",
            unique=True,
            sqlite_where=db.text("booking_status <> 'CANCELLED'"),
            postgresql_where=db.text("booking_status <> 'CANCELLED'"),
        ),
    )

    id = db.Column(db.String(32), primary_key=True)
    booking_reference = db.Column(db.String(6), unique=True, nullable=False)
    passenger_id = db.Column(
        db.String(32),
        db.ForeignKey("passengers.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    flight_id = db.Column(
        db.String(32),
        db.ForeignKey("flights.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    booking_date = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    seat_number = db.Column(db.String(8), nullable=False)
    booking_status = db.Column(
        db.Enum(BookingStatus, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
        default=BookingStatus.CONFIRMED,
    )
    travel_status = db.Column(
        db.Enum(TravelStatus, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
        default=TravelStatus.UPCOMING,
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    passenger = db.relationship("Passenger", back_populates="bookings")
    flight = db.relationship("Flight", back_populates="bookings")
    baggage_items = db.relationship("Baggage", back_populates="booking", passive_deletes="all")

    def to_dict(self) -> dict[str, object]:
        bs = self.booking_status.value if isinstance(self.booking_status, BookingStatus) else str(self.booking_status)
        ts = self.travel_status.value if isinstance(self.travel_status, TravelStatus) else str(self.travel_status)
        return {
            "id": self.id,
            "bookingReference": self.booking_reference,
            "passengerId": self.passenger_id,
            "flightId": self.flight_id,
            "bookingDate": format_iso_utc(self.booking_date),
            "seatNumber": self.seat_number,
            "bookingStatus": bs,
            "travelStatus": ts,
            "createdAt": format_iso_utc(self.created_at),
            "updatedAt": format_iso_utc(self.updated_at),
        }


class Gate(db.Model):
    __tablename__ = "gates"
    __table_args__ = (
        UniqueConstraint("airport_id", "gate_code", name="uq_gates_airport_code"),
        CheckConstraint("updated_at >= created_at", name="chk_gates_timestamps"),
        Index("idx_gates_airport", "airport_id"),
        Index("idx_gates_assigned_flight", "assigned_flight_id"),
    )

    id = db.Column(db.String(32), primary_key=True)
    airport_id = db.Column(
        db.String(32),
        db.ForeignKey("airports.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    terminal = db.Column(db.String(40), nullable=False)
    gate_code = db.Column(db.String(8), nullable=False)
    status = db.Column(
        db.Enum(GateStatus, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
        default=GateStatus.AVAILABLE,
    )
    assigned_flight_id = db.Column(
        db.String(32),
        db.ForeignKey("flights.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=True,
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    airport = db.relationship("Airport", back_populates="gates")
    assigned_flight = db.relationship("Flight", back_populates="gates")

    def to_dict(self) -> dict[str, object]:
        st = self.status.value if isinstance(self.status, GateStatus) else str(self.status)
        return {
            "id": self.id,
            "airportId": self.airport_id,
            "terminal": self.terminal,
            "gateCode": self.gate_code,
            "status": st,
            "assignedFlightId": self.assigned_flight_id,
            "createdAt": format_iso_utc(self.created_at),
            "updatedAt": format_iso_utc(self.updated_at),
        }


class Baggage(db.Model):
    __tablename__ = "baggage"
    __table_args__ = (
        CheckConstraint("weight_kg >= 0.1 AND weight_kg <= 100.0", name="chk_baggage_weight"),
        CheckConstraint("updated_at >= created_at", name="chk_baggage_timestamps"),
        Index("idx_baggage_booking", "booking_id"),
        Index("idx_baggage_passenger", "passenger_id"),
        Index("idx_baggage_flight", "flight_id"),
    )

    id = db.Column(db.String(32), primary_key=True)
    tag_number = db.Column(db.String(16), unique=True, nullable=False)
    booking_id = db.Column(
        db.String(32),
        db.ForeignKey("bookings.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    passenger_id = db.Column(
        db.String(32),
        db.ForeignKey("passengers.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    flight_id = db.Column(
        db.String(32),
        db.ForeignKey("flights.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    weight_kg = db.Column(db.Numeric(5, 1), nullable=False)
    baggage_type = db.Column(
        db.Enum(BaggageType, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
        default=BaggageType.CHECKED,
    )
    status = db.Column(
        db.Enum(BaggageStatus, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
        default=BaggageStatus.CHECKED_IN,
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    booking = db.relationship("Booking", back_populates="baggage_items")
    passenger = db.relationship("Passenger", back_populates="baggage_items")
    flight = db.relationship("Flight", back_populates="baggage_items")

    def to_dict(self) -> dict[str, object]:
        bt = self.baggage_type.value if isinstance(self.baggage_type, BaggageType) else str(self.baggage_type)
        st = self.status.value if isinstance(self.status, BaggageStatus) else str(self.status)
        return {
            "id": self.id,
            "tagNumber": self.tag_number,
            "bookingId": self.booking_id,
            "passengerId": self.passenger_id,
            "flightId": self.flight_id,
            "weightKg": float(self.weight_kg) if self.weight_kg is not None else 0.0,
            "baggageType": bt,
            "status": st,
            "createdAt": format_iso_utc(self.created_at),
            "updatedAt": format_iso_utc(self.updated_at),
        }


class Crew(db.Model):
    __tablename__ = "crew"
    __table_args__ = (
        CheckConstraint("updated_at >= created_at", name="chk_crew_timestamps"),
        Index("idx_crew_base_airport", "base_airport_id"),
        Index("idx_crew_assigned_flight", "assigned_flight_id"),
    )

    id = db.Column(db.String(32), primary_key=True)
    employee_code = db.Column(db.String(20), unique=True, nullable=False)
    full_name = db.Column(db.String(120), nullable=False)
    role = db.Column(
        db.Enum(CrewRole, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
    )
    base_airport_id = db.Column(
        db.String(32),
        db.ForeignKey("airports.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    assigned_flight_id = db.Column(
        db.String(32),
        db.ForeignKey("flights.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=True,
    )
    email = db.Column(db.String(120), unique=True, nullable=False)
    phone_number = db.Column(db.String(24), nullable=False)
    status = db.Column(
        db.Enum(CrewStatus, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
        default=CrewStatus.ACTIVE,
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    base_airport = db.relationship("Airport", back_populates="crew_members")
    assigned_flight = db.relationship("Flight", back_populates="crew_members")

    def to_dict(self) -> dict[str, object]:
        role_val = self.role.value if isinstance(self.role, CrewRole) else str(self.role)
        st = self.status.value if isinstance(self.status, CrewStatus) else str(self.status)
        return {
            "id": self.id,
            "employeeCode": self.employee_code,
            "fullName": self.full_name,
            "role": role_val,
            "baseAirportId": self.base_airport_id,
            "assignedFlightId": self.assigned_flight_id,
            "email": self.email,
            "phoneNumber": self.phone_number,
            "status": st,
            "createdAt": format_iso_utc(self.created_at),
            "updatedAt": format_iso_utc(self.updated_at),
        }
