"""Idempotent database seed matching src/db/seed.ts sample records.

Optional ADMIN bootstrap:
Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD in backend/.env to create
an initial ADMIN account without ever hardcoding credentials in source code.
"""

from __future__ import annotations

import logging
import os
import uuid
from datetime import datetime
from decimal import Decimal

from sqlalchemy import func
from sqlalchemy.exc import SQLAlchemyError

from auth.security import validate_password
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
    DetectionThreshold,
    Disruption,
    DisruptionSeverity,
    DisruptionStatus,
    DisruptionType,
    Flight,
    FlightStatus,
    Gate,
    GateStatus,
    Notification,
    NotificationCategory,
    NotificationSeverity,
    NotificationStatus,
    OperationalHistory,
    Passenger,
    RecoveryPlan,
    RecoveryPriority,
    RecoveryStatus,
    TravelStatus,
    User,
    UserRole,
)

logger = logging.getLogger(__name__)


def _dt(iso_str: str) -> datetime:
    return datetime.fromisoformat(iso_str.replace("Z", "+00:00"))


def seed_database() -> dict[str, int]:
    """Insert sample AeroNexus records if absent. Safe to run repeatedly."""
    counts = {
        "airports": 0,
        "flights": 0,
        "passengers": 0,
        "bookings": 0,
        "gates": 0,
        "baggage": 0,
        "crew": 0,
        "disruptions": 0,
        "recoveryPlans": 0,
        "operationalHistory": 0,
        "detectionThresholds": 0,
        "notifications": 0,
        "bootstrapAdmin": 0,
    }

    airports = [
        Airport(id="APT-JFK-001", name="John F. Kennedy International Airport", iata_code="JFK", city="New York", country="United States"),
        Airport(id="APT-LHR-002", name="London Heathrow Airport", iata_code="LHR", city="London", country="United Kingdom"),
        Airport(id="APT-FRA-003", name="Frankfurt Airport", iata_code="FRA", city="Frankfurt", country="Germany"),
        Airport(id="APT-DXB-004", name="Dubai International Airport", iata_code="DXB", city="Dubai", country="United Arab Emirates"),
        Airport(id="APT-SIN-005", name="Singapore Changi Airport", iata_code="SIN", city="Singapore", country="Singapore"),
        Airport(id="APT-HND-006", name="Tokyo Haneda Airport", iata_code="HND", city="Tokyo", country="Japan"),
    ]
    for item in airports:
        existing = (
            db.session.query(Airport)
            .filter((Airport.id == item.id) | (func.upper(Airport.iata_code) == item.iata_code.upper()))
            .first()
        )
        if existing is None:
            db.session.add(item)
            counts["airports"] += 1
    db.session.flush()

    flights = [
        Flight(id="FLT-1001", flight_number="AN101", origin_airport_id="APT-JFK-001", destination_airport_id="APT-LHR-002", scheduled_departure_time=_dt("2026-12-21T14:00:00.000Z"), estimated_departure_time=_dt("2026-12-21T14:05:00.000Z"), scheduled_arrival_time=_dt("2026-12-21T21:10:00.000Z"), estimated_arrival_time=_dt("2026-12-21T21:15:00.000Z"), status=FlightStatus.IN_AIR),
        Flight(id="FLT-1002", flight_number="AN204", origin_airport_id="APT-LHR-002", destination_airport_id="APT-FRA-003", scheduled_departure_time=_dt("2026-12-21T16:30:00.000Z"), estimated_departure_time=_dt("2026-12-21T16:30:00.000Z"), scheduled_arrival_time=_dt("2026-12-21T18:10:00.000Z"), estimated_arrival_time=_dt("2026-12-21T18:05:00.000Z"), status=FlightStatus.BOARDING),
        Flight(id="FLT-1003", flight_number="AN312", origin_airport_id="APT-FRA-003", destination_airport_id="APT-DXB-004", scheduled_departure_time=_dt("2026-12-21T19:00:00.000Z"), estimated_departure_time=_dt("2026-12-21T19:45:00.000Z"), scheduled_arrival_time=_dt("2026-12-22T01:25:00.000Z"), estimated_arrival_time=_dt("2026-12-22T02:10:00.000Z"), status=FlightStatus.DELAYED),
        Flight(id="FLT-1004", flight_number="AN418", origin_airport_id="APT-DXB-004", destination_airport_id="APT-SIN-005", scheduled_departure_time=_dt("2026-12-21T07:15:00.000Z"), estimated_departure_time=_dt("2026-12-21T07:15:00.000Z"), scheduled_arrival_time=_dt("2026-12-21T14:40:00.000Z"), estimated_arrival_time=_dt("2026-12-21T14:32:00.000Z"), status=FlightStatus.ARRIVED),
        Flight(id="FLT-1005", flight_number="AN522", origin_airport_id="APT-SIN-005", destination_airport_id="APT-HND-006", scheduled_departure_time=_dt("2026-12-21T22:10:00.000Z"), estimated_departure_time=_dt("2026-12-21T22:10:00.000Z"), scheduled_arrival_time=_dt("2026-12-22T05:05:00.000Z"), estimated_arrival_time=_dt("2026-12-22T05:05:00.000Z"), status=FlightStatus.SCHEDULED),
        Flight(id="FLT-1006", flight_number="AN609", origin_airport_id="APT-HND-006", destination_airport_id="APT-JFK-001", scheduled_departure_time=_dt("2026-12-21T11:20:00.000Z"), estimated_departure_time=_dt("2026-12-21T11:28:00.000Z"), scheduled_arrival_time=_dt("2026-12-22T00:05:00.000Z"), estimated_arrival_time=_dt("2026-12-22T00:12:00.000Z"), status=FlightStatus.DEPARTED),
        Flight(id="FLT-1007", flight_number="AN730", origin_airport_id="APT-LHR-002", destination_airport_id="APT-JFK-001", scheduled_departure_time=_dt("2026-12-22T09:00:00.000Z"), estimated_departure_time=_dt("2026-12-22T09:00:00.000Z"), scheduled_arrival_time=_dt("2026-12-22T17:15:00.000Z"), estimated_arrival_time=_dt("2026-12-22T17:15:00.000Z"), status=FlightStatus.SCHEDULED),
        Flight(id="FLT-1008", flight_number="AN815", origin_airport_id="APT-SIN-005", destination_airport_id="APT-DXB-004", scheduled_departure_time=_dt("2026-12-21T13:45:00.000Z"), estimated_departure_time=_dt("2026-12-21T13:45:00.000Z"), scheduled_arrival_time=_dt("2026-12-21T21:20:00.000Z"), estimated_arrival_time=_dt("2026-12-21T21:20:00.000Z"), status=FlightStatus.CANCELLED),
        Flight(id="FLT-1009", flight_number="AN910", origin_airport_id="APT-DXB-004", destination_airport_id="APT-LHR-002", scheduled_departure_time=_dt("2026-12-21T15:00:00.000Z"), estimated_departure_time=_dt("2026-12-21T15:20:00.000Z"), scheduled_arrival_time=_dt("2026-12-21T22:15:00.000Z"), estimated_arrival_time=_dt("2026-12-21T23:30:00.000Z"), status=FlightStatus.DIVERTED),
    ]
    for item in flights:
        if db.session.get(Flight, item.id) is None:
            db.session.add(item)
            counts["flights"] += 1
    db.session.flush()

    passengers = [
        Passenger(id="PAX-2001", full_name="Maya Lindholm", email="maya.lindholm@example.com", phone_number="+1 212 555 0148", identification_number="P-US-49208173", created_at=_dt("2026-12-10T09:15:00.000Z"), updated_at=_dt("2026-12-18T14:20:00.000Z")),
        Passenger(id="PAX-2002", full_name="Daniel Okafor", email="daniel.okafor@example.com", phone_number="+44 20 7946 0821", identification_number="P-UK-73154902", created_at=_dt("2026-12-11T11:30:00.000Z"), updated_at=_dt("2026-12-19T08:05:00.000Z")),
        Passenger(id="PAX-2003", full_name="Hannah Weber", email="hannah.weber@example.de", phone_number="+49 69 5550 1934", identification_number="P-DE-C8K42091", created_at=_dt("2026-12-12T15:40:00.000Z"), updated_at=_dt("2026-12-20T10:12:00.000Z")),
        Passenger(id="PAX-2004", full_name="Rohan Kulkarni", email="rohan.kulkarni@example.in", phone_number="+971 4 555 0276", identification_number="P-IN-Z6194820", created_at=_dt("2026-12-13T07:50:00.000Z"), updated_at=_dt("2026-12-20T16:45:00.000Z")),
        Passenger(id="PAX-2005", full_name="Wei Lin Tan", email="weilin.tan@example.sg", phone_number="+65 6555 0183", identification_number="P-SG-E3829104", created_at=_dt("2026-12-14T13:10:00.000Z"), updated_at=_dt("2026-12-21T02:00:00.000Z")),
        Passenger(id="PAX-2006", full_name="Kenji Takahashi", email="kenji.takahashi@example.jp", phone_number="+81 3 5555 0162", identification_number="P-JP-TR904182", created_at=_dt("2026-12-15T18:25:00.000Z"), updated_at=_dt("2026-12-21T03:30:00.000Z")),
    ]
    for item in passengers:
        if db.session.get(Passenger, item.id) is None:
            db.session.add(item)
            counts["passengers"] += 1
    db.session.flush()

    bookings = [
        Booking(id="BKG-3001", booking_reference="ANX7K2", passenger_id="PAX-2001", flight_id="FLT-1001", booking_date=_dt("2026-12-10T09:22:00.000Z"), seat_number="12A", booking_status=BookingStatus.CONFIRMED, travel_status=TravelStatus.BOARDED, created_at=_dt("2026-12-10T09:22:00.000Z"), updated_at=_dt("2026-12-21T13:40:00.000Z")),
        Booking(id="BKG-3002", booking_reference="ANX4M9", passenger_id="PAX-2002", flight_id="FLT-1001", booking_date=_dt("2026-12-11T11:45:00.000Z"), seat_number="14C", booking_status=BookingStatus.CONFIRMED, travel_status=TravelStatus.BOARDED, created_at=_dt("2026-12-11T11:45:00.000Z"), updated_at=_dt("2026-12-21T13:44:00.000Z")),
        Booking(id="BKG-3003", booking_reference="ANX8P1", passenger_id="PAX-2003", flight_id="FLT-1002", booking_date=_dt("2026-12-12T16:00:00.000Z"), seat_number="4A", booking_status=BookingStatus.CONFIRMED, travel_status=TravelStatus.CHECKED_IN, created_at=_dt("2026-12-12T16:00:00.000Z"), updated_at=_dt("2026-12-21T15:10:00.000Z")),
        Booking(id="BKG-3004", booking_reference="ANX2R6", passenger_id="PAX-2004", flight_id="FLT-1003", booking_date=_dt("2026-12-13T08:05:00.000Z"), seat_number="18F", booking_status=BookingStatus.CONFIRMED, travel_status=TravelStatus.CHECKED_IN, created_at=_dt("2026-12-13T08:05:00.000Z"), updated_at=_dt("2026-12-21T16:20:00.000Z")),
        Booking(id="BKG-3005", booking_reference="ANX5T3", passenger_id="PAX-2005", flight_id="FLT-1004", booking_date=_dt("2026-12-14T13:30:00.000Z"), seat_number="7D", booking_status=BookingStatus.COMPLETED, travel_status=TravelStatus.COMPLETED, created_at=_dt("2026-12-14T13:30:00.000Z"), updated_at=_dt("2026-12-21T14:40:00.000Z")),
        Booking(id="BKG-3006", booking_reference="ANX9V4", passenger_id="PAX-2006", flight_id="FLT-1005", booking_date=_dt("2026-12-15T18:40:00.000Z"), seat_number="22B", booking_status=BookingStatus.PENDING, travel_status=TravelStatus.UPCOMING, created_at=_dt("2026-12-15T18:40:00.000Z"), updated_at=_dt("2026-12-15T18:40:00.000Z")),
        Booking(id="BKG-3007", booking_reference="ANX6W8", passenger_id="PAX-2001", flight_id="FLT-1007", booking_date=_dt("2026-12-18T14:25:00.000Z"), seat_number="9K", booking_status=BookingStatus.CONFIRMED, travel_status=TravelStatus.UPCOMING, created_at=_dt("2026-12-18T14:25:00.000Z"), updated_at=_dt("2026-12-18T14:25:00.000Z")),
        Booking(id="BKG-3008", booking_reference="ANX3Y5", passenger_id="PAX-2004", flight_id="FLT-1008", booking_date=_dt("2026-12-16T10:10:00.000Z"), seat_number="16E", booking_status=BookingStatus.CANCELLED, travel_status=TravelStatus.UPCOMING, created_at=_dt("2026-12-16T10:10:00.000Z"), updated_at=_dt("2026-12-21T12:00:00.000Z")),
    ]
    for item in bookings:
        if db.session.get(Booking, item.id) is None:
            db.session.add(item)
            counts["bookings"] += 1
    db.session.flush()

    gates = [
        Gate(id="GTE-JFK-B12", airport_id="APT-JFK-001", terminal="Terminal 4", gate_code="B12", status=GateStatus.OCCUPIED, assigned_flight_id="FLT-1001", created_at=_dt("2026-12-01T08:00:00.000Z"), updated_at=_dt("2026-12-21T13:30:00.000Z")),
        Gate(id="GTE-LHR-A04", airport_id="APT-LHR-002", terminal="Terminal 5", gate_code="A4", status=GateStatus.BOARDING, assigned_flight_id="FLT-1002", created_at=_dt("2026-12-01T08:00:00.000Z"), updated_at=_dt("2026-12-21T15:50:00.000Z")),
        Gate(id="GTE-FRA-Z18", airport_id="APT-FRA-003", terminal="Terminal 1", gate_code="Z18", status=GateStatus.OCCUPIED, assigned_flight_id="FLT-1003", created_at=_dt("2026-12-01T08:00:00.000Z"), updated_at=_dt("2026-12-21T18:10:00.000Z")),
        Gate(id="GTE-DXB-C22", airport_id="APT-DXB-004", terminal="Terminal 3", gate_code="C22", status=GateStatus.AVAILABLE, assigned_flight_id=None, created_at=_dt("2026-12-01T08:00:00.000Z"), updated_at=_dt("2026-12-21T14:55:00.000Z")),
        Gate(id="GTE-SIN-D35", airport_id="APT-SIN-005", terminal="Terminal 3", gate_code="D35", status=GateStatus.AVAILABLE, assigned_flight_id="FLT-1005", created_at=_dt("2026-12-01T08:00:00.000Z"), updated_at=_dt("2026-12-21T12:20:00.000Z")),
        Gate(id="GTE-HND-112", airport_id="APT-HND-006", terminal="Terminal 3", gate_code="112", status=GateStatus.MAINTENANCE, assigned_flight_id=None, created_at=_dt("2026-12-01T08:00:00.000Z"), updated_at=_dt("2026-12-21T06:00:00.000Z")),
    ]
    for item in gates:
        if db.session.get(Gate, item.id) is None:
            db.session.add(item)
            counts["gates"] += 1

    baggage_items = [
        Baggage(id="BAG-4001", tag_number="ANX-884012", booking_id="BKG-3001", passenger_id="PAX-2001", flight_id="FLT-1001", weight_kg=Decimal("21.4"), baggage_type=BaggageType.CHECKED, status=BaggageStatus.IN_TRANSIT, created_at=_dt("2026-12-21T11:20:00.000Z"), updated_at=_dt("2026-12-21T14:05:00.000Z")),
        Baggage(id="BAG-4002", tag_number="ANX-884019", booking_id="BKG-3002", passenger_id="PAX-2002", flight_id="FLT-1001", weight_kg=Decimal("18.0"), baggage_type=BaggageType.CHECKED, status=BaggageStatus.LOADED, created_at=_dt("2026-12-21T11:45:00.000Z"), updated_at=_dt("2026-12-21T13:35:00.000Z")),
        Baggage(id="BAG-4003", tag_number="ANX-884027", booking_id="BKG-3003", passenger_id="PAX-2003", flight_id="FLT-1002", weight_kg=Decimal("8.5"), baggage_type=BaggageType.CABIN, status=BaggageStatus.SCREENED, created_at=_dt("2026-12-21T14:30:00.000Z"), updated_at=_dt("2026-12-21T15:05:00.000Z")),
        Baggage(id="BAG-4004", tag_number="ANX-884034", booking_id="BKG-3004", passenger_id="PAX-2004", flight_id="FLT-1003", weight_kg=Decimal("28.2"), baggage_type=BaggageType.OVERSIZED, status=BaggageStatus.DELAYED, created_at=_dt("2026-12-21T16:10:00.000Z"), updated_at=_dt("2026-12-21T18:55:00.000Z")),
        Baggage(id="BAG-4005", tag_number="ANX-884041", booking_id="BKG-3005", passenger_id="PAX-2005", flight_id="FLT-1004", weight_kg=Decimal("16.7"), baggage_type=BaggageType.CHECKED, status=BaggageStatus.CLAIMED, created_at=_dt("2026-12-21T05:25:00.000Z"), updated_at=_dt("2026-12-21T15:00:00.000Z")),
        Baggage(id="BAG-4006", tag_number="ANX-884056", booking_id="BKG-3006", passenger_id="PAX-2006", flight_id="FLT-1005", weight_kg=Decimal("14.2"), baggage_type=BaggageType.SPECIAL, status=BaggageStatus.CHECKED_IN, created_at=_dt("2026-12-21T19:40:00.000Z"), updated_at=_dt("2026-12-21T19:40:00.000Z")),
    ]
    for item in baggage_items:
        if db.session.get(Baggage, item.id) is None:
            db.session.add(item)
            counts["baggage"] += 1

    crew_members = [
        Crew(id="CRW-5001", employee_code="EMP-1042", full_name="Capt. Claire Bennett", role=CrewRole.CAPTAIN, base_airport_id="APT-JFK-001", assigned_flight_id="FLT-1001", email="claire.bennett@aeronexus.aero", phone_number="+1 212 555 0211", status=CrewStatus.ON_DUTY, created_at=_dt("2026-11-01T08:00:00.000Z"), updated_at=_dt("2026-12-21T13:15:00.000Z")),
        Crew(id="CRW-5002", employee_code="EMP-1088", full_name="FO Tomas Novak", role=CrewRole.FIRST_OFFICER, base_airport_id="APT-LHR-002", assigned_flight_id="FLT-1001", email="tomas.novak@aeronexus.aero", phone_number="+44 20 7946 0419", status=CrewStatus.ON_DUTY, created_at=_dt("2026-11-02T09:30:00.000Z"), updated_at=_dt("2026-12-21T13:15:00.000Z")),
        Crew(id="CRW-5003", employee_code="EMP-2104", full_name="Amira Al-Mansoori", role=CrewRole.PURSER, base_airport_id="APT-DXB-004", assigned_flight_id="FLT-1003", email="amira.almansoori@aeronexus.aero", phone_number="+971 4 555 0392", status=CrewStatus.ACTIVE, created_at=_dt("2026-11-05T10:00:00.000Z"), updated_at=_dt("2026-12-21T16:00:00.000Z")),
        Crew(id="CRW-5004", employee_code="EMP-2219", full_name="Jonas Richter", role=CrewRole.FLIGHT_ATTENDANT, base_airport_id="APT-FRA-003", assigned_flight_id="FLT-1002", email="jonas.richter@aeronexus.aero", phone_number="+49 69 5550 2841", status=CrewStatus.ON_DUTY, created_at=_dt("2026-11-08T07:45:00.000Z"), updated_at=_dt("2026-12-21T15:30:00.000Z")),
        Crew(id="CRW-5005", employee_code="EMP-3055", full_name="Priya Subramanian", role=CrewRole.FLIGHT_ENGINEER, base_airport_id="APT-SIN-005", assigned_flight_id="FLT-1005", email="priya.subramanian@aeronexus.aero", phone_number="+65 6555 0412", status=CrewStatus.STANDBY, created_at=_dt("2026-11-12T12:15:00.000Z"), updated_at=_dt("2026-12-21T08:00:00.000Z")),
        Crew(id="CRW-5006", employee_code="EMP-3180", full_name="Haruto Sato", role=CrewRole.GROUND_CREW, base_airport_id="APT-HND-006", assigned_flight_id=None, email="haruto.sato@aeronexus.aero", phone_number="+81 3 5555 0488", status=CrewStatus.OFF_DUTY, created_at=_dt("2026-11-15T14:20:00.000Z"), updated_at=_dt("2026-12-21T04:10:00.000Z")),
    ]
    for item in crew_members:
        if db.session.get(Crew, item.id) is None:
            db.session.add(item)
            counts["crew"] += 1

    disruption_specs = [
        ("DIS-6001", DisruptionType.WEATHER, DisruptionSeverity.HIGH, ["FLT-1003", "FLT-1008"], "Severe crosswinds and low visibility corridor near FRA and DXB hubs.", "Convective storm cells forced ATC flow restrictions affecting outbound slot allocation for AN312 and grounding the connecting AN815 rotation.", DisruptionStatus.ACTIVE, "2026-12-21T16:40:00.000Z", "2026-12-21T18:55:00.000Z"),
        ("DIS-6002", DisruptionType.TECHNICAL, DisruptionSeverity.CRITICAL, ["FLT-1008"], "Hydraulic actuator fault discovered during pre-flight inspection.", "Aircraft assigned to AN815 (SIN to DXB) failed primary hydraulic pressure check, requiring unscheduled line maintenance and flight cancellation.", DisruptionStatus.INVESTIGATING, "2026-12-21T11:30:00.000Z", "2026-12-21T14:20:00.000Z"),
        ("DIS-6003", DisruptionType.AIR_TRAFFIC, DisruptionSeverity.MEDIUM, ["FLT-1001"], "North Atlantic organized track congestion.", "Elevated westbound traffic required minor slot re-sequencing at JFK, producing a 5-minute departure delay on AN101.", DisruptionStatus.DETECTED, "2026-12-21T13:50:00.000Z", "2026-12-21T14:05:00.000Z"),
        ("DIS-6004", DisruptionType.SECURITY, DisruptionSeverity.LOW, ["FLT-1004"], "Temporary secondary screening hold at Terminal 3.", "Automated screening alert triggered a brief belt inspection before AN418 departure. All bags cleared and flight arrived ahead of schedule.", DisruptionStatus.RESOLVED, "2026-12-21T06:10:00.000Z", "2026-12-21T14:40:00.000Z"),
    ]
    for did, dtype, sev, fids, root_cause, desc, status, rep, upd in disruption_specs:
        if db.session.get(Disruption, did) is None:
            record = Disruption(
                id=did,
                disruption_type=dtype,
                severity=sev,
                root_cause=root_cause,
                description=desc,
                status=status,
                reported_at=_dt(rep),
                updated_at=_dt(upd),
                detected_by_engine=False,
            )
            for fid in fids:
                flight = db.session.get(Flight, fid)
                if flight is not None:
                    record.affected_flights.append(flight)
            db.session.add(record)
            counts["disruptions"] += 1
    db.session.flush()

    plans = [
        RecoveryPlan(id="RCP-7001", disruption_id="DIS-6001", recovery_strategy="Slot Re-timing & Gate Hold", action_description="Coordinate revised Eurocontrol departure slot (+45 min) for AN312 and retain Gate Z18 to avoid remote-stand transfer.", assigned_team="FRA Network Operations", priority=RecoveryPriority.HIGH, estimated_recovery_time="60 min", status=RecoveryStatus.IN_PROGRESS, created_at=_dt("2026-12-21T16:55:00.000Z"), completed_at=None),
        RecoveryPlan(id="RCP-7002", disruption_id="DIS-6001", recovery_strategy="Passenger Notification & Connection Protection", action_description="Issue revised departure ETA updates to checked-in passengers on AN312 and flag tight DXB onward connections.", assigned_team="Customer Care Desk", priority=RecoveryPriority.MEDIUM, estimated_recovery_time="45 min", status=RecoveryStatus.PENDING, created_at=_dt("2026-12-21T17:15:00.000Z"), completed_at=None),
        RecoveryPlan(id="RCP-7003", disruption_id="DIS-6002", recovery_strategy="Aircraft Swap & Line Maintenance", action_description="Quarantine affected airframe at SIN bay for hydraulic seal replacement and evaluate spare widebody availability.", assigned_team="SIN Engineering & Maintenance", priority=RecoveryPriority.CRITICAL, estimated_recovery_time="4h 30m", status=RecoveryStatus.IN_PROGRESS, created_at=_dt("2026-12-21T12:00:00.000Z"), completed_at=None),
        RecoveryPlan(id="RCP-7004", disruption_id="DIS-6002", recovery_strategy="Booking Re-accommodation", action_description="Rebook impacted AN815 passengers onto alternate DXB departures and process cancellation waivers.", assigned_team="Rebooking Operations", priority=RecoveryPriority.HIGH, estimated_recovery_time="2h 00m", status=RecoveryStatus.PENDING, created_at=_dt("2026-12-21T12:25:00.000Z"), completed_at=None),
        RecoveryPlan(id="RCP-7005", disruption_id="DIS-6004", recovery_strategy="Secondary Baggage Screening Clearance", action_description="Complete manual inspection of flagged baggage items and release loading manifest to ramp team prior to pushback.", assigned_team="DXB Airport Security", priority=RecoveryPriority.LOW, estimated_recovery_time="25 min", status=RecoveryStatus.COMPLETED, created_at=_dt("2026-12-21T06:15:00.000Z"), completed_at=_dt("2026-12-21T06:42:00.000Z")),
    ]
    for item in plans:
        if db.session.get(RecoveryPlan, item.id) is None:
            db.session.add(item)
            counts["recoveryPlans"] += 1

    history_entries = [
        OperationalHistory(id="HIS-8001", disruption_id="DIS-6004", flight_id="FLT-1004", event_description="Secondary security screening hold reported for outbound baggage.", action_taken="Dispatched security supervisor to Terminal 3 screening lane.", previous_status=None, new_status=DisruptionStatus.DETECTED.value, timestamp=_dt("2026-12-21T06:10:00.000Z")),
        OperationalHistory(id="HIS-8002", disruption_id="DIS-6004", flight_id="FLT-1004", event_description="Manual inspection cleared; baggage released for AN418 departure.", action_taken="Confirmed manifest sign-off and closed security hold.", previous_status=DisruptionStatus.DETECTED.value, new_status=DisruptionStatus.RESOLVED.value, timestamp=_dt("2026-12-21T06:42:00.000Z")),
        OperationalHistory(id="HIS-8003", disruption_id="DIS-6002", flight_id="FLT-1008", event_description="Hydraulic actuator fault logged during pre-flight walkaround.", action_taken="Raised critical engineering ticket and paused boarding for AN815.", previous_status=None, new_status=DisruptionStatus.DETECTED.value, timestamp=_dt("2026-12-21T11:30:00.000Z")),
        OperationalHistory(id="HIS-8004", disruption_id="DIS-6002", flight_id="FLT-1008", event_description="Fault escalated after pressure test failed second cycle.", action_taken="Assigned SIN Engineering team and initiated flight cancellation protocol.", previous_status=DisruptionStatus.DETECTED.value, new_status=DisruptionStatus.INVESTIGATING.value, timestamp=_dt("2026-12-21T12:10:00.000Z")),
        OperationalHistory(id="HIS-8005", disruption_id="DIS-6003", flight_id="FLT-1001", event_description="ATC slot spacing notice received for North Atlantic westbound corridor.", action_taken="Adjusted estimated departure by +5 min on AN101.", previous_status=None, new_status=DisruptionStatus.DETECTED.value, timestamp=_dt("2026-12-21T13:50:00.000Z")),
        OperationalHistory(id="HIS-8006", disruption_id="DIS-6001", flight_id="FLT-1003", event_description="Crosswind flow restriction activated over FRA departure sector.", action_taken="Activated weather delay plan and held Gate Z18 for AN312.", previous_status=DisruptionStatus.INVESTIGATING.value, new_status=DisruptionStatus.ACTIVE.value, timestamp=_dt("2026-12-21T18:55:00.000Z")),
    ]
    for item in history_entries:
        if db.session.get(OperationalHistory, item.id) is None:
            db.session.add(item)
            counts["operationalHistory"] += 1

    if db.session.get(DetectionThreshold, 1) is None:
        db.session.add(
            DetectionThreshold(
                id=1,
                delay_threshold_minutes=15,
                significant_delay_threshold_minutes=30,
                major_delay_threshold_minutes=60,
            )
        )
        counts["detectionThresholds"] += 1

    notifications = [
        Notification(
            id="NTF-9001",
            title="Critical technical fault on AN815",
            message="Hydraulic actuator fault grounded flight AN815 (SIN to DXB). Engineering review and passenger rebooking are required.",
            severity=NotificationSeverity.CRITICAL,
            category=NotificationCategory.DISRUPTION,
            status=NotificationStatus.UNREAD,
            related_entity_type="disruption",
            related_entity_id="DIS-6002",
            created_at=_dt("2026-12-21T12:12:00.000Z"),
            read_at=None,
        ),
        Notification(
            id="NTF-9002",
            title="Weather slot restriction affecting AN312",
            message="Crosswinds near FRA and DXB activated ATC flow restrictions impacting AN312. Gate Z18 is being held for revised slot.",
            severity=NotificationSeverity.HIGH,
            category=NotificationCategory.DISRUPTION,
            status=NotificationStatus.UNREAD,
            related_entity_type="disruption",
            related_entity_id="DIS-6001",
            created_at=_dt("2026-12-21T18:56:00.000Z"),
            read_at=None,
        ),
        Notification(
            id="NTF-9003",
            title="Minor ATC delay on AN101",
            message="North Atlantic track congestion added a 5-minute departure delay on flight AN101 (JFK to LHR).",
            severity=NotificationSeverity.WARNING,
            category=NotificationCategory.DISRUPTION,
            status=NotificationStatus.READ,
            related_entity_type="disruption",
            related_entity_id="DIS-6003",
            created_at=_dt("2026-12-21T14:06:00.000Z"),
            read_at=_dt("2026-12-21T14:20:00.000Z"),
        ),
    ]
    for item in notifications:
        if db.session.get(Notification, item.id) is None:
            db.session.add(item)
            counts["notifications"] += 1

    # Optional initial ADMIN bootstrap from environment variables (no hardcoded credentials).
    admin_email = os.getenv("BOOTSTRAP_ADMIN_EMAIL", "").strip().lower()
    admin_password = os.getenv("BOOTSTRAP_ADMIN_PASSWORD", "")
    admin_name = os.getenv("BOOTSTRAP_ADMIN_NAME", "").strip() or "AeroNexus Administrator"
    if admin_email and admin_password:
        existing_admin = User.query.filter_by(email=admin_email).first()
        if existing_admin is None:
            ok_pw, pw_error = validate_password(admin_password)
            if not ok_pw:
                logger.warning(
                    "Skipped bootstrap ADMIN creation because BOOTSTRAP_ADMIN_PASSWORD is weak: %s",
                    pw_error,
                )
            else:
                admin = User(
                    id=f"USR-{uuid.uuid4().hex[:12].upper()}",
                    full_name=admin_name,
                    email=admin_email,
                    role=UserRole.ADMIN,
                    is_active=True,
                )
                admin.set_password(admin_password)
                db.session.add(admin)
                counts["bootstrapAdmin"] = 1
                logger.info("Created bootstrap ADMIN user from environment variables.")

    try:
        db.session.commit()
    except SQLAlchemyError as exc:
        db.session.rollback()
        logger.exception("Database seed failed and was rolled back: %s", type(exc).__name__)
        raise
    return counts
