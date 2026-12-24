"""Safe, repeatable database initializer and migration runner for AeroNexus.

Works with Python's standard-library sqlite3 module (zero external dependencies)
for the default SQLite database (`backend/instance/aeronexus.db` or any
`sqlite:///...` DATABASE_URL). Never drops tables or deletes existing data.

For PostgreSQL DATABASE_URLs, delegates guidance to Flask-SQLAlchemy / Alembic
(`flask --app app init-db && flask --app app seed-db`) without exposing credentials.

Usage:
    python3 backend/scripts/init_db.py
    python3 backend/scripts/init_db.py --verify-only
    python3 backend/scripts/init_db.py --json
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

BACKEND_DIR = Path(__file__).resolve().parent.parent
INSTANCE_DIR = BACKEND_DIR / "instance"
DEFAULT_SQLITE_PATH = INSTANCE_DIR / "aeronexus.db"
MIGRATIONS_DIR = BACKEND_DIR / "migrations_sql"
ENV_PATH = BACKEND_DIR / ".env"

DEMO_AIRPORTS = [
    ("APT-JFK-001", "John F. Kennedy International Airport", "JFK", "New York", "United States"),
    ("APT-LHR-002", "London Heathrow Airport", "LHR", "London", "United Kingdom"),
    ("APT-FRA-003", "Frankfurt Airport", "FRA", "Frankfurt", "Germany"),
    ("APT-DXB-004", "Dubai International Airport", "DXB", "Dubai", "United Arab Emirates"),
    ("APT-SIN-005", "Singapore Changi Airport", "SIN", "Singapore", "Singapore"),
    ("APT-HND-006", "Tokyo Haneda Airport", "HND", "Tokyo", "Japan"),
]

DEMO_FLIGHTS = [
    ("FLT-1001", "AN101", "APT-JFK-001", "APT-LHR-002", "2026-12-21T14:00:00.000Z", "2026-12-21T14:05:00.000Z", "2026-12-21T21:10:00.000Z", "2026-12-21T21:15:00.000Z", "IN_AIR"),
    ("FLT-1002", "AN204", "APT-LHR-002", "APT-FRA-003", "2026-12-21T16:30:00.000Z", "2026-12-21T16:30:00.000Z", "2026-12-21T18:10:00.000Z", "2026-12-21T18:05:00.000Z", "BOARDING"),
    ("FLT-1003", "AN312", "APT-FRA-003", "APT-DXB-004", "2026-12-21T19:00:00.000Z", "2026-12-21T19:45:00.000Z", "2026-12-22T01:25:00.000Z", "2026-12-22T02:10:00.000Z", "DELAYED"),
    ("FLT-1004", "AN418", "APT-DXB-004", "APT-SIN-005", "2026-12-21T07:15:00.000Z", "2026-12-21T07:15:00.000Z", "2026-12-21T14:40:00.000Z", "2026-12-21T14:32:00.000Z", "ARRIVED"),
    ("FLT-1005", "AN522", "APT-SIN-005", "APT-HND-006", "2026-12-21T22:10:00.000Z", "2026-12-21T22:10:00.000Z", "2026-12-22T05:05:00.000Z", "2026-12-22T05:05:00.000Z", "SCHEDULED"),
    ("FLT-1006", "AN609", "APT-HND-006", "APT-JFK-001", "2026-12-21T11:20:00.000Z", "2026-12-21T11:28:00.000Z", "2026-12-22T00:05:00.000Z", "2026-12-22T00:12:00.000Z", "DEPARTED"),
    ("FLT-1007", "AN730", "APT-LHR-002", "APT-JFK-001", "2026-12-22T09:00:00.000Z", "2026-12-22T09:00:00.000Z", "2026-12-22T17:15:00.000Z", "2026-12-22T17:15:00.000Z", "SCHEDULED"),
    ("FLT-1008", "AN815", "APT-SIN-005", "APT-DXB-004", "2026-12-21T13:45:00.000Z", "2026-12-21T13:45:00.000Z", "2026-12-21T21:20:00.000Z", "2026-12-21T21:20:00.000Z", "CANCELLED"),
    ("FLT-1009", "AN910", "APT-DXB-004", "APT-LHR-002", "2026-12-21T15:00:00.000Z", "2026-12-21T15:20:00.000Z", "2026-12-21T22:15:00.000Z", "2026-12-21T23:30:00.000Z", "DIVERTED"),
]

DEMO_PASSENGERS = [
    ("PAX-2001", "Maya Lindholm", "maya.lindholm@example.com", "+1 212 555 0148", "P-US-49208173", "2026-12-10T09:15:00.000Z", "2026-12-18T14:20:00.000Z"),
    ("PAX-2002", "Daniel Okafor", "daniel.okafor@example.com", "+44 20 7946 0821", "P-UK-73154902", "2026-12-11T11:30:00.000Z", "2026-12-19T08:05:00.000Z"),
    ("PAX-2003", "Hannah Weber", "hannah.weber@example.de", "+49 69 5550 1934", "P-DE-C8K42091", "2026-12-12T15:40:00.000Z", "2026-12-20T10:12:00.000Z"),
    ("PAX-2004", "Rohan Kulkarni", "rohan.kulkarni@example.in", "+971 4 555 0276", "P-IN-Z6194820", "2026-12-13T07:50:00.000Z", "2026-12-20T16:45:00.000Z"),
    ("PAX-2005", "Wei Lin Tan", "weilin.tan@example.sg", "+65 6555 0183", "P-SG-E3829104", "2026-12-14T13:10:00.000Z", "2026-12-21T02:00:00.000Z"),
    ("PAX-2006", "Kenji Takahashi", "kenji.takahashi@example.jp", "+81 3 5555 0162", "P-JP-TR904182", "2026-12-15T18:25:00.000Z", "2026-12-21T03:30:00.000Z"),
]

DEMO_BOOKINGS = [
    ("BKG-3001", "ANX7K2", "PAX-2001", "FLT-1001", "2026-12-10T09:22:00.000Z", "12A", "CONFIRMED", "BOARDED", "2026-12-10T09:22:00.000Z", "2026-12-21T13:40:00.000Z"),
    ("BKG-3002", "ANX4M9", "PAX-2002", "FLT-1001", "2026-12-11T11:45:00.000Z", "14C", "CONFIRMED", "BOARDED", "2026-12-11T11:45:00.000Z", "2026-12-21T13:44:00.000Z"),
    ("BKG-3003", "ANX8P1", "PAX-2003", "FLT-1002", "2026-12-12T16:00:00.000Z", "4A", "CONFIRMED", "CHECKED_IN", "2026-12-12T16:00:00.000Z", "2026-12-21T15:10:00.000Z"),
    ("BKG-3004", "ANX2R6", "PAX-2004", "FLT-1003", "2026-12-13T08:05:00.000Z", "18F", "CONFIRMED", "CHECKED_IN", "2026-12-13T08:05:00.000Z", "2026-12-21T16:20:00.000Z"),
    ("BKG-3005", "ANX5T3", "PAX-2005", "FLT-1004", "2026-12-14T13:30:00.000Z", "7D", "COMPLETED", "COMPLETED", "2026-12-14T13:30:00.000Z", "2026-12-21T14:40:00.000Z"),
    ("BKG-3006", "ANX9V4", "PAX-2006", "FLT-1005", "2026-12-15T18:40:00.000Z", "22B", "PENDING", "UPCOMING", "2026-12-15T18:40:00.000Z", "2026-12-15T18:40:00.000Z"),
    ("BKG-3007", "ANX6W8", "PAX-2001", "FLT-1007", "2026-12-18T14:25:00.000Z", "9K", "CONFIRMED", "UPCOMING", "2026-12-18T14:25:00.000Z", "2026-12-18T14:25:00.000Z"),
    ("BKG-3008", "ANX3Y5", "PAX-2004", "FLT-1008", "2026-12-16T10:10:00.000Z", "16E", "CANCELLED", "UPCOMING", "2026-12-16T10:10:00.000Z", "2026-12-21T12:00:00.000Z"),
]

DEMO_GATES = [
    ("GTE-JFK-B12", "APT-JFK-001", "Terminal 4", "B12", "OCCUPIED", "FLT-1001", "2026-12-01T08:00:00.000Z", "2026-12-21T13:30:00.000Z"),
    ("GTE-LHR-A04", "APT-LHR-002", "Terminal 5", "A4", "BOARDING", "FLT-1002", "2026-12-01T08:00:00.000Z", "2026-12-21T15:50:00.000Z"),
    ("GTE-FRA-Z18", "APT-FRA-003", "Terminal 1", "Z18", "OCCUPIED", "FLT-1003", "2026-12-01T08:00:00.000Z", "2026-12-21T18:10:00.000Z"),
    ("GTE-DXB-C22", "APT-DXB-004", "Terminal 3", "C22", "AVAILABLE", None, "2026-12-01T08:00:00.000Z", "2026-12-21T14:55:00.000Z"),
    ("GTE-SIN-D35", "APT-SIN-005", "Terminal 3", "D35", "AVAILABLE", "FLT-1005", "2026-12-01T08:00:00.000Z", "2026-12-21T12:20:00.000Z"),
    ("GTE-HND-112", "APT-HND-006", "Terminal 3", "112", "MAINTENANCE", None, "2026-12-01T08:00:00.000Z", "2026-12-21T06:00:00.000Z"),
]

DEMO_BAGGAGE = [
    ("BAG-4001", "ANX-884012", "BKG-3001", "PAX-2001", "FLT-1001", 21.4, "CHECKED", "IN_TRANSIT", "2026-12-21T11:20:00.000Z", "2026-12-21T14:05:00.000Z"),
    ("BAG-4002", "ANX-884019", "BKG-3002", "PAX-2002", "FLT-1001", 18.0, "CHECKED", "LOADED", "2026-12-21T11:45:00.000Z", "2026-12-21T13:35:00.000Z"),
    ("BAG-4003", "ANX-884027", "BKG-3003", "PAX-2003", "FLT-1002", 8.5, "CABIN", "SCREENED", "2026-12-21T14:30:00.000Z", "2026-12-21T15:05:00.000Z"),
    ("BAG-4004", "ANX-884034", "BKG-3004", "PAX-2004", "FLT-1003", 28.2, "OVERSIZED", "DELAYED", "2026-12-21T16:10:00.000Z", "2026-12-21T18:55:00.000Z"),
    ("BAG-4005", "ANX-884041", "BKG-3005", "PAX-2005", "FLT-1004", 16.7, "CHECKED", "CLAIMED", "2026-12-21T05:25:00.000Z", "2026-12-21T15:00:00.000Z"),
    ("BAG-4006", "ANX-884056", "BKG-3006", "PAX-2006", "FLT-1005", 14.2, "SPECIAL", "CHECKED_IN", "2026-12-21T19:40:00.000Z", "2026-12-21T19:40:00.000Z"),
]

DEMO_CREW = [
    ("CRW-5001", "EMP-1042", "Capt. Claire Bennett", "CAPTAIN", "APT-JFK-001", "FLT-1001", "claire.bennett@aeronexus.aero", "+1 212 555 0211", "ON_DUTY", "2026-11-01T08:00:00.000Z", "2026-12-21T13:15:00.000Z"),
    ("CRW-5002", "EMP-1088", "FO Tomas Novak", "FIRST_OFFICER", "APT-LHR-002", "FLT-1001", "tomas.novak@aeronexus.aero", "+44 20 7946 0419", "ON_DUTY", "2026-11-02T09:30:00.000Z", "2026-12-21T13:15:00.000Z"),
    ("CRW-5003", "EMP-2104", "Amira Al-Mansoori", "PURSER", "APT-DXB-004", "FLT-1003", "amira.almansoori@aeronexus.aero", "+971 4 555 0392", "ACTIVE", "2026-11-05T10:00:00.000Z", "2026-12-21T16:00:00.000Z"),
    ("CRW-5004", "EMP-2219", "Jonas Richter", "FLIGHT_ATTENDANT", "APT-FRA-003", "FLT-1002", "jonas.richter@aeronexus.aero", "+49 69 5550 2841", "ON_DUTY", "2026-11-08T07:45:00.000Z", "2026-12-21T15:30:00.000Z"),
    ("CRW-5005", "EMP-3055", "Priya Subramanian", "FLIGHT_ENGINEER", "APT-SIN-005", "FLT-1005", "priya.subramanian@aeronexus.aero", "+65 6555 0412", "STANDBY", "2026-11-12T12:15:00.000Z", "2026-12-21T08:00:00.000Z"),
    ("CRW-5006", "EMP-3180", "Haruto Sato", "GROUND_CREW", "APT-HND-006", None, "haruto.sato@aeronexus.aero", "+81 3 5555 0488", "OFF_DUTY", "2026-11-15T14:20:00.000Z", "2026-12-21T04:10:00.000Z"),
]

DEMO_DISRUPTIONS = [
    ("DIS-6001", "WEATHER", "HIGH", "Severe crosswinds and low visibility corridor near FRA and DXB hubs.", "Convective storm cells forced ATC flow restrictions affecting outbound slot allocation for AN312 and grounding the connecting AN815 rotation.", "ACTIVE", "2026-12-21T16:40:00.000Z", "2026-12-21T18:55:00.000Z", 0),
    ("DIS-6002", "TECHNICAL", "CRITICAL", "Hydraulic actuator fault discovered during pre-flight inspection.", "Aircraft assigned to AN815 (SIN to DXB) failed primary hydraulic pressure check, requiring unscheduled line maintenance and flight cancellation.", "INVESTIGATING", "2026-12-21T11:30:00.000Z", "2026-12-21T14:20:00.000Z", 0),
    ("DIS-6003", "AIR_TRAFFIC", "MEDIUM", "North Atlantic organized track congestion.", "Elevated westbound traffic required minor slot re-sequencing at JFK, producing a 5-minute departure delay on AN101.", "DETECTED", "2026-12-21T13:50:00.000Z", "2026-12-21T14:05:00.000Z", 0),
    ("DIS-6004", "SECURITY", "LOW", "Temporary secondary screening hold at Terminal 3.", "Automated screening alert triggered a brief belt inspection before AN418 departure. All bags cleared and flight arrived ahead of schedule.", "RESOLVED", "2026-12-21T06:10:00.000Z", "2026-12-21T14:40:00.000Z", 0),
]

DEMO_DISRUPTION_FLIGHTS = [
    ("DIS-6001", "FLT-1003"),
    ("DIS-6001", "FLT-1008"),
    ("DIS-6002", "FLT-1008"),
    ("DIS-6003", "FLT-1001"),
    ("DIS-6004", "FLT-1004"),
]

DEMO_RECOVERY_PLANS = [
    ("RCP-7001", "DIS-6001", "Slot Re-timing & Gate Hold", "Coordinate revised Eurocontrol departure slot (+45 min) for AN312 and retain Gate Z18 to avoid remote-stand transfer.", "FRA Network Operations", "HIGH", "60 min", "IN_PROGRESS", "2026-12-21T16:55:00.000Z", None),
    ("RCP-7002", "DIS-6001", "Passenger Notification & Connection Protection", "Issue revised departure ETA updates to checked-in passengers on AN312 and flag tight DXB onward connections.", "Customer Care Desk", "MEDIUM", "45 min", "PENDING", "2026-12-21T17:15:00.000Z", None),
    ("RCP-7003", "DIS-6002", "Aircraft Swap & Line Maintenance", "Quarantine affected airframe at SIN bay for hydraulic seal replacement and evaluate spare widebody availability.", "SIN Engineering & Maintenance", "CRITICAL", "4h 30m", "IN_PROGRESS", "2026-12-21T12:00:00.000Z", None),
    ("RCP-7004", "DIS-6002", "Booking Re-accommodation", "Rebook impacted AN815 passengers onto alternate DXB departures and process cancellation waivers.", "Rebooking Operations", "HIGH", "2h 00m", "PENDING", "2026-12-21T12:25:00.000Z", None),
    ("RCP-7005", "DIS-6004", "Secondary Baggage Screening Clearance", "Complete manual inspection of flagged baggage items and release loading manifest to ramp team prior to pushback.", "DXB Airport Security", "LOW", "25 min", "COMPLETED", "2026-12-21T06:15:00.000Z", "2026-12-21T06:42:00.000Z"),
]

DEMO_HISTORY = [
    ("HIS-8001", "DIS-6004", "FLT-1004", "Secondary security screening hold reported for outbound baggage.", "Dispatched security supervisor to Terminal 3 screening lane.", None, "DETECTED", "2026-12-21T06:10:00.000Z"),
    ("HIS-8002", "DIS-6004", "FLT-1004", "Manual inspection cleared; baggage released for AN418 departure.", "Confirmed manifest sign-off and closed security hold.", "DETECTED", "RESOLVED", "2026-12-21T06:42:00.000Z"),
    ("HIS-8003", "DIS-6002", "FLT-1008", "Hydraulic actuator fault logged during pre-flight walkaround.", "Raised critical engineering ticket and paused boarding for AN815.", None, "DETECTED", "2026-12-21T11:30:00.000Z"),
    ("HIS-8004", "DIS-6002", "FLT-1008", "Fault escalated after pressure test failed second cycle.", "Assigned SIN Engineering team and initiated flight cancellation protocol.", "DETECTED", "INVESTIGATING", "2026-12-21T12:10:00.000Z"),
    ("HIS-8005", "DIS-6003", "FLT-1001", "ATC slot spacing notice received for North Atlantic westbound corridor.", "Adjusted estimated departure by +5 min on AN101.", None, "DETECTED", "2026-12-21T13:50:00.000Z"),
    ("HIS-8006", "DIS-6001", "FLT-1003", "Crosswind flow restriction activated over FRA departure sector.", "Activated weather delay plan and held Gate Z18 for AN312.", "INVESTIGATING", "ACTIVE", "2026-12-21T18:55:00.000Z"),
]

DEMO_NOTIFICATIONS = [
    ("NTF-9001", "Critical technical fault on AN815", "Hydraulic actuator fault grounded flight AN815 (SIN to DXB). Engineering review and passenger rebooking are required.", "CRITICAL", "DISRUPTION", "UNREAD", "disruption", "DIS-6002", "2026-12-21T12:12:00.000Z", None),
    ("NTF-9002", "Weather slot restriction affecting AN312", "Crosswinds near FRA and DXB activated ATC flow restrictions impacting AN312. Gate Z18 is being held for revised slot.", "HIGH", "DISRUPTION", "UNREAD", "disruption", "DIS-6001", "2026-12-21T18:56:00.000Z", None),
    ("NTF-9003", "Minor ATC delay on AN101", "North Atlantic track congestion added a 5-minute departure delay on flight AN101 (JFK to LHR).", "WARNING", "DISRUPTION", "READ", "disruption", "DIS-6003", "2026-12-21T14:06:00.000Z", "2026-12-21T14:20:00.000Z"),
]

CORE_TABLES = [
    "airports",
    "flights",
    "passengers",
    "bookings",
    "gates",
    "baggage",
    "crew",
    "disruptions",
    "disruption_flights",
    "recovery_plans",
    "operational_history",
    "detection_thresholds",
    "detection_history",
    "notifications",
    "users",
    "revoked_tokens",
    "whatsapp_messages",
    "passenger_tokens",
]


class DatabaseInitError(RuntimeError):
    """Raised when database configuration, connection, migration, or verification fails."""


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def _load_dotenv_database_url() -> str:
    env_url = os.getenv("DATABASE_URL", "").strip()
    if env_url:
        return env_url
    if not ENV_PATH.exists():
        return ""
    try:
        for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
            stripped = line.strip()
            if not stripped or stripped.startswith("#") or not stripped.startswith("DATABASE_URL="):
                continue
            raw_value = stripped.split("=", 1)[1].strip()
            if len(raw_value) >= 2 and raw_value[0] == raw_value[-1] and raw_value[0] in {'"', "'"}:
                raw_value = raw_value[1:-1]
            return raw_value.strip()
    except OSError as exc:
        raise DatabaseInitError(f"Could not read {ENV_PATH.name}: {exc}") from exc
    return ""


def resolve_database_target(override_url: str | None = None) -> tuple[str, Path | None, str]:
    """Return (engine_label, sqlite_path_or_none, safe_redacted_target)."""
    raw = (override_url if override_url is not None else _load_dotenv_database_url()).strip()
    if not raw:
        return ("sqlite", DEFAULT_SQLITE_PATH, f"sqlite:///{DEFAULT_SQLITE_PATH.relative_to(BACKEND_DIR.parent).as_posix()}")

    lowered = raw.lower()
    if lowered.startswith("postgres://") or lowered.startswith("postgresql"):
        parsed = urlparse(raw)
        host = parsed.hostname or "unknown-host"
        port = f":{parsed.port}" if parsed.port else ""
        db_name = (parsed.path or "/").lstrip("/") or "(default)"
        return ("postgresql", None, f"postgresql://{host}{port}/{db_name}")

    if not lowered.startswith("sqlite:"):
        scheme = raw.split(":", 1)[0]
        raise DatabaseInitError(
            f"Unsupported DATABASE_URL scheme '{scheme}'. Expected sqlite:///... or postgresql://..."
        )

    if raw in {"sqlite:///:memory:", "sqlite://"}:
        raise DatabaseInitError(
            "In-memory SQLite DATABASE_URL cannot be persisted by init_db.py. Provide a file path or leave DATABASE_URL blank."
        )

    if raw.startswith("sqlite:////"):
        sqlite_path = Path("/" + raw[len("sqlite:////") :])
    elif raw.startswith("sqlite:///"):
        raw_path = raw[len("sqlite:///") :]
        p = Path(raw_path)
        sqlite_path = p if p.is_absolute() else (BACKEND_DIR / p).resolve()
    else:
        raise DatabaseInitError(
            "Invalid SQLite DATABASE_URL format. Use sqlite:///absolute/path.db or sqlite:///relative.db."
        )

    return ("sqlite", sqlite_path, f"sqlite:///{sqlite_path.as_posix()}")


def _open_sqlite(db_path: Path) -> sqlite3.Connection:
    try:
        db_path.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise DatabaseInitError(f"Failed to create database directory '{db_path.parent}': {exc}") from exc

    try:
        conn = sqlite3.connect(str(db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute("PRAGMA busy_timeout = 5000")
        return conn
    except sqlite3.Error as exc:
        raise DatabaseInitError(f"Failed to connect to SQLite database: {exc}") from exc


def apply_migrations(conn: sqlite3.Connection) -> dict[str, Any]:
    if not MIGRATIONS_DIR.exists():
        raise DatabaseInitError(f"Migrations directory is missing: {MIGRATIONS_DIR}")

    migration_files = sorted(MIGRATIONS_DIR.glob("*.sql"))
    if not migration_files:
        raise DatabaseInitError(f"No SQL migration files found in {MIGRATIONS_DIR}")

    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version VARCHAR(64) NOT NULL PRIMARY KEY,
            name VARCHAR(160) NOT NULL,
            checksum VARCHAR(64) NOT NULL,
            applied_at DATETIME NOT NULL
        )
        """
    )
    conn.commit()

    applied_rows = conn.execute("SELECT version, checksum FROM schema_migrations").fetchall()
    applied_map = {row["version"]: row["checksum"] for row in applied_rows}

    newly_applied: list[str] = []
    skipped: list[str] = []

    for mf in migration_files:
        version = mf.name.split("_", 1)[0]
        sql_text = mf.read_text(encoding="utf-8")
        checksum = hashlib.sha256(sql_text.encode("utf-8")).hexdigest()

        if version in applied_map:
            skipped.append(mf.name)
            continue

        try:
            conn.executescript(sql_text)
            conn.execute("PRAGMA foreign_keys = ON")
            conn.execute(
                "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)",
                (version, mf.name, checksum, _utc_now_iso()),
            )
            conn.commit()
            newly_applied.append(mf.name)
        except sqlite3.Error as exc:
            conn.rollback()
            raise DatabaseInitError(f"Migration '{mf.name}' failed: {exc}") from exc

    return {
        "totalFiles": len(migration_files),
        "appliedNow": newly_applied,
        "alreadyApplied": skipped,
        "latestVersion": migration_files[-1].name.split("_", 1)[0],
    }


def _insert_ignore_count(conn: sqlite3.Connection, sql: str, rows: list[tuple[Any, ...]]) -> int:
    before = conn.total_changes
    conn.executemany(sql, rows)
    return conn.total_changes - before


def seed_demo_data(conn: sqlite3.Connection) -> dict[str, int]:
    """Idempotently seed AeroNexus demo records without overwriting existing rows."""
    inserted: dict[str, int] = {}
    now = _utc_now_iso()

    try:
        conn.execute("BEGIN")

        # Airports: skip if either id OR iata_code already exists so custom records are preserved.
        airport_added = 0
        for row in DEMO_AIRPORTS:
            cur = conn.execute(
                "SELECT 1 FROM airports WHERE id = ? OR UPPER(iata_code) = UPPER(?)",
                (row[0], row[2]),
            ).fetchone()
            if cur is None:
                conn.execute(
                    "INSERT INTO airports (id, name, iata_code, city, country) VALUES (?, ?, ?, ?, ?)",
                    row,
                )
                airport_added += 1
        inserted["airports"] = airport_added

        inserted["flights"] = _insert_ignore_count(
            conn,
            """INSERT OR IGNORE INTO flights (
                id, flight_number, origin_airport_id, destination_airport_id,
                scheduled_departure_time, estimated_departure_time,
                scheduled_arrival_time, estimated_arrival_time, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            DEMO_FLIGHTS,
        )
        inserted["passengers"] = _insert_ignore_count(
            conn,
            """INSERT OR IGNORE INTO passengers (
                id, full_name, email, phone_number, identification_number, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)""",
            DEMO_PASSENGERS,
        )
        inserted["bookings"] = _insert_ignore_count(
            conn,
            """INSERT OR IGNORE INTO bookings (
                id, booking_reference, passenger_id, flight_id, booking_date,
                seat_number, booking_status, travel_status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            DEMO_BOOKINGS,
        )
        inserted["gates"] = _insert_ignore_count(
            conn,
            """INSERT OR IGNORE INTO gates (
                id, airport_id, terminal, gate_code, status, assigned_flight_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            DEMO_GATES,
        )
        inserted["baggage"] = _insert_ignore_count(
            conn,
            """INSERT OR IGNORE INTO baggage (
                id, tag_number, booking_id, passenger_id, flight_id,
                weight_kg, baggage_type, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            DEMO_BAGGAGE,
        )
        inserted["crew"] = _insert_ignore_count(
            conn,
            """INSERT OR IGNORE INTO crew (
                id, employee_code, full_name, role, base_airport_id, assigned_flight_id,
                email, phone_number, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            DEMO_CREW,
        )
        inserted["disruptions"] = _insert_ignore_count(
            conn,
            """INSERT OR IGNORE INTO disruptions (
                id, disruption_type, severity, root_cause, description,
                status, reported_at, updated_at, detected_by_engine
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            DEMO_DISRUPTIONS,
        )
        inserted["disruption_flights"] = _insert_ignore_count(
            conn,
            "INSERT OR IGNORE INTO disruption_flights (disruption_id, flight_id) VALUES (?, ?)",
            DEMO_DISRUPTION_FLIGHTS,
        )
        inserted["recovery_plans"] = _insert_ignore_count(
            conn,
            """INSERT OR IGNORE INTO recovery_plans (
                id, disruption_id, recovery_strategy, action_description, assigned_team,
                priority, estimated_recovery_time, status, created_at, completed_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            DEMO_RECOVERY_PLANS,
        )
        inserted["operational_history"] = _insert_ignore_count(
            conn,
            """INSERT OR IGNORE INTO operational_history (
                id, disruption_id, flight_id, event_description, action_taken,
                previous_status, new_status, timestamp
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            DEMO_HISTORY,
        )
        inserted["detection_thresholds"] = _insert_ignore_count(
            conn,
            """INSERT OR IGNORE INTO detection_thresholds (
                id, delay_threshold_minutes, significant_delay_threshold_minutes,
                major_delay_threshold_minutes, updated_at
            ) VALUES (?, ?, ?, ?, ?)""",
            [(1, 15, 30, 60, now)],
        )
        inserted["notifications"] = _insert_ignore_count(
            conn,
            """INSERT OR IGNORE INTO notifications (
                id, title, message, severity, category, status,
                related_entity_type, related_entity_id, created_at, read_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
            DEMO_NOTIFICATIONS,
        )

        conn.commit()
        return inserted
    except sqlite3.Error as exc:
        conn.rollback()
        raise DatabaseInitError(f"Failed while seeding demonstration records: {exc}") from exc


def verify_database(conn: sqlite3.Connection) -> dict[str, Any]:
    integrity_row = conn.execute("PRAGMA integrity_check").fetchone()
    integrity_ok = bool(integrity_row and str(integrity_row[0]).lower() == "ok")
    fk_violations = conn.execute("PRAGMA foreign_key_check").fetchall()

    existing_tables = {
        row[0]
        for row in conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
        ).fetchall()
    }
    missing_tables = [tbl for tbl in CORE_TABLES if tbl not in existing_tables]

    counts: dict[str, int] = {}
    for tbl in CORE_TABLES:
        if tbl in existing_tables:
            counts[tbl] = int(conn.execute(f"SELECT COUNT(*) FROM {tbl}").fetchone()[0])

    airports_out: list[dict[str, Any]] = []
    if "airports" in existing_tables:
        airport_rows = conn.execute(
            "SELECT id, iata_code, name, city, country FROM airports ORDER BY iata_code ASC"
        ).fetchall()
        for apt in airport_rows:
            aid = apt["id"]
            flights = conn.execute(
                "SELECT id, status FROM flights WHERE origin_airport_id = ? OR destination_airport_id = ?",
                (aid, aid),
            ).fetchall()
            gates = conn.execute(
                "SELECT status FROM gates WHERE airport_id = ?",
                (aid,),
            ).fetchall()
            flight_ids = [f["id"] for f in flights]
            delayed = sum(1 for f in flights if f["status"] == "DELAYED")
            cancelled_or_diverted = sum(
                1 for f in flights if f["status"] in ("CANCELLED", "DIVERTED")
            )
            maint_or_closed = sum(1 for g in gates if g["status"] in ("MAINTENANCE", "CLOSED"))
            avail_gates = sum(1 for g in gates if g["status"] == "AVAILABLE")

            active_dis_severities: list[str] = []
            if flight_ids:
                placeholders = ",".join("?" for _ in flight_ids)
                dis_rows = conn.execute(
                    f"""
                    SELECT DISTINCT d.id, d.severity
                    FROM disruptions d
                    JOIN disruption_flights df ON df.disruption_id = d.id
                    WHERE d.status <> 'RESOLVED' AND df.flight_id IN ({placeholders})
                    """,
                    flight_ids,
                ).fetchall()
                active_dis_severities = [r["severity"] for r in dis_rows]

            if cancelled_or_diverted > 0 or "CRITICAL" in active_dis_severities:
                health_status = "CRITICAL"
            elif active_dis_severities or maint_or_closed > 0:
                health_status = "DISRUPTED"
            elif delayed > 0:
                health_status = "DELAYED"
            else:
                health_status = "NORMAL"

            airports_out.append(
                {
                    "id": aid,
                    "iataCode": apt["iata_code"],
                    "name": apt["name"],
                    "city": apt["city"],
                    "country": apt["country"],
                    "healthStatus": health_status,
                    "linkedFlights": len(flights),
                    "gates": len(gates),
                    "availableGates": avail_gates,
                    "activeDisruptions": len(active_dis_severities),
                }
            )

    present_codes = {a["iataCode"] for a in airports_out}
    required_codes = ["JFK", "LHR", "FRA", "DXB", "SIN", "HND"]
    missing_codes = [c for c in required_codes if c not in present_codes]

    applied_migrations = []
    if "schema_migrations" in existing_tables:
        applied_migrations = [
            {"version": r["version"], "name": r["name"], "appliedAt": r["applied_at"]}
            for r in conn.execute(
                "SELECT version, name, applied_at FROM schema_migrations ORDER BY version ASC"
            ).fetchall()
        ]

    return {
        "integrityOk": integrity_ok,
        "foreignKeyViolations": len(fk_violations),
        "missingTables": missing_tables,
        "missingRequiredAirports": missing_codes,
        "appliedMigrations": applied_migrations,
        "counts": counts,
        "airports": airports_out,
    }


def initialize_and_verify(
    *, verify_only: bool = False, override_url: str | None = None
) -> dict[str, Any]:
    engine, sqlite_path, safe_target = resolve_database_target(override_url)
    if engine != "sqlite" or sqlite_path is None:
        raise DatabaseInitError(
            f"Target database is {safe_target}. Run migrations with Flask/Alembic: "
            "`cd backend && flask --app app init-db && flask --app app seed-db` "
            "(requires psycopg[binary] and Flask-SQLAlchemy installed)."
        )

    if verify_only and not sqlite_path.exists():
        raise DatabaseInitError(f"Database file does not exist yet: {safe_target}")

    conn = _open_sqlite(sqlite_path)
    try:
        conn.execute("SELECT 1").fetchone()
        migration_result = None
        seed_result = None
        if not verify_only:
            migration_result = apply_migrations(conn)
            seed_result = seed_demo_data(conn)
        verification = verify_database(conn)
        if not verification["integrityOk"]:
            raise DatabaseInitError("SQLite PRAGMA integrity_check failed.")
        if verification["foreignKeyViolations"] > 0:
            raise DatabaseInitError(
                f"Found {verification['foreignKeyViolations']} foreign-key constraint violation(s)."
            )
        if verification["missingTables"]:
            raise DatabaseInitError(
                f"Missing required database tables: {', '.join(verification['missingTables'])}"
            )
        return {
            "ok": True,
            "engine": engine,
            "target": safe_target,
            "databaseFileExists": sqlite_path.exists(),
            "databaseSizeBytes": sqlite_path.stat().st_size if sqlite_path.exists() else 0,
            "migrations": migration_result,
            "seeded": seed_result,
            "verification": verification,
        }
    finally:
        conn.close()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Safely initialize, migrate, seed, and verify the AeroNexus SQLite database."
    )
    parser.add_argument(
        "--verify-only",
        action="store_true",
        help="Verify connection, migrations, and data without modifying the database.",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Print structured JSON output.",
    )
    parser.add_argument(
        "--database-url",
        default=None,
        help="Optional DATABASE_URL override (sqlite:///...).",
    )
    args = parser.parse_args()

    try:
        result = initialize_and_verify(
            verify_only=args.verify_only,
            override_url=args.database_url,
        )
    except DatabaseInitError as exc:
        if args.json:
            print(json.dumps({"ok": False, "error": str(exc)}, indent=2))
        else:
            print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(result, indent=2))
        return 0

    ver = result["verification"]
    print(f"Database status : CONNECTED ({result['target']})")
    print(f"File size       : {result['databaseSizeBytes']} bytes")
    if result["migrations"]:
        print(
            f"Migrations      : {len(result['migrations']['appliedNow'])} applied now, "
            f"{len(result['migrations']['alreadyApplied'])} already applied "
            f"(latest {result['migrations']['latestVersion']})"
        )
    print(f"Integrity check : {'OK' if ver['integrityOk'] else 'FAILED'} (FK violations: {ver['foreignKeyViolations']})")
    print(f"Airports count  : {ver['counts'].get('airports', 0)} (missing required: {ver['missingRequiredAirports']})")
    print(f"Flights count   : {ver['counts'].get('flights', 0)}")
    print(f"Gates / Crew    : {ver['counts'].get('gates', 0)} / {ver['counts'].get('crew', 0)}")
    print(f"Baggage / Disr. : {ver['counts'].get('baggage', 0)} / {ver['counts'].get('disruptions', 0)}")
    for apt in ver["airports"]:
        print(
            f"  - {apt['iataCode']} ({apt['id']}): {apt['name']} | {apt['city']}, {apt['country']} "
            f"| Status: {apt['healthStatus']} | Flights: {apt['linkedFlights']} | Gates: {apt['availableGates']}/{apt['gates']}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
