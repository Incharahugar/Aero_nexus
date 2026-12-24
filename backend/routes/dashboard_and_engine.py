"""Dashboard summary and Disruption Engine REST endpoints (Milestone 3 Task 3.1, Phase 2)."""

from __future__ import annotations

import uuid

from flask import Blueprint, jsonify, request
from sqlalchemy import func

from auth import csrf_protect, roles_required
from extensions import db
from models import (
    Airport,
    Baggage,
    Booking,
    Crew,
    DetectionHistory,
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
    NotificationStatus,
    OperationalHistory,
    Passenger,
    RecoveryPlan,
    UserRole,
)
from models.user import format_iso_utc, utcnow
from routes.validation import (
    commit_or_error,
    ensure_exists,
    json_error,
    parse_enum,
    parse_id,
    parse_int_range,
    parse_string,
    require_json_object,
)

dashboard_bp = Blueprint("dashboard", __name__, url_prefix="/api/dashboard")
engine_bp = Blueprint("engine", __name__, url_prefix="/api/engine")
reports_bp = Blueprint("reports", __name__, url_prefix="/api/reports")


def _enum_counts(model_cls, column) -> dict[str, int]:
    rows = db.session.query(column, func.count()).group_by(column).all()
    counts: dict[str, int] = {}
    for key, count in rows:
        label = key.value if hasattr(key, "value") else str(key)
        counts[label] = int(count)
    return counts


@dashboard_bp.get("/summary")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def dashboard_summary():
    recent_history = (
        db.session.query(OperationalHistory)
        .order_by(OperationalHistory.timestamp.desc())
        .limit(10)
        .all()
    )
    return jsonify(
        {
            "ok": True,
            "counts": {
                "airports": int(db.session.query(func.count(Airport.id)).scalar() or 0),
                "flights": int(db.session.query(func.count(Flight.id)).scalar() or 0),
                "passengers": int(db.session.query(func.count(Passenger.id)).scalar() or 0),
                "bookings": int(db.session.query(func.count(Booking.id)).scalar() or 0),
                "gates": int(db.session.query(func.count(Gate.id)).scalar() or 0),
                "baggage": int(db.session.query(func.count(Baggage.id)).scalar() or 0),
                "crew": int(db.session.query(func.count(Crew.id)).scalar() or 0),
                "disruptions": int(db.session.query(func.count(Disruption.id)).scalar() or 0),
                "recoveryPlans": int(db.session.query(func.count(RecoveryPlan.id)).scalar() or 0),
                "operationalHistory": int(
                    db.session.query(func.count(OperationalHistory.id)).scalar() or 0
                ),
                "detectionHistory": int(
                    db.session.query(func.count(DetectionHistory.id)).scalar() or 0
                ),
                "notifications": int(
                    db.session.query(func.count(Notification.id)).scalar() or 0
                ),
                "unreadNotifications": int(
                    db.session.query(func.count(Notification.id))
                    .filter(Notification.status == NotificationStatus.UNREAD)
                    .scalar()
                    or 0
                ),
            },
            "breakdowns": {
                "flightsByStatus": _enum_counts(Flight, Flight.status),
                "gatesByStatus": _enum_counts(Gate, Gate.status),
                "disruptionsByStatus": _enum_counts(Disruption, Disruption.status),
                "disruptionsBySeverity": _enum_counts(Disruption, Disruption.severity),
                "recoveryPlansByStatus": _enum_counts(RecoveryPlan, RecoveryPlan.status),
            },
            "recentOperationalHistory": [entry.to_dict() for entry in recent_history],
        }
    )


@dashboard_bp.get("/overview")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def dashboard_overview():
    """Consolidated command centre operational snapshot (Milestone 3.1.3)."""
    airports = db.session.query(Airport).order_by(Airport.iata_code.asc()).all()
    flights = db.session.query(Flight).order_by(Flight.scheduled_departure_time.asc()).all()
    gates = db.session.query(Gate).order_by(Gate.gate_code.asc()).all()
    disruptions = db.session.query(Disruption).order_by(Disruption.updated_at.desc()).all()
    recovery_plans = db.session.query(RecoveryPlan).order_by(RecoveryPlan.created_at.desc()).all()
    recent_history = (
        db.session.query(OperationalHistory)
        .order_by(OperationalHistory.timestamp.desc())
        .limit(12)
        .all()
    )
    notifications = (
        db.session.query(Notification)
        .order_by(Notification.created_at.desc())
        .limit(30)
        .all()
    )
    unread_count = int(
        db.session.query(func.count(Notification.id))
        .filter(Notification.status == NotificationStatus.UNREAD)
        .scalar()
        or 0
    )

    active_disruptions = [d for d in disruptions if d.status != DisruptionStatus.RESOLVED]
    has_critical = any(d.severity == DisruptionSeverity.CRITICAL for d in active_disruptions) or any(
        f.status in (FlightStatus.CANCELLED, FlightStatus.DIVERTED) for f in flights
    )
    has_high_or_active = len(active_disruptions) > 0
    has_delayed = any(f.status == FlightStatus.DELAYED for f in flights)

    if has_critical:
        overall_status = "CRITICAL"
    elif has_high_or_active:
        overall_status = "DISRUPTED"
    elif has_delayed:
        overall_status = "DELAYED"
    else:
        overall_status = "NORMAL"

    airport_status_items: list[dict[str, object]] = []
    for apt in airports:
        apt_flights = [
            f
            for f in flights
            if f.origin_airport_id == apt.id or f.destination_airport_id == apt.id
        ]
        apt_delayed = sum(1 for f in apt_flights if f.status == FlightStatus.DELAYED)
        apt_cancelled = sum(
            1 for f in apt_flights if f.status in (FlightStatus.CANCELLED, FlightStatus.DIVERTED)
        )
        apt_gates = [g for g in gates if g.airport_id == apt.id]
        apt_available_gates = sum(1 for g in apt_gates if g.status == GateStatus.AVAILABLE)
        apt_maintenance_gates = sum(
            1 for g in apt_gates if g.status in (GateStatus.MAINTENANCE, GateStatus.CLOSED)
        )
        apt_flight_ids = {f.id for f in apt_flights}
        apt_active_dis = [
            d
            for d in active_disruptions
            if any(fl.id in apt_flight_ids for fl in d.affected_flights)
        ]

        if apt_cancelled > 0 or any(d.severity == DisruptionSeverity.CRITICAL for d in apt_active_dis):
            health = "CRITICAL"
        elif apt_active_dis or apt_maintenance_gates > 0:
            health = "DISRUPTED"
        elif apt_delayed > 0:
            health = "DELAYED"
        else:
            health = "NORMAL"

        item = apt.to_dict()
        item.update(
            {
                "flightCount": len(apt_flights),
                "delayedFlights": apt_delayed,
                "cancelledOrDivertedFlights": apt_cancelled,
                "gateCount": len(apt_gates),
                "availableGates": apt_available_gates,
                "maintenanceOrClosedGates": apt_maintenance_gates,
                "activeDisruptions": len(apt_active_dis),
                "healthStatus": health,
            }
        )
        airport_status_items.append(item)

    baggage_by_status = _enum_counts(Baggage, Baggage.status)
    crew_by_status = _enum_counts(Crew, Crew.status)
    flights_by_status = _enum_counts(Flight, Flight.status)
    gates_by_status = _enum_counts(Gate, Gate.status)
    delayed_flights_count = int(flights_by_status.get("DELAYED", 0))
    available_gates_count = int(gates_by_status.get("AVAILABLE", 0))
    available_crew_count = int(crew_by_status.get("ACTIVE", 0) + crew_by_status.get("STANDBY", 0))
    delayed_or_lost_baggage_count = int(
        baggage_by_status.get("DELAYED", 0) + baggage_by_status.get("LOST", 0)
    )

    return jsonify(
        {
            "ok": True,
            "dataSource": "flask-sqlite",
            "generatedAt": format_iso_utc(utcnow()),
            "overallStatus": overall_status,
            "counts": {
                "airports": len(airports),
                "flights": len(flights),
                "delayedFlights": delayed_flights_count,
                "passengers": int(db.session.query(func.count(Passenger.id)).scalar() or 0),
                "bookings": int(db.session.query(func.count(Booking.id)).scalar() or 0),
                "gates": len(gates),
                "availableGates": available_gates_count,
                "baggage": int(db.session.query(func.count(Baggage.id)).scalar() or 0),
                "delayedOrLostBaggage": delayed_or_lost_baggage_count,
                "crew": int(db.session.query(func.count(Crew.id)).scalar() or 0),
                "availableCrew": available_crew_count,
                "disruptions": len(disruptions),
                "activeDisruptions": len(active_disruptions),
                "recoveryPlans": len(recovery_plans),
                "operationalHistory": int(
                    db.session.query(func.count(OperationalHistory.id)).scalar() or 0
                ),
                "unreadNotifications": unread_count,
            },
            "breakdowns": {
                "flightsByStatus": flights_by_status,
                "gatesByStatus": gates_by_status,
                "baggageByStatus": baggage_by_status,
                "crewByStatus": crew_by_status,
                "disruptionsByStatus": _enum_counts(Disruption, Disruption.status),
                "disruptionsBySeverity": _enum_counts(Disruption, Disruption.severity),
                "recoveryPlansByStatus": _enum_counts(RecoveryPlan, RecoveryPlan.status),
            },
            "airports": airport_status_items,
            "flights": [f.to_dict() for f in flights],
            "gates": [g.to_dict() for g in gates],
            "disruptions": [d.to_dict() for d in disruptions],
            "recoveryPlans": [r.to_dict() for r in recovery_plans],
            "recentOperationalHistory": [h.to_dict() for h in recent_history],
            "notifications": [n.to_dict() for n in notifications],
            "unreadNotificationsCount": unread_count,
        }
    )


def _count_items(items, key_fn) -> dict[str, int]:
    counts: dict[str, int] = {}
    for item in items:
        key = key_fn(item)
        label = key.value if hasattr(key, "value") else str(key)
        counts[label] = counts.get(label, 0) + 1
    return counts


def _parse_iso_bound(raw: str, end_of_day: bool):
    from datetime import datetime, timezone
    import re

    value = raw.strip()
    if not value:
        return None, None
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            suffix = "T23:59:59.999999+00:00" if end_of_day else "T00:00:00+00:00"
            dt = datetime.fromisoformat(f"{value}{suffix}")
        else:
            dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt, None
    except ValueError:
        return None, "must be a valid ISO date (YYYY-MM-DD or ISO-8601 timestamp)."


@reports_bp.get("/analytics")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def reports_analytics():
    from datetime import timezone

    raw_airport_id = (request.args.get("airportId") or "").strip().upper()
    raw_date_from = (request.args.get("dateFrom") or "").strip()
    raw_date_to = (request.args.get("dateTo") or "").strip()

    if raw_airport_id and db.session.get(Airport, raw_airport_id) is None:
        return json_error(404, "NOT_FOUND", f"Airport '{raw_airport_id}' not found.")

    date_from, err = _parse_iso_bound(raw_date_from, end_of_day=False)
    if err:
        return json_error(400, "VALIDATION_ERROR", f"dateFrom {err}")
    date_to, err = _parse_iso_bound(raw_date_to, end_of_day=True)
    if err:
        return json_error(400, "VALIDATION_ERROR", f"dateTo {err}")
    if date_from is not None and date_to is not None and date_from > date_to:
        return json_error(400, "VALIDATION_ERROR", "dateFrom cannot be later than dateTo.")

    def in_range(dt_val) -> bool:
        if date_from is None and date_to is None:
            return True
        if dt_val is None:
            return False
        aware = dt_val if dt_val.tzinfo is not None else dt_val.replace(tzinfo=timezone.utc)
        if date_from is not None and aware < date_from:
            return False
        if date_to is not None and aware > date_to:
            return False
        return True

    all_airports = db.session.query(Airport).order_by(Airport.iata_code.asc()).all()
    all_flights = db.session.query(Flight).all()
    all_gates = db.session.query(Gate).all()
    all_baggage = db.session.query(Baggage).all()
    all_crew = db.session.query(Crew).all()
    all_disruptions = db.session.query(Disruption).all()
    all_plans = db.session.query(RecoveryPlan).all()

    filtered_flights = [
        f
        for f in all_flights
        if (
            not raw_airport_id
            or f.origin_airport_id == raw_airport_id
            or f.destination_airport_id == raw_airport_id
        )
        and in_range(f.scheduled_departure_time)
    ]
    filtered_flight_ids = {f.id for f in filtered_flights}

    delayed_flights = [f for f in filtered_flights if f.status == FlightStatus.DELAYED]
    cancelled_flights = [f for f in filtered_flights if f.status == FlightStatus.CANCELLED]
    diverted_flights = [f for f in filtered_flights if f.status == FlightStatus.DIVERTED]
    on_time_count = sum(
        1
        for f in filtered_flights
        if f.status not in (FlightStatus.DELAYED, FlightStatus.CANCELLED, FlightStatus.DIVERTED)
    )
    on_time_rate = (
        round((on_time_count / len(filtered_flights)) * 100, 1) if filtered_flights else 0.0
    )

    delay_samples: list[int] = []
    for f in filtered_flights:
        delay_samples.append(max(0, _compute_delay_minutes(f)))
    avg_delay = round(sum(delay_samples) / len(delay_samples), 1) if delay_samples else 0.0

    filtered_disruptions = []
    for d in all_disruptions:
        if raw_airport_id:
            affected_ids = {fl.id for fl in d.affected_flights}
            if (
                d.origin_airport_id != raw_airport_id
                and d.destination_airport_id != raw_airport_id
                and not (affected_ids & filtered_flight_ids)
            ):
                continue
        if in_range(d.reported_at):
            filtered_disruptions.append(d)

    filtered_disruption_ids = {d.id for d in filtered_disruptions}
    active_dis_count = sum(1 for d in filtered_disruptions if d.status != DisruptionStatus.RESOLVED)
    resolved_dis_count = sum(
        1 for d in filtered_disruptions if d.status == DisruptionStatus.RESOLVED
    )

    filtered_gates = [g for g in all_gates if not raw_airport_id or g.airport_id == raw_airport_id]
    filtered_baggage = [
        b for b in all_baggage if not raw_airport_id or b.flight_id in filtered_flight_ids
    ]
    filtered_crew = [
        c
        for c in all_crew
        if not raw_airport_id or not c.assigned_flight_id or c.assigned_flight_id in filtered_flight_ids
    ]

    filtered_plans = [
        p
        for p in all_plans
        if (not raw_airport_id or p.disruption_id in filtered_disruption_ids)
        and in_range(p.created_at)
    ]
    plan_status_counts = _count_items(filtered_plans, lambda p: p.status)
    completed_plans = int(plan_status_counts.get("COMPLETED", 0))
    in_progress_plans = int(plan_status_counts.get("IN_PROGRESS", 0))
    pending_plans = int(plan_status_counts.get("PENDING", 0))
    completion_rate = (
        round((completed_plans / len(filtered_plans)) * 100, 1) if filtered_plans else 0.0
    )

    from routes.pipeline import get_pipeline_run_metrics

    pipeline_metrics = get_pipeline_run_metrics(date_from, date_to)

    airport_subset = (
        [a for a in all_airports if a.id == raw_airport_id] if raw_airport_id else all_airports
    )
    airport_performance = []
    for apt in airport_subset:
        departures = sum(1 for f in filtered_flights if f.origin_airport_id == apt.id)
        arrivals = sum(1 for f in filtered_flights if f.destination_airport_id == apt.id)
        apt_flights = [
            f
            for f in filtered_flights
            if f.origin_airport_id == apt.id or f.destination_airport_id == apt.id
        ]
        apt_delayed = sum(1 for f in apt_flights if f.status == FlightStatus.DELAYED)
        apt_cancel_divert = sum(
            1 for f in apt_flights if f.status in (FlightStatus.CANCELLED, FlightStatus.DIVERTED)
        )
        apt_gates = [g for g in all_gates if g.airport_id == apt.id]
        avail_gates = sum(1 for g in apt_gates if g.status == GateStatus.AVAILABLE)
        maint_gates = sum(
            1 for g in apt_gates if g.status in (GateStatus.MAINTENANCE, GateStatus.CLOSED)
        )
        apt_flight_ids = {f.id for f in apt_flights}
        apt_active_dis = [
            d
            for d in filtered_disruptions
            if d.status != DisruptionStatus.RESOLVED
            and (
                d.origin_airport_id == apt.id
                or d.destination_airport_id == apt.id
                or any(fl.id in apt_flight_ids for fl in d.affected_flights)
            )
        ]
        if apt_cancel_divert > 0 or any(
            d.severity == DisruptionSeverity.CRITICAL for d in apt_active_dis
        ):
            health = "CRITICAL"
        elif apt_active_dis or maint_gates > 0:
            health = "DISRUPTED"
        elif apt_delayed > 0:
            health = "DELAYED"
        else:
            health = "NORMAL"

        airport_performance.append(
            {
                "airportId": apt.id,
                "iataCode": apt.iata_code,
                "name": apt.name,
                "city": apt.city,
                "departures": departures,
                "arrivals": arrivals,
                "totalFlights": len(apt_flights),
                "delayed": apt_delayed,
                "cancelledOrDiverted": apt_cancel_divert,
                "availableGates": avail_gates,
                "gateCount": len(apt_gates),
                "activeDisruptions": len(apt_active_dis),
                "healthStatus": health,
            }
        )

    baggage_by_status = _count_items(filtered_baggage, lambda b: b.status)
    crew_by_status = _count_items(filtered_crew, lambda c: c.status)
    dis_by_severity = _count_items(filtered_disruptions, lambda d: d.severity)
    dis_by_status = _count_items(filtered_disruptions, lambda d: d.status)
    dis_by_type = _count_items(filtered_disruptions, lambda d: d.disruption_type)

    return jsonify(
        {
            "ok": True,
            "dataSource": "flask-sqlite",
            "generatedAt": format_iso_utc(utcnow()),
            "filters": {
                "airportId": raw_airport_id or None,
                "dateFrom": raw_date_from or None,
                "dateTo": raw_date_to or None,
            },
            "flightPerformance": {
                "total": len(filtered_flights),
                "onTimeCount": on_time_count,
                "onTimeRatePct": on_time_rate,
                "delayed": len(delayed_flights),
                "cancelled": len(cancelled_flights),
                "diverted": len(diverted_flights),
                "avgDelayMinutes": avg_delay,
            },
            "airportPerformance": airport_performance,
            "disruptionSummary": {
                "total": len(filtered_disruptions),
                "active": active_dis_count,
                "resolved": resolved_dis_count,
                "bySeverity": dis_by_severity,
                "byStatus": dis_by_status,
                "byType": dis_by_type,
            },
            "baggageSummary": {
                "total": len(filtered_baggage),
                "delayedOrLost": int(
                    baggage_by_status.get("DELAYED", 0) + baggage_by_status.get("LOST", 0)
                ),
                "byStatus": baggage_by_status,
            },
            "crewSummary": {
                "total": len(filtered_crew),
                "available": int(
                    crew_by_status.get("ACTIVE", 0) + crew_by_status.get("STANDBY", 0)
                ),
                "byStatus": crew_by_status,
            },
            "recoveryPerformance": {
                "totalPlans": len(filtered_plans),
                "completed": completed_plans,
                "inProgress": in_progress_plans,
                "pending": pending_plans,
                "completionRatePct": completion_rate,
                "pipelineRunsCount": pipeline_metrics["pipelineRunsCount"],
                "avgPipelineDurationMs": pipeline_metrics["avgPipelineDurationMs"],
            },
            "breakdowns": {
                "flightsByStatus": _count_items(filtered_flights, lambda f: f.status),
                "gatesByStatus": _count_items(filtered_gates, lambda g: g.status),
                "baggageByStatus": baggage_by_status,
                "crewByStatus": crew_by_status,
                "disruptionsByStatus": dis_by_status,
                "disruptionsBySeverity": dis_by_severity,
                "disruptionsByType": dis_by_type,
                "recoveryPlansByStatus": plan_status_counts,
            },
        }
    )


def _get_or_init_thresholds() -> DetectionThreshold:
    row = db.session.get(DetectionThreshold, 1)
    if row is None:
        row = DetectionThreshold(
            id=1,
            delay_threshold_minutes=15,
            significant_delay_threshold_minutes=30,
            major_delay_threshold_minutes=60,
        )
        db.session.add(row)
        db.session.commit()
    return row


@engine_bp.get("/thresholds")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def get_thresholds():
    row = _get_or_init_thresholds()
    return jsonify({"ok": True, "thresholds": row.to_dict()})


@engine_bp.route("/thresholds", methods=["PUT", "PATCH"])
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def update_thresholds():
    payload, err = require_json_object()
    if err:
        return err

    row = _get_or_init_thresholds()
    delay = row.delay_threshold_minutes
    significant = row.significant_delay_threshold_minutes
    major = row.major_delay_threshold_minutes

    if "delayThresholdMinutes" in payload:
        delay, e = parse_int_range(payload.get("delayThresholdMinutes"), "delayThresholdMinutes", min_value=1, max_value=1440)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
    if "significantDelayThresholdMinutes" in payload:
        significant, e = parse_int_range(
            payload.get("significantDelayThresholdMinutes"),
            "significantDelayThresholdMinutes",
            min_value=2,
            max_value=2880,
        )
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
    if "majorDelayThresholdMinutes" in payload:
        major, e = parse_int_range(
            payload.get("majorDelayThresholdMinutes"),
            "majorDelayThresholdMinutes",
            min_value=3,
            max_value=4320,
        )
        if e:
            return json_error(400, "VALIDATION_ERROR", e)

    if not (1 <= delay < significant < major):
        return json_error(
            400,
            "VALIDATION_ERROR",
            "Thresholds must satisfy: 1 <= delayThresholdMinutes < significantDelayThresholdMinutes < majorDelayThresholdMinutes.",
        )

    row.delay_threshold_minutes = delay
    row.significant_delay_threshold_minutes = significant
    row.major_delay_threshold_minutes = major
    row.updated_at = utcnow()
    commit_err = commit_or_error("Threshold settings violate database constraints.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "thresholds": row.to_dict()})


@engine_bp.get("/history")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def list_detection_history():
    query = db.session.query(DetectionHistory)
    flight_id = (request.args.get("flightId") or "").strip().upper()
    disruption_id = (request.args.get("disruptionId") or "").strip().upper()
    if flight_id:
        query = query.filter(DetectionHistory.flight_id == flight_id)
    if disruption_id:
        query = query.filter(DetectionHistory.disruption_id == disruption_id)

    limit = 100
    raw_limit = request.args.get("limit")
    if raw_limit:
        parsed_limit, e = parse_int_range(raw_limit, "limit", min_value=1, max_value=500)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        limit = parsed_limit

    rows = query.order_by(DetectionHistory.timestamp.desc()).limit(limit).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@engine_bp.delete("/history")
@roles_required(UserRole.ADMIN)
@csrf_protect
def clear_detection_history():
    deleted = db.session.query(DetectionHistory).delete()
    commit_err = commit_or_error("Could not clear detection history.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "deletedCount": int(deleted or 0)})


@engine_bp.post("/manual-disruption")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def create_manual_disruption_endpoint():
    payload, err = require_json_object()
    if err:
        return err

    flight_id, e = parse_id(payload.get("flightId"), "flightId")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    dtype, e = parse_enum(payload.get("disruptionType"), DisruptionType, "disruptionType")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    severity, e = parse_enum(payload.get("severity"), DisruptionSeverity, "severity")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    reason, e = parse_string(payload.get("reason"), "reason", min_len=5, max_len=500)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    delay_minutes = 0
    if payload.get("delayMinutes") is not None:
        parsed_delay, e = parse_int_range(
            payload.get("delayMinutes"),
            "delayMinutes",
            min_value=0,
            max_value=1440,
        )
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        delay_minutes = parsed_delay

    flight, fk_err = ensure_exists(Flight, flight_id, "flight")
    if fk_err:
        return fk_err

    # Prevent duplicate active manual disruption with identical flight, type, and reason.
    normalized_reason = reason.lower()
    existing_candidates = (
        db.session.query(Disruption)
        .filter(
            Disruption.disruption_type == dtype,
            Disruption.status != DisruptionStatus.RESOLVED,
            Disruption.detection_rule_code == "MANUAL_SIMULATION",
            Disruption.affected_flights.any(Flight.id == flight_id),
        )
        .all()
    )
    for item in existing_candidates:
        if item.root_cause.strip().lower() == normalized_reason:
            return json_error(
                409,
                "DUPLICATE_DISRUPTION",
                "An active manual disruption with the same flight, type, and reason already exists.",
            )

    now = utcnow()
    disruption_id = f"DIS-MAN-{uuid.uuid4().hex[:8].upper()}"
    disruption = Disruption(
        id=disruption_id,
        disruption_type=dtype,
        severity=severity,
        root_cause=reason[:160],
        description=reason,
        status=DisruptionStatus.ACTIVE,
        reported_at=now,
        updated_at=now,
        flight_number=flight.flight_number,
        origin_airport_id=flight.origin_airport_id,
        destination_airport_id=flight.destination_airport_id,
        delay_duration_minutes=delay_minutes,
        detection_reason=f"Manual disruption simulation: {reason}",
        detection_rule_code="MANUAL_SIMULATION",
        detected_by_engine=False,
    )
    disruption.affected_flights = [flight]

    history_entry = DetectionHistory(
        id=f"DET-MAN-{uuid.uuid4().hex[:10].upper()}",
        rule_code="MANUAL_SIMULATION",
        rule_label="Manual Disruption Simulation",
        flight_id=flight.id,
        flight_number=flight.flight_number,
        disruption_id=disruption_id,
        action="MANUAL_CREATED",
        detection_reason=reason,
        delay_minutes=delay_minutes,
        timestamp=now,
    )

    db.session.add(disruption)
    db.session.add(history_entry)
    commit_err = commit_or_error("Manual disruption could not be created.")
    if commit_err:
        return commit_err

    return (
        jsonify(
            {
                "ok": True,
                "disruption": disruption.to_dict(),
                "historyEntry": history_entry.to_dict(),
            }
        ),
        201,
    )


def _compute_delay_minutes(flight: Flight) -> int:
    if flight.estimated_departure_time and flight.scheduled_departure_time:
        delta = (flight.estimated_departure_time - flight.scheduled_departure_time).total_seconds()
        return max(0, int(round(delta / 60)))
    return 0


SEVERITY_HIGH_MIN_MINUTES = 60
SEVERITY_CRITICAL_MIN_MINUTES = 180


def _classify_disruption_severity(
    *,
    flight_status: FlightStatus | None = None,
    rule_code: str | None = None,
    delay_minutes: int = 0,
) -> DisruptionSeverity:
    """Mirror src/engine/severityClassifier.ts rules for backend/frontend parity."""
    if flight_status == FlightStatus.CANCELLED or rule_code == "FLIGHT_CANCELLED":
        return DisruptionSeverity.CRITICAL
    if flight_status == FlightStatus.DIVERTED or rule_code == "FLIGHT_DIVERTED":
        return DisruptionSeverity.CRITICAL

    normalized_delay = max(0, int(round(delay_minutes)))
    if normalized_delay >= SEVERITY_CRITICAL_MIN_MINUTES:
        return DisruptionSeverity.CRITICAL
    if normalized_delay >= SEVERITY_HIGH_MIN_MINUTES:
        return DisruptionSeverity.HIGH
    return DisruptionSeverity.MEDIUM


def _classify_delay_severity(
    delay_minutes: int, thresholds: DetectionThreshold
) -> tuple[DisruptionSeverity, str, str] | None:
    if delay_minutes >= thresholds.major_delay_threshold_minutes:
        rule_code, rule_label = "MAJOR_DELAY", "Major Departure Delay"
    elif delay_minutes >= thresholds.significant_delay_threshold_minutes:
        rule_code, rule_label = "SIGNIFICANT_DELAY", "Significant Departure Delay"
    elif delay_minutes >= thresholds.delay_threshold_minutes:
        rule_code, rule_label = "THRESHOLD_DELAY", "Threshold Delay Exceeded"
    else:
        return None

    severity = _classify_disruption_severity(
        rule_code=rule_code,
        delay_minutes=delay_minutes,
    )
    return severity, rule_code, rule_label


def execute_detection_scan():
    """Core detection engine scan reusable by both /api/engine/scan and /api/agents/execute."""
    thresholds = _get_or_init_thresholds()
    flights = db.session.query(Flight).all()
    active_engine = (
        db.session.query(Disruption)
        .filter(
            Disruption.detected_by_engine.is_(True),
            Disruption.status != DisruptionStatus.RESOLVED,
        )
        .all()
    )

    active_by_key: dict[tuple[str, str], Disruption] = {}
    for item in active_engine:
        for fl in item.affected_flights:
            if item.detection_rule_code:
                active_by_key[(fl.id, item.detection_rule_code)] = item

    now = utcnow()
    created_count = 0
    updated_count = 0
    resolved_count = 0
    seen_keys: set[tuple[str, str]] = set()

    for flight in flights:
        delay_minutes = _compute_delay_minutes(flight)
        rule_match: tuple[DisruptionType, DisruptionSeverity, str, str, str] | None = None

        if flight.status == FlightStatus.CANCELLED:
            rule_match = (
                DisruptionType.OTHER,
                _classify_disruption_severity(
                    flight_status=flight.status,
                    rule_code="FLIGHT_CANCELLED",
                    delay_minutes=delay_minutes,
                ),
                "FLIGHT_CANCELLED",
                "Cancelled Flight",
                f"Flight {flight.flight_number} status is CANCELLED.",
            )
        elif flight.status == FlightStatus.DIVERTED:
            rule_match = (
                DisruptionType.OTHER,
                _classify_disruption_severity(
                    flight_status=flight.status,
                    rule_code="FLIGHT_DIVERTED",
                    delay_minutes=delay_minutes,
                ),
                "FLIGHT_DIVERTED",
                "Diverted Flight",
                f"Flight {flight.flight_number} status is DIVERTED.",
            )
        else:
            delay_cls = _classify_delay_severity(delay_minutes, thresholds)
            if delay_cls is not None:
                sev, code, label = delay_cls
                rule_match = (
                    DisruptionType.AIR_TRAFFIC,
                    sev,
                    code,
                    label,
                    f"Flight {flight.flight_number} departure delay ({delay_minutes} min) exceeded {code} threshold.",
                )

        if rule_match is None:
            continue

        dtype, sev, rule_code, rule_label, reason = rule_match
        key = (flight.id, rule_code)
        seen_keys.add(key)
        existing = active_by_key.get(key)

        if existing is not None:
            if existing.severity != sev or existing.delay_duration_minutes != delay_minutes:
                existing.severity = sev
                existing.delay_duration_minutes = delay_minutes
                existing.detection_reason = reason
                existing.updated_at = now
                updated_count += 1
            continue

        disruption_id = f"DIS-ENG-{uuid.uuid4().hex[:8].upper()}"
        disruption = Disruption(
            id=disruption_id,
            disruption_type=dtype,
            severity=sev,
            root_cause=rule_label,
            description=reason,
            status=DisruptionStatus.DETECTED,
            reported_at=now,
            updated_at=now,
            flight_number=flight.flight_number,
            origin_airport_id=flight.origin_airport_id,
            destination_airport_id=flight.destination_airport_id,
            delay_duration_minutes=delay_minutes,
            detection_reason=reason,
            detection_rule_code=rule_code,
            detected_by_engine=True,
        )
        disruption.affected_flights = [flight]
        history = DetectionHistory(
            id=f"DET-ENG-{uuid.uuid4().hex[:10].upper()}",
            rule_code=rule_code,
            rule_label=rule_label,
            flight_id=flight.id,
            flight_number=flight.flight_number,
            disruption_id=disruption_id,
            action="CREATED",
            detection_reason=reason,
            delay_minutes=delay_minutes,
            timestamp=now,
        )
        db.session.add(disruption)
        db.session.add(history)
        created_count += 1

    # Auto-resolve previously active engine disruptions whose condition no longer triggers.
    for (flight_id, rule_code), existing in active_by_key.items():
        if (flight_id, rule_code) not in seen_keys:
            existing.status = DisruptionStatus.RESOLVED
            existing.updated_at = now
            resolved_count += 1
            db.session.add(
                DetectionHistory(
                    id=f"DET-RES-{uuid.uuid4().hex[:10].upper()}",
                    rule_code=rule_code,
                    rule_label="Condition Cleared",
                    flight_id=flight_id,
                    flight_number=existing.flight_number or flight_id,
                    disruption_id=existing.id,
                    action="RESOLVED",
                    detection_reason="Flight no longer violates detection threshold during scan.",
                    delay_minutes=0,
                    timestamp=now,
                )
            )

    commit_err = commit_or_error("Detection scan failed due to a database constraint.")
    if commit_err:
        return None, commit_err

    return (
        {
            "flightsScanned": len(flights),
            "created": created_count,
            "updated": updated_count,
            "resolved": resolved_count,
            "timestamp": now.isoformat().replace("+00:00", "Z"),
        },
        None,
    )


@engine_bp.post("/scan")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def run_detection_scan():
    """Evaluate all flights against active thresholds and sync engine-detected disruptions."""
    summary, commit_err = execute_detection_scan()
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "summary": summary})
