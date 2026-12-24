"""LangGraph sequential StateGraph orchestration for AeroNexus (Subtask 3.2.5)."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from langgraph.graph import END, START, StateGraph

from agents.nodes import (
    baggage_agent,
    crew_agent,
    flight_delay_agent,
    gate_agent,
    passenger_agent,
    resolution_agent,
)
from agents.state import PipelineState

PIPELINE_AGENT_ORDER = [
    "flight_delay_agent",
    "passenger_agent",
    "gate_agent",
    "baggage_agent",
    "crew_agent",
    "resolution_agent",
]


def build_six_agent_graph():
    """Compile the real LangGraph StateGraph executing all six agents sequentially."""
    builder = StateGraph(PipelineState)
    builder.add_node("flight_delay_agent", flight_delay_agent)
    builder.add_node("passenger_agent", passenger_agent)
    builder.add_node("gate_agent", gate_agent)
    builder.add_node("baggage_agent", baggage_agent)
    builder.add_node("crew_agent", crew_agent)
    builder.add_node("resolution_agent", resolution_agent)

    builder.add_edge(START, "flight_delay_agent")
    builder.add_edge("flight_delay_agent", "passenger_agent")
    builder.add_edge("passenger_agent", "gate_agent")
    builder.add_edge("gate_agent", "baggage_agent")
    builder.add_edge("baggage_agent", "crew_agent")
    builder.add_edge("crew_agent", "resolution_agent")
    builder.add_edge("resolution_agent", END)
    return builder.compile()


def run_six_agent_pipeline(
    operational_data: dict[str, Any],
    *,
    flight_id: str | None = None,
    disruption_id: str | None = None,
    use_gemini_summary: bool = False,
    simulate_primary_failure: bool = False,
) -> dict[str, Any]:
    """Execute the compiled LangGraph six-agent workflow and return a structured JSON result."""
    started_dt = datetime.now(timezone.utc)
    started_at = started_dt.isoformat().replace("+00:00", "Z")
    run_id = f"WF-{uuid.uuid4().hex[:8].upper()}"

    initial_state: PipelineState = {
        "runId": run_id,
        "input": {
            "flightId": flight_id,
            "disruptionId": disruption_id,
            "useGeminiSummary": bool(use_gemini_summary),
            "simulatePrimaryFailure": bool(simulate_primary_failure),
        },
        "operationalData": operational_data,
        "executionOrder": [],
        "agentStatuses": {},
        "errors": [],
        "status": "RUNNING",
        "startedAt": started_at,
    }

    graph = build_six_agent_graph()
    final_state = graph.invoke(initial_state)
    completed_at = final_state.get("completedAt") or datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
    duration_ms = max(0, int(round((datetime.now(timezone.utc) - started_dt).total_seconds() * 1000)))

    return {
        "runId": run_id,
        "engine": "langgraph-python",
        "backend": "flask",
        "status": final_state.get("status", "COMPLETED"),
        "input": initial_state["input"],
        "expectedOrder": PIPELINE_AGENT_ORDER,
        "executionOrder": final_state.get("executionOrder", []),
        "agentStatuses": final_state.get("agentStatuses", {}),
        "agentOutputs": {
            "flight_delay_agent": final_state.get("flightDelayOutput"),
            "passenger_agent": final_state.get("passengerOutput"),
            "gate_agent": final_state.get("gateOutput"),
            "baggage_agent": final_state.get("baggageOutput"),
            "crew_agent": final_state.get("crewOutput"),
            "resolution_agent": final_state.get("resolutionOutput"),
        },
        "finalRecommendation": final_state.get("resolutionOutput"),
        "errors": final_state.get("errors", []),
        "startedAt": started_at,
        "completedAt": completed_at,
        "durationMs": duration_ms,
    }
