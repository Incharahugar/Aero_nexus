"""Milestone 3.3 Flask blueprints: Twilio WhatsApp, QR check-in, and passenger rebooking links."""

from __future__ import annotations

import base64
import hashlib
import hmac
import io
import json
import logging
import os
import re
import secrets
import time
from datetime import datetime, timedelta, timezone
from typing import Any

import requests
from flask import Blueprint, current_app, jsonify, request

from auth import csrf_protect, roles_required
from extensions import db
from models import (
    Airport,
    Booking,
    BookingStatus,
    Disruption,
    DisruptionStatus,
    Flight,
    FlightStatus,
    Notification,
    NotificationCategory,
    NotificationSeverity,
    NotificationStatus,
    Passenger,
    PassengerToken,
    TravelStatus,
    UserRole,
    WhatsAppMessage,
)
from routes.validation import json_error, require_json_object

logger = logging.getLogger(__name__)

comms_bp = Blueprint("communications", __name__, url_prefix="/api/communications")
bookings_comms_bp = Blueprint("bookings_comms", __name__, url_prefix="/api/bookings")
checkin_bp = Blueprint("checkin", __name__, url_prefix="/api/checkin")
rebooking_bp = Blueprint("rebooking", __name__, url_prefix="/api/rebooking")

VALID_WHATSAPP_EVENTS = {
    "FLIGHT_DELAY",
    "FLIGHT_CANCELLATION",
    "DISRUPTION_ALERT",
    "RECOVERY_PLAN",
    "REBOOKING_UPDATE",
}

_E164_RE = re.compile(r"^\+[1-9]\d{7,14}$")
_SEAT_RE = re.compile(r"^[0-9]{1,2}[A-F]$", re.IGNORECASE)


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _short_id(prefix: str) -> str:
    return f"{prefix}-{secrets.token_hex(4).upper()}"


def _token_secret() -> bytes:
    env_secret = (os.getenv("PASSENGER_TOKEN_SECRET") or "").strip()
    if env_secret and len(env_secret) >= 16:
        return env_secret.encode("utf-8")
    return str(current_app.config.get("SECRET_KEY") or "fallback-dev-only-key").encode("utf-8")


def _public_base_url() -> str:
    cfg = str(current_app.config.get("PASSENGER_PUBLIC_APP_URL") or "").strip().rstrip("/")
    if cfg:
        return cfg
    return request.host_url.rstrip("/")


_PLACEHOLDER_MARKERS = ("your_", "replace_with", "change_me", "example_")
_TWILIO_AC_SID_RE = re.compile(r"^AC[0-9a-fA-F]{32}$")
_TWILIO_SK_SID_RE = re.compile(r"^SK[0-9a-fA-F]{32}$")
_TWILIO_HX_SID_RE = re.compile(r"^HX[0-9a-fA-F]{32}$")
_TWILIO_TOKEN_RE = re.compile(r"^[0-9a-fA-F]{32}$")
VALID_WHATSAPP_SEND_MODES = ("auto", "template", "body")
_CONTENT_TEMPLATE_CACHE: dict[str, tuple[list[str], float]] = {}
_CONTENT_TEMPLATE_CACHE_TTL_S = 300.0


def _is_placeholder_value(val: str) -> bool:
    lower = val.strip().lower()
    if not lower:
        return True
    return any(marker in lower for marker in _PLACEHOLDER_MARKERS)


def _is_wrapped_in_quotes(raw: str) -> bool:
    t = raw.strip()
    return len(t) >= 2 and ((t[0] == '"' and t[-1] == '"') or (t[0] == "'" and t[-1] == "'"))


def _twilio_config() -> dict[str, Any]:
    raw_sid = os.getenv("TWILIO_ACCOUNT_SID") or ""
    raw_tok = os.getenv("TWILIO_AUTH_TOKEN") or ""
    raw_sender = os.getenv("TWILIO_WHATSAPP_FROM") or ""
    raw_content_sid = os.getenv("TWILIO_CONTENT_SID") or ""

    sid = raw_sid.strip()
    tok = raw_tok.strip()
    sender = raw_sender.strip()
    content_sid = raw_content_sid.strip()
    timeout_s = int(current_app.config.get("TWILIO_TIMEOUT_SECONDS", 12))

    missing: list[str] = []
    if not sid or _is_placeholder_value(sid):
        missing.append("TWILIO_ACCOUNT_SID")
    if not tok or _is_placeholder_value(tok):
        missing.append("TWILIO_AUTH_TOKEN")
    if not sender or _is_placeholder_value(sender):
        missing.append("TWILIO_WHATSAPP_FROM")

    config_issues: list[str] = []
    sid_format_valid = False
    if sid and not _is_placeholder_value(sid):
        if _is_wrapped_in_quotes(raw_sid):
            config_issues.append("TWILIO_ACCOUNT_SID appears wrapped in quotes. Remove surrounding quotes.")
        elif re.search(r"\s", sid):
            config_issues.append("TWILIO_ACCOUNT_SID contains whitespace.")
        elif _TWILIO_SK_SID_RE.match(sid):
            config_issues.append(
                "TWILIO_ACCOUNT_SID looks like an API Key SID (starts with SK). Use your Account SID (starts with AC) with your primary Auth Token."
            )
        elif _TWILIO_AC_SID_RE.match(sid):
            sid_format_valid = True
        else:
            config_issues.append("TWILIO_ACCOUNT_SID must start with AC followed by 32 hexadecimal characters.")

    token_format_valid = False
    if tok and not _is_placeholder_value(tok):
        if _is_wrapped_in_quotes(raw_tok):
            config_issues.append("TWILIO_AUTH_TOKEN appears wrapped in quotes. Remove surrounding quotes.")
        elif re.search(r"\s", tok):
            config_issues.append("TWILIO_AUTH_TOKEN contains whitespace.")
        elif re.match(r"^[0-9a-zA-Z_\-]{16,64}$", tok):
            token_format_valid = True
            if not _TWILIO_TOKEN_RE.match(tok):
                config_issues.append(
                    "TWILIO_AUTH_TOKEN is typically 32 hexadecimal characters (0-9, a-f) in the Twilio Console. If verification fails, ensure you copied the primary Auth Token, not an API Key Secret."
                )
        else:
            config_issues.append(
                "TWILIO_AUTH_TOKEN must be a 32-character Auth Token without spaces or special characters."
            )

    sender_format_valid = False
    normalized_from = ""
    if sender and not _is_placeholder_value(sender):
        if _is_wrapped_in_quotes(raw_sender):
            config_issues.append("TWILIO_WHATSAPP_FROM appears wrapped in quotes. Remove surrounding quotes.")
        else:
            e164_sender, sender_err = _normalize_phone(sender)
            if sender_err or not e164_sender:
                config_issues.append(
                    "TWILIO_WHATSAPP_FROM must be a valid E.164 WhatsApp sender (e.g., whatsapp:+14155238886)."
                )
            else:
                sender_format_valid = True
                normalized_from = f"whatsapp:{e164_sender}"

    content_sid_configured = False
    content_sid_format_valid = False
    if content_sid and not _is_placeholder_value(content_sid):
        content_sid_configured = True
        if _is_wrapped_in_quotes(raw_content_sid):
            config_issues.append("TWILIO_CONTENT_SID appears wrapped in quotes. Remove surrounding quotes.")
        elif re.search(r"\s", content_sid):
            config_issues.append("TWILIO_CONTENT_SID contains whitespace.")
        elif _TWILIO_HX_SID_RE.match(content_sid):
            content_sid_format_valid = True
        else:
            config_issues.append("TWILIO_CONTENT_SID must start with HX followed by 32 hexadecimal characters.")

    configured = len(missing) == 0
    base_config_valid = configured and sid_format_valid and token_format_valid and sender_format_valid
    is_sandbox_sender = normalized_from == "whatsapp:+14155238886"
    config_valid = base_config_valid and (not content_sid_configured or content_sid_format_valid)

    return {
        "account_sid": sid,
        "auth_token": tok,
        "whatsapp_from": sender,
        "normalized_from": normalized_from,
        "content_sid": content_sid,
        "timeout_s": timeout_s,
        "configured": configured,
        "base_config_valid": base_config_valid,
        "config_valid": config_valid,
        "sid_format_valid": sid_format_valid,
        "token_format_valid": token_format_valid,
        "sender_format_valid": sender_format_valid,
        "is_sandbox_sender": is_sandbox_sender,
        "content_sid_configured": content_sid_configured,
        "content_sid_format_valid": content_sid_format_valid,
        "missing_env_vars": missing,
        "config_issues": config_issues,
    }


def _redact_twilio_secrets(text: str, cfg: dict[str, Any] | None = None) -> str:
    out = text or ""
    if cfg:
        tok = str(cfg.get("auth_token") or "")
        sid = str(cfg.get("account_sid") or "")
        content_sid = str(cfg.get("content_sid") or "")
        if len(tok) >= 6:
            out = out.replace(tok, "[REDACTED]")
        if len(sid) >= 6:
            out = out.replace(sid, "[REDACTED_SID]")
        if len(content_sid) >= 6:
            out = out.replace(content_sid, "[REDACTED_CONTENT_SID]")
    out = re.sub(r"\b(?:AC|SK)[0-9a-fA-F]{32}\b", "[REDACTED_SID]", out)
    out = re.sub(r"\bHX[0-9a-fA-F]{32}\b", "[REDACTED_CONTENT_SID]", out)
    out = re.sub(r"Basic\s+[A-Za-z0-9+/=]+", "Basic [REDACTED]", out, flags=re.IGNORECASE)
    return out


def _classify_twilio_error(status_code: int, data: dict[str, Any] | None, cfg: dict[str, Any] | None = None) -> tuple[str, str]:
    payload = data or {}
    twilio_code = payload.get("code")
    try:
        twilio_code_int = int(twilio_code) if twilio_code is not None else -1
    except (TypeError, ValueError):
        twilio_code_int = -1
    safe_msg = _redact_twilio_secrets(str(payload.get("message") or ""), cfg).strip()

    if status_code == 401 or twilio_code_int == 20003:
        return (
            "TWILIO_AUTH_FAILED",
            "Twilio authentication failed (HTTP 401). Verify that TWILIO_AUTH_TOKEN matches your TWILIO_ACCOUNT_SID in backend environment variables (use the primary Auth Token from Twilio Console, not an API Key Secret or rotated token), with no extra quotes or spaces, then restart the server.",
        )
    if twilio_code_int == 21656:
        return (
            "TWILIO_CONTENT_VARIABLES_INVALID",
            f"Twilio rejected the template variables (ContentVariables): {safe_msg}"
            if safe_msg
            else "Twilio rejected the ContentVariables payload for the configured TWILIO_CONTENT_SID template.",
        )
    if (
        twilio_code_int in (63016, 21654, 21655, 63027, 63032, 63042)
        or re.search(r"content\s*sid|content\s*template|message template|outside the allowed window", safe_msg, re.IGNORECASE)
    ):
        detail_suffix = f' (Twilio response: "{safe_msg}")' if safe_msg else ""
        if cfg and cfg.get("is_sandbox_sender"):
            sender_hint = (
                "For Twilio Sandbox Body-mode testing without TWILIO_CONTENT_SID, have the recipient send the Sandbox "
                "join message (or any reply) to the Sandbox number to open an active 24-hour customer-service session, "
                "then retry with Message Body."
            )
        else:
            sender_hint = (
                "Your configured TWILIO_WHATSAPP_FROM is not the Twilio WhatsApp Sandbox sender (+14155238886). "
                "Configure an approved TWILIO_CONTENT_SID (HX...) for business-initiated messages, or switch "
                "TWILIO_WHATSAPP_FROM to the Sandbox sender with an active 24-hour recipient session."
            )
        return (
            "TWILIO_CONTENT_SID_REQUIRED",
            f"Twilio requires a Content Template SID (TWILIO_CONTENT_SID, starting with HX) for this WhatsApp message{detail_suffix}. {sender_hint}",
        )
    if twilio_code_int in (21608, 63015):
        return (
            "TWILIO_RECIPIENT_ERROR",
            "Recipient WhatsApp number has not joined the Twilio Sandbox or is not verified for this trial account.",
        )
    if twilio_code_int in (21211, 21614):
        return (
            "TWILIO_RECIPIENT_ERROR",
            safe_msg or "Recipient phone number is invalid or cannot receive WhatsApp messages via Twilio.",
        )
    if twilio_code_int in (21606, 21659, 21212, 63007):
        return (
            "TWILIO_SENDER_ERROR",
            "TWILIO_WHATSAPP_FROM is not an active WhatsApp-enabled Twilio sender for this account.",
        )
    if status_code == 429 or twilio_code_int in (20429, 63038):
        return ("TWILIO_RATE_LIMITED", safe_msg or "Twilio rate limit or daily messaging cap reached. Wait briefly and retry.")
    if status_code == 404:
        return (
            "TWILIO_ACCOUNT_NOT_FOUND",
            "Twilio could not find the configured Account SID (HTTP 404). Verify TWILIO_ACCOUNT_SID.",
        )
    return ("TWILIO_ERROR", safe_msg or f"Twilio API returned HTTP {status_code}.")


def _fetch_twilio_template_variables(cfg: dict[str, Any]) -> tuple[list[str] | None, str | None]:
    if not cfg["content_sid_configured"] or not cfg["content_sid_format_valid"]:
        return None, "TWILIO_CONTENT_SID is not configured or invalid."
    cache_key = hashlib.sha256(f"{cfg['account_sid']}:{cfg['content_sid']}".encode("utf-8")).hexdigest()
    now_ts = time.time()
    cached = _CONTENT_TEMPLATE_CACHE.get(cache_key)
    if cached and (now_ts - cached[1]) < _CONTENT_TEMPLATE_CACHE_TTL_S:
        return cached[0], None
    endpoint = f"https://content.twilio.com/v1/Content/{cfg['content_sid']}"
    try:
        resp = requests.get(
            endpoint,
            auth=(cfg["account_sid"], cfg["auth_token"]),
            timeout=min(cfg["timeout_s"], 8),
        )
        data = resp.json() if resp.content else {}
        if resp.status_code >= 400:
            _code, msg = _classify_twilio_error(resp.status_code, data, cfg)
            return None, msg
        raw_vars = data.get("variables")
        keys = list(raw_vars.keys()) if isinstance(raw_vars, dict) else []
        _CONTENT_TEMPLATE_CACHE[cache_key] = (keys, now_ts)
        return keys, None
    except requests.Timeout:
        return None, "Timed out while inspecting configured Twilio Content Template."
    except requests.RequestException:
        return None, "Unable to reach Twilio Content API."


def _sanitize_content_variables_override(raw: Any) -> tuple[dict[str, str] | None, str | None]:
    if raw is None:
        return None, None
    if not isinstance(raw, dict):
        return None, "contentVariables must be a flat JSON object mapping template keys to values."
    if len(raw) > 20:
        return None, "contentVariables cannot contain more than 20 entries."
    out: dict[str, str] = {}
    for k, v in raw.items():
        key = str(k).strip()
        if not key or len(key) > 64 or not re.match(r"^[a-zA-Z0-9_]+$", key):
            return None, "contentVariables keys must be alphanumeric/underscore strings (max 64 chars)."
        if not isinstance(v, (str, int, float, bool)):
            return None, f"contentVariables['{key}'] must be a string, number, or boolean."
        out[key] = str(v).strip()[:320]
    return out, None


def _build_content_variables(
    event_type: str,
    passenger_name: str,
    booking_ref: str | None,
    flight_number: str,
    route: str,
    flight_status: str,
    delay_minutes: int,
    custom_note: str,
    link_url: str | None,
    message_body: str,
    template_keys: list[str] | None = None,
    override_vars: dict[str, str] | None = None,
) -> dict[str, str]:
    if override_vars:
        return override_vars

    event_label = event_type.replace("_", " ")
    delay_label = f"{delay_minutes} min" if delay_minutes > 0 else "N/A"
    ref_label = booking_ref or "N/A"
    note_label = custom_note or "Please check for updated flight information."
    flight_route = f"{flight_number} ({route})"
    status_detail = f"{flight_status} (Est. delay: {delay_minutes} min)" if delay_minutes > 0 else flight_status

    if template_keys is not None:
        if len(template_keys) == 0:
            return {}
        if all(k.isdigit() for k in template_keys):
            sorted_keys = sorted(template_keys, key=int)
            if len(sorted_keys) == 1:
                return {sorted_keys[0]: message_body}
            if len(sorted_keys) == 2:
                return {
                    sorted_keys[0]: f"{flight_route} — {event_label}",
                    sorted_keys[1]: f"{status_detail}. Ref: {ref_label}. {note_label}",
                }
            ordered = [
                passenger_name,
                flight_route,
                status_detail,
                ref_label,
                note_label,
                link_url or "Check AeroNexus for updates",
            ]
            return {k: ordered[idx] if idx < len(ordered) else note_label for idx, k in enumerate(sorted_keys)}
        mapped: dict[str, str] = {}
        for k in template_keys:
            low = k.lower()
            if "passenger" in low or "name" in low:
                mapped[k] = passenger_name
            elif "flight" in low and "route" in low:
                mapped[k] = flight_route
            elif "flight" in low:
                mapped[k] = flight_number
            elif "route" in low:
                mapped[k] = route
            elif "ref" in low or "booking" in low or "pnr" in low:
                mapped[k] = ref_label
            elif "delay" in low:
                mapped[k] = delay_label
            elif "status" in low:
                mapped[k] = flight_status
            elif "event" in low or "type" in low:
                mapped[k] = event_label
            elif "link" in low or "url" in low:
                mapped[k] = link_url or "N/A"
            elif "note" in low or "reason" in low or "detail" in low:
                mapped[k] = note_label
            elif "body" in low or "message" in low:
                mapped[k] = message_body
            else:
                mapped[k] = note_label
        return mapped

    defaults = {
        "1": passenger_name,
        "2": flight_route,
        "3": status_detail,
        "4": ref_label,
        "5": note_label,
    }
    if link_url:
        defaults["6"] = link_url
    return defaults


def _normalize_phone(raw: str) -> tuple[str | None, str | None]:
    cleaned = re.sub(r"^whatsapp:", "", raw.strip(), flags=re.IGNORECASE)
    cleaned = re.sub(r"[\s\-().]", "", cleaned)
    if not cleaned:
        return None, "Recipient phone number is required."
    if cleaned.startswith("00"):
        cleaned = "+" + cleaned[2:]
    if not _E164_RE.match(cleaned):
        return None, "Phone number must be in valid international E.164 format (e.g., +14155550199)."
    return cleaned, None


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(raw: str) -> bytes:
    padding = "=" * (-len(raw) % 4)
    return base64.urlsafe_b64decode(raw + padding)


def _sign_token(payload: dict[str, Any]) -> str:
    encoded = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(_token_secret(), encoded.encode("ascii"), hashlib.sha256).digest()
    return f"{encoded}.{_b64url_encode(sig)}"


def _verify_token(raw_token: str, expected_purpose: str) -> tuple[dict[str, Any] | None, PassengerToken | None, tuple[int, str, str] | None]:
    token = raw_token.strip()
    if not token or "." not in token:
        return None, None, (400, "INVALID_TOKEN", "Token format is invalid.")
    parts = token.split(".")
    if len(parts) != 2 or not parts[0] or not parts[1]:
        return None, None, (400, "INVALID_TOKEN", "Token format is invalid.")
    encoded_payload, sig = parts
    expected_sig = _b64url_encode(
        hmac.new(_token_secret(), encoded_payload.encode("ascii"), hashlib.sha256).digest()
    )
    if not hmac.compare_digest(sig, expected_sig):
        return None, None, (401, "INVALID_SIGNATURE", "QR/rebooking token signature is invalid or tampered.")
    try:
        payload = json.loads(_b64url_decode(encoded_payload).decode("utf-8"))
    except Exception:
        return None, None, (400, "INVALID_TOKEN", "Token payload could not be decoded.")
    if payload.get("purpose") != expected_purpose:
        return None, None, (403, "WRONG_TOKEN_PURPOSE", f"Token is valid for {payload.get('purpose')}, not {expected_purpose}.")
    if int(payload.get("exp") or 0) < int(time.time()):
        return None, None, (401, "TOKEN_EXPIRED", "This link or QR code has expired.")
    audit = db.session.get(PassengerToken, str(payload.get("jti") or ""))
    if audit is None:
        return None, None, (401, "TOKEN_UNKNOWN", "Token is not recognized in the database.")
    return payload, audit, None


def _generate_qr_svg_data_url(url_text: str) -> str:
    try:
        import qrcode  # type: ignore
        import qrcode.image.svg  # type: ignore

        factory = qrcode.image.svg.SvgPathImage
        img = qrcode.make(url_text, image_factory=factory, box_size=8, border=2)
        buf = io.BytesIO()
        img.save(buf)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return f"data:image/svg+xml;base64,{b64}"
    except Exception:
        return ""


def _route_label(flight: Flight) -> str:
    orig = db.session.get(Airport, flight.origin_airport_id)
    dest = db.session.get(Airport, flight.destination_airport_id)
    return f"{orig.iata_code if orig else flight.origin_airport_id} → {dest.iata_code if dest else flight.destination_airport_id}"


def _flight_delay_minutes(flight: Flight) -> int:
    if not flight.scheduled_departure_time or not flight.estimated_departure_time:
        return 0
    diff = (flight.estimated_departure_time - flight.scheduled_departure_time).total_seconds() / 60.0
    return max(0, int(round(diff)))


def _is_flight_disrupted(flight: Flight) -> bool:
    if flight.status in (FlightStatus.DELAYED, FlightStatus.CANCELLED, FlightStatus.DIVERTED):
        return True
    active = db.session.query(Disruption).filter(Disruption.status != DisruptionStatus.RESOLVED).all()
    return any(flight.id in {f.id for f in d.affected_flights} for d in active)


def _pick_available_seat(flight_id: str, preferred_seat: str | None = None) -> str:
    rows = (
        db.session.query(Booking.seat_number)
        .filter(Booking.flight_id == flight_id, Booking.booking_status != BookingStatus.CANCELLED)
        .all()
    )
    occupied = {r[0].upper() for r in rows if r[0]}
    if preferred_seat and _SEAT_RE.match(preferred_seat.strip()):
        clean = preferred_seat.strip().upper()
        if clean not in occupied:
            return clean
    for row in range(8, 31):
        for letter in ("A", "B", "C", "D", "E", "F"):
            candidate = f"{row}{letter}"
            if candidate not in occupied:
                return candidate
    return "31A"


def _build_whatsapp_body(
    event_type: str,
    passenger_name: str,
    booking_ref: str | None,
    flight_number: str,
    route: str,
    flight_status: str,
    delay_minutes: int,
    custom_note: str,
    link_url: str | None,
) -> str:
    ref_part = f" (Ref: {booking_ref})" if booking_ref else ""
    delay_part = f" Current estimated delay: {delay_minutes} min." if delay_minutes > 0 else ""
    note_part = f"\nNote: {custom_note}" if custom_note else ""
    link_part = f"\nAction link: {link_url}" if link_url else ""
    if event_type == "FLIGHT_DELAY":
        return f"AeroNexus Update — Hello {passenger_name}, flight {flight_number} ({route}){ref_part} is currently DELAYED.{delay_part}{note_part}{link_part}"
    if event_type == "FLIGHT_CANCELLATION":
        return f"AeroNexus Alert — Hello {passenger_name}, flight {flight_number} ({route}){ref_part} has been CANCELLED. Please review available rebooking options.{note_part}{link_part}"
    if event_type == "DISRUPTION_ALERT":
        return f"AeroNexus Disruption Alert — Hello {passenger_name}, an active disruption is affecting flight {flight_number} ({route}, status: {flight_status}){ref_part}.{delay_part}{note_part}{link_part}"
    if event_type == "RECOVERY_PLAN":
        return f"AeroNexus Recovery Update — Hello {passenger_name}, our operations team has prepared a recovery plan for flight {flight_number} ({route}){ref_part}.{note_part}{link_part}"
    return f"AeroNexus Rebooking Update — Hello {passenger_name}, your itinerary{ref_part} on flight {flight_number} ({route}) has a rebooking update.{note_part}{link_part}"


def _log_notification(title: str, message: str, severity: NotificationSeverity, entity_type: str, entity_id: str) -> None:
    db.session.add(
        Notification(
            id=_short_id("NTF"),
            title=title[:160],
            message=message[:800],
            severity=severity,
            category=NotificationCategory.RECOVERY,
            status=NotificationStatus.UNREAD,
            related_entity_type=entity_type,
            related_entity_id=entity_id,
            created_at=_utcnow(),
        )
    )


# ---------------------------------------------------------------------------
# Subtask 3.3.2 — Twilio WhatsApp endpoints
# ---------------------------------------------------------------------------


@comms_bp.get("/whatsapp/status")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def whatsapp_status():
    cfg = _twilio_config()
    count = db.session.query(WhatsAppMessage).count()
    default_delivery_mode = (
        "SIMULATED"
        if not cfg["configured"]
        else ("TEMPLATE" if cfg["content_sid_configured"] and cfg["content_sid_format_valid"] else "BODY")
    )
    return jsonify(
        {
            "ok": True,
            "backend": "flask",
            "configured": cfg["configured"],
            "baseConfigValid": cfg["base_config_valid"],
            "configValid": cfg["config_valid"],
            "sidFormatValid": cfg["sid_format_valid"],
            "tokenFormatValid": cfg["token_format_valid"],
            "senderFormatValid": cfg["sender_format_valid"],
            "isSandboxSender": cfg["is_sandbox_sender"],
            "contentSidConfigured": cfg["content_sid_configured"],
            "contentSidFormatValid": cfg["content_sid_format_valid"],
            "defaultDeliveryMode": default_delivery_mode,
            "supportedSendModes": list(VALID_WHATSAPP_SEND_MODES),
            "mode": "LIVE" if cfg["configured"] else "SIMULATED",
            "senderConfigured": bool(cfg["whatsapp_from"] and not _is_placeholder_value(cfg["whatsapp_from"])),
            "timeoutMs": cfg["timeout_s"] * 1000,
            "missingEnvVars": cfg["missing_env_vars"],
            "configIssues": cfg["config_issues"],
            "supportedEvents": sorted(VALID_WHATSAPP_EVENTS),
            "messagesSentCount": count,
        }
    )


@comms_bp.post("/whatsapp/verify-credentials")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def verify_twilio_credentials():
    cfg = _twilio_config()
    if not cfg["configured"]:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "TWILIO_NOT_CONFIGURED",
                    "error": f"Missing Twilio environment variables: {', '.join(cfg['missing_env_vars'])}.",
                    "missingEnvVars": cfg["missing_env_vars"],
                    "configIssues": cfg["config_issues"],
                }
            ),
            503,
        )
    if not cfg["config_valid"]:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "TWILIO_CONFIG_INVALID",
                    "error": cfg["config_issues"][0] if cfg["config_issues"] else "Twilio environment variables are malformed.",
                    "configIssues": cfg["config_issues"],
                }
            ),
            503,
        )
    endpoint = f"https://api.twilio.com/2010-04-01/Accounts/{cfg['account_sid']}.json"
    try:
        resp = requests.get(endpoint, auth=(cfg["account_sid"], cfg["auth_token"]), timeout=cfg["timeout_s"])
        data = resp.json() if resp.content else {}
        if resp.status_code >= 400:
            code, msg = _classify_twilio_error(resp.status_code, data, cfg)
            return json_error(401 if resp.status_code == 401 else 502, code, msg)
        friendly = data.get("friendly_name")
        payload: dict[str, Any] = {
            "ok": True,
            "status": "VERIFIED",
            "accountStatus": str(data.get("status") or "active").upper(),
            "friendlyName": _redact_twilio_secrets(friendly, cfg) if isinstance(friendly, str) else None,
            "senderFormatValid": cfg["sender_format_valid"],
            "isSandboxSender": cfg["is_sandbox_sender"],
            "contentSidConfigured": cfg["content_sid_configured"],
            "contentSidFormatValid": cfg["content_sid_format_valid"],
            "note": "Read-only Twilio Account verification succeeded. No WhatsApp message was sent.",
        }
        if cfg["content_sid_configured"] and cfg["content_sid_format_valid"]:
            tpl_keys, tpl_err = _fetch_twilio_template_variables(cfg)
            if tpl_err:
                payload["contentTemplateVerified"] = False
                payload["contentTemplateError"] = tpl_err
            else:
                payload["contentTemplateVerified"] = True
                payload["contentTemplateVariablesCount"] = len(tpl_keys or [])
        return jsonify(payload)
    except requests.Timeout:
        return json_error(504, "TWILIO_TIMEOUT", f"Twilio verification timed out after {cfg['timeout_s']}s.")
    except requests.RequestException:
        return json_error(502, "TWILIO_UNREACHABLE", "Unable to reach Twilio API.")


@comms_bp.get("/whatsapp/messages")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def list_whatsapp_messages():
    rows = db.session.query(WhatsAppMessage).order_by(WhatsAppMessage.created_at.desc()).limit(50).all()
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows], "totalCount": len(rows)})


@comms_bp.post("/whatsapp/send")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def send_whatsapp_message():
    body, err = require_json_object()
    if err:
        return err

    event_type = str(body.get("eventType") or "DISRUPTION_ALERT").strip().upper()
    if event_type not in VALID_WHATSAPP_EVENTS:
        return json_error(400, "VALIDATION_ERROR", f"eventType must be one of: {', '.join(sorted(VALID_WHATSAPP_EVENTS))}.")

    booking = None
    booking_id = str(body.get("bookingId") or "").strip().upper()
    if booking_id:
        booking = db.session.get(Booking, booking_id)
        if booking is None:
            return json_error(404, "NOT_FOUND", f"Booking '{booking_id}' not found.")

    passenger_id = booking.passenger_id if booking else str(body.get("passengerId") or "").strip().upper()
    passenger = db.session.get(Passenger, passenger_id) if passenger_id else None
    if passenger is None:
        return json_error(400, "VALIDATION_ERROR", "Provide a valid bookingId or passengerId.")

    flight_id = booking.flight_id if booking else str(body.get("flightId") or "").strip().upper()
    flight = db.session.get(Flight, flight_id) if flight_id else None
    if flight is None:
        return json_error(400, "VALIDATION_ERROR", "Provide a valid bookingId or flightId.")

    raw_phone = str(body.get("phoneOverride") or "").strip() or passenger.phone_number
    to_e164, phone_err = _normalize_phone(raw_phone)
    if phone_err or not to_e164:
        return json_error(400, "INVALID_PHONE_NUMBER", phone_err or "Invalid phone number.")

    custom_note = str(body.get("customNote") or "").strip()[:320]
    action_link = str(body.get("actionLink") or "").strip()[:400] or None
    route = _route_label(flight)
    status_val = flight.status.value if isinstance(flight.status, FlightStatus) else str(flight.status)
    message_body = _build_whatsapp_body(
        event_type=event_type,
        passenger_name=passenger.full_name,
        booking_ref=booking.booking_reference if booking else None,
        flight_number=flight.flight_number,
        route=route,
        flight_status=status_val,
        delay_minutes=_flight_delay_minutes(flight),
        custom_note=custom_note,
        link_url=action_link,
    )

    send_mode = str(body.get("sendMode") or "auto").strip().lower()
    if send_mode not in VALID_WHATSAPP_SEND_MODES:
        return json_error(400, "VALIDATION_ERROR", "sendMode must be one of: auto, template, body.")

    override_vars, override_err = _sanitize_content_variables_override(body.get("contentVariables"))
    if override_err:
        return json_error(400, "VALIDATION_ERROR", override_err)

    cfg = _twilio_config()
    force_simulated = body.get("forceSimulated") is True or not cfg["configured"]
    now = _utcnow()
    error_code: str | None = None

    # Never let an optional/malformed TWILIO_CONTENT_SID block Body-mode (Sandbox) testing.
    if not force_simulated and not cfg["base_config_valid"]:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "TWILIO_CONFIG_INVALID",
                    "error": cfg["config_issues"][0] if cfg["config_issues"] else "Twilio environment variables are malformed.",
                    "configIssues": cfg["config_issues"],
                }
            ),
            503,
        )

    use_template = (not force_simulated) and (
        send_mode == "template"
        or (send_mode == "auto" and cfg["content_sid_configured"] and cfg["content_sid_format_valid"])
    )
    if not force_simulated and send_mode == "template":
        if not cfg["content_sid_configured"]:
            return json_error(
                503,
                "TWILIO_CONTENT_SID_NOT_CONFIGURED",
                "TWILIO_CONTENT_SID is not configured on the server. Set an approved HX... Content Template SID, or switch sendMode to 'body' for Twilio Sandbox / active 24-hour WhatsApp sessions.",
            )
        if not cfg["content_sid_format_valid"]:
            return json_error(
                503,
                "TWILIO_CONTENT_SID_INVALID",
                "TWILIO_CONTENT_SID must start with HX followed by 32 hexadecimal characters.",
            )

    delivery_mode = "SIMULATED" if force_simulated else ("TEMPLATE" if use_template else "BODY")

    if force_simulated:
        rec = WhatsAppMessage(
            id=_short_id("WA"),
            event_type=event_type,
            passenger_id=passenger.id,
            passenger_name=passenger.full_name,
            booking_id=booking.id if booking else None,
            booking_reference=booking.booking_reference if booking else None,
            flight_id=flight.id,
            flight_number=flight.flight_number,
            to_phone=to_e164,
            message_body=message_body,
            provider="twilio-simulated",
            mode="SIMULATED",
            twilio_message_sid=f"SIM-{secrets.token_hex(6).upper()}",
            delivery_status="SIMULATED_SENT",
            error_message=(
                "Test mode requested; message was NOT sent through Twilio."
                if cfg["configured"]
                else "Twilio credentials not configured; message was simulated safely (NOT sent through Twilio)."
            ),
            included_link=action_link,
            created_at=now,
            updated_at=now,
        )
    else:
        from_val = cfg["normalized_from"] or (
            cfg["whatsapp_from"] if cfg["whatsapp_from"].startswith("whatsapp:") else f"whatsapp:{cfg['whatsapp_from']}"
        )
        form_data: dict[str, str] = {"From": from_val, "To": f"whatsapp:{to_e164}"}
        if use_template:
            tpl_keys: list[str] | None = None
            if not override_vars:
                tpl_keys, _tpl_err = _fetch_twilio_template_variables(cfg)
            content_vars = _build_content_variables(
                event_type=event_type,
                passenger_name=passenger.full_name,
                booking_ref=booking.booking_reference if booking else None,
                flight_number=flight.flight_number,
                route=route,
                flight_status=status_val,
                delay_minutes=_flight_delay_minutes(flight),
                custom_note=custom_note,
                link_url=action_link,
                message_body=message_body,
                template_keys=tpl_keys,
                override_vars=override_vars,
            )
            form_data["ContentSid"] = cfg["content_sid"]
            if content_vars:
                form_data["ContentVariables"] = json.dumps(content_vars)
        else:
            form_data["Body"] = message_body

        endpoint = f"https://api.twilio.com/2010-04-01/Accounts/{cfg['account_sid']}/Messages.json"
        try:
            resp = requests.post(
                endpoint,
                auth=(cfg["account_sid"], cfg["auth_token"]),
                data=form_data,
                timeout=cfg["timeout_s"],
            )
            data = resp.json() if resp.content else {}
            if resp.status_code >= 400:
                delivery_status = "FAILED"
                sid = None
                error_code, err_msg = _classify_twilio_error(resp.status_code, data, cfg)
            else:
                delivery_status = str(data.get("status") or "queued").upper()
                sid = str(data.get("sid")) if data.get("sid") else None
                if delivery_status in ("FAILED", "UNDELIVERED"):
                    error_code, err_msg = _classify_twilio_error(
                        resp.status_code,
                        {"code": data.get("error_code"), "message": data.get("error_message")},
                        cfg,
                    )
                else:
                    err_msg = None
        except requests.Timeout:
            delivery_status, sid, error_code, err_msg = (
                "FAILED",
                None,
                "TWILIO_TIMEOUT",
                f"Twilio WhatsApp request timed out after {cfg['timeout_s']}s.",
            )
        except requests.RequestException:
            delivery_status, sid, error_code, err_msg = (
                "FAILED",
                None,
                "TWILIO_UNREACHABLE",
                "Unable to reach Twilio WhatsApp API.",
            )

        rec = WhatsAppMessage(
            id=_short_id("WA"),
            event_type=event_type,
            passenger_id=passenger.id,
            passenger_name=passenger.full_name,
            booking_id=booking.id if booking else None,
            booking_reference=booking.booking_reference if booking else None,
            flight_id=flight.id,
            flight_number=flight.flight_number,
            to_phone=to_e164,
            message_body=message_body,
            provider="twilio",
            mode="LIVE",
            twilio_message_sid=sid,
            delivery_status=delivery_status,
            error_message=err_msg,
            included_link=action_link,
            created_at=now,
            updated_at=now,
        )

    db.session.add(rec)
    failed = rec.delivery_status in ("FAILED", "UNDELIVERED")
    _log_notification(
        title=f"WhatsApp ({rec.mode}/{delivery_mode}): {event_type.replace('_', ' ')}",
        message=f"{passenger.full_name} · {flight.flight_number} · {rec.delivery_status}",
        severity=NotificationSeverity.HIGH if failed else NotificationSeverity.INFO,
        entity_type="BOOKING" if booking else "PASSENGER",
        entity_id=booking.id if booking else passenger.id,
    )
    db.session.commit()

    item_dict = {**rec.to_dict(), "deliveryMode": delivery_mode, "templateUsed": use_template, "errorCode": error_code}
    if failed:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": error_code or "TWILIO_ERROR",
                    "item": item_dict,
                    "error": rec.error_message,
                }
            ),
            502,
        )
    return jsonify({"ok": True, "item": item_dict}), 201


@comms_bp.post("/whatsapp/messages/<string:msg_id>/refresh-status")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def refresh_whatsapp_status(msg_id: str):
    rec = db.session.get(WhatsAppMessage, msg_id.strip().upper())
    if rec is None:
        return json_error(404, "NOT_FOUND", "WhatsApp message not found.")
    if rec.mode == "SIMULATED" or not rec.twilio_message_sid:
        return jsonify({"ok": True, "item": rec.to_dict(), "note": "Simulated message; no live Twilio status available."})
    cfg = _twilio_config()
    if not cfg["configured"]:
        return json_error(503, "TWILIO_NOT_CONFIGURED", "Twilio credentials are not configured.")
    if not cfg["base_config_valid"]:
        return json_error(
            503,
            "TWILIO_CONFIG_INVALID",
            cfg["config_issues"][0] if cfg["config_issues"] else "Twilio environment variables are malformed.",
        )
    endpoint = f"https://api.twilio.com/2010-04-01/Accounts/{cfg['account_sid']}/Messages/{rec.twilio_message_sid}.json"
    try:
        resp = requests.get(endpoint, auth=(cfg["account_sid"], cfg["auth_token"]), timeout=cfg["timeout_s"])
        data = resp.json() if resp.content else {}
        if resp.status_code >= 400:
            code, msg = _classify_twilio_error(resp.status_code, data, cfg)
            return json_error(502, code, msg)
        rec.delivery_status = str(data.get("status") or rec.delivery_status).upper()
        error_code: str | None = None
        twilio_error_code: int | None = None
        if rec.delivery_status in ("FAILED", "UNDELIVERED"):
            raw_ec = data.get("error_code")
            try:
                twilio_error_code = int(raw_ec) if raw_ec is not None else None
            except (TypeError, ValueError):
                twilio_error_code = None
            error_code, err_msg = _classify_twilio_error(
                resp.status_code,
                {"code": data.get("error_code"), "message": data.get("error_message")},
                cfg,
            )
            rec.error_message = err_msg
        rec.updated_at = _utcnow()
        db.session.commit()
        return jsonify({"ok": True, "item": {**rec.to_dict(), "errorCode": error_code, "twilioErrorCode": twilio_error_code}})
    except requests.Timeout:
        return json_error(504, "TWILIO_TIMEOUT", f"Twilio status request timed out after {cfg['timeout_s']}s.")
    except requests.RequestException:
        return json_error(502, "TWILIO_UNREACHABLE", "Unable to reach Twilio status endpoint.")


# ---------------------------------------------------------------------------
# Subtask 3.3.3 — QR Check-In & Rebooking Link Endpoints
# ---------------------------------------------------------------------------


@bookings_comms_bp.get("/<string:booking_id>/tokens")
@roles_required(UserRole.VIEWER, UserRole.OPERATOR, UserRole.ADMIN)
def list_booking_tokens(booking_id: str):
    rows = (
        db.session.query(PassengerToken)
        .filter(PassengerToken.booking_id == booking_id.strip().upper())
        .order_by(PassengerToken.created_at.desc())
        .all()
    )
    return jsonify({"ok": True, "items": [r.to_dict() for r in rows]})


@bookings_comms_bp.post("/<string:booking_id>/qr-checkin/generate")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def generate_qr_checkin(booking_id: str):
    booking = db.session.get(Booking, booking_id.strip().upper())
    if booking is None:
        return json_error(404, "NOT_FOUND", f"Booking '{booking_id}' not found.")
    passenger = db.session.get(Passenger, booking.passenger_id)
    flight = db.session.get(Flight, booking.flight_id)
    if passenger is None or flight is None:
        return json_error(400, "INVALID_BOOKING_RELATIONS", "Booking passenger or flight record is missing.")

    now_dt = _utcnow()
    exp_dt = now_dt + timedelta(hours=48)
    jti = _short_id("QR")
    token = _sign_token(
        {
            "jti": jti,
            "purpose": "CHECK_IN",
            "bookingId": booking.id,
            "passengerId": passenger.id,
            "flightId": flight.id,
            "bookingReference": booking.booking_reference,
            "iat": int(now_dt.timestamp()),
            "exp": int(exp_dt.timestamp()),
        }
    )
    db.session.add(
        PassengerToken(
            jti=jti,
            purpose="CHECK_IN",
            booking_id=booking.id,
            passenger_id=passenger.id,
            flight_id=flight.id,
            booking_reference=booking.booking_reference,
            token_preview=f"{token[:14]}…{token[-6:]}",
            created_at=now_dt,
            expires_at=exp_dt,
        )
    )
    db.session.commit()

    checkin_url = f"{_public_base_url()}/#/checkin?token={requests.utils.quote(token, safe='')}"
    qr_data_url = _generate_qr_svg_data_url(checkin_url)
    return (
        jsonify(
            {
                "ok": True,
                "jti": jti,
                "token": token,
                "checkInUrl": checkin_url,
                "qrCodeDataUrl": qr_data_url,
                "expiresAt": exp_dt.isoformat().replace("+00:00", "Z"),
                "booking": booking.to_dict(),
                "passenger": {"id": passenger.id, "fullName": passenger.full_name, "email": passenger.email},
                "flight": {**flight.to_dict(), "route": _route_label(flight)},
            }
        ),
        201,
    )


@checkin_bp.get("/inspect")
def inspect_checkin_token():
    raw_token = str(request.args.get("token") or "")
    payload, audit, err = _verify_token(raw_token, "CHECK_IN")
    if err or not payload or not audit:
        code, ec, msg = err or (400, "INVALID_TOKEN", "Invalid token.")
        return json_error(code, ec, msg)
    booking = db.session.get(Booking, str(payload.get("bookingId")))
    passenger = db.session.get(Passenger, str(payload.get("passengerId")))
    flight = db.session.get(Flight, booking.flight_id) if booking else None
    if not booking or not passenger or not flight:
        return json_error(404, "NOT_FOUND", "Associated booking record not found.")
    already = booking.travel_status in (TravelStatus.CHECKED_IN, TravelStatus.BOARDED, TravelStatus.COMPLETED)
    return jsonify(
        {
            "ok": True,
            "valid": True,
            "alreadyCheckedIn": already,
            "canCheckIn": booking.booking_status != BookingStatus.CANCELLED and not already and audit.used_at is None,
            "expiresAt": audit.expires_at.isoformat().replace("+00:00", "Z"),
            "booking": booking.to_dict(),
            "passenger": {"id": passenger.id, "fullName": passenger.full_name, "email": passenger.email},
            "flight": {**flight.to_dict(), "route": _route_label(flight)},
        }
    )


@checkin_bp.post("/validate")
def validate_checkin():
    body, err = require_json_object()
    if err:
        return err
    raw_token = str(body.get("token") or "")
    payload, audit, verr = _verify_token(raw_token, "CHECK_IN")
    if verr or not payload or not audit:
        code, ec, msg = verr or (400, "INVALID_TOKEN", "Invalid token.")
        return json_error(code, ec, msg)

    booking = db.session.get(Booking, str(payload.get("bookingId")))
    if not booking or booking.passenger_id != payload.get("passengerId"):
        return json_error(401, "BOOKING_MISMATCH", "QR token does not match an active booking/passenger.")
    if booking.booking_status == BookingStatus.CANCELLED:
        return json_error(409, "BOOKING_CANCELLED", "Cancelled bookings cannot be checked in.")
    if audit.used_at is not None or booking.travel_status in (
        TravelStatus.CHECKED_IN,
        TravelStatus.BOARDED,
        TravelStatus.COMPLETED,
    ):
        ts_val = booking.travel_status.value if isinstance(booking.travel_status, TravelStatus) else str(booking.travel_status)
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "ALREADY_CHECKED_IN",
                    "error": f"Duplicate check-in prevented: Booking {booking.booking_reference} is already {ts_val}.",
                    "booking": booking.to_dict(),
                }
            ),
            409,
        )

    now = _utcnow()
    booking.travel_status = TravelStatus.CHECKED_IN
    booking.updated_at = now
    audit.used_at = now
    audit.used_action = "CHECKED_IN"
    passenger = db.session.get(Passenger, booking.passenger_id)
    flight = db.session.get(Flight, booking.flight_id)
    _log_notification(
        title=f"QR Check-In Confirmed: {booking.booking_reference}",
        message=f"{passenger.full_name if passenger else booking.passenger_id} checked in for {flight.flight_number if flight else booking.flight_id} (Seat {booking.seat_number}).",
        severity=NotificationSeverity.INFO,
        entity_type="BOOKING",
        entity_id=booking.id,
    )
    db.session.commit()
    return jsonify(
        {
            "ok": True,
            "status": "CHECKED_IN",
            "message": f"Check-in confirmed for {passenger.full_name if passenger else booking.passenger_id}.",
            "checkedInAt": now.isoformat().replace("+00:00", "Z"),
            "booking": booking.to_dict(),
            "passenger": {"id": passenger.id, "fullName": passenger.full_name, "email": passenger.email} if passenger else None,
            "flight": flight.to_dict() if flight else None,
        }
    )


@bookings_comms_bp.post("/<string:booking_id>/rebooking-link/generate")
@roles_required(UserRole.OPERATOR, UserRole.ADMIN)
@csrf_protect
def generate_rebooking_link(booking_id: str):
    body = request.get_json(silent=True) or {}
    force = body.get("force") is True
    booking = db.session.get(Booking, booking_id.strip().upper())
    if booking is None:
        return json_error(404, "NOT_FOUND", f"Booking '{booking_id}' not found.")
    passenger = db.session.get(Passenger, booking.passenger_id)
    flight = db.session.get(Flight, booking.flight_id)
    if passenger is None or flight is None:
        return json_error(400, "INVALID_BOOKING_RELATIONS", "Booking passenger or flight record is missing.")

    disrupted = _is_flight_disrupted(flight)
    if not disrupted and not force:
        return json_error(
            409,
            "FLIGHT_NOT_DISRUPTED",
            f"Flight {flight.flight_number} is not currently disrupted. Pass force=true to generate a manual link.",
        )

    now_dt = _utcnow()
    exp_dt = now_dt + timedelta(hours=72)
    jti = _short_id("RBK")
    token = _sign_token(
        {
            "jti": jti,
            "purpose": "REBOOK",
            "bookingId": booking.id,
            "passengerId": passenger.id,
            "flightId": flight.id,
            "bookingReference": booking.booking_reference,
            "iat": int(now_dt.timestamp()),
            "exp": int(exp_dt.timestamp()),
        }
    )
    db.session.add(
        PassengerToken(
            jti=jti,
            purpose="REBOOK",
            booking_id=booking.id,
            passenger_id=passenger.id,
            flight_id=flight.id,
            booking_reference=booking.booking_reference,
            token_preview=f"{token[:14]}…{token[-6:]}",
            created_at=now_dt,
            expires_at=exp_dt,
        )
    )
    db.session.commit()
    rebooking_url = f"{_public_base_url()}/#/rebook?token={requests.utils.quote(token, safe='')}"
    return (
        jsonify(
            {
                "ok": True,
                "jti": jti,
                "token": token,
                "rebookingUrl": rebooking_url,
                "expiresAt": exp_dt.isoformat().replace("+00:00", "Z"),
                "disrupted": disrupted,
                "booking": booking.to_dict(),
                "passenger": {"id": passenger.id, "fullName": passenger.full_name, "email": passenger.email},
                "flight": {**flight.to_dict(), "route": _route_label(flight)},
            }
        ),
        201,
    )


@rebooking_bp.get("/options")
def get_rebooking_options():
    raw_token = str(request.args.get("token") or "")
    payload, audit, err = _verify_token(raw_token, "REBOOK")
    if err or not payload or not audit:
        code, ec, msg = err or (400, "INVALID_TOKEN", "Invalid token.")
        return json_error(code, ec, msg)
    booking = db.session.get(Booking, str(payload.get("bookingId")))
    passenger = db.session.get(Passenger, str(payload.get("passengerId")))
    current_flight = db.session.get(Flight, booking.flight_id) if booking else None
    if not booking or not passenger or not current_flight:
        return json_error(404, "NOT_FOUND", "Associated booking record not found.")

    all_flights = db.session.query(Flight).all()
    airports = {a.id: a for a in db.session.query(Airport).all()}
    options: list[dict[str, Any]] = []
    for f in all_flights:
        if f.id == current_flight.id or f.status in (FlightStatus.CANCELLED, FlightStatus.DIVERTED, FlightStatus.ARRIVED):
            continue
        same_route = f.origin_airport_id == current_flight.origin_airport_id and f.destination_airport_id == current_flight.destination_airport_id
        same_orig = f.origin_airport_id == current_flight.origin_airport_id
        same_dest = f.destination_airport_id == current_flight.destination_airport_id
        tier = "EXACT_ROUTE" if same_route else "SAME_ORIGIN" if same_orig else "SAME_DESTINATION" if same_dest else "NETWORK_ALTERNATIVE"
        rank = 4 if same_route else 3 if same_orig else 2 if same_dest else 1
        orig_iata = airports[f.origin_airport_id].iata_code if f.origin_airport_id in airports else f.origin_airport_id
        dest_iata = airports[f.destination_airport_id].iata_code if f.destination_airport_id in airports else f.destination_airport_id
        options.append(
            {
                "flightId": f.id,
                "flightNumber": f.flight_number,
                "originIata": orig_iata,
                "destinationIata": dest_iata,
                "route": f"{orig_iata} → {dest_iata}",
                "scheduledDepartureTime": f.scheduled_departure_time.isoformat().replace("+00:00", "Z"),
                "estimatedDepartureTime": f.estimated_departure_time.isoformat().replace("+00:00", "Z"),
                "scheduledArrivalTime": f.scheduled_arrival_time.isoformat().replace("+00:00", "Z"),
                "status": f.status.value if isinstance(f.status, FlightStatus) else str(f.status),
                "matchTier": tier,
                "suggestedSeat": _pick_available_seat(f.id),
                "rank": rank,
            }
        )
    options.sort(key=lambda o: (-o["rank"], o["estimatedDepartureTime"]))
    return jsonify(
        {
            "ok": True,
            "alreadyUsed": audit.used_at is not None,
            "rebookedToFlightId": audit.rebooked_to_flight_id,
            "expiresAt": audit.expires_at.isoformat().replace("+00:00", "Z"),
            "booking": booking.to_dict(),
            "passenger": {"id": passenger.id, "fullName": passenger.full_name, "email": passenger.email},
            "currentFlight": {**current_flight.to_dict(), "route": _route_label(current_flight)},
            "options": options,
        }
    )


@rebooking_bp.post("/confirm")
def confirm_rebooking():
    body, err = require_json_object()
    if err:
        return err
    raw_token = str(body.get("token") or "")
    new_flight_id = str(body.get("newFlightId") or "").strip().upper()
    preferred_seat = str(body.get("preferredSeat") or "").strip() or None
    if not new_flight_id:
        return json_error(400, "VALIDATION_ERROR", "newFlightId is required.")

    payload, audit, verr = _verify_token(raw_token, "REBOOK")
    if verr or not payload or not audit:
        code, ec, msg = verr or (400, "INVALID_TOKEN", "Invalid token.")
        return json_error(code, ec, msg)
    if audit.used_at is not None:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "TOKEN_ALREADY_USED",
                    "error": "This rebooking link has already been used.",
                    "rebookedToFlightId": audit.rebooked_to_flight_id,
                }
            ),
            409,
        )

    booking = db.session.get(Booking, str(payload.get("bookingId")))
    passenger = db.session.get(Passenger, str(payload.get("passengerId")))
    new_flight = db.session.get(Flight, new_flight_id)
    if not booking or not passenger:
        return json_error(404, "NOT_FOUND", "Booking not found.")
    if not new_flight:
        return json_error(404, "NOT_FOUND", f"Alternative flight '{new_flight_id}' not found.")
    if new_flight.id == booking.flight_id:
        return json_error(400, "SAME_FLIGHT", "Select a different alternative flight.")
    if new_flight.status in (FlightStatus.CANCELLED, FlightStatus.DIVERTED, FlightStatus.ARRIVED):
        return json_error(409, "FLIGHT_UNAVAILABLE", f"Flight {new_flight.flight_number} cannot accept rebookings.")

    previous_flight_id = booking.flight_id
    assigned_seat = _pick_available_seat(new_flight.id, preferred_seat)
    now = _utcnow()
    booking.flight_id = new_flight.id
    booking.seat_number = assigned_seat
    booking.booking_status = BookingStatus.CONFIRMED
    booking.travel_status = TravelStatus.UPCOMING
    booking.updated_at = now
    audit.used_at = now
    audit.used_action = "REBOOKED"
    audit.rebooked_to_flight_id = new_flight.id

    _log_notification(
        title=f"Passenger Rebooked: {booking.booking_reference}",
        message=f"{passenger.full_name} moved from {previous_flight_id} to {new_flight.flight_number} (Seat {assigned_seat}).",
        severity=NotificationSeverity.INFO,
        entity_type="BOOKING",
        entity_id=booking.id,
    )
    db.session.commit()
    return jsonify(
        {
            "ok": True,
            "status": "REBOOKED",
            "message": f"Booking {booking.booking_reference} rebooked onto {new_flight.flight_number}, seat {assigned_seat}.",
            "previousFlightId": previous_flight_id,
            "rebookedAt": now.isoformat().replace("+00:00", "Z"),
            "booking": booking.to_dict(),
            "passenger": {"id": passenger.id, "fullName": passenger.full_name, "email": passenger.email},
            "newFlight": {**new_flight.to_dict(), "route": _route_label(new_flight)},
        }
    )


_TWILIO_MESSAGE_SID_RE = re.compile(r"^(?:SM|MM)[0-9a-fA-F]{32}$")
_ALLOWED_TWILIO_STATUSES = {
    "queued",
    "accepted",
    "sending",
    "sent",
    "delivered",
    "read",
    "undelivered",
    "failed",
    "canceled",
}


def compute_twilio_signature(url: str, params: dict[str, Any], auth_token: str) -> str:
    """Compute Twilio HMAC-SHA1 request signature over URL + sorted POST parameters."""
    data = url + "".join(f"{k}{'' if params[k] is None else params[k]}" for k in sorted(params.keys()))
    digest = hmac.new(auth_token.encode("utf-8"), data.encode("utf-8"), hashlib.sha1).digest()
    return base64.b64encode(digest).decode("ascii")


def _verify_twilio_webhook_signature(params: dict[str, Any]) -> tuple[bool, bool, tuple[int, str, str] | None]:
    """Validate X-Twilio-Signature unless TWILIO_WEBHOOK_ENFORCE_SIGNATURE is explicitly false."""
    enforce_raw = (os.getenv("TWILIO_WEBHOOK_ENFORCE_SIGNATURE") or "true").strip().lower()
    enforce = enforce_raw not in {"false", "0", "no"}
    if not enforce:
        return True, False, None

    auth_token = (os.getenv("TWILIO_AUTH_TOKEN") or "").strip()
    if not auth_token:
        return (
            False,
            False,
            (
                503,
                "WEBHOOK_NOT_CONFIGURED",
                "TWILIO_AUTH_TOKEN is not configured; webhook signature verification cannot proceed.",
            ),
        )

    provided = (request.headers.get("X-Twilio-Signature") or "").strip()
    if not provided:
        return False, False, (403, "MISSING_SIGNATURE", "Missing X-Twilio-Signature header.")

    candidates: list[str] = []
    public_base = (os.getenv("NGROK_PUBLIC_URL") or os.getenv("PASSENGER_PUBLIC_APP_URL") or "").strip().rstrip("/")
    path_with_query = request.full_path.rstrip("?") if request.query_string else request.path
    if public_base.startswith(("https://", "http://")):
        candidates.append(f"{public_base}{path_with_query}")
    proto = (request.headers.get("X-Forwarded-Proto") or request.scheme or "https").split(",")[0].strip()
    host = (request.headers.get("X-Forwarded-Host") or request.host or "").split(",")[0].strip()
    if host:
        candidates.append(f"{proto}://{host}{path_with_query}")

    for candidate in dict.fromkeys(candidates):
        expected = compute_twilio_signature(candidate, params, auth_token)
        if hmac.compare_digest(provided, expected):
            return True, True, None

    return False, False, (403, "INVALID_SIGNATURE", "Invalid X-Twilio-Signature header.")


def _extract_webhook_params() -> dict[str, Any] | None:
    if request.is_json:
        payload = request.get_json(silent=True)
        return payload if isinstance(payload, dict) else None
    if request.form:
        return {k: v for k, v in request.form.items()}
    return None


@comms_bp.post("/whatsapp/webhook")
def whatsapp_inbound_webhook():
    """Receive inbound Twilio WhatsApp webhooks with HMAC-SHA1 signature validation."""
    params = _extract_webhook_params()
    if params is None:
        return json_error(400, "INVALID_PAYLOAD", "Webhook payload must be a form or JSON object.")

    ok, _verified, err = _verify_twilio_webhook_signature(params)
    if not ok and err is not None:
        return json_error(*err)

    message_sid = str(params.get("MessageSid") or "").strip()
    from_raw = str(params.get("From") or "").strip()
    message_body = str(params.get("Body") or "").strip()
    if not message_sid and not from_raw and not message_body:
        return json_error(400, "MISSING_FIELDS", "Webhook payload must include MessageSid, From, or Body.")
    if message_sid and not _TWILIO_MESSAGE_SID_RE.match(message_sid):
        return json_error(400, "INVALID_MESSAGE_SID", "Invalid MessageSid format.")

    return (
        '<?xml version="1.0" encoding="UTF-8"?><Response></Response>',
        200,
        {"Content-Type": "text/xml; charset=utf-8"},
    )


@comms_bp.post("/whatsapp/status-callback")
def whatsapp_status_callback():
    """Receive Twilio WhatsApp delivery status callbacks and update matching message log rows."""
    params = _extract_webhook_params()
    if params is None:
        return json_error(400, "INVALID_PAYLOAD", "Status callback payload must be a form or JSON object.")

    ok, verified, err = _verify_twilio_webhook_signature(params)
    if not ok and err is not None:
        return json_error(*err)

    message_sid = str(params.get("MessageSid") or "").strip()
    raw_status = str(params.get("MessageStatus") or "").strip().lower()
    if not message_sid or not _TWILIO_MESSAGE_SID_RE.match(message_sid):
        return json_error(400, "INVALID_MESSAGE_SID", "Valid MessageSid is required.")
    if not raw_status or raw_status not in _ALLOWED_TWILIO_STATUSES:
        return json_error(400, "INVALID_MESSAGE_STATUS", "Unsupported or missing MessageStatus.")

    updated = False
    rec = (
        db.session.query(WhatsAppMessage)
        .filter(WhatsAppMessage.twilio_message_sid == message_sid)
        .first()
    )
    if rec is not None:
        rec.delivery_status = raw_status.upper()
        rec.updated_at = _utcnow()
        db.session.commit()
        updated = True

    return jsonify(
        {
            "ok": True,
            "received": True,
            "updated": updated,
            "status": raw_status.upper(),
            "signatureVerified": verified,
        }
    )

