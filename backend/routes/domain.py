"""REST CRUD endpoints for all 10 AeroNexus domain entities (Milestone 3 Task 3.1, Phase 2).

RBAC policy:
- GET (list/detail): VIEWER, OPERATOR, ADMIN
- POST / PUT / PATCH: OPERATOR, ADMIN (+ X-CSRF-Token)
- DELETE: ADMIN (+ X-CSRF-Token)
"""

from __future__ import annotations

from decimal import Decimal

from flask import Blueprint, jsonify, request
from sqlalchemy import func, or_

from auth import csrf_protect, roles_required
from extensions import db
from models import (
    Airport,
    Baggage,
    BaggageStatus,
    BaggageType,
    Booking,
    BookingStatus,
    Crew,
    CrewRole,
    CrewStatus,
    Disruption,
    DisruptionSeverity,
    DisruptionStatus,
    DisruptionType,
    Flight,
    FlightStatus,
    Gate,
    GateStatus,
    OperationalHistory,
    Passenger,
    RecoveryPlan,
    RecoveryPriority,
    RecoveryStatus,
    TravelStatus,
    UserRole,
)
from models.user import utcnow
from routes.validation import (
    BOOKING_REF_RE,
    EMAIL_RE,
    EMP_CODE_RE,
    FLIGHT_NUM_RE,
    GATE_CODE_RE,
    IATA_RE,
    IDENT_RE,
    PHONE_RE,
    SEAT_RE,
    TAG_RE,
    commit_or_error,
    ensure_exists,
    json_error,
    parse_decimal_range,
    parse_enum,
    parse_id,
    parse_int_range,
    parse_iso_datetime,
    parse_string,
    require_json_object,
)

domain_bp = Blueprint("domain", __name__, url_prefix="/api")


def _read_guard(fn):
    return roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)(fn)


def _write_guard(fn):
    return roles_required(UserRole.OPERATOR, UserRole.ADMIN)(csrf_protect(fn))


def _delete_guard(fn):
    return roles_required(UserRole.ADMIN)(csrf_protect(fn))


def _clean_search() -> str:
    return (request.args.get("search") or "").strip().lower()


def _like_pattern(search: str) -> str:
    escaped = search.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


def _parse_strict_bool(value: object, default: bool = False) -> bool:
    if isinstance(value, bool):
        return value
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered == "true":
            return True
        if lowered == "false":
            return False
    return default


def _safe_delete(record, conflict_message: str):
    db.session.delete(record)
    err = commit_or_error(conflict_message)
    if err is not None:
        return err
    return jsonify({"ok": True, "deleted": True})


# ---------------------------------------------------------------------------
# 1. Airports
# ---------------------------------------------------------------------------

@domain_bp.get("/airports")
@_read_guard
def list_airports():
    query = db.session.query(Airport)
    country = (request.args.get("country") or "").strip().lower()
    search = _clean_search()
    if country:
        query = query.filter(func.lower(Airport.country) == country)
    if search:
        pattern = _like_pattern(search)
        query = query.filter(
            or_(
                func.lower(Airport.id).like(pattern, escape="\\"),
                func.lower(Airport.name).like(pattern, escape="\\"),
                func.lower(Airport.iata_code).like(pattern, escape="\\"),
                func.lower(Airport.city).like(pattern, escape="\\"),
                func.lower(Airport.country).like(pattern, escape="\\"),
            )
        )
    rows = query.order_by(Airport.iata_code.asc()).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@domain_bp.get("/airports/<string:airport_id>")
@_read_guard
def get_airport(airport_id: str):
    row = db.session.get(Airport, airport_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Airport not found.")
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.post("/airports")
@_write_guard
def create_airport():
    payload, err = require_json_object()
    if err:
        return err

    aid, e = parse_id(payload.get("id"), "id", default_prefix="APT")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    name, e = parse_string(payload.get("name"), "name", min_len=3, max_len=120)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    iata, e = parse_string(payload.get("iataCode"), "iataCode", min_len=3, max_len=3, uppercase=True, pattern=IATA_RE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    city, e = parse_string(payload.get("city"), "city", min_len=2, max_len=80)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    country, e = parse_string(payload.get("country"), "country", min_len=2, max_len=80)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    if db.session.get(Airport, aid) is not None:
        return json_error(409, "DUPLICATE_ID", f"Airport '{aid}' already exists.")

    row = Airport(id=aid, name=name, iata_code=iata, city=city, country=country)
    db.session.add(row)
    commit_err = commit_or_error("An airport with this ID or IATA code already exists.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()}), 201


@domain_bp.route("/airports/<string:airport_id>", methods=["PUT", "PATCH"])
@_write_guard
def update_airport(airport_id: str):
    row = db.session.get(Airport, airport_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Airport not found.")
    payload, err = require_json_object()
    if err:
        return err

    if "name" in payload:
        val, e = parse_string(payload.get("name"), "name", min_len=3, max_len=120)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.name = val
    if "iataCode" in payload:
        val, e = parse_string(payload.get("iataCode"), "iataCode", min_len=3, max_len=3, uppercase=True, pattern=IATA_RE)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.iata_code = val
    if "city" in payload:
        val, e = parse_string(payload.get("city"), "city", min_len=2, max_len=80)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.city = val
    if "country" in payload:
        val, e = parse_string(payload.get("country"), "country", min_len=2, max_len=80)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.country = val

    commit_err = commit_or_error("An airport with this IATA code already exists.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.delete("/airports/<string:airport_id>")
@_delete_guard
def delete_airport(airport_id: str):
    row = db.session.get(Airport, airport_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Airport not found.")
    return _safe_delete(
        row,
        "Cannot delete airport because flights, gates, or crew still reference it.",
    )


# ---------------------------------------------------------------------------
# 2. Flights
# ---------------------------------------------------------------------------

@domain_bp.get("/flights")
@_read_guard
def list_flights():
    query = db.session.query(Flight)
    status_raw = (request.args.get("status") or "").strip().upper()
    origin = (request.args.get("originAirportId") or "").strip().upper()
    dest = (request.args.get("destinationAirportId") or "").strip().upper()
    search = _clean_search()

    if status_raw:
        st, e = parse_enum(status_raw, FlightStatus, "status")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(Flight.status == st)
    if origin:
        query = query.filter(Flight.origin_airport_id == origin)
    if dest:
        query = query.filter(Flight.destination_airport_id == dest)
    if search:
        pattern = _like_pattern(search)
        query = query.filter(
            or_(
                func.lower(Flight.id).like(pattern, escape="\\"),
                func.lower(Flight.flight_number).like(pattern, escape="\\"),
                func.lower(Flight.origin_airport_id).like(pattern, escape="\\"),
                func.lower(Flight.destination_airport_id).like(pattern, escape="\\"),
            )
        )
    rows = query.order_by(Flight.scheduled_departure_time.asc()).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@domain_bp.get("/flights/<string:flight_id>")
@_read_guard
def get_flight(flight_id: str):
    row = db.session.get(Flight, flight_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Flight not found.")
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.post("/flights")
@_write_guard
def create_flight():
    payload, err = require_json_object()
    if err:
        return err

    fid, e = parse_id(payload.get("id"), "id", default_prefix="FLT")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    fnum, e = parse_string(payload.get("flightNumber"), "flightNumber", min_len=3, max_len=8, uppercase=True, pattern=FLIGHT_NUM_RE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    origin, e = parse_id(payload.get("originAirportId"), "originAirportId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    dest, e = parse_id(payload.get("destinationAirportId"), "destinationAirportId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    if origin == dest:
        return json_error(400, "VALIDATION_ERROR", "Origin and destination airports must be different.")

    _, fk_err = ensure_exists(Airport, origin, "origin airport")
    if fk_err:
        return fk_err
    _, fk_err = ensure_exists(Airport, dest, "destination airport")
    if fk_err:
        return fk_err

    sched_dep, e = parse_iso_datetime(payload.get("scheduledDepartureTime"), "scheduledDepartureTime")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    est_dep, e = parse_iso_datetime(payload.get("estimatedDepartureTime"), "estimatedDepartureTime", default=sched_dep)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    sched_arr, e = parse_iso_datetime(payload.get("scheduledArrivalTime"), "scheduledArrivalTime")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    est_arr, e = parse_iso_datetime(payload.get("estimatedArrivalTime"), "estimatedArrivalTime", default=sched_arr)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    if sched_arr <= sched_dep:
        return json_error(400, "VALIDATION_ERROR", "scheduledArrivalTime must be after scheduledDepartureTime.")
    if est_arr <= est_dep:
        return json_error(400, "VALIDATION_ERROR", "estimatedArrivalTime must be after estimatedDepartureTime.")

    status, e = parse_enum(payload.get("status"), FlightStatus, "status", default=FlightStatus.SCHEDULED)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    if db.session.get(Flight, fid) is not None:
        return json_error(409, "DUPLICATE_ID", f"Flight '{fid}' already exists.")

    row = Flight(
        id=fid,
        flight_number=fnum,
        origin_airport_id=origin,
        destination_airport_id=dest,
        scheduled_departure_time=sched_dep,
        estimated_departure_time=est_dep,
        scheduled_arrival_time=sched_arr,
        estimated_arrival_time=est_arr,
        status=status,
    )
    db.session.add(row)
    commit_err = commit_or_error("Flight violates uniqueness or schedule constraints.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()}), 201


@domain_bp.route("/flights/<string:flight_id>", methods=["PUT", "PATCH"])
@_write_guard
def update_flight(flight_id: str):
    row = db.session.get(Flight, flight_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Flight not found.")
    payload, err = require_json_object()
    if err:
        return err

    if "flightNumber" in payload:
        val, e = parse_string(payload.get("flightNumber"), "flightNumber", min_len=3, max_len=8, uppercase=True, pattern=FLIGHT_NUM_RE)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.flight_number = val
    if "originAirportId" in payload:
        val, e = parse_id(payload.get("originAirportId"), "originAirportId")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        _, fk_err = ensure_exists(Airport, val, "origin airport")
        if fk_err:
            return fk_err
        row.origin_airport_id = val
    if "destinationAirportId" in payload:
        val, e = parse_id(payload.get("destinationAirportId"), "destinationAirportId")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        _, fk_err = ensure_exists(Airport, val, "destination airport")
        if fk_err:
            return fk_err
        row.destination_airport_id = val
    if row.origin_airport_id == row.destination_airport_id:
        db.session.rollback()
        return json_error(400, "VALIDATION_ERROR", "Origin and destination airports must be different.")

    for key, attr in (
        ("scheduledDepartureTime", "scheduled_departure_time"),
        ("estimatedDepartureTime", "estimated_departure_time"),
        ("scheduledArrivalTime", "scheduled_arrival_time"),
        ("estimatedArrivalTime", "estimated_arrival_time"),
    ):
        if key in payload:
            dt, e = parse_iso_datetime(payload.get(key), key)
            if e:
                db.session.rollback()
                return json_error(400, "VALIDATION_ERROR", e)
            setattr(row, attr, dt)

    if row.scheduled_arrival_time <= row.scheduled_departure_time:
        db.session.rollback()
        return json_error(400, "VALIDATION_ERROR", "scheduledArrivalTime must be after scheduledDepartureTime.")
    if row.estimated_arrival_time <= row.estimated_departure_time:
        db.session.rollback()
        return json_error(400, "VALIDATION_ERROR", "estimatedArrivalTime must be after estimatedDepartureTime.")

    if "status" in payload:
        st, e = parse_enum(payload.get("status"), FlightStatus, "status")
        if e:
            db.session.rollback()
            return json_error(400, "VALIDATION_ERROR", e)
        row.status = st

    commit_err = commit_or_error("Flight update violates database constraints.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.delete("/flights/<string:flight_id>")
@_delete_guard
def delete_flight(flight_id: str):
    row = db.session.get(Flight, flight_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Flight not found.")
    return _safe_delete(
        row,
        "Cannot delete flight because bookings, gates, baggage, crew, disruptions, or history reference it.",
    )


# ---------------------------------------------------------------------------
# 3. Passengers
# ---------------------------------------------------------------------------

@domain_bp.get("/passengers")
@_read_guard
def list_passengers():
    query = db.session.query(Passenger)
    search = _clean_search()
    if search:
        pattern = _like_pattern(search)
        query = query.filter(
            or_(
                func.lower(Passenger.id).like(pattern, escape="\\"),
                func.lower(Passenger.full_name).like(pattern, escape="\\"),
                func.lower(Passenger.email).like(pattern, escape="\\"),
                func.lower(Passenger.identification_number).like(pattern, escape="\\"),
            )
        )
    rows = query.order_by(Passenger.full_name.asc()).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@domain_bp.get("/passengers/<string:passenger_id>")
@_read_guard
def get_passenger(passenger_id: str):
    row = db.session.get(Passenger, passenger_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Passenger not found.")
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.post("/passengers")
@_write_guard
def create_passenger():
    payload, err = require_json_object()
    if err:
        return err

    pid, e = parse_id(payload.get("id"), "id", default_prefix="PAX")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    name, e = parse_string(payload.get("fullName"), "fullName", min_len=2, max_len=120)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    email, e = parse_string(payload.get("email"), "email", min_len=5, max_len=120, lowercase=True, pattern=EMAIL_RE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    phone, e = parse_string(payload.get("phoneNumber"), "phoneNumber", min_len=7, max_len=24, pattern=PHONE_RE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    ident, e = parse_string(
        payload.get("identificationNumber"),
        "identificationNumber",
        min_len=5,
        max_len=40,
        uppercase=True,
        pattern=IDENT_RE,
    )
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    if db.session.get(Passenger, pid) is not None:
        return json_error(409, "DUPLICATE_ID", f"Passenger '{pid}' already exists.")

    now = utcnow()
    row = Passenger(
        id=pid,
        full_name=name,
        email=email,
        phone_number=phone,
        identification_number=ident,
        created_at=now,
        updated_at=now,
    )
    db.session.add(row)
    commit_err = commit_or_error("A passenger with this ID or email already exists.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()}), 201


@domain_bp.route("/passengers/<string:passenger_id>", methods=["PUT", "PATCH"])
@_write_guard
def update_passenger(passenger_id: str):
    row = db.session.get(Passenger, passenger_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Passenger not found.")
    payload, err = require_json_object()
    if err:
        return err

    if "fullName" in payload:
        val, e = parse_string(payload.get("fullName"), "fullName", min_len=2, max_len=120)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.full_name = val
    if "email" in payload:
        val, e = parse_string(payload.get("email"), "email", min_len=5, max_len=120, lowercase=True, pattern=EMAIL_RE)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.email = val
    if "phoneNumber" in payload:
        val, e = parse_string(payload.get("phoneNumber"), "phoneNumber", min_len=7, max_len=24, pattern=PHONE_RE)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.phone_number = val
    if "identificationNumber" in payload:
        val, e = parse_string(
            payload.get("identificationNumber"),
            "identificationNumber",
            min_len=5,
            max_len=40,
            uppercase=True,
            pattern=IDENT_RE,
        )
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.identification_number = val

    row.updated_at = utcnow()
    commit_err = commit_or_error("A passenger with this email already exists.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.delete("/passengers/<string:passenger_id>")
@_delete_guard
def delete_passenger(passenger_id: str):
    row = db.session.get(Passenger, passenger_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Passenger not found.")
    return _safe_delete(
        row,
        "Cannot delete passenger because bookings or baggage still reference them.",
    )


# ---------------------------------------------------------------------------
# 4. Bookings
# ---------------------------------------------------------------------------

@domain_bp.get("/bookings")
@_read_guard
def list_bookings():
    query = db.session.query(Booking)
    flight_id = (request.args.get("flightId") or "").strip().upper()
    passenger_id = (request.args.get("passengerId") or "").strip().upper()
    booking_status = (request.args.get("bookingStatus") or "").strip().upper()
    travel_status = (request.args.get("travelStatus") or "").strip().upper()

    if flight_id:
        query = query.filter(Booking.flight_id == flight_id)
    if passenger_id:
        query = query.filter(Booking.passenger_id == passenger_id)
    if booking_status:
        st, e = parse_enum(booking_status, BookingStatus, "bookingStatus")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(Booking.booking_status == st)
    if travel_status:
        st, e = parse_enum(travel_status, TravelStatus, "travelStatus")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(Booking.travel_status == st)

    rows = query.order_by(Booking.booking_date.desc()).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@domain_bp.get("/bookings/<string:booking_id>")
@_read_guard
def get_booking(booking_id: str):
    row = db.session.get(Booking, booking_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Booking not found.")
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.post("/bookings")
@_write_guard
def create_booking():
    payload, err = require_json_object()
    if err:
        return err

    bid, e = parse_id(payload.get("id"), "id", default_prefix="BKG")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    ref, e = parse_string(payload.get("bookingReference"), "bookingReference", min_len=6, max_len=6, uppercase=True, pattern=BOOKING_REF_RE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    passenger_id, e = parse_id(payload.get("passengerId"), "passengerId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    flight_id, e = parse_id(payload.get("flightId"), "flightId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    seat, e = parse_string(payload.get("seatNumber"), "seatNumber", min_len=2, max_len=4, uppercase=True, pattern=SEAT_RE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    b_status, e = parse_enum(payload.get("bookingStatus"), BookingStatus, "bookingStatus", default=BookingStatus.CONFIRMED)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    t_status, e = parse_enum(payload.get("travelStatus"), TravelStatus, "travelStatus", default=TravelStatus.UPCOMING)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    now = utcnow()
    b_date, e = parse_iso_datetime(payload.get("bookingDate"), "bookingDate", default=now)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    _, fk_err = ensure_exists(Passenger, passenger_id, "passenger")
    if fk_err:
        return fk_err
    _, fk_err = ensure_exists(Flight, flight_id, "flight")
    if fk_err:
        return fk_err

    if db.session.get(Booking, bid) is not None:
        return json_error(409, "DUPLICATE_ID", f"Booking '{bid}' already exists.")

    row = Booking(
        id=bid,
        booking_reference=ref,
        passenger_id=passenger_id,
        flight_id=flight_id,
        booking_date=b_date,
        seat_number=seat,
        booking_status=b_status,
        travel_status=t_status,
        created_at=now,
        updated_at=now,
    )
    db.session.add(row)
    commit_err = commit_or_error(
        "Booking reference already exists, or that seat is already assigned to an active booking on this flight."
    )
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()}), 201


@domain_bp.route("/bookings/<string:booking_id>", methods=["PUT", "PATCH"])
@_write_guard
def update_booking(booking_id: str):
    row = db.session.get(Booking, booking_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Booking not found.")
    payload, err = require_json_object()
    if err:
        return err

    if "bookingReference" in payload:
        val, e = parse_string(payload.get("bookingReference"), "bookingReference", min_len=6, max_len=6, uppercase=True, pattern=BOOKING_REF_RE)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.booking_reference = val
    if "passengerId" in payload:
        val, e = parse_id(payload.get("passengerId"), "passengerId")
        if e:
            db.session.rollback()
            return json_error(400, "VALIDATION_ERROR", e)
        _, fk_err = ensure_exists(Passenger, val, "passenger")
        if fk_err:
            db.session.rollback()
            return fk_err
        row.passenger_id = val
    if "flightId" in payload:
        val, e = parse_id(payload.get("flightId"), "flightId")
        if e:
            db.session.rollback()
            return json_error(400, "VALIDATION_ERROR", e)
        _, fk_err = ensure_exists(Flight, val, "flight")
        if fk_err:
            db.session.rollback()
            return fk_err
        row.flight_id = val
    if "seatNumber" in payload:
        val, e = parse_string(payload.get("seatNumber"), "seatNumber", min_len=2, max_len=4, uppercase=True, pattern=SEAT_RE)
        if e:
            db.session.rollback()
            return json_error(400, "VALIDATION_ERROR", e)
        row.seat_number = val
    if "bookingStatus" in payload:
        st, e = parse_enum(payload.get("bookingStatus"), BookingStatus, "bookingStatus")
        if e:
            db.session.rollback()
            return json_error(400, "VALIDATION_ERROR", e)
        row.booking_status = st
    if "travelStatus" in payload:
        st, e = parse_enum(payload.get("travelStatus"), TravelStatus, "travelStatus")
        if e:
            db.session.rollback()
            return json_error(400, "VALIDATION_ERROR", e)
        row.travel_status = st

    row.updated_at = utcnow()
    commit_err = commit_or_error(
        "Booking reference already exists, or that seat is already assigned to an active booking on this flight."
    )
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.delete("/bookings/<string:booking_id>")
@_delete_guard
def delete_booking(booking_id: str):
    row = db.session.get(Booking, booking_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Booking not found.")
    return _safe_delete(row, "Cannot delete booking because baggage items still reference it.")


# ---------------------------------------------------------------------------
# 5. Gates
# ---------------------------------------------------------------------------

@domain_bp.get("/gates")
@_read_guard
def list_gates():
    query = db.session.query(Gate)
    airport_id = (request.args.get("airportId") or "").strip().upper()
    status_raw = (request.args.get("status") or "").strip().upper()
    flight_id = (request.args.get("assignedFlightId") or "").strip().upper()

    if airport_id:
        query = query.filter(Gate.airport_id == airport_id)
    if flight_id:
        query = query.filter(Gate.assigned_flight_id == flight_id)
    if status_raw:
        st, e = parse_enum(status_raw, GateStatus, "status")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(Gate.status == st)

    rows = query.order_by(Gate.airport_id.asc(), Gate.gate_code.asc()).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@domain_bp.get("/gates/<string:gate_id>")
@_read_guard
def get_gate(gate_id: str):
    row = db.session.get(Gate, gate_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Gate not found.")
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.post("/gates")
@_write_guard
def create_gate():
    payload, err = require_json_object()
    if err:
        return err

    gid, e = parse_id(payload.get("id"), "id", default_prefix="GTE")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    airport_id, e = parse_id(payload.get("airportId"), "airportId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    terminal, e = parse_string(payload.get("terminal"), "terminal", min_len=1, max_len=40)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    gate_code, e = parse_string(payload.get("gateCode"), "gateCode", min_len=1, max_len=8, uppercase=True, pattern=GATE_CODE_RE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    status, e = parse_enum(payload.get("status"), GateStatus, "status", default=GateStatus.AVAILABLE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    assigned_flight_id: str | None = None
    if payload.get("assignedFlightId") not in (None, ""):
        assigned_flight_id, e = parse_id(payload.get("assignedFlightId"), "assignedFlightId")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        _, fk_err = ensure_exists(Flight, assigned_flight_id, "flight")
        if fk_err:
            return fk_err

    _, fk_err = ensure_exists(Airport, airport_id, "airport")
    if fk_err:
        return fk_err
    if db.session.get(Gate, gid) is not None:
        return json_error(409, "DUPLICATE_ID", f"Gate '{gid}' already exists.")

    now = utcnow()
    row = Gate(
        id=gid,
        airport_id=airport_id,
        terminal=terminal,
        gate_code=gate_code,
        status=status,
        assigned_flight_id=assigned_flight_id,
        created_at=now,
        updated_at=now,
    )
    db.session.add(row)
    commit_err = commit_or_error("Gate code already exists for this airport.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()}), 201


@domain_bp.route("/gates/<string:gate_id>", methods=["PUT", "PATCH"])
@_write_guard
def update_gate(gate_id: str):
    row = db.session.get(Gate, gate_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Gate not found.")
    payload, err = require_json_object()
    if err:
        return err

    if "airportId" in payload:
        val, e = parse_id(payload.get("airportId"), "airportId")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        _, fk_err = ensure_exists(Airport, val, "airport")
        if fk_err:
            return fk_err
        row.airport_id = val
    if "terminal" in payload:
        val, e = parse_string(payload.get("terminal"), "terminal", min_len=1, max_len=40)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.terminal = val
    if "gateCode" in payload:
        val, e = parse_string(payload.get("gateCode"), "gateCode", min_len=1, max_len=8, uppercase=True, pattern=GATE_CODE_RE)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.gate_code = val
    if "status" in payload:
        st, e = parse_enum(payload.get("status"), GateStatus, "status")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.status = st
    if "assignedFlightId" in payload:
        if payload.get("assignedFlightId") in (None, ""):
            row.assigned_flight_id = None
        else:
            val, e = parse_id(payload.get("assignedFlightId"), "assignedFlightId")
            if e:
                return json_error(400, "VALIDATION_ERROR", e)
            _, fk_err = ensure_exists(Flight, val, "flight")
            if fk_err:
                return fk_err
            row.assigned_flight_id = val

    row.updated_at = utcnow()
    commit_err = commit_or_error("Gate code already exists for this airport.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.delete("/gates/<string:gate_id>")
@_delete_guard
def delete_gate(gate_id: str):
    row = db.session.get(Gate, gate_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Gate not found.")
    return _safe_delete(row, "Cannot delete gate because it is still referenced.")


# ---------------------------------------------------------------------------
# 6. Baggage
# ---------------------------------------------------------------------------

@domain_bp.get("/baggage")
@_read_guard
def list_baggage():
    query = db.session.query(Baggage)
    for param, col in (
        ("bookingId", Baggage.booking_id),
        ("passengerId", Baggage.passenger_id),
        ("flightId", Baggage.flight_id),
    ):
        val = (request.args.get(param) or "").strip().upper()
        if val:
            query = query.filter(col == val)
    status_raw = (request.args.get("status") or "").strip().upper()
    if status_raw:
        st, e = parse_enum(status_raw, BaggageStatus, "status")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(Baggage.status == st)
    btype_raw = (request.args.get("baggageType") or "").strip().upper()
    if btype_raw:
        bt, e = parse_enum(btype_raw, BaggageType, "baggageType")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(Baggage.baggage_type == bt)

    rows = query.order_by(Baggage.created_at.desc()).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@domain_bp.get("/baggage/<string:baggage_id>")
@_read_guard
def get_baggage(baggage_id: str):
    row = db.session.get(Baggage, baggage_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Baggage record not found.")
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.post("/baggage")
@_write_guard
def create_baggage():
    payload, err = require_json_object()
    if err:
        return err

    bid, e = parse_id(payload.get("id"), "id", default_prefix="BAG")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    tag, e = parse_string(payload.get("tagNumber"), "tagNumber", min_len=6, max_len=16, uppercase=True, pattern=TAG_RE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    booking_id, e = parse_id(payload.get("bookingId"), "bookingId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    passenger_id, e = parse_id(payload.get("passengerId"), "passengerId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    flight_id, e = parse_id(payload.get("flightId"), "flightId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    weight, e = parse_decimal_range(payload.get("weightKg"), "weightKg", min_value=Decimal("0.1"), max_value=Decimal("100.0"))
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    btype, e = parse_enum(payload.get("baggageType"), BaggageType, "baggageType", default=BaggageType.CHECKED)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    status, e = parse_enum(payload.get("status"), BaggageStatus, "status", default=BaggageStatus.CHECKED_IN)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    booking, fk_err = ensure_exists(Booking, booking_id, "booking")
    if fk_err:
        return fk_err
    _, fk_err = ensure_exists(Passenger, passenger_id, "passenger")
    if fk_err:
        return fk_err
    _, fk_err = ensure_exists(Flight, flight_id, "flight")
    if fk_err:
        return fk_err
    if booking.passenger_id != passenger_id or booking.flight_id != flight_id:
        return json_error(400, "VALIDATION_ERROR", "Baggage passengerId and flightId must match the referenced booking.")

    if db.session.get(Baggage, bid) is not None:
        return json_error(409, "DUPLICATE_ID", f"Baggage '{bid}' already exists.")

    now = utcnow()
    row = Baggage(
        id=bid,
        tag_number=tag,
        booking_id=booking_id,
        passenger_id=passenger_id,
        flight_id=flight_id,
        weight_kg=weight,
        baggage_type=btype,
        status=status,
        created_at=now,
        updated_at=now,
    )
    db.session.add(row)
    commit_err = commit_or_error("Baggage tag number already exists.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()}), 201


@domain_bp.route("/baggage/<string:baggage_id>", methods=["PUT", "PATCH"])
@_write_guard
def update_baggage(baggage_id: str):
    row = db.session.get(Baggage, baggage_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Baggage record not found.")
    payload, err = require_json_object()
    if err:
        return err

    if "tagNumber" in payload:
        val, e = parse_string(payload.get("tagNumber"), "tagNumber", min_len=6, max_len=16, uppercase=True, pattern=TAG_RE)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.tag_number = val
    if "weightKg" in payload:
        val, e = parse_decimal_range(payload.get("weightKg"), "weightKg", min_value=Decimal("0.1"), max_value=Decimal("100.0"))
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.weight_kg = val
    if "baggageType" in payload:
        val, e = parse_enum(payload.get("baggageType"), BaggageType, "baggageType")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.baggage_type = val
    if "status" in payload:
        val, e = parse_enum(payload.get("status"), BaggageStatus, "status")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.status = val

    row.updated_at = utcnow()
    commit_err = commit_or_error("Baggage tag number already exists.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.delete("/baggage/<string:baggage_id>")
@_delete_guard
def delete_baggage(baggage_id: str):
    row = db.session.get(Baggage, baggage_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Baggage record not found.")
    return _safe_delete(row, "Cannot delete baggage record.")


# ---------------------------------------------------------------------------
# 7. Crew
# ---------------------------------------------------------------------------

@domain_bp.get("/crew")
@_read_guard
def list_crew():
    query = db.session.query(Crew)
    base_airport = (request.args.get("baseAirportId") or "").strip().upper()
    flight_id = (request.args.get("assignedFlightId") or "").strip().upper()
    role_raw = (request.args.get("role") or "").strip().upper()
    status_raw = (request.args.get("status") or "").strip().upper()

    if base_airport:
        query = query.filter(Crew.base_airport_id == base_airport)
    if flight_id:
        query = query.filter(Crew.assigned_flight_id == flight_id)
    if role_raw:
        role, e = parse_enum(role_raw, CrewRole, "role")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(Crew.role == role)
    if status_raw:
        st, e = parse_enum(status_raw, CrewStatus, "status")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(Crew.status == st)

    rows = query.order_by(Crew.employee_code.asc()).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@domain_bp.get("/crew/<string:crew_id>")
@_read_guard
def get_crew(crew_id: str):
    row = db.session.get(Crew, crew_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Crew member not found.")
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.post("/crew")
@_write_guard
def create_crew():
    payload, err = require_json_object()
    if err:
        return err

    cid, e = parse_id(payload.get("id"), "id", default_prefix="CRW")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    emp_code, e = parse_string(payload.get("employeeCode"), "employeeCode", min_len=4, max_len=20, uppercase=True, pattern=EMP_CODE_RE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    full_name, e = parse_string(payload.get("fullName"), "fullName", min_len=2, max_len=120)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    role, e = parse_enum(payload.get("role"), CrewRole, "role")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    base_airport_id, e = parse_id(payload.get("baseAirportId"), "baseAirportId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    email, e = parse_string(payload.get("email"), "email", min_len=5, max_len=120, lowercase=True, pattern=EMAIL_RE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    phone, e = parse_string(payload.get("phoneNumber"), "phoneNumber", min_len=7, max_len=24, pattern=PHONE_RE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    status, e = parse_enum(payload.get("status"), CrewStatus, "status", default=CrewStatus.ACTIVE)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    assigned_flight_id: str | None = None
    if payload.get("assignedFlightId") not in (None, ""):
        assigned_flight_id, e = parse_id(payload.get("assignedFlightId"), "assignedFlightId")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        _, fk_err = ensure_exists(Flight, assigned_flight_id, "flight")
        if fk_err:
            return fk_err

    _, fk_err = ensure_exists(Airport, base_airport_id, "base airport")
    if fk_err:
        return fk_err
    if db.session.get(Crew, cid) is not None:
        return json_error(409, "DUPLICATE_ID", f"Crew member '{cid}' already exists.")

    now = utcnow()
    row = Crew(
        id=cid,
        employee_code=emp_code,
        full_name=full_name,
        role=role,
        base_airport_id=base_airport_id,
        assigned_flight_id=assigned_flight_id,
        email=email,
        phone_number=phone,
        status=status,
        created_at=now,
        updated_at=now,
    )
    db.session.add(row)
    commit_err = commit_or_error("A crew member with this ID, employee code, or email already exists.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()}), 201


@domain_bp.route("/crew/<string:crew_id>", methods=["PUT", "PATCH"])
@_write_guard
def update_crew(crew_id: str):
    row = db.session.get(Crew, crew_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Crew member not found.")
    payload, err = require_json_object()
    if err:
        return err

    if "employeeCode" in payload:
        val, e = parse_string(payload.get("employeeCode"), "employeeCode", min_len=4, max_len=20, uppercase=True, pattern=EMP_CODE_RE)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.employee_code = val
    if "fullName" in payload:
        val, e = parse_string(payload.get("fullName"), "fullName", min_len=2, max_len=120)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.full_name = val
    if "role" in payload:
        val, e = parse_enum(payload.get("role"), CrewRole, "role")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.role = val
    if "baseAirportId" in payload:
        val, e = parse_id(payload.get("baseAirportId"), "baseAirportId")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        _, fk_err = ensure_exists(Airport, val, "base airport")
        if fk_err:
            return fk_err
        row.base_airport_id = val
    if "assignedFlightId" in payload:
        if payload.get("assignedFlightId") in (None, ""):
            row.assigned_flight_id = None
        else:
            val, e = parse_id(payload.get("assignedFlightId"), "assignedFlightId")
            if e:
                return json_error(400, "VALIDATION_ERROR", e)
            _, fk_err = ensure_exists(Flight, val, "flight")
            if fk_err:
                return fk_err
            row.assigned_flight_id = val
    if "email" in payload:
        val, e = parse_string(payload.get("email"), "email", min_len=5, max_len=120, lowercase=True, pattern=EMAIL_RE)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.email = val
    if "phoneNumber" in payload:
        val, e = parse_string(payload.get("phoneNumber"), "phoneNumber", min_len=7, max_len=24, pattern=PHONE_RE)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.phone_number = val
    if "status" in payload:
        val, e = parse_enum(payload.get("status"), CrewStatus, "status")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.status = val

    row.updated_at = utcnow()
    commit_err = commit_or_error("Employee code or email already exists for another crew member.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.delete("/crew/<string:crew_id>")
@_delete_guard
def delete_crew(crew_id: str):
    row = db.session.get(Crew, crew_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Crew member not found.")
    return _safe_delete(row, "Cannot delete crew member.")


# ---------------------------------------------------------------------------
# 8. Disruptions
# ---------------------------------------------------------------------------

def _resolve_affected_flights(raw_ids: object) -> tuple[list[Flight] | None, object | None]:
    if not isinstance(raw_ids, list) or len(raw_ids) == 0:
        return None, json_error(400, "VALIDATION_ERROR", "affectedFlightIds must be a non-empty list of flight IDs.")
    flights: list[Flight] = []
    seen: set[str] = set()
    for raw_id in raw_ids:
        fid, e = parse_id(raw_id, "affectedFlightIds[]")
        if e:
            return None, json_error(400, "VALIDATION_ERROR", e)
        if fid in seen:
            continue
        flight, fk_err = ensure_exists(Flight, fid, "flight")
        if fk_err:
            return None, fk_err
        seen.add(fid)
        flights.append(flight)
    return flights, None


@domain_bp.get("/disruptions")
@_read_guard
def list_disruptions():
    query = db.session.query(Disruption)
    status_raw = (request.args.get("status") or "").strip().upper()
    severity_raw = (request.args.get("severity") or "").strip().upper()
    dtype_raw = (request.args.get("disruptionType") or "").strip().upper()
    engine_raw = (request.args.get("detectedByEngine") or "").strip().lower()
    flight_id = (request.args.get("flightId") or "").strip().upper()

    if status_raw:
        st, e = parse_enum(status_raw, DisruptionStatus, "status")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(Disruption.status == st)
    if severity_raw:
        sev, e = parse_enum(severity_raw, DisruptionSeverity, "severity")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(Disruption.severity == sev)
    if dtype_raw:
        dt, e = parse_enum(dtype_raw, DisruptionType, "disruptionType")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(Disruption.disruption_type == dt)
    if engine_raw in {"true", "false"}:
        query = query.filter(Disruption.detected_by_engine.is_(engine_raw == "true"))
    if flight_id:
        query = query.filter(Disruption.affected_flights.any(Flight.id == flight_id))

    rows = query.order_by(Disruption.reported_at.desc()).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@domain_bp.get("/disruptions/<string:disruption_id>")
@_read_guard
def get_disruption(disruption_id: str):
    row = db.session.get(Disruption, disruption_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Disruption not found.")
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.post("/disruptions")
@_write_guard
def create_disruption():
    payload, err = require_json_object()
    if err:
        return err

    did, e = parse_id(payload.get("id"), "id", default_prefix="DIS")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    dtype, e = parse_enum(payload.get("disruptionType"), DisruptionType, "disruptionType")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    severity, e = parse_enum(payload.get("severity"), DisruptionSeverity, "severity")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    root_cause, e = parse_string(payload.get("rootCause"), "rootCause", min_len=3, max_len=160)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    description, e = parse_string(payload.get("description"), "description", min_len=5, max_len=1000)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    status, e = parse_enum(payload.get("status"), DisruptionStatus, "status", default=DisruptionStatus.DETECTED)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    flights, fk_err = _resolve_affected_flights(payload.get("affectedFlightIds"))
    if fk_err:
        return fk_err

    if db.session.get(Disruption, did) is not None:
        return json_error(409, "DUPLICATE_ID", f"Disruption '{did}' already exists.")

    now = utcnow()
    delay_mins = None
    if payload.get("delayDurationMinutes") is not None:
        delay_mins, e = parse_int_range(payload.get("delayDurationMinutes"), "delayDurationMinutes", min_value=0, max_value=10080)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)

    row = Disruption(
        id=did,
        disruption_type=dtype,
        severity=severity,
        root_cause=root_cause,
        description=description,
        status=status,
        reported_at=now,
        updated_at=now,
        delay_duration_minutes=delay_mins,
        detected_by_engine=_parse_strict_bool(payload.get("detectedByEngine"), False),
    )
    row.affected_flights = flights
    if flights:
        row.flight_number = flights[0].flight_number
        row.origin_airport_id = flights[0].origin_airport_id
        row.destination_airport_id = flights[0].destination_airport_id

    db.session.add(row)
    commit_err = commit_or_error("Disruption could not be saved due to a database constraint.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()}), 201


@domain_bp.route("/disruptions/<string:disruption_id>", methods=["PUT", "PATCH"])
@_write_guard
def update_disruption(disruption_id: str):
    row = db.session.get(Disruption, disruption_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Disruption not found.")
    payload, err = require_json_object()
    if err:
        return err

    if "disruptionType" in payload:
        val, e = parse_enum(payload.get("disruptionType"), DisruptionType, "disruptionType")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.disruption_type = val
    if "severity" in payload:
        val, e = parse_enum(payload.get("severity"), DisruptionSeverity, "severity")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.severity = val
    if "rootCause" in payload:
        val, e = parse_string(payload.get("rootCause"), "rootCause", min_len=3, max_len=160)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.root_cause = val
    if "description" in payload:
        val, e = parse_string(payload.get("description"), "description", min_len=5, max_len=1000)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.description = val
    if "status" in payload:
        val, e = parse_enum(payload.get("status"), DisruptionStatus, "status")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.status = val
    if "affectedFlightIds" in payload:
        flights, fk_err = _resolve_affected_flights(payload.get("affectedFlightIds"))
        if fk_err:
            db.session.rollback()
            return fk_err
        row.affected_flights = flights
        if flights:
            row.flight_number = flights[0].flight_number
            row.origin_airport_id = flights[0].origin_airport_id
            row.destination_airport_id = flights[0].destination_airport_id
        else:
            row.flight_number = None
            row.origin_airport_id = None
            row.destination_airport_id = None

    row.updated_at = utcnow()
    commit_err = commit_or_error("Disruption update violates database constraints.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.delete("/disruptions/<string:disruption_id>")
@_delete_guard
def delete_disruption(disruption_id: str):
    row = db.session.get(Disruption, disruption_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Disruption not found.")
    return _safe_delete(
        row,
        "Cannot delete disruption because recovery plans or operational history still reference it.",
    )


# ---------------------------------------------------------------------------
# 9. Recovery Plans
# ---------------------------------------------------------------------------

@domain_bp.get("/recovery-plans")
@_read_guard
def list_recovery_plans():
    query = db.session.query(RecoveryPlan)
    disruption_id = (request.args.get("disruptionId") or "").strip().upper()
    status_raw = (request.args.get("status") or "").strip().upper()
    priority_raw = (request.args.get("priority") or "").strip().upper()

    if disruption_id:
        query = query.filter(RecoveryPlan.disruption_id == disruption_id)
    if status_raw:
        st, e = parse_enum(status_raw, RecoveryStatus, "status")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(RecoveryPlan.status == st)
    if priority_raw:
        pr, e = parse_enum(priority_raw, RecoveryPriority, "priority")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        query = query.filter(RecoveryPlan.priority == pr)

    rows = query.order_by(RecoveryPlan.created_at.desc()).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@domain_bp.get("/recovery-plans/<string:plan_id>")
@_read_guard
def get_recovery_plan(plan_id: str):
    row = db.session.get(RecoveryPlan, plan_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Recovery plan not found.")
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.post("/recovery-plans")
@_write_guard
def create_recovery_plan():
    payload, err = require_json_object()
    if err:
        return err

    pid, e = parse_id(payload.get("id"), "id", default_prefix="RCP")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    disruption_id, e = parse_id(payload.get("disruptionId"), "disruptionId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    strategy, e = parse_string(payload.get("recoveryStrategy"), "recoveryStrategy", min_len=3, max_len=160)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    action_desc, e = parse_string(payload.get("actionDescription"), "actionDescription", min_len=5, max_len=1000)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    team, e = parse_string(payload.get("assignedTeam"), "assignedTeam", min_len=2, max_len=120)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    est_time, e = parse_string(payload.get("estimatedRecoveryTime"), "estimatedRecoveryTime", min_len=2, max_len=40)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    priority, e = parse_enum(payload.get("priority"), RecoveryPriority, "priority", default=RecoveryPriority.MEDIUM)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    status, e = parse_enum(payload.get("status"), RecoveryStatus, "status", default=RecoveryStatus.PENDING)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    _, fk_err = ensure_exists(Disruption, disruption_id, "disruption")
    if fk_err:
        return fk_err
    if db.session.get(RecoveryPlan, pid) is not None:
        return json_error(409, "DUPLICATE_ID", f"Recovery plan '{pid}' already exists.")

    now = utcnow()
    row = RecoveryPlan(
        id=pid,
        disruption_id=disruption_id,
        recovery_strategy=strategy,
        action_description=action_desc,
        assigned_team=team,
        priority=priority,
        estimated_recovery_time=est_time,
        status=status,
        created_at=now,
        completed_at=now if status == RecoveryStatus.COMPLETED else None,
    )
    db.session.add(row)
    commit_err = commit_or_error("Recovery plan violates database constraints.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()}), 201


@domain_bp.route("/recovery-plans/<string:plan_id>", methods=["PUT", "PATCH"])
@_write_guard
def update_recovery_plan(plan_id: str):
    row = db.session.get(RecoveryPlan, plan_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Recovery plan not found.")
    payload, err = require_json_object()
    if err:
        return err

    if "recoveryStrategy" in payload:
        val, e = parse_string(payload.get("recoveryStrategy"), "recoveryStrategy", min_len=3, max_len=160)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.recovery_strategy = val
    if "actionDescription" in payload:
        val, e = parse_string(payload.get("actionDescription"), "actionDescription", min_len=5, max_len=1000)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.action_description = val
    if "assignedTeam" in payload:
        val, e = parse_string(payload.get("assignedTeam"), "assignedTeam", min_len=2, max_len=120)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.assigned_team = val
    if "estimatedRecoveryTime" in payload:
        val, e = parse_string(payload.get("estimatedRecoveryTime"), "estimatedRecoveryTime", min_len=2, max_len=40)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.estimated_recovery_time = val
    if "priority" in payload:
        val, e = parse_enum(payload.get("priority"), RecoveryPriority, "priority")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.priority = val
    if "status" in payload:
        val, e = parse_enum(payload.get("status"), RecoveryStatus, "status")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.status = val
        row.completed_at = utcnow() if val == RecoveryStatus.COMPLETED else None

    commit_err = commit_or_error("Recovery plan update violates database constraints.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.delete("/recovery-plans/<string:plan_id>")
@_delete_guard
def delete_recovery_plan(plan_id: str):
    row = db.session.get(RecoveryPlan, plan_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Recovery plan not found.")
    return _safe_delete(row, "Cannot delete recovery plan.")


# ---------------------------------------------------------------------------
# 10. Operational History
# ---------------------------------------------------------------------------

@domain_bp.get("/operational-history")
@_read_guard
def list_operational_history():
    query = db.session.query(OperationalHistory)
    disruption_id = (request.args.get("disruptionId") or "").strip().upper()
    flight_id = (request.args.get("flightId") or "").strip().upper()
    if disruption_id:
        query = query.filter(OperationalHistory.disruption_id == disruption_id)
    if flight_id:
        query = query.filter(OperationalHistory.flight_id == flight_id)
    rows = query.order_by(OperationalHistory.timestamp.desc()).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@domain_bp.get("/operational-history/<string:entry_id>")
@_read_guard
def get_operational_history(entry_id: str):
    row = db.session.get(OperationalHistory, entry_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Operational history entry not found.")
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.post("/operational-history")
@_write_guard
def create_operational_history():
    payload, err = require_json_object()
    if err:
        return err

    hid, e = parse_id(payload.get("id"), "id", default_prefix="HIS")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    disruption_id, e = parse_id(payload.get("disruptionId"), "disruptionId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    flight_id, e = parse_id(payload.get("flightId"), "flightId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    event_desc, e = parse_string(payload.get("eventDescription"), "eventDescription", min_len=3, max_len=1000)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    action_taken, e = parse_string(payload.get("actionTaken"), "actionTaken", min_len=2, max_len=1000)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    prev_status, e = parse_string(payload.get("previousStatus"), "previousStatus", required=False, max_len=40, uppercase=True)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    new_status, e = parse_string(payload.get("newStatus"), "newStatus", min_len=2, max_len=40, uppercase=True)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    ts, e = parse_iso_datetime(payload.get("timestamp"), "timestamp", default=utcnow())
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    _, fk_err = ensure_exists(Disruption, disruption_id, "disruption")
    if fk_err:
        return fk_err
    _, fk_err = ensure_exists(Flight, flight_id, "flight")
    if fk_err:
        return fk_err
    if db.session.get(OperationalHistory, hid) is not None:
        return json_error(409, "DUPLICATE_ID", f"History entry '{hid}' already exists.")

    row = OperationalHistory(
        id=hid,
        disruption_id=disruption_id,
        flight_id=flight_id,
        event_description=event_desc,
        action_taken=action_taken,
        previous_status=prev_status,
        new_status=new_status,
        timestamp=ts,
    )
    db.session.add(row)
    commit_err = commit_or_error("Operational history entry violates database constraints.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()}), 201


@domain_bp.route("/operational-history/<string:entry_id>", methods=["PUT", "PATCH"])
@_write_guard
def update_operational_history(entry_id: str):
    row = db.session.get(OperationalHistory, entry_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Operational history entry not found.")
    payload, err = require_json_object()
    if err:
        return err

    if "eventDescription" in payload:
        val, e = parse_string(payload.get("eventDescription"), "eventDescription", min_len=3, max_len=1000)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.event_description = val
    if "actionTaken" in payload:
        val, e = parse_string(payload.get("actionTaken"), "actionTaken", min_len=2, max_len=1000)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.action_taken = val
    if "previousStatus" in payload:
        val, e = parse_string(payload.get("previousStatus"), "previousStatus", required=False, max_len=40, uppercase=True)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.previous_status = val
    if "newStatus" in payload:
        val, e = parse_string(payload.get("newStatus"), "newStatus", min_len=2, max_len=40, uppercase=True)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        row.new_status = val

    commit_err = commit_or_error("Operational history update violates database constraints.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict()})


@domain_bp.delete("/operational-history/<string:entry_id>")
@_delete_guard
def delete_operational_history(entry_id: str):
    row = db.session.get(OperationalHistory, entry_id.upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Operational history entry not found.")
    return _safe_delete(row, "Cannot delete operational history entry.")
