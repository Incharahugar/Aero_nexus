"""Shared state TypedDict for the AeroNexus six-agent LangGraph pipeline (Subtask 3.2.5)."""

from __future__ import annotations

from typing import Any, TypedDict


class PipelineState(TypedDict, total=False):
    runId: str
    input: dict[str, Any]
    operationalData: dict[str, Any]
    executionOrder: list[str]
    agentStatuses: dict[str, dict[str, Any]]
    flightDelayOutput: dict[str, Any]
    passengerOutput: dict[str, Any]
    gateOutput: dict[str, Any]
    baggageOutput: dict[str, Any]
    crewOutput: dict[str, Any]
    resolutionOutput: dict[str, Any]
    errors: list[dict[str, Any]]
    status: str
    startedAt: str
    completedAt: str
