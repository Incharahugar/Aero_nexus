"""Server-side Gemini AI disruption analysis with automatic Groq model fallback (Subtask 3.3.1)."""

from __future__ import annotations

import json
import logging
import os
import re
import time
from datetime import datetime, timezone
from typing import Any

import requests
from flask import Blueprint, jsonify

from auth import csrf_protect, login_required
from models import DisruptionSeverity, DisruptionType
from routes.validation import json_error, parse_enum, parse_int_range, parse_string, require_json_object

logger = logging.getLogger(__name__)

ai_bp = Blueprint("ai", __name__, url_prefix="/api/ai")

GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
GEMINI_MODEL = "gemini-helium"
GROQ_CHAT_COMPLETIONS_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile"

_LAST_AI_EXECUTION: dict[str, Any] | None = None

ANALYSIS_RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "properties": {
        "executiveSummary": {
            "type": "string",
            "description": "Concise 2-3 sentence operational summary of the disruption and key priorities.",
        },
        "riskLevel": {
            "type": "string",
            "enum": ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
        },
        "operationalImpact": {
            "type": "string",
            "description": "Expected impact on gates, crew rotations, passenger connections, and baggage.",
        },
        "passengerCommunicationTip": {
            "type": "string",
            "description": "Short, clear message guidance for passenger updates.",
        },
        "recommendedActions": {
            "type": "array",
            "minItems": 2,
            "maxItems": 4,
            "items": {
                "type": "object",
                "properties": {
                    "recoveryStrategy": {"type": "string"},
                    "actionDescription": {"type": "string"},
                    "assignedTeam": {"type": "string"},
                    "priority": {
                        "type": "string",
                        "enum": ["LOW", "MEDIUM", "HIGH", "CRITICAL"],
                    },
                    "estimatedRecoveryTime": {"type": "string"},
                },
                "required": [
                    "recoveryStrategy",
                    "actionDescription",
                    "assignedTeam",
                    "priority",
                    "estimatedRecoveryTime",
                ],
                "additionalProperties": False,
            },
        },
    },
    "required": [
        "executiveSummary",
        "riskLevel",
        "operationalImpact",
        "passengerCommunicationTip",
        "recommendedActions",
    ],
    "additionalProperties": False,
}

SYSTEM_INSTRUCTION = (
    "You are an experienced airport operations recovery advisor for AeroNexus. "
    "Analyze the provided flight disruption record and produce realistic, concise, actionable "
    "recovery recommendations tailored to the disruption type, severity, delay duration, and "
    "affected flights. Return strictly valid JSON matching the requested schema: "
    '{ "executiveSummary": string, "riskLevel": "LOW"|"MEDIUM"|"HIGH"|"CRITICAL", '
    '"operationalImpact": string, "passengerCommunicationTip": string, '
    '"recommendedActions": [{ "recoveryStrategy": string, "actionDescription": string, '
    '"assignedTeam": string, "priority": "LOW"|"MEDIUM"|"HIGH"|"CRITICAL", "estimatedRecoveryTime": string }] }.'
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _read_timeout(env_name: str, default_seconds: int) -> int:
    raw = (os.getenv(env_name) or "").strip()
    try:
        val = int(raw)
        return max(3, min(val, 120))
    except ValueError:
        return default_seconds


def is_gemini_configured() -> bool:
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    return bool(api_key and not api_key.startswith("MY_GEMINI"))


def get_groq_model() -> str:
    return (os.getenv("GROQ_MODEL") or DEFAULT_GROQ_MODEL).strip() or DEFAULT_GROQ_MODEL


def is_groq_configured() -> bool:
    api_key = (os.getenv("GROQ_API_KEY") or "").strip()
    return bool(api_key and not api_key.startswith("MY_GROQ") and not api_key.startswith("your_groq"))


def get_ai_provider_status() -> dict[str, Any]:
    groq_ok = is_groq_configured()
    return {
        "ok": True,
        "backend": "flask",
        "fallbackOrder": ["gemini", "groq"],
        "primary": {
            "id": "gemini",
            "label": "Google Gemini (Primary)",
            "model": GEMINI_MODEL,
            "configured": is_gemini_configured(),
            "timeoutMs": _read_timeout("GEMINI_TIMEOUT_SECONDS", 25) * 1000,
        },
        "fallback": {
            "id": "groq",
            "label": "Groq Cloud (Fallback)",
            "model": get_groq_model(),
            "configured": groq_ok,
            "timeoutMs": _read_timeout("GROQ_TIMEOUT_SECONDS", 20) * 1000,
            "missingEnvVars": [] if groq_ok else ["GROQ_API_KEY"],
        },
        "simulatedTestModeAvailable": True,
        "lastExecution": _LAST_AI_EXECUTION,
    }


def _extract_interaction_text(data: dict[str, Any]) -> str | None:
    """Extract the model's final text output from a Gemini Interactions API response."""
    if isinstance(data.get("output_text"), str) and data["output_text"].strip():
        return data["output_text"].strip()

    outputs = data.get("outputs")
    if isinstance(outputs, list):
        chunks: list[str] = []
        for item in outputs:
            if not isinstance(item, dict):
                continue
            if item.get("type") == "text" and isinstance(item.get("text"), str):
                chunks.append(item["text"])
        if chunks:
            return "\n".join(chunks).strip()

    return None


def _normalize_analysis(parsed: Any, default_severity: str) -> dict[str, Any]:
    if not isinstance(parsed, dict):
        raise ValueError("AI service returned an unexpected response structure.")
    valid_levels = {"LOW", "MEDIUM", "HIGH", "CRITICAL"}
    exec_summary = str(parsed.get("executiveSummary") or "").strip()
    if not exec_summary:
        raise ValueError("AI response is missing executiveSummary.")
    risk = str(parsed.get("riskLevel") or default_severity).strip().upper()
    if risk not in valid_levels:
        risk = default_severity if default_severity in valid_levels else "HIGH"
    raw_actions = parsed.get("recommendedActions") or []
    actions: list[dict[str, str]] = []
    if isinstance(raw_actions, list):
        for item in raw_actions[:4]:
            if not isinstance(item, dict):
                continue
            prio = str(item.get("priority") or risk).strip().upper()
            if prio not in valid_levels:
                prio = risk
            actions.append(
                {
                    "recoveryStrategy": str(item.get("recoveryStrategy") or "Operational Mitigation").strip()[:140],
                    "actionDescription": str(item.get("actionDescription") or "Coordinate recovery action.").strip()[:900],
                    "assignedTeam": str(item.get("assignedTeam") or "Airport Operations Control").strip()[:120],
                    "priority": prio,
                    "estimatedRecoveryTime": str(item.get("estimatedRecoveryTime") or "30-60 min").strip()[:60],
                }
            )
    if not actions:
        raise ValueError("AI response did not include recommendedActions.")
    return {
        "executiveSummary": exec_summary,
        "riskLevel": risk,
        "operationalImpact": str(parsed.get("operationalImpact") or "Potential knock-on impact to gates, crew, passengers, and baggage.").strip(),
        "passengerCommunicationTip": str(parsed.get("passengerCommunicationTip") or "Issue concise updates with revised departure estimates and rebooking links.").strip(),
        "recommendedActions": actions,
    }


def _build_prompt(
    disruption_id: str,
    dtype_val: str,
    severity_val: str,
    delay_minutes: int | None,
    affected_flights: list[str],
    root_cause: str,
    description: str,
) -> str:
    return "\n".join(
        [
            "Analyze this airport flight disruption and suggest recovery actions:",
            f"- Disruption ID: {disruption_id or 'N/A'}",
            f"- Type: {dtype_val}",
            f"- Severity: {severity_val}",
            f"- Delay Duration (minutes): {delay_minutes if delay_minutes is not None else 'Unknown'}",
            f"- Affected Flights: {', '.join(affected_flights) if affected_flights else 'None specified'}",
            f"- Root Cause: {root_cause}",
            f"- Operational Description: {description}",
        ]
    )


def _call_gemini_primary(user_prompt: str, severity_val: str) -> dict[str, Any]:
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    timeout_s = _read_timeout("GEMINI_TIMEOUT_SECONDS", 25)
    upstream = requests.post(
        GEMINI_INTERACTIONS_URL,
        headers={
            "Content-Type": "application/json",
            "x-goog-api-key": api_key,
            "User-Agent": "aistudio-build",
        },
        json={
            "model": GEMINI_MODEL,
            "system_instruction": SYSTEM_INSTRUCTION,
            "input": user_prompt,
            "store": False,
            "response_format": {
                "type": "text",
                "mime_type": "application/json",
                "schema": ANALYSIS_RESPONSE_SCHEMA,
            },
        },
        timeout=timeout_s,
    )
    if upstream.status_code == 429:
        raise RuntimeError("Primary Gemini provider hit rate limit (HTTP 429).")
    if upstream.status_code >= 400:
        raise RuntimeError(f"Primary Gemini API returned HTTP {upstream.status_code}.")
    raw_json = upstream.json()
    text_output = _extract_interaction_text(raw_json)
    if not text_output:
        raise ValueError("Gemini returned an empty response.")
    return _normalize_analysis(json.loads(text_output), severity_val)


def _call_groq_fallback(user_prompt: str, severity_val: str) -> tuple[str, dict[str, Any]]:
    api_key = (os.getenv("GROQ_API_KEY") or "").strip()
    model = get_groq_model()
    timeout_s = _read_timeout("GROQ_TIMEOUT_SECONDS", 20)
    upstream = requests.post(
        GROQ_CHAT_COMPLETIONS_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        json={
            "model": model,
            "temperature": 0.2,
            "response_format": {"type": "json_object"},
            "messages": [
                {"role": "system", "content": SYSTEM_INSTRUCTION},
                {"role": "user", "content": user_prompt},
            ],
        },
        timeout=timeout_s,
    )
    if upstream.status_code >= 400:
        raise RuntimeError(f"Groq API returned HTTP {upstream.status_code}.")
    data = upstream.json()
    content = (((data.get("choices") or [{}])[0]).get("message") or {}).get("content", "").strip()
    if not content:
        raise ValueError("Groq API returned an empty completion.")
    cleaned = re.sub(r"^```(?:json)?\s*", "", content, flags=re.IGNORECASE)
    cleaned = re.sub(r"\s*```$", "", cleaned)
    return model, _normalize_analysis(json.loads(cleaned), severity_val)


def _build_simulated_fallback(
    dtype_val: str,
    severity_val: str,
    root_cause: str,
    delay_minutes: int | None,
    affected_flights: list[str],
) -> dict[str, Any]:
    flights_label = ", ".join(affected_flights) if affected_flights else "the affected flight scope"
    delay_label = f"{delay_minutes}-minute delay" if delay_minutes is not None else "schedule disruption"
    priority = "MEDIUM" if severity_val == "LOW" else severity_val
    return {
        "executiveSummary": (
            f"[SIMULATED FALLBACK — GROQ_API_KEY not configured] Deterministic recovery assessment "
            f"generated for {dtype_val} ({delay_label}) impacting {flights_label}. "
            f"Root cause: {root_cause}. Configure GROQ_API_KEY in backend/.env for live Groq responses."
        ),
        "riskLevel": severity_val,
        "operationalImpact": f"Possible knock-on disruption across gates, passenger connections, baggage transfers, and crew duty limits for {flights_label}.",
        "passengerCommunicationTip": "Send passengers their updated departure estimate, QR check-in reminder, and secure rebooking link if the delay continues.",
        "recommendedActions": [
            {
                "recoveryStrategy": "Stabilize Gate & Turnaround Allocation",
                "actionDescription": f"Confirm alternate gate availability and turnaround crew readiness for {flights_label} to prevent secondary congestion.",
                "assignedTeam": "Airport Operations Control",
                "priority": priority,
                "estimatedRecoveryTime": "20-40 min",
            },
            {
                "recoveryStrategy": "Proactive Passenger Rebooking & WhatsApp Alerts",
                "actionDescription": "Notify impacted passengers via WhatsApp/SMS with current status and passenger-specific rebooking links.",
                "assignedTeam": "Passenger Care & Comms",
                "priority": "CRITICAL" if severity_val == "CRITICAL" else "HIGH",
                "estimatedRecoveryTime": "15-30 min",
            },
            {
                "recoveryStrategy": "Baggage Hold & Crew Duty Check",
                "actionDescription": "Verify baggage routing tags for delayed or cancelled departures and place reserve standby crew on alert.",
                "assignedTeam": "Ramp & Crew Dispatch",
                "priority": "MEDIUM",
                "estimatedRecoveryTime": "30-60 min",
            },
        ],
    }


def run_gemini_disruption_analysis(payload: dict[str, Any]) -> tuple[int, dict[str, Any]]:
    """Run primary Gemini disruption analysis with automatic Groq fallback and explicit simulation support."""
    global _LAST_AI_EXECUTION

    dtype, e = parse_enum(payload.get("disruptionType"), DisruptionType, "disruptionType")
    if e:
        return 400, {"ok": False, "code": "VALIDATION_ERROR", "error": e}
    severity, e = parse_enum(payload.get("severity"), DisruptionSeverity, "severity")
    if e:
        return 400, {"ok": False, "code": "VALIDATION_ERROR", "error": e}
    root_cause, e = parse_string(payload.get("rootCause"), "rootCause", min_len=3, max_len=200)
    if e:
        return 400, {"ok": False, "code": "VALIDATION_ERROR", "error": e}
    description, e = parse_string(payload.get("description"), "description", min_len=5, max_len=1200)
    if e:
        return 400, {"ok": False, "code": "VALIDATION_ERROR", "error": e}

    delay_minutes = None
    if payload.get("delayDurationMinutes") is not None:
        delay_minutes, e = parse_int_range(
            payload.get("delayDurationMinutes"),
            "delayDurationMinutes",
            min_value=0,
            max_value=10080,
        )
        if e:
            return 400, {"ok": False, "code": "VALIDATION_ERROR", "error": e}

    raw_flights = payload.get("affectedFlights") or []
    affected_flights: list[str] = []
    if isinstance(raw_flights, list):
        for item in raw_flights[:12]:
            if isinstance(item, str) and item.strip():
                affected_flights.append(item.strip()[:80])

    disruption_id = str(payload.get("disruptionId") or "").strip()[:40]
    simulate_primary_failure = payload.get("simulatePrimaryFailure") is True
    allow_simulated = payload.get("allowSimulatedFallback") is not False

    user_prompt = _build_prompt(
        disruption_id,
        dtype.value,
        severity.value,
        delay_minutes,
        affected_flights,
        root_cause,
        description,
    )

    attempts: list[dict[str, Any]] = []
    primary_status = "SUCCESS"
    primary_error: str | None = None

    # Step 1: Primary Gemini provider
    t0 = time.monotonic()
    if simulate_primary_failure:
        primary_status = "SIMULATED_FAILURE"
        primary_error = "Simulated primary Gemini outage requested for fallback testing."
        attempts.append(
            {
                "provider": "gemini",
                "model": GEMINI_MODEL,
                "status": primary_status,
                "durationMs": 0,
                "error": primary_error,
            }
        )
        logger.info("Simulated Gemini primary failure; switching to Groq fallback.")
    elif not is_gemini_configured():
        primary_status = "NOT_CONFIGURED"
        primary_error = "GEMINI_API_KEY is not configured in backend/.env."
        attempts.append(
            {
                "provider": "gemini",
                "model": GEMINI_MODEL,
                "status": primary_status,
                "durationMs": 0,
                "error": primary_error,
            }
        )
        logger.warning("Gemini not configured; switching to Groq fallback.")
    else:
        try:
            analysis = _call_gemini_primary(user_prompt, severity.value)
            dur = max(0, int((time.monotonic() - t0) * 1000))
            attempts.append(
                {
                    "provider": "gemini",
                    "model": GEMINI_MODEL,
                    "status": "SUCCESS",
                    "durationMs": dur,
                }
            )
            _LAST_AI_EXECUTION = {
                "provider": "gemini",
                "model": GEMINI_MODEL,
                "mode": "LIVE",
                "fallbackUsed": False,
                "primaryStatus": "SUCCESS",
                "fallbackReason": None,
                "timestamp": _now_iso(),
            }
            return 200, {
                "ok": True,
                "provider": "gemini",
                "model": GEMINI_MODEL,
                "backend": "flask",
                "mode": "LIVE",
                "fallbackUsed": False,
                "primaryStatus": "SUCCESS",
                "primaryError": None,
                "fallbackReason": None,
                "attempts": attempts,
                "analysis": analysis,
            }
        except requests.Timeout:
            primary_status = "TIMEOUT"
            primary_error = "Primary Gemini request timed out."
        except Exception as exc:
            primary_status = "FAILED"
            primary_error = f"Primary Gemini request failed ({type(exc).__name__})."
        dur = max(0, int((time.monotonic() - t0) * 1000))
        attempts.append(
            {
                "provider": "gemini",
                "model": GEMINI_MODEL,
                "status": primary_status,
                "durationMs": dur,
                "error": primary_error,
            }
        )
        logger.warning("Gemini primary failed (%s); switching to Groq fallback.", primary_status)

    # Step 2: Automatic Groq Cloud fallback
    t1 = time.monotonic()
    groq_model = get_groq_model()
    if not is_groq_configured():
        attempts.append(
            {
                "provider": "groq",
                "model": groq_model,
                "status": "NOT_CONFIGURED",
                "durationMs": 0,
                "error": "GROQ_API_KEY is not configured in backend/.env.",
            }
        )
    else:
        try:
            used_model, analysis = _call_groq_fallback(user_prompt, severity.value)
            dur = max(0, int((time.monotonic() - t1) * 1000))
            attempts.append(
                {
                    "provider": "groq",
                    "model": used_model,
                    "status": "SUCCESS",
                    "durationMs": dur,
                }
            )
            fallback_reason = primary_error or "Primary Gemini provider unavailable."
            _LAST_AI_EXECUTION = {
                "provider": "groq",
                "model": used_model,
                "mode": "LIVE",
                "fallbackUsed": True,
                "primaryStatus": primary_status,
                "fallbackReason": fallback_reason,
                "timestamp": _now_iso(),
            }
            return 200, {
                "ok": True,
                "provider": "groq",
                "model": used_model,
                "backend": "flask",
                "mode": "LIVE",
                "fallbackUsed": True,
                "primaryStatus": primary_status,
                "primaryError": primary_error,
                "fallbackReason": fallback_reason,
                "attempts": attempts,
                "analysis": analysis,
            }
        except requests.Timeout:
            err_msg = "Groq fallback request timed out."
            attempts.append(
                {
                    "provider": "groq",
                    "model": groq_model,
                    "status": "TIMEOUT",
                    "durationMs": max(0, int((time.monotonic() - t1) * 1000)),
                    "error": err_msg,
                }
            )
        except Exception as exc:
            err_msg = f"Groq fallback failed ({type(exc).__name__})."
            attempts.append(
                {
                    "provider": "groq",
                    "model": groq_model,
                    "status": "FAILED",
                    "durationMs": max(0, int((time.monotonic() - t1) * 1000)),
                    "error": err_msg,
                }
            )
        logger.error("Groq fallback could not complete: %s", err_msg)

    # Step 3: Safe, explicitly labelled simulated fallback (never pretends live provider succeeded)
    if allow_simulated:
        fallback_reason = (
            f"{primary_error or 'Primary Gemini unavailable.'} GROQ_API_KEY is not configured; returned clearly labelled simulated fallback output."
            if not is_groq_configured()
            else f"{primary_error or 'Primary Gemini unavailable.'} Groq fallback also failed; returned clearly labelled simulated fallback output."
        )
        attempts.append(
            {
                "provider": "simulated_fallback",
                "model": "deterministic-test-fallback-v1",
                "status": "SIMULATED_SUCCESS",
                "durationMs": 1,
            }
        )
        _LAST_AI_EXECUTION = {
            "provider": "simulated_fallback",
            "model": "deterministic-test-fallback-v1",
            "mode": "SIMULATED",
            "fallbackUsed": True,
            "primaryStatus": primary_status,
            "fallbackReason": fallback_reason,
            "timestamp": _now_iso(),
        }
        return 200, {
            "ok": True,
            "provider": "simulated_fallback",
            "model": "deterministic-test-fallback-v1",
            "backend": "flask",
            "mode": "SIMULATED",
            "fallbackUsed": True,
            "primaryStatus": primary_status,
            "primaryError": primary_error,
            "fallbackReason": fallback_reason,
            "attempts": attempts,
            "analysis": _build_simulated_fallback(
                dtype.value,
                severity.value,
                root_cause,
                delay_minutes,
                affected_flights,
            ),
        }

    return 502, {
        "ok": False,
        "code": "AI_ALL_PROVIDERS_FAILED",
        "error": "Both primary Gemini and Groq fallback providers are unavailable.",
        "attempts": attempts,
    }


@ai_bp.get("/providers")
@login_required
def ai_providers_status():
    return jsonify(get_ai_provider_status()), 200


@ai_bp.post("/analyze-disruption")
@login_required
@csrf_protect
def analyze_disruption():
    payload, err = require_json_object()
    if err:
        return err
    status_code, body = run_gemini_disruption_analysis(payload)
    if status_code >= 400:
        return json_error(status_code, str(body.get("code", "AI_ERROR")), str(body.get("error", "AI request failed.")))
    return jsonify(body), status_code
