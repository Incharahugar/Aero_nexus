"""Flask REST blueprint for the Milestone 3.2 six-agent LangGraph pipeline."""

from __future__ import annotations

import logging
from collections import OrderedDict
from typing import Any

from flask import Blueprint, jsonify, request

from agents.pipeline import PIPELINE_AGENT_ORDER, run_six_agent_pipeline
from auth import csrf_protect, roles_required
from extensions import db
from models import (
    Airport,
    Baggage,
    Booking,
    Crew,
    DetectionThreshold,
    Disruption,
    Flight,
    Gate,
    Passenger,
    RecoveryPlan,
    UserRole,
)
from routes.validation import json_error, parse_id

logger = logging.getLogger(__name__)
pipeline_bp = Blueprint("pipeline", __name__, url_prefix="/api/pipeline")

MAX_STORED_RUNS = 25
_PIPELINE_RUNS: OrderedDict[str, dict[str, Any]] = OrderedDict()


def _store_run(run: dict[str, Any]) -> None:
    _PIPELINE_RUNS[run["runId"]] = run
    _PIPELINE_RUNS.move_to_end(run["runId"])
    while len(_PIPELINE_RUNS) > MAX_STORED_RUNS:
        _PIPELINE_RUNS.popitem(last=False)


def get_pipeline_run_metrics(
    date_from: Any = None,
    date_to: Any = None,
) -> dict[str, int]:
    from datetime import datetime, timezone

    durations: list[int] = []
    for run in _PIPELINE_RUNS.values():
        started_raw = run.get("startedAt")
        if started_raw and (date_from is not None or date_to is not None):
            try:
                dt = datetime.fromisoformat(str(started_raw).replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                if date_from is not None and dt < date_from:
                    continue
                if date_to is not None and dt > date_to:
                    continue
            except ValueError:
                pass
        durations.append(int(run.get("durationMs") or 0))
    count = len(durations)
    avg = int(round(sum(durations) / count)) if count > 0 else 0
    return {"pipelineRunsCount": count, "avgPipelineDurationMs": avg}


def _load_operational_snapshot() -> dict[str, Any]:
    threshold_row = db.session.get(DetectionThreshold, 1)
    thresholds = (
        threshold_row.to_dict()
        if threshold_row is not None
        else {
            "delayThresholdMinutes": 15,
            "significantDelayThresholdMinutes": 30,
            "majorDelayThresholdMinutes": 60,
        }
    )
    return {
        "airports": [r.to_dict() for r in db.session.query(Airport).all()],
        "flights": [r.to_dict() for r in db.session.query(Flight).all()],
        "passengers": [r.to_dict() for r in db.session.query(Passenger).all()],
        "bookings": [r.to_dict() for r in db.session.query(Booking).all()],
        "gates": [r.to_dict() for r in db.session.query(Gate).all()],
        "baggage": [r.to_dict() for r in db.session.query(Baggage).all()],
        "crew": [r.to_dict() for r in db.session.query(Crew).all()],
        "disruptions": [r.to_dict() for r in db.session.query(Disruption).all()],
        "recoveryPlans": [r.to_dict() for r in db.session.query(RecoveryPlan).all()],
        "thresholds": thresholds,
    }


@pipeline_bp.get("/runs")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def list_pipeline_runs():
    runs = list(reversed(_PIPELINE_RUNS.values()))
    return jsonify(
        {
            "ok": True,
            "engine": "langgraph-python",
            "expectedOrder": PIPELINE_AGENT_ORDER,
            "items": [
                {
                    "runId": r["runId"],
                    "status": r["status"],
                    "input": r["input"],
                    "executionOrder": r["executionOrder"],
                    "overallPriority": (r.get("finalRecommendation") or {}).get("overallPriority"),
                    "startedAt": r["startedAt"],
                    "completedAt": r["completedAt"],
                    "durationMs": r["durationMs"],
                }
                for r in runs
            ],
        }
    )


@pipeline_bp.post("/run")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def start_pipeline_run():
    raw = request.get_json(silent=True)
    if raw is None:
        body: dict[str, Any] = {}
    elif isinstance(raw, dict):
        body = raw
    else:
        return json_error(400, "INVALID_JSON", "Request body must be a JSON object.")

    flight_id = None
    if body.get("flightId") is not None and str(body.get("flightId")).strip():
        flight_id, e = parse_id(body.get("flightId"), "flightId")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        if db.session.get(Flight, flight_id) is None:
            return json_error(404, "NOT_FOUND", f"Flight '{flight_id}' not found.")

    disruption_id = None
    if body.get("disruptionId") is not None and str(body.get("disruptionId")).strip():
        disruption_id, e = parse_id(body.get("disruptionId"), "disruptionId")
        if e:
            return json_error(400, "VALIDATION_ERROR", e)
        if db.session.get(Disruption, disruption_id) is None:
            return json_error(404, "NOT_FOUND", f"Disruption '{disruption_id}' not found.")

    use_gemini = bool(body.get("useGeminiSummary") is True)
    simulate_primary_failure = bool(body.get("simulatePrimaryFailure") is True)
    snapshot = _load_operational_snapshot()

    try:
        run = run_six_agent_pipeline(
            snapshot,
            flight_id=flight_id,
            disruption_id=disruption_id,
            use_gemini_summary=use_gemini,
            simulate_primary_failure=simulate_primary_failure,
        )
    except Exception:
        logger.exception("Six-agent LangGraph pipeline execution failed.")
        return json_error(500, "PIPELINE_ERROR", "LangGraph pipeline failed to execute.")

    _store_run(run)
    return jsonify({"ok": True, "run": run}), 200


@pipeline_bp.get("/runs/<string:run_id>")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def get_pipeline_run(run_id: str):
    run = _PIPELINE_RUNS.get(run_id.strip().upper())
    if run is None:
        return json_error(404, "NOT_FOUND", f"Pipeline run '{run_id}' not found.")
    return jsonify({"ok": True, "run": run})


@pipeline_bp.get("/runs/<string:run_id>/agents/<string:agent_id>")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def get_pipeline_agent_output(run_id: str, agent_id: str):
    run = _PIPELINE_RUNS.get(run_id.strip().upper())
    if run is None:
        return json_error(404, "NOT_FOUND", f"Pipeline run '{run_id}' not found.")
    aid = agent_id.strip().lower()
    if aid not in PIPELINE_AGENT_ORDER:
        return json_error(
            400,
            "VALIDATION_ERROR",
            f"agentId must be one of: {', '.join(PIPELINE_AGENT_ORDER)}.",
        )
    return jsonify(
        {
            "ok": True,
            "runId": run["runId"],
            "agentId": aid,
            "executionStatus": (run.get("agentStatuses") or {}).get(aid),
            "output": (run.get("agentOutputs") or {}).get(aid),
        }
    )


@pipeline_bp.get("/runs/<string:run_id>/recommendation")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def get_pipeline_recommendation(run_id: str):
    run = _PIPELINE_RUNS.get(run_id.strip().upper())
    if run is None:
        return json_error(404, "NOT_FOUND", f"Pipeline run '{run_id}' not found.")
    return jsonify(
        {
            "ok": True,
            "runId": run["runId"],
            "status": run["status"],
            "executionOrder": run["executionOrder"],
            "recommendation": run.get("finalRecommendation"),
        }
    )
