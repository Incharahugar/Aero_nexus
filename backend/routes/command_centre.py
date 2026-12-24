"""Command centre REST blueprints: simulations, AI agents, and notifications (Milestone 3.1.3)."""

from __future__ import annotations

import uuid
from datetime import timedelta

from flask import Blueprint, jsonify, request
from sqlalchemy import func

from auth import csrf_protect, roles_required
from extensions import db
from models import (
    DetectionHistory,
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
    UserRole,
)
from models.user import format_iso_utc, utcnow
from routes.ai import GEMINI_MODEL, is_gemini_configured, run_gemini_disruption_analysis
from routes.dashboard_and_engine import (
    _classify_disruption_severity,
    execute_detection_scan,
)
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

notifications_bp = Blueprint("notifications", __name__, url_prefix="/api/notifications")
simulations_bp = Blueprint("simulations", __name__, url_prefix="/api/simulations")
agents_bp = Blueprint("agents", __name__, url_prefix="/api/agents")

SIMULATION_SCENARIOS = {
    "DELAY_SPIKE": {
        "disruptionType": DisruptionType.AIR_TRAFFIC,
        "defaultDelay": 90,
        "defaultReason": "Simulated departure delay spike due to airspace flow restriction.",
    },
    "WEATHER_HOLD": {
        "disruptionType": DisruptionType.WEATHER,
        "defaultDelay": 75,
        "defaultReason": "Simulated severe weather cell holding inbound and outbound slots.",
    },
    "GATE_OUTAGE": {
        "disruptionType": DisruptionType.TECHNICAL,
        "defaultDelay": 45,
        "defaultReason": "Simulated jet-bridge outage forcing gate reassignment.",
    },
    "CANCEL_FLIGHT": {
        "disruptionType": DisruptionType.TECHNICAL,
        "defaultDelay": 0,
        "defaultReason": "Simulated aircraft unserviceability requiring flight cancellation.",
    },
    "DIVERT_FLIGHT": {
        "disruptionType": DisruptionType.WEATHER,
        "defaultDelay": 120,
        "defaultReason": "Simulated low-visibility diversion to alternate airport.",
    },
    "AIRPORT_DISRUPTION": {
        "disruptionType": DisruptionType.RUNWAY,
        "defaultDelay": 60,
        "defaultReason": "Simulated airport-wide runway/terminal disruption impacting active flights.",
    },
    "CUSTOM": {
        "disruptionType": DisruptionType.OTHER,
        "defaultDelay": 30,
        "defaultReason": "Simulated custom airport disruption event.",
    },
}


def _notification_severity_from_disruption(sev: DisruptionSeverity) -> NotificationSeverity:
    if sev == DisruptionSeverity.CRITICAL:
        return NotificationSeverity.CRITICAL
    if sev == DisruptionSeverity.HIGH:
        return NotificationSeverity.HIGH
    if sev == DisruptionSeverity.MEDIUM:
        return NotificationSeverity.WARNING
    return NotificationSeverity.INFO


def _count_unread_notifications() -> int:
    return int(
        db.session.query(func.count(Notification.id))
        .filter(Notification.status == NotificationStatus.UNREAD)
        .scalar()
        or 0
    )


# ---------------------------------------------------------------------------
# Notifications REST API
# ---------------------------------------------------------------------------


@notifications_bp.get("")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def list_notifications():
    query = db.session.query(Notification)

    status_raw = request.args.get("status")
    if status_raw:
        status_val, err = parse_enum(status_raw, NotificationStatus, "status")
        if err:
            return json_error(400, "VALIDATION_ERROR", err)
        query = query.filter(Notification.status == status_val)

    severity_raw = request.args.get("severity")
    if severity_raw:
        sev_val, err = parse_enum(severity_raw, NotificationSeverity, "severity")
        if err:
            return json_error(400, "VALIDATION_ERROR", err)
        query = query.filter(Notification.severity == sev_val)

    category_raw = request.args.get("category")
    if category_raw:
        cat_val, err = parse_enum(category_raw, NotificationCategory, "category")
        if err:
            return json_error(400, "VALIDATION_ERROR", err)
        query = query.filter(Notification.category == cat_val)

    limit = 50
    raw_limit = request.args.get("limit")
    if raw_limit:
        parsed_limit, err = parse_int_range(raw_limit, "limit", min_value=1, max_value=200)
        if err:
            return json_error(400, "VALIDATION_ERROR", err)
        limit = parsed_limit

    total_count = int(query.count())
    rows = query.order_by(Notification.created_at.desc()).limit(limit).all()
    return jsonify(
        {
            "ok": True,
            "items": [row.to_dict() for row in rows],
            "unreadCount": _count_unread_notifications(),
            "totalCount": total_count,
        }
    )


@notifications_bp.post("")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def create_notification():
    payload, err = require_json_object()
    if err:
        return err

    title, e = parse_string(payload.get("title"), "title", min_len=3, max_len=160)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)
    message, e = parse_string(payload.get("message"), "message", min_len=5, max_len=1000)
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    severity = NotificationSeverity.INFO
    if payload.get("severity") is not None:
        severity, e = parse_enum(payload.get("severity"), NotificationSeverity, "severity")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)

    category = NotificationCategory.SYSTEM
    if payload.get("category") is not None:
        category, e = parse_enum(payload.get("category"), NotificationCategory, "category")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)

    related_type = None
    if payload.get("relatedEntityType") is not None:
        related_type, e = parse_string(
            payload.get("relatedEntityType"), "relatedEntityType", min_len=2, max_len=40
        )
        if e:
            return json_error(400, "VALIDATION_ERROR", e)

    related_id = None
    if payload.get("relatedEntityId") is not None:
        related_id, e = parse_string(
            payload.get("relatedEntityId"), "relatedEntityId", min_len=2, max_len=40
        )
        if e:
            return json_error(400, "VALIDATION_ERROR", e)

    row = Notification(
        id=f"NTF-{uuid.uuid4().hex[:8].upper()}",
        title=title,
        message=message,
        severity=severity,
        category=category,
        status=NotificationStatus.UNREAD,
        related_entity_type=related_type,
        related_entity_id=related_id,
        created_at=utcnow(),
        read_at=None,
    )
    db.session.add(row)
    commit_err = commit_or_error("Notification could not be saved.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict(), "unreadCount": _count_unread_notifications()}), 201


@notifications_bp.patch("/<string:notification_id>")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def update_notification(notification_id: str):
    row = db.session.get(Notification, notification_id.strip().upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Notification not found.")

    payload, err = require_json_object()
    if err:
        return err

    if "status" not in payload:
        return json_error(400, "VALIDATION_ERROR", "Provide a status value (UNREAD, READ, or ACKNOWLEDGED).")

    new_status, e = parse_enum(payload.get("status"), NotificationStatus, "status")
    if e:
        return json_error(400, "VALIDATION_ERROR", e)

    row.status = new_status
    if new_status in (NotificationStatus.READ, NotificationStatus.ACKNOWLEDGED):
        row.read_at = row.read_at or utcnow()
    else:
        row.read_at = None

    commit_err = commit_or_error("Notification update could not be saved.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "item": row.to_dict(), "unreadCount": _count_unread_notifications()})


@notifications_bp.post("/mark-all-read")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def mark_all_notifications_read():
    now = utcnow()
    unread_rows = (
        db.session.query(Notification)
        .filter(Notification.status == NotificationStatus.UNREAD)
        .all()
    )
    for row in unread_rows:
        row.status = NotificationStatus.READ
        row.read_at = now
    commit_err = commit_or_error("Failed to mark notifications as read.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "updatedCount": len(unread_rows), "unreadCount": 0})


@notifications_bp.delete("/<string:notification_id>")
@roles_required(UserRole.ADMIN)
@csrf_protect
def delete_notification(notification_id: str):
    row = db.session.get(Notification, notification_id.strip().upper())
    if row is None:
        return json_error(404, "NOT_FOUND", "Notification not found.")
    db.session.delete(row)
    commit_err = commit_or_error("Failed to delete notification.")
    if commit_err:
        return commit_err
    return jsonify({"ok": True, "deleted": True, "unreadCount": _count_unread_notifications()})


# ---------------------------------------------------------------------------
# Simulation Management REST API
# ---------------------------------------------------------------------------


@simulations_bp.get("")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def list_simulations():
    rows = (
        db.session.query(DetectionHistory)
        .filter(DetectionHistory.rule_code.in_(["MANUAL_SIMULATION", "SCENARIO_SIMULATION"]))
        .order_by(DetectionHistory.timestamp.desc())
        .limit(50)
        .all()
    )
    return jsonify(
        {
            "ok": True,
            "scenarios": sorted(SIMULATION_SCENARIOS.keys()),
            "items": [row.to_dict() for row in rows],
        }
    )


@simulations_bp.post("/trigger")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def trigger_simulation():
    payload, err = require_json_object()
    if err:
        return err

    raw_scenario = str(payload.get("scenario") or "").strip().upper()
    if raw_scenario not in SIMULATION_SCENARIOS:
        return json_error(
            400,
            "VALIDATION_ERROR",
            f"scenario must be one of: {', '.join(sorted(SIMULATION_SCENARIOS.keys()))}.",
        )
    spec = SIMULATION_SCENARIOS[raw_scenario]

    airport_id: str | None = None
    if payload.get("airportId") is not None and str(payload.get("airportId")).strip():
        airport_id, e = parse_id(payload.get("airportId"), "airportId")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        from models import Airport  # local import keeps top imports untouched

        _, apt_err = ensure_exists(Airport, airport_id, "airport")
        if apt_err:
            return apt_err

    flight: Flight | None = None
    if payload.get("flightId") is not None and str(payload.get("flightId")).strip():
        flight_id, e = parse_id(payload.get("flightId"), "flightId")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        flight, fk_err = ensure_exists(Flight, flight_id, "flight")
        if fk_err:
            return fk_err

    if raw_scenario == "AIRPORT_DISRUPTION":
        target_airport_id = airport_id or (flight.origin_airport_id if flight is not None else None)
        if not target_airport_id:
            return json_error(
                400,
                "VALIDATION_ERROR",
                "airportId or flightId is required for AIRPORT_DISRUPTION.",
            )
        if flight is None:
            flight = (
                db.session.query(Flight)
                .filter(
                    (Flight.origin_airport_id == target_airport_id)
                    | (Flight.destination_airport_id == target_airport_id)
                )
                .first()
            )
        if flight is None:
            return json_error(
                404,
                "NOT_FOUND",
                f"No flights found for airport '{target_airport_id}'.",
            )
    elif flight is None:
        return json_error(400, "VALIDATION_ERROR", "flightId is required.")

    delay_minutes = int(spec["defaultDelay"])
    if payload.get("delayMinutes") is not None:
        delay_minutes, e = parse_int_range(
            payload.get("delayMinutes"), "delayMinutes", min_value=0, max_value=1440
        )
        if e:
            return json_error(400, "VALIDATION_ERROR", e)

    dtype: DisruptionType = spec["disruptionType"]  # type: ignore[assignment]
    if payload.get("disruptionType") is not None:
        dtype, e = parse_enum(payload.get("disruptionType"), DisruptionType, "disruptionType")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)

    reason = str(spec["defaultReason"])
    if payload.get("reason") is not None:
        reason, e = parse_string(payload.get("reason"), "reason", min_len=5, max_len=500)
        if e:
            return json_error(400, "VALIDATION_ERROR", e)

    gate_record: Gate | None = None
    if payload.get("gateId") is not None and str(payload.get("gateId")).strip():
        gate_id, e = parse_id(payload.get("gateId"), "gateId")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        gate_record, g_err = ensure_exists(Gate, gate_id, "gate")
        if g_err:
            return g_err

    now = utcnow()
    affected_flights: list[Flight] = [flight]
    target_airport_code: str | None = None
    if raw_scenario == "CANCEL_FLIGHT":
        flight.status = FlightStatus.CANCELLED
    elif raw_scenario == "DIVERT_FLIGHT":
        flight.status = FlightStatus.DIVERTED
    elif raw_scenario in ("DELAY_SPIKE", "WEATHER_HOLD") and delay_minutes > 0:
        flight.status = FlightStatus.DELAYED
        flight.estimated_departure_time = flight.scheduled_departure_time + timedelta(
            minutes=delay_minutes
        )
        flight.estimated_arrival_time = flight.scheduled_arrival_time + timedelta(
            minutes=delay_minutes
        )
    elif raw_scenario == "GATE_OUTAGE":
        if gate_record is None:
            gate_record = (
                db.session.query(Gate)
                .filter(Gate.airport_id == flight.origin_airport_id)
                .first()
            )
        if gate_record is not None:
            gate_record.status = GateStatus.MAINTENANCE
            gate_record.updated_at = now
        if delay_minutes > 0 and flight.status not in (
            FlightStatus.CANCELLED,
            FlightStatus.DIVERTED,
        ):
            flight.status = FlightStatus.DELAYED
            flight.estimated_departure_time = flight.scheduled_departure_time + timedelta(
                minutes=delay_minutes
            )
            flight.estimated_arrival_time = flight.scheduled_arrival_time + timedelta(
                minutes=delay_minutes
            )
    elif raw_scenario == "AIRPORT_DISRUPTION":
        from models import Airport

        target_airport_id = airport_id or flight.origin_airport_id
        apt_row = db.session.get(Airport, target_airport_id)
        target_airport_code = apt_row.iata_code if apt_row is not None else target_airport_id
        affected_flights = (
            db.session.query(Flight)
            .filter(
                (Flight.origin_airport_id == target_airport_id)
                | (Flight.destination_airport_id == target_airport_id)
            )
            .all()
        )
        if delay_minutes > 0:
            for af in affected_flights:
                if af.status not in (FlightStatus.CANCELLED, FlightStatus.DIVERTED):
                    af.status = FlightStatus.DELAYED
                    af.estimated_departure_time = af.scheduled_departure_time + timedelta(
                        minutes=delay_minutes
                    )
                    af.estimated_arrival_time = af.scheduled_arrival_time + timedelta(
                        minutes=delay_minutes
                    )
                    af.updated_at = now

    flight.updated_at = now

    if payload.get("severity") is not None and str(payload.get("severity")).strip() != "":
        severity, e = parse_enum(payload.get("severity"), DisruptionSeverity, "severity")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
    elif raw_scenario == "AIRPORT_DISRUPTION":
        severity = (
            DisruptionSeverity.CRITICAL
            if delay_minutes >= 90 or len(affected_flights) >= 3
            else DisruptionSeverity.HIGH
        )
    else:
        severity = _classify_disruption_severity(
            flight_status=flight.status,
            delay_minutes=delay_minutes,
        )

    sim_id = f"SIM-{uuid.uuid4().hex[:8].upper()}"
    disruption_id = f"DIS-SIM-{uuid.uuid4().hex[:8].upper()}"
    label_target = (
        f"airport {target_airport_code} ({len(affected_flights)} flight{'s' if len(affected_flights) != 1 else ''})"
        if raw_scenario == "AIRPORT_DISRUPTION"
        else f"flight {flight.flight_number}"
    )
    disruption = Disruption(
        id=disruption_id,
        disruption_type=dtype,
        severity=severity,
        root_cause=f"[{raw_scenario}] {reason}"[:160],
        description=reason,
        status=DisruptionStatus.ACTIVE,
        reported_at=now,
        updated_at=now,
        flight_number=(
            f"{target_airport_code} HUB"
            if raw_scenario == "AIRPORT_DISRUPTION"
            else flight.flight_number
        ),
        origin_airport_id=(
            (airport_id or flight.origin_airport_id)
            if raw_scenario == "AIRPORT_DISRUPTION"
            else flight.origin_airport_id
        ),
        destination_airport_id=flight.destination_airport_id,
        delay_duration_minutes=delay_minutes,
        detection_reason=f"Triggered simulation {sim_id} ({raw_scenario}) on {label_target}: {reason}",
        detection_rule_code="SCENARIO_SIMULATION",
        detected_by_engine=False,
    )
    disruption.affected_flights = affected_flights

    history_entry = DetectionHistory(
        id=f"DET-SIM-{uuid.uuid4().hex[:10].upper()}",
        rule_code="SCENARIO_SIMULATION",
        rule_label=f"Simulation: {raw_scenario}",
        flight_id=flight.id,
        flight_number=(
            f"{target_airport_code} HUB"
            if raw_scenario == "AIRPORT_DISRUPTION"
            else flight.flight_number
        ),
        disruption_id=disruption_id,
        action="MANUAL_SIMULATED",
        detection_reason=f"{sim_id} ({label_target}) - {reason}",
        delay_minutes=delay_minutes,
        timestamp=now,
    )

    notification = Notification(
        id=f"NTF-{uuid.uuid4().hex[:8].upper()}",
        title=f"Simulation triggered: {raw_scenario} on {label_target}",
        message=f"{reason} (Severity: {severity.value}, delay: {delay_minutes} min).",
        severity=_notification_severity_from_disruption(severity),
        category=NotificationCategory.SIMULATION,
        status=NotificationStatus.UNREAD,
        related_entity_type="disruption",
        related_entity_id=disruption_id,
        created_at=now,
        read_at=None,
    )

    db.session.add(disruption)
    db.session.add(history_entry)
    db.session.add(notification)

    commit_err = commit_or_error("Simulation could not be persisted due to a database constraint.")
    if commit_err:
        return commit_err

    return (
        jsonify(
            {
                "ok": True,
                "backend": "flask",
                "simulationId": sim_id,
                "scenario": raw_scenario,
                "status": "COMPLETED",
                "summary": f"Simulated {raw_scenario} for {label_target} ({severity.value}).",
                "affectedFlight": flight.to_dict(),
                "affectedFlights": [af.to_dict() for af in affected_flights],
                "affectedGate": gate_record.to_dict() if gate_record is not None else None,
                "disruption": disruption.to_dict(),
                "notification": notification.to_dict(),
                "historyEntry": history_entry.to_dict(),
                "timestamp": format_iso_utc(now),
            }
        ),
        201,
    )


# ---------------------------------------------------------------------------
# AI Agent Execution REST API
# ---------------------------------------------------------------------------


def _agent_catalog() -> list[dict[str, object]]:
    return [
        {
            "id": "disruption-detection-agent",
            "name": "Disruption Detection Agent",
            "description": "Evaluates flights against active delay/cancellation/diversion thresholds, syncs disruptions, and logs detection history.",
            "configured": True,
            "requiresParameters": False,
            "sampleParameters": {},
        },
        {
            "id": "gemini-recovery-advisor",
            "name": "Gemini Recovery Advisor Agent",
            "description": f"Uses Gemini ({GEMINI_MODEL}) to analyze a flight disruption and return structured recovery actions.",
            "configured": is_gemini_configured(),
            "requiresParameters": True,
            "sampleParameters": {"disruptionId": "DIS-6001"},
        },
        {
            "id": "notification-dispatch-agent",
            "name": "Notification Dispatch Agent",
            "description": "Scans active CRITICAL and HIGH disruptions and dispatches unread operational notifications for any unalerted events.",
            "configured": True,
            "requiresParameters": False,
            "sampleParameters": {},
        },
    ]


@agents_bp.get("")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def list_agents():
    return jsonify({"ok": True, "backend": "flask", "agents": _agent_catalog()})


@agents_bp.post("/execute")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def execute_agent():
    payload, err = require_json_object()
    if err:
        return err

    agent_id = str(payload.get("agentId") or "").strip().lower()
    params = payload.get("parameters") or {}
    if not isinstance(params, dict):
        return json_error(400, "VALIDATION_ERROR", "parameters must be a JSON object.")

    execution_id = f"AGT-{uuid.uuid4().hex[:8].upper()}"
    now = utcnow()

    if agent_id == "disruption-detection-agent":
        summary, commit_err = execute_detection_scan()
        if commit_err:
            return commit_err
        created_notif = None
        if summary["created"] > 0:
            notif = Notification(
                id=f"NTF-{uuid.uuid4().hex[:8].upper()}",
                title=f"Detection agent flagged {summary['created']} new disruption(s)",
                message=(
                    f"Scanned {summary['flightsScanned']} flights: "
                    f"{summary['created']} created, {summary['updated']} updated, "
                    f"{summary['resolved']} resolved."
                ),
                severity=NotificationSeverity.HIGH,
                category=NotificationCategory.AGENT,
                status=NotificationStatus.UNREAD,
                related_entity_type="agent",
                related_entity_id=execution_id,
                created_at=now,
                read_at=None,
            )
            db.session.add(notif)
            err_n = commit_or_error("Failed to save detection agent notification.")
            if err_n:
                return err_n
            created_notif = notif.to_dict()

        return jsonify(
            {
                "ok": True,
                "backend": "flask",
                "executionId": execution_id,
                "agentId": agent_id,
                "status": "COMPLETED",
                "result": {
                    "summary": summary,
                    "notification": created_notif,
                },
                "executedAt": format_iso_utc(now),
            }
        )

    if agent_id == "notification-dispatch-agent":
        active_high = (
            db.session.query(Disruption)
            .filter(
                Disruption.status != DisruptionStatus.RESOLVED,
                Disruption.severity.in_([DisruptionSeverity.CRITICAL, DisruptionSeverity.HIGH]),
            )
            .all()
        )
        existing_related = {
            row[0]
            for row in db.session.query(Notification.related_entity_id)
            .filter(
                Notification.related_entity_type == "disruption",
                Notification.status == NotificationStatus.UNREAD,
                Notification.related_entity_id.isnot(None),
            )
            .all()
        }
        dispatched: list[dict[str, object]] = []
        for dis in active_high:
            if dis.id in existing_related:
                continue
            notif = Notification(
                id=f"NTF-{uuid.uuid4().hex[:8].upper()}",
                title=f"{dis.severity.value} disruption alert: {dis.id}",
                message=f"{dis.root_cause} (Status: {dis.status.value}).",
                severity=_notification_severity_from_disruption(dis.severity),
                category=NotificationCategory.AGENT,
                status=NotificationStatus.UNREAD,
                related_entity_type="disruption",
                related_entity_id=dis.id,
                created_at=now,
                read_at=None,
            )
            db.session.add(notif)
            dispatched.append(notif.to_dict())

        commit_err = commit_or_error("Failed to dispatch operational notifications.")
        if commit_err:
            return commit_err

        return jsonify(
            {
                "ok": True,
                "backend": "flask",
                "executionId": execution_id,
                "agentId": agent_id,
                "status": "COMPLETED",
                "result": {
                    "evaluatedDisruptions": len(active_high),
                    "dispatchedCount": len(dispatched),
                    "notifications": dispatched,
                },
                "executedAt": format_iso_utc(now),
            }
        )

    if agent_id == "gemini-recovery-advisor":
        ai_input = dict(params)
        disruption_id = str(params.get("disruptionId") or "").strip().upper()
        if disruption_id and (
            "disruptionType" not in ai_input
            or "severity" not in ai_input
            or "rootCause" not in ai_input
            or "description" not in ai_input
        ):
            dis = db.session.get(Disruption, disruption_id)
            if dis is None:
                return json_error(404, "NOT_FOUND", f"Disruption '{disruption_id}' not found.")
            ai_input = {
                "disruptionId": dis.id,
                "disruptionType": dis.disruption_type.value,
                "severity": dis.severity.value,
                "rootCause": dis.root_cause,
                "description": dis.description,
                "delayDurationMinutes": dis.delay_duration_minutes,
                "affectedFlights": [
                    f"{fl.flight_number} ({fl.origin_airport_id}->{fl.destination_airport_id})"
                    for fl in dis.affected_flights
                ],
            }

        status_code, body = run_gemini_disruption_analysis(ai_input)
        if status_code >= 400:
            return json_error(
                status_code,
                str(body.get("code", "AI_ERROR")),
                str(body.get("error", "AI agent execution failed.")),
            )
        return jsonify(
            {
                "ok": True,
                "backend": "flask",
                "executionId": execution_id,
                "agentId": agent_id,
                "status": "COMPLETED",
                "model": body.get("model"),
                "result": body.get("analysis"),
                "executedAt": format_iso_utc(now),
            }
        )

    valid_ids = ", ".join(item["id"] for item in _agent_catalog())
    return json_error(
        400,
        "VALIDATION_ERROR",
        f"agentId must be one of: {valid_ids}.",
    )
