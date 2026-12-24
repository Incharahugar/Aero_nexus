"""Shared request parsing, validation, and error helpers for AeroNexus REST routes."""

from __future__ import annotations

import re
import uuid
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation
from enum import Enum
from typing import TypeVar

from flask import jsonify, request
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from extensions import db

E = TypeVar("E", bound=Enum)

ID_RE = re.compile(r"^[A-Z0-9][A-Z0-9_-]{2,31}$")
IATA_RE = re.compile(r"^[A-Z]{3}$")
FLIGHT_NUM_RE = re.compile(r"^[A-Z0-9]{2,3}\d{1,4}[A-Z]?$")
EMAIL_RE = re.compile(r"^[^\s@]+@[^\s@]+\.[^\s@]{2,}$")
PHONE_RE = re.compile(r"^\+?[0-9][0-9\s\-()]{6,22}$")
IDENT_RE = re.compile(r"^[A-Z0-9][A-Z0-9\-\s/]{4,39}$")
BOOKING_REF_RE = re.compile(r"^[A-Z0-9]{6}$")
SEAT_RE = re.compile(r"^[1-9]\d{0,2}[A-K]$")
GATE_CODE_RE = re.compile(r"^[A-Z0-9][A-Z0-9-]{0,7}$")
TAG_RE = re.compile(r"^[A-Z0-9][A-Z0-9-]{5,15}$")
EMP_CODE_RE = re.compile(r"^[A-Z0-9][A-Z0-9-]{3,19}$")


def json_error(status_code: int, code: str, message: str):
    return jsonify({"ok": False, "code": code, "error": message}), status_code


def require_json_object() -> tuple[dict[str, object] | None, object | None]:
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return None, json_error(400, "INVALID_JSON", "Request body must be a JSON object.")
    return payload, None


def generate_entity_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:8].upper()}"


def parse_string(
    raw: object,
    field: str,
    *,
    required: bool = True,
    min_len: int = 1,
    max_len: int = 255,
    uppercase: bool = False,
    lowercase: bool = False,
    pattern: re.Pattern[str] | None = None,
) -> tuple[str | None, str | None]:
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        if required:
            return None, f"{field} is required."
        return None, None
    if not isinstance(raw, str):
        return None, f"{field} must be a string."
    value = raw.strip()
    if uppercase:
        value = value.upper()
    elif lowercase:
        value = value.lower()
    if len(value) < min_len:
        return None, f"{field} must be at least {min_len} characters."
    if len(value) > max_len:
        return None, f"{field} must be {max_len} characters or fewer."
    if pattern is not None and not pattern.match(value):
        return None, f"{field} format is invalid."
    return value, None


def parse_id(raw: object, field: str, *, default_prefix: str | None = None) -> tuple[str | None, str | None]:
    if (raw is None or (isinstance(raw, str) and not raw.strip())) and default_prefix:
        return generate_entity_id(default_prefix), None
    return parse_string(raw, field, required=True, min_len=3, max_len=32, uppercase=True, pattern=ID_RE)


def parse_enum(raw: object, enum_cls: type[E], field: str, *, default: E | None = None) -> tuple[E | None, str | None]:
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        if default is not None:
            return default, None
        allowed = ", ".join(item.value for item in enum_cls)
        return None, f"{field} is required (allowed: {allowed})."
    if not isinstance(raw, str):
        allowed = ", ".join(item.value for item in enum_cls)
        return None, f"{field} must be one of: {allowed}."
    normalized = raw.strip().upper()
    try:
        return enum_cls(normalized), None
    except ValueError:
        allowed = ", ".join(item.value for item in enum_cls)
        return None, f"{field} must be one of: {allowed}."


def parse_iso_datetime(
    raw: object,
    field: str,
    *,
    required: bool = True,
    default: datetime | None = None,
) -> tuple[datetime | None, str | None]:
    if raw is None or (isinstance(raw, str) and not raw.strip()):
        if default is not None:
            return default, None
        if required:
            return None, f"{field} is required."
        return None, None
    if not isinstance(raw, str):
        return None, f"{field} must be an ISO-8601 datetime string."
    text = raw.strip()
    if text.endswith("Z"):
        text = text[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(text)
    except ValueError:
        return None, f"{field} must be a valid ISO-8601 datetime string."
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    else:
        dt = dt.astimezone(timezone.utc)
    return dt, None


def parse_decimal_range(
    raw: object,
    field: str,
    *,
    min_value: Decimal,
    max_value: Decimal,
    places: int = 1,
) -> tuple[Decimal | None, str | None]:
    if raw is None or isinstance(raw, bool):
        return None, f"{field} is required and must be a number."
    try:
        value = Decimal(str(raw))
    except (InvalidOperation, ValueError):
        return None, f"{field} must be a valid decimal number."
    if not value.is_finite():
        return None, f"{field} must be a finite number."
    quantized = value.quantize(Decimal("1." + ("0" * places)))
    if quantized < min_value or quantized > max_value:
        return None, f"{field} must be between {min_value} and {max_value}."
    return quantized, None


def parse_int_range(
    raw: object,
    field: str,
    *,
    min_value: int,
    max_value: int,
) -> tuple[int | None, str | None]:
    if isinstance(raw, bool) or raw is None:
        return None, f"{field} must be an integer."
    try:
        val = int(raw) if isinstance(raw, int) else int(str(raw).strip())
    except (ValueError, TypeError):
        return None, f"{field} must be an integer."
    if isinstance(raw, float) and not raw.is_integer():
        return None, f"{field} must be a whole number."
    if val < min_value or val > max_value:
        return None, f"{field} must be between {min_value} and {max_value}."
    return val, None


def ensure_exists(model_cls, record_id: str, label: str):
    record = db.session.get(model_cls, record_id)
    if record is None:
        return None, json_error(400, "FOREIGN_KEY_NOT_FOUND", f"Referenced {label} '{record_id}' does not exist.")
    return record, None


def commit_or_error(conflict_message: str = "Record violates a uniqueness, foreign-key, or check constraint."):
    try:
        db.session.commit()
        return None
    except IntegrityError:
        db.session.rollback()
        return json_error(409, "CONFLICT", conflict_message)
    except SQLAlchemyError:
        db.session.rollback()
        return json_error(500, "DATABASE_ERROR", "A database error occurred while saving this record.")
