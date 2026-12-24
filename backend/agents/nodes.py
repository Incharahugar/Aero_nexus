"""Six operational AI agents for AeroNexus Milestone 3.2 (Subtasks 3.2.1 - 3.2.4).

Every agent analyses genuine AeroNexus database records passed through the shared
LangGraph state and emits structured JSON findings and recommendations without
fabricating data or claiming recommended actions were already executed.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from routes.ai import is_gemini_configured, run_gemini_disruption_analysis

SEVERITY_RANK = {"CRITICAL": 4, "HIGH": 3, "MEDIUM": 2, "LOW": 1}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _parse_iso_ms(value: str | None) -> float | None:
    if not value:
        return None
    try:
        dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return dt.timestamp() * 1000.0
    except ValueError:
        return None


def _delay_minutes(sched: str | None, est: str | None) -> int:
    s_ms = _parse_iso_ms(sched)
    e_ms = _parse_iso_ms(est)
    if s_ms is None or e_ms is None:
        return 0
    return max(0, int(round((e_ms - s_ms) / 60000.0)))


def _classify_severity(status: str, delay_min: int) -> str:
    if status in ("CANCELLED", "DIVERTED") or delay_min >= 180:
        return "CRITICAL"
    if delay_min >= 60:
        return "HIGH"
    return "MEDIUM"


def _record_status(
    state: dict[str, Any],
    agent_id: str,
    started_at: str,
    started_dt: datetime,
    status: str,
    error_msg: str | None = None,
) -> tuple[list[str], dict[str, dict[str, Any]], list[dict[str, Any]]]:
    completed_at = _now_iso()
    duration_ms = max(0, int(round((datetime.now(timezone.utc) - started_dt).total_seconds() * 1000)))
    order = list(state.get("executionOrder") or [])
    if agent_id not in order:
        order.append(agent_id)
    statuses = dict(state.get("agentStatuses") or {})
    entry: dict[str, Any] = {
        "status": status,
        "startedAt": started_at,
        "completedAt": completed_at,
        "durationMs": duration_ms,
    }
    if error_msg:
        entry["error"] = error_msg
    statuses[agent_id] = entry
    errors = list(state.get("errors") or [])
    if error_msg:
        errors.append({"agentId": agent_id, "message": error_msg, "timestamp": completed_at})
    return order, statuses, errors


def _filter_target_flights(state: dict[str, Any]) -> list[dict[str, Any]]:
    data = state.get("operationalData") or {}
    flights: list[dict[str, Any]] = list(data.get("flights") or [])
    disruptions: list[dict[str, Any]] = list(data.get("disruptions") or [])
    inp = state.get("input") or {}
    flight_id = (inp.get("flightId") or "").strip().upper()
    disruption_id = (inp.get("disruptionId") or "").strip().upper()

    if flight_id:
        return [f for f in flights if f.get("id") == flight_id]
    if disruption_id:
        dis = next((d for d in disruptions if d.get("id") == disruption_id), None)
        if dis:
            affected = set(dis.get("affectedFlightIds") or [])
            return [f for f in flights if f.get("id") in affected]
        return []
    return flights


# ---------------------------------------------------------------------------
# Subtask 3.2.1 — Flight Delay Agent
# ---------------------------------------------------------------------------


def flight_delay_agent(state: dict[str, Any]) -> dict[str, Any]:
    agent_id = "flight_delay_agent"
    started_dt = datetime.now(timezone.utc)
    started_at = _now_iso()
    try:
        data = state.get("operationalData") or {}
        airports_by_id = {a["id"]: a for a in (data.get("airports") or [])}
        disruptions = list(data.get("disruptions") or [])
        thresholds = data.get("thresholds") or {
            "delayThresholdMinutes": 15,
            "significantDelayThresholdMinutes": 30,
            "majorDelayThresholdMinutes": 60,
        }
        flights = _filter_target_flights(state)

        findings: list[dict[str, Any]] = []
        recommendations: list[str] = []
        disrupted_ids: list[str] = []

        for fl in flights:
            dep_delay = _delay_minutes(fl.get("scheduledDepartureTime"), fl.get("estimatedDepartureTime"))
            arr_delay = _delay_minutes(fl.get("scheduledArrivalTime"), fl.get("estimatedArrivalTime"))
            status = str(fl.get("status") or "SCHEDULED")
            linked = [
                d
                for d in disruptions
                if fl["id"] in (d.get("affectedFlightIds") or []) and d.get("status") != "RESOLVED"
            ]
            is_disrupted = (
                status in ("DELAYED", "CANCELLED", "DIVERTED")
                or dep_delay >= int(thresholds.get("delayThresholdMinutes", 15))
                or len(linked) > 0
            )
            if not is_disrupted:
                continue

            severity = _classify_severity(status, dep_delay)
            for d in linked:
                d_sev = str(d.get("severity") or "MEDIUM")
                if SEVERITY_RANK.get(d_sev, 0) > SEVERITY_RANK.get(severity, 0):
                    severity = d_sev

            orig = airports_by_id.get(fl.get("originAirportId"), {}).get("iataCode", fl.get("originAirportId"))
            dest = airports_by_id.get(fl.get("destinationAirportId"), {}).get("iataCode", fl.get("destinationAirportId"))
            disrupted_ids.append(fl["id"])
            findings.append(
                {
                    "flightId": fl["id"],
                    "flightNumber": fl.get("flightNumber"),
                    "route": f"{orig}->{dest}",
                    "status": status,
                    "departureDelayMinutes": dep_delay,
                    "arrivalDelayMinutes": arr_delay,
                    "severity": severity,
                    "linkedDisruptionIds": [d["id"] for d in linked],
                    "summary": (
                        f"Flight {fl.get('flightNumber')} ({orig}->{dest}) is {status} "
                        f"with {dep_delay}m departure delay ({severity})."
                    ),
                }
            )
            if status == "CANCELLED":
                recommendations.append(
                    f"Initiate aircraft swap evaluation and slot release for cancelled flight {fl.get('flightNumber')}."
                )
            elif status == "DIVERTED":
                recommendations.append(
                    f"Coordinate diversion recovery slot and onward positioning for flight {fl.get('flightNumber')}."
                )
            elif dep_delay >= 60:
                recommendations.append(
                    f"Request revised ATC flow slot and prioritize turnaround for {fl.get('flightNumber')} ({dep_delay}m delay)."
                )
            else:
                recommendations.append(
                    f"Monitor departure sequence for {fl.get('flightNumber')} ({dep_delay}m delay) to prevent escalation."
                )

        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "COMPLETED")
        output = {
            "agentId": agent_id,
            "agentName": "Flight Delay Agent",
            "analyzedFlights": len(flights),
            "disruptedCount": len(findings),
            "disruptedFlightIds": disrupted_ids,
            "highestSeverity": max(
                (f["severity"] for f in findings),
                key=lambda s: SEVERITY_RANK.get(s, 0),
                default="LOW",
            )
            if findings
            else "LOW",
            "thresholdsUsed": thresholds,
            "findings": findings,
            "recommendations": recommendations
            or ["No delayed, cancelled, or diverted flights detected within the selected scope."],
            "summary": (
                f"Analyzed {len(flights)} flight(s); identified {len(findings)} disrupted flight(s)."
            ),
        }
        return {"flightDelayOutput": output, "executionOrder": order, "agentStatuses": statuses, "errors": errors}
    except Exception as exc:  # pragma: no cover - defensive runtime guard
        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "FAILED", str(exc))
        return {
            "flightDelayOutput": {"agentId": agent_id, "agentName": "Flight Delay Agent", "error": str(exc), "disruptedFlightIds": [], "findings": [], "recommendations": []},
            "executionOrder": order,
            "agentStatuses": statuses,
            "errors": errors,
        }


# ---------------------------------------------------------------------------
# Subtask 3.2.1 — Passenger Agent
# ---------------------------------------------------------------------------


def passenger_agent(state: dict[str, Any]) -> dict[str, Any]:
    agent_id = "passenger_agent"
    started_dt = datetime.now(timezone.utc)
    started_at = _now_iso()
    try:
        data = state.get("operationalData") or {}
        flight_out = state.get("flightDelayOutput") or {}
        disrupted_ids = set(flight_out.get("disruptedFlightIds") or [])
        flight_sev = {
            f["flightId"]: f for f in (flight_out.get("findings") or [])
        }
        passengers_by_id = {p["id"]: p for p in (data.get("passengers") or [])}
        bookings = list(data.get("bookings") or [])

        impacted: list[dict[str, Any]] = []
        recommendations: list[str] = []
        high_or_critical = 0

        for bkg in bookings:
            if bkg.get("flightId") not in disrupted_ids:
                continue
            if bkg.get("bookingStatus") == "CANCELLED":
                continue
            pax = passengers_by_id.get(bkg.get("passengerId"), {})
            fl_info = flight_sev.get(bkg["flightId"], {})
            severity = str(fl_info.get("severity") or "MEDIUM")
            if severity in ("CRITICAL", "HIGH"):
                high_or_critical += 1

            impacted.append(
                {
                    "bookingId": bkg["id"],
                    "bookingReference": bkg.get("bookingReference"),
                    "passengerId": bkg.get("passengerId"),
                    "passengerName": pax.get("fullName", bkg.get("passengerId")),
                    "flightId": bkg.get("flightId"),
                    "flightNumber": fl_info.get("flightNumber", bkg.get("flightId")),
                    "seatNumber": bkg.get("seatNumber"),
                    "bookingStatus": bkg.get("bookingStatus"),
                    "travelStatus": bkg.get("travelStatus"),
                    "impactLevel": severity,
                }
            )

        if any(i["impactLevel"] == "CRITICAL" for i in impacted):
            recommendations.append(
                "Trigger immediate rebooking assistance, fee waivers, and meal/hotel voucher outreach for CRITICAL-impact passengers."
            )
        if any(i["travelStatus"] in ("CHECKED_IN", "BOARDED") for i in impacted):
            recommendations.append(
                "Send SMS/email gate and revised departure updates immediately to checked-in and boarded passengers."
            )
        if impacted:
            recommendations.append(
                f"Prioritize connection protection across {len(impacted)} active booking(s) affected by disrupted flights."
            )
        else:
            recommendations.append("No active passenger bookings are impacted by the selected flight scope.")

        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "COMPLETED")
        output = {
            "agentId": agent_id,
            "agentName": "Passenger Agent",
            "impactedBookingsCount": len(impacted),
            "highOrCriticalCount": high_or_critical,
            "impactedPassengers": impacted,
            "recommendations": recommendations,
            "summary": (
                f"Identified {len(impacted)} impacted active booking(s) "
                f"({high_or_critical} HIGH/CRITICAL impact) across {len(disrupted_ids)} disrupted flight(s)."
            ),
        }
        return {"passengerOutput": output, "executionOrder": order, "agentStatuses": statuses, "errors": errors}
    except Exception as exc:  # pragma: no cover
        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "FAILED", str(exc))
        return {
            "passengerOutput": {"agentId": agent_id, "agentName": "Passenger Agent", "error": str(exc), "impactedPassengers": [], "recommendations": []},
            "executionOrder": order,
            "agentStatuses": statuses,
            "errors": errors,
        }


# ---------------------------------------------------------------------------
# Subtask 3.2.2 — Gate Agent
# ---------------------------------------------------------------------------


def gate_agent(state: dict[str, Any]) -> dict[str, Any]:
    agent_id = "gate_agent"
    started_dt = datetime.now(timezone.utc)
    started_at = _now_iso()
    try:
        data = state.get("operationalData") or {}
        flight_out = state.get("flightDelayOutput") or {}
        disrupted_ids = set(flight_out.get("disruptedFlightIds") or [])
        gates = list(data.get("gates") or [])
        flights_by_id = {f["id"]: f for f in (data.get("flights") or [])}

        unavailable = [g for g in gates if g.get("status") in ("MAINTENANCE", "CLOSED")]
        affected_gates: list[dict[str, Any]] = []
        recommendations: list[str] = []

        for g in gates:
            assigned_fid = g.get("assignedFlightId")
            is_unavailable = g.get("status") in ("MAINTENANCE", "CLOSED")
            is_disrupted_flight = bool(assigned_fid and assigned_fid in disrupted_ids)
            if not is_unavailable and not is_disrupted_flight:
                continue

            alt_gates = [
                {
                    "gateId": ag["id"],
                    "gateCode": ag.get("gateCode"),
                    "terminal": ag.get("terminal"),
                }
                for ag in gates
                if ag["id"] != g["id"]
                and ag.get("airportId") == g.get("airportId")
                and ag.get("status") == "AVAILABLE"
            ]
            fl = flights_by_id.get(assigned_fid) if assigned_fid else None
            issue = (
                "UNAVAILABLE_WITH_FLIGHT"
                if (is_unavailable and assigned_fid)
                else "MAINTENANCE_OR_CLOSED"
                if is_unavailable
                else "ASSIGNED_TO_DISRUPTED_FLIGHT"
            )
            affected_gates.append(
                {
                    "gateId": g["id"],
                    "airportId": g.get("airportId"),
                    "terminal": g.get("terminal"),
                    "gateCode": g.get("gateCode"),
                    "status": g.get("status"),
                    "assignedFlightId": assigned_fid,
                    "assignedFlightNumber": fl.get("flightNumber") if fl else None,
                    "issue": issue,
                    "alternativeGates": alt_gates,
                }
            )

            if is_unavailable and assigned_fid:
                if alt_gates:
                    recommendations.append(
                        f"Reassign flight {fl.get('flightNumber') if fl else assigned_fid} from unavailable Gate {g.get('gateCode')} to Gate {alt_gates[0]['gateCode']}."
                    )
                else:
                    recommendations.append(
                        f"No AVAILABLE alternate gate at {g.get('airportId')} for Gate {g.get('gateCode')}; prepare remote-stand bus boarding."
                    )
            elif is_disrupted_flight:
                if fl and fl.get("status") == "CANCELLED":
                    recommendations.append(
                        f"Release Gate {g.get('gateCode')} assigned to cancelled flight {fl.get('flightNumber')} to reduce congestion."
                    )
                elif alt_gates:
                    recommendations.append(
                        f"Evaluate holding Gate {g.get('gateCode')} or shifting {fl.get('flightNumber') if fl else assigned_fid} to Gate {alt_gates[0]['gateCode']}."
                    )
                else:
                    recommendations.append(
                        f"Retain Gate {g.get('gateCode')} for {fl.get('flightNumber') if fl else assigned_fid} (no spare AVAILABLE gates recorded at {g.get('airportId')})."
                    )

        if not recommendations:
            recommendations.append("No gate conflicts or maintenance outages affecting the selected scope.")

        available_count = sum(1 for g in gates if g.get("status") == "AVAILABLE")
        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "COMPLETED")
        output = {
            "agentId": agent_id,
            "agentName": "Gate Agent",
            "totalGates": len(gates),
            "availableGatesCount": available_count,
            "unavailableGatesCount": len(unavailable),
            "affectedGatesCount": len(affected_gates),
            "affectedGates": affected_gates,
            "recommendations": recommendations,
            "summary": (
                f"Evaluated {len(gates)} gate(s): {available_count} available, "
                f"{len(unavailable)} maintenance/closed, {len(affected_gates)} requiring attention."
            ),
        }
        return {"gateOutput": output, "executionOrder": order, "agentStatuses": statuses, "errors": errors}
    except Exception as exc:  # pragma: no cover
        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "FAILED", str(exc))
        return {
            "gateOutput": {"agentId": agent_id, "agentName": "Gate Agent", "error": str(exc), "affectedGates": [], "recommendations": []},
            "executionOrder": order,
            "agentStatuses": statuses,
            "errors": errors,
        }


# ---------------------------------------------------------------------------
# Subtask 3.2.2 — Baggage Agent
# ---------------------------------------------------------------------------


def baggage_agent(state: dict[str, Any]) -> dict[str, Any]:
    agent_id = "baggage_agent"
    started_dt = datetime.now(timezone.utc)
    started_at = _now_iso()
    try:
        data = state.get("operationalData") or {}
        flight_out = state.get("flightDelayOutput") or {}
        disrupted_ids = set(flight_out.get("disruptedFlightIds") or [])
        flights_by_id = {f["id"]: f for f in (data.get("flights") or [])}
        baggage = list(data.get("baggage") or [])

        impacted_bags: list[dict[str, Any]] = []
        total_weight = 0.0
        handling_issues = 0

        for bag in baggage:
            on_disrupted = bag.get("flightId") in disrupted_ids
            has_issue = bag.get("status") in ("DELAYED", "LOST")
            if not on_disrupted and not has_issue:
                continue
            if has_issue:
                handling_issues += 1
            weight = float(bag.get("weightKg") or 0.0)
            total_weight += weight
            fl = flights_by_id.get(bag.get("flightId"), {})
            impacted_bags.append(
                {
                    "baggageId": bag["id"],
                    "tagNumber": bag.get("tagNumber"),
                    "bookingId": bag.get("bookingId"),
                    "passengerId": bag.get("passengerId"),
                    "flightId": bag.get("flightId"),
                    "flightNumber": fl.get("flightNumber", bag.get("flightId")),
                    "flightStatus": fl.get("status"),
                    "weightKg": weight,
                    "baggageType": bag.get("baggageType"),
                    "status": bag.get("status"),
                    "onDisruptedFlight": on_disrupted,
                    "hasHandlingIssue": has_issue,
                }
            )

        recommendations: list[str] = []
        if any(b["flightStatus"] in ("CANCELLED", "DIVERTED") for b in impacted_bags):
            recommendations.append(
                "Quarantine and re-tag baggage assigned to CANCELLED/DIVERTED flights for rebooked itineraries."
            )
        if any(b["status"] in ("DELAYED", "LOST") for b in impacted_bags):
            recommendations.append(
                "Escalate DELAYED/LOST baggage tags to baggage tracing desk and confirm courier delivery window."
            )
        if any(b["baggageType"] in ("OVERSIZED", "SPECIAL") for b in impacted_bags):
            recommendations.append(
                "Flag OVERSIZED/SPECIAL items for manual ramp transfer during gate changes or tight turnarounds."
            )
        if impacted_bags and not recommendations:
            recommendations.append(
                f"Hold and monitor {len(impacted_bags)} baggage item(s) ({round(total_weight, 1)} kg) until revised departure clears."
            )
        if not impacted_bags:
            recommendations.append("No baggage items impacted by the selected disruption scope.")

        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "COMPLETED")
        output = {
            "agentId": agent_id,
            "agentName": "Baggage Agent",
            "totalBaggageRecords": len(baggage),
            "impactedCount": len(impacted_bags),
            "handlingIssuesCount": handling_issues,
            "totalImpactedWeightKg": round(total_weight, 1),
            "impactedBaggage": impacted_bags,
            "recommendations": recommendations,
            "summary": (
                f"Scanned {len(baggage)} baggage item(s): {len(impacted_bags)} impacted "
                f"({round(total_weight, 1)} kg total, {handling_issues} DELAYED/LOST)."
            ),
        }
        return {"baggageOutput": output, "executionOrder": order, "agentStatuses": statuses, "errors": errors}
    except Exception as exc:  # pragma: no cover
        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "FAILED", str(exc))
        return {
            "baggageOutput": {"agentId": agent_id, "agentName": "Baggage Agent", "error": str(exc), "impactedBaggage": [], "recommendations": []},
            "executionOrder": order,
            "agentStatuses": statuses,
            "errors": errors,
        }


# ---------------------------------------------------------------------------
# Subtask 3.2.3 — Crew Agent
# ---------------------------------------------------------------------------


def crew_agent(state: dict[str, Any]) -> dict[str, Any]:
    agent_id = "crew_agent"
    started_dt = datetime.now(timezone.utc)
    started_at = _now_iso()
    try:
        data = state.get("operationalData") or {}
        flight_out = state.get("flightDelayOutput") or {}
        disrupted_ids = set(flight_out.get("disruptedFlightIds") or [])
        flights_by_id = {f["id"]: f for f in (data.get("flights") or [])}
        crew_list = list(data.get("crew") or [])

        affected_crew: list[dict[str, Any]] = []
        conflicts: list[dict[str, Any]] = []
        standby_pool = [
            {
                "crewId": c["id"],
                "fullName": c.get("fullName"),
                "role": c.get("role"),
                "baseAirportId": c.get("baseAirportId"),
                "status": c.get("status"),
            }
            for c in crew_list
            if c.get("status") == "STANDBY" or (c.get("status") == "ACTIVE" and not c.get("assignedFlightId"))
        ]

        for member in crew_list:
            assigned_fid = member.get("assignedFlightId")
            on_disrupted = bool(assigned_fid and assigned_fid in disrupted_ids)
            status_conflict = bool(assigned_fid and member.get("status") in ("ON_LEAVE", "OFF_DUTY"))
            if not on_disrupted and not status_conflict:
                continue

            fl = flights_by_id.get(assigned_fid) if assigned_fid else None
            entry = {
                "crewId": member["id"],
                "employeeCode": member.get("employeeCode"),
                "fullName": member.get("fullName"),
                "role": member.get("role"),
                "baseAirportId": member.get("baseAirportId"),
                "status": member.get("status"),
                "assignedFlightId": assigned_fid,
                "assignedFlightNumber": fl.get("flightNumber") if fl else None,
                "flightStatus": fl.get("status") if fl else None,
                "issue": "UNAVAILABLE_CREW_ASSIGNED" if status_conflict else "ASSIGNED_TO_DISRUPTED_FLIGHT",
            }
            affected_crew.append(entry)
            if status_conflict:
                conflicts.append(
                    {
                        "crewId": member["id"],
                        "fullName": member.get("fullName"),
                        "flightId": assigned_fid,
                        "reason": f"Crew member status is {member.get('status')} while assigned to {assigned_fid}.",
                    }
                )

        recommendations: list[str] = []
        if conflicts:
            recommendations.append(
                f"Resolve {len(conflicts)} crew status conflict(s) immediately by assigning qualified STANDBY/ACTIVE crew."
            )
        if affected_crew:
            recommendations.append(
                f"Monitor flight-duty-time limits for {len(affected_crew)} crew member(s) tied to disrupted flights."
            )
        if standby_pool and affected_crew:
            sample = ", ".join(f"{c['fullName']} ({c['role']})" for c in standby_pool[:2])
            recommendations.append(f"Alert standby/unassigned reserve crew pool: {sample}.")
        elif affected_crew and not standby_pool:
            recommendations.append(
                "No STANDBY reserve crew found in current roster; coordinate cross-base crew positioning."
            )
        if not recommendations:
            recommendations.append("No crew disruptions or scheduling conflicts detected.")

        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "COMPLETED")
        output = {
            "agentId": agent_id,
            "agentName": "Crew Agent",
            "totalCrew": len(crew_list),
            "affectedCrewCount": len(affected_crew),
            "conflictsCount": len(conflicts),
            "standbyPoolCount": len(standby_pool),
            "affectedCrew": affected_crew,
            "conflicts": conflicts,
            "standbyPool": standby_pool,
            "recommendations": recommendations,
            "summary": (
                f"Reviewed {len(crew_list)} crew member(s): {len(affected_crew)} impacted, "
                f"{len(conflicts)} scheduling conflict(s), {len(standby_pool)} standby/unassigned."
            ),
        }
        return {"crewOutput": output, "executionOrder": order, "agentStatuses": statuses, "errors": errors}
    except Exception as exc:  # pragma: no cover
        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "FAILED", str(exc))
        return {
            "crewOutput": {"agentId": agent_id, "agentName": "Crew Agent", "error": str(exc), "affectedCrew": [], "conflicts": [], "recommendations": []},
            "executionOrder": order,
            "agentStatuses": statuses,
            "errors": errors,
        }


# ---------------------------------------------------------------------------
# Subtask 3.2.4 — Resolution Agent
# ---------------------------------------------------------------------------


def resolution_agent(state: dict[str, Any]) -> dict[str, Any]:
    agent_id = "resolution_agent"
    started_dt = datetime.now(timezone.utc)
    started_at = _now_iso()
    try:
        fl_out = state.get("flightDelayOutput") or {}
        pax_out = state.get("passengerOutput") or {}
        gate_out = state.get("gateOutput") or {}
        bag_out = state.get("baggageOutput") or {}
        crew_out = state.get("crewOutput") or {}

        conflicts_detected: list[str] = []
        # Cross-agent conflict detection
        cancelled_fids = {
            f["flightId"]
            for f in (fl_out.get("findings") or [])
            if f.get("status") in ("CANCELLED", "DIVERTED")
        }
        for g in (gate_out.get("affectedGates") or []):
            if g.get("assignedFlightId") in cancelled_fids:
                conflicts_detected.append(
                    f"Gate {g.get('gateCode')} remains assigned to {g.get('assignedFlightNumber')} despite CANCELLED/DIVERTED status."
                )
            if g.get("issue") == "UNAVAILABLE_WITH_FLIGHT" and not g.get("alternativeGates"):
                conflicts_detected.append(
                    f"Gate {g.get('gateCode')} is unavailable with an assigned flight and has zero AVAILABLE alternatives at {g.get('airportId')}."
                )
        for b in (bag_out.get("impactedBaggage") or []):
            if b.get("flightId") in cancelled_fids and b.get("status") in ("LOADED", "IN_TRANSIT"):
                conflicts_detected.append(
                    f"Baggage {b.get('tagNumber')} is marked {b.get('status')} on CANCELLED/DIVERTED flight {b.get('flightNumber')}."
                )
        for c in (crew_out.get("conflicts") or []):
            conflicts_detected.append(c.get("reason", "Crew scheduling conflict detected."))

        actions: list[dict[str, Any]] = []
        for idx, rec in enumerate(fl_out.get("recommendations") or []):
            if fl_out.get("disruptedCount", 0) > 0:
                actions.append(
                    {
                        "id": f"ACT-FLT-{idx + 1}",
                        "sourceAgent": "Flight Delay Agent",
                        "priority": "CRITICAL" if fl_out.get("highestSeverity") == "CRITICAL" else "HIGH",
                        "action": rec,
                        "status": "RECOMMENDED",
                    }
                )
        for idx, rec in enumerate(pax_out.get("recommendations") or []):
            if pax_out.get("impactedBookingsCount", 0) > 0:
                actions.append(
                    {
                        "id": f"ACT-PAX-{idx + 1}",
                        "sourceAgent": "Passenger Agent",
                        "priority": "CRITICAL" if any(p.get("impactLevel") == "CRITICAL" for p in (pax_out.get("impactedPassengers") or [])) else "HIGH",
                        "action": rec,
                        "status": "RECOMMENDED",
                    }
                )
        for idx, rec in enumerate(gate_out.get("recommendations") or []):
            if gate_out.get("affectedGatesCount", 0) > 0:
                actions.append(
                    {
                        "id": f"ACT-GTE-{idx + 1}",
                        "sourceAgent": "Gate Agent",
                        "priority": "HIGH",
                        "action": rec,
                        "status": "RECOMMENDED",
                    }
                )
        for idx, rec in enumerate(bag_out.get("recommendations") or []):
            if bag_out.get("impactedCount", 0) > 0:
                actions.append(
                    {
                        "id": f"ACT-BAG-{idx + 1}",
                        "sourceAgent": "Baggage Agent",
                        "priority": "HIGH" if bag_out.get("handlingIssuesCount", 0) > 0 else "MEDIUM",
                        "action": rec,
                        "status": "RECOMMENDED",
                    }
                )
        for idx, rec in enumerate(crew_out.get("recommendations") or []):
            if crew_out.get("affectedCrewCount", 0) > 0 or crew_out.get("conflictsCount", 0) > 0:
                actions.append(
                    {
                        "id": f"ACT-CRW-{idx + 1}",
                        "sourceAgent": "Crew Agent",
                        "priority": "CRITICAL" if crew_out.get("conflictsCount", 0) > 0 else "MEDIUM",
                        "action": rec,
                        "status": "RECOMMENDED",
                    }
                )

        actions.sort(key=lambda a: SEVERITY_RANK.get(a["priority"], 0), reverse=True)

        # Optional AI synthesis with automatic Groq fallback (never fabricated)
        gemini_synthesis = None
        gemini_status = "SKIPPED"
        inp = state.get("input") or {}
        if inp.get("useGeminiSummary"):
            if fl_out.get("findings"):
                top = fl_out["findings"][0]
                code, body = run_gemini_disruption_analysis(
                    {
                        "disruptionType": "TECHNICAL" if top.get("status") == "CANCELLED" else "AIR_TRAFFIC",
                        "severity": top.get("severity", "HIGH"),
                        "rootCause": f"Coordinated six-agent assessment for {len(fl_out['findings'])} disrupted flight(s)",
                        "description": (
                            f"Flights: {fl_out.get('summary')} "
                            f"Passengers: {pax_out.get('summary')} "
                            f"Gates: {gate_out.get('summary')} "
                            f"Baggage: {bag_out.get('summary')} "
                            f"Crew: {crew_out.get('summary')}"
                        )[:1100],
                        "delayDurationMinutes": top.get("departureDelayMinutes", 0),
                        "affectedFlights": [f.get("flightNumber") for f in fl_out.get("findings", [])[:6]],
                        "simulatePrimaryFailure": inp.get("simulatePrimaryFailure") is True,
                        "allowSimulatedFallback": True,
                    }
                )
                if code == 200:
                    gemini_status = "SIMULATED_FALLBACK" if body.get("mode") == "SIMULATED" else "COMPLETED"
                    gemini_synthesis = {
                        "provider": body.get("provider"),
                        "model": body.get("model"),
                        "mode": body.get("mode"),
                        "fallbackUsed": body.get("fallbackUsed"),
                        "primaryStatus": body.get("primaryStatus"),
                        "fallbackReason": body.get("fallbackReason"),
                        "attempts": body.get("attempts"),
                        **(body.get("analysis") or {}),
                    }
                else:
                    gemini_status = f"UNAVAILABLE_HTTP_{code}"
            elif not is_gemini_configured():
                gemini_status = "NOT_CONFIGURED"

        overall_priority = fl_out.get("highestSeverity", "LOW")
        if conflicts_detected and overall_priority in ("LOW", "MEDIUM"):
            overall_priority = "HIGH"

        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "COMPLETED")
        output = {
            "agentId": agent_id,
            "agentName": "Resolution Agent",
            "executionMode": "RECOMMENDATION_ONLY",
            "overallPriority": overall_priority,
            "affectedFlightIds": fl_out.get("disruptedFlightIds") or [],
            "impactSummary": {
                "disruptedFlights": fl_out.get("disruptedCount", 0),
                "impactedBookings": pax_out.get("impactedBookingsCount", 0),
                "affectedGates": gate_out.get("affectedGatesCount", 0),
                "impactedBaggage": bag_out.get("impactedCount", 0),
                "affectedCrew": crew_out.get("affectedCrewCount", 0),
                "conflictsDetected": len(conflicts_detected),
            },
            "conflictsDetected": conflicts_detected,
            "prioritizedActions": actions,
            "geminiSynthesisStatus": gemini_status,
            "geminiSynthesis": gemini_synthesis,
            "summary": (
                f"Coordinated recovery plan generated with {len(actions)} prioritized recommendation(s) "
                f"and {len(conflicts_detected)} cross-agent conflict(s). Actions are recommended only and have not been auto-executed."
            ),
        }
        return {
            "resolutionOutput": output,
            "executionOrder": order,
            "agentStatuses": statuses,
            "errors": errors,
            "status": "PARTIAL_FAILURE" if errors else "COMPLETED",
            "completedAt": _now_iso(),
        }
    except Exception as exc:  # pragma: no cover
        order, statuses, errors = _record_status(state, agent_id, started_at, started_dt, "FAILED", str(exc))
        return {
            "resolutionOutput": {"agentId": agent_id, "agentName": "Resolution Agent", "error": str(exc), "prioritizedActions": []},
            "executionOrder": order,
            "agentStatuses": statuses,
            "errors": errors,
            "status": "FAILED",
            "completedAt": _now_iso(),
        }
