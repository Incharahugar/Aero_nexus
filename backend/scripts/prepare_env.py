"""Safe, idempotent environment preparation and redacted readiness checker.

Automates:
- Creating backend/.env from backend/.env.example if missing (never overwrites).
- Generating a strong random SECRET_KEY locally if blank or still a placeholder.
- Reporting configuration status without ever printing secret values.

Usage:
    python scripts/prepare_env.py
    python scripts/prepare_env.py --check-only
"""

from __future__ import annotations

import argparse
import os
import secrets
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
ENV_EXAMPLE_PATH = BACKEND_DIR / ".env.example"
ENV_PATH = BACKEND_DIR / ".env"

PLACEHOLDER_MARKERS = (
    "replace_with",
    "change_me",
    "your_secret",
    "your_opensky",
    "example_secret",
    "paste_generated",
)


def _is_placeholder_or_empty(value: str, min_length: int = 1) -> bool:
    cleaned = value.strip()
    if len(cleaned) < min_length:
        return True
    lowered = cleaned.lower()
    return any(marker in lowered for marker in PLACEHOLDER_MARKERS)


def _parse_env_values(lines: list[str]) -> dict[str, str]:
    values: dict[str, str] = {}
    for line in lines:
        stripped = line.strip()
        if not stripped or stripped.startswith("#") or "=" not in stripped:
            continue
        key, raw_value = stripped.split("=", 1)
        key = key.strip()
        value = raw_value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in {'"', "'"}:
            value = value[1:-1]
        values[key] = value
    return values


def _upsert_secret_key(lines: list[str], new_secret: str) -> tuple[list[str], bool]:
    updated: list[str] = []
    found = False
    changed = False

    for line in lines:
        stripped = line.strip()
        if not stripped.startswith("#") and stripped.startswith("SECRET_KEY="):
            found = True
            current = stripped.split("=", 1)[1].strip()
            if _is_placeholder_or_empty(current, min_length=16):
                updated.append(f"SECRET_KEY={new_secret}\n")
                changed = True
            else:
                updated.append(line if line.endswith("\n") else line + "\n")
        else:
            updated.append(line if line.endswith("\n") else line + "\n")

    if not found:
        if updated and not updated[-1].endswith("\n"):
            updated[-1] += "\n"
        updated.append(f"SECRET_KEY={new_secret}\n")
        changed = True

    return updated, changed


def _status_line(label: str, state: str, note: str = "") -> str:
    suffix = f" - {note}" if note else ""
    return f"  [{state}] {label}{suffix}"


def _print_readiness(values: dict[str, str], env_exists: bool, secret_generated: bool) -> int:
    print("AeroNexus backend/.env readiness (values hidden):")

    if not env_exists:
        print(_status_line("backend/.env", "MISSING", "Run scripts/verify_phase1.ps1 or copy from .env.example"))
        return 1

    secret_val = values.get("SECRET_KEY", "")
    if secret_generated:
        print(_status_line("SECRET_KEY", "GENERATED", "Strong 64-char random hex key written locally"))
    elif _is_placeholder_or_empty(secret_val, min_length=16):
        print(_status_line("SECRET_KEY", "NEEDS_VALUE", "Blank or placeholder"))
    else:
        print(_status_line("SECRET_KEY", "CONFIGURED", "Present and non-placeholder"))

    db_url = values.get("DATABASE_URL", "")
    if db_url.strip():
        scheme = db_url.split(":", 1)[0]
        print(_status_line("DATABASE_URL", "CUSTOM", f"Scheme: {scheme}"))
    else:
        print(_status_line("DATABASE_URL", "DEFAULT", "SQLite at backend/instance/aeronexus.db"))

    client_id = values.get("OPENSKY_CLIENT_ID", "")
    client_secret = values.get("OPENSKY_CLIENT_SECRET", "")
    if _is_placeholder_or_empty(client_id) or _is_placeholder_or_empty(client_secret):
        print(
            _status_line(
                "OpenSky credentials",
                "MANUAL_REQUIRED",
                "Add OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET in backend/.env for live states",
            )
        )
    else:
        print(_status_line("OpenSky credentials", "CONFIGURED", "Both values set (live check runs locally)"))

    gemini_key = values.get("GEMINI_API_KEY", "")
    if _is_placeholder_or_empty(gemini_key):
        print(_status_line("GEMINI_API_KEY", "OPTIONAL_UNSET", "AI analysis uses deterministic fallback if unset"))
    else:
        print(_status_line("GEMINI_API_KEY", "CONFIGURED", "Present (value hidden)"))

    groq_key = values.get("GROQ_API_KEY", "")
    if _is_placeholder_or_empty(groq_key):
        print(_status_line("GROQ_API_KEY", "OPTIONAL_UNSET", "Groq fallback disabled until configured"))
    else:
        print(_status_line("GROQ_API_KEY", "CONFIGURED", "Present (value hidden)"))

    twilio_sid = values.get("TWILIO_ACCOUNT_SID", "")
    twilio_token = values.get("TWILIO_AUTH_TOKEN", "")
    twilio_from = values.get("TWILIO_WHATSAPP_FROM", "")
    twilio_content = values.get("TWILIO_CONTENT_SID", "")
    if (
        _is_placeholder_or_empty(twilio_sid)
        or _is_placeholder_or_empty(twilio_token)
        or _is_placeholder_or_empty(twilio_from)
    ):
        print(
            _status_line(
                "Twilio WhatsApp",
                "OPTIONAL_UNSET",
                "Runs in SIMULATED mode until SID, token, and sender are set",
            )
        )
    else:
        mode_note = "Content Template mode available" if twilio_content.strip() else "Body/Sandbox mode (no TWILIO_CONTENT_SID)"
        print(_status_line("Twilio WhatsApp", "CONFIGURED", f"{mode_note} (values hidden)"))

    pax_secret = values.get("PASSENGER_TOKEN_SECRET", "")
    if _is_placeholder_or_empty(pax_secret, min_length=16):
        print(
            _status_line(
                "PASSENGER_TOKEN_SECRET",
                "OPTIONAL_UNSET",
                "Defaults to SECRET_KEY (set dedicated secret in production)",
            )
        )
    else:
        print(_status_line("PASSENGER_TOKEN_SECRET", "CONFIGURED", "Present and non-placeholder"))

    admin_email = values.get("BOOTSTRAP_ADMIN_EMAIL", "")
    admin_password = values.get("BOOTSTRAP_ADMIN_PASSWORD", "")
    if admin_email.strip() and admin_password.strip():
        print(_status_line("Bootstrap ADMIN", "CONFIGURED", "Will be created on seed-db if absent"))
    elif admin_email.strip() or admin_password.strip():
        print(
            _status_line(
                "Bootstrap ADMIN",
                "PARTIAL",
                "Set both BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD to auto-create an ADMIN",
            )
        )
    else:
        print(
            _status_line(
                "Bootstrap ADMIN",
                "OPTIONAL",
                "Leave blank to skip, or set email/password in backend/.env before seed-db",
            )
        )

    ngrok_token = values.get("NGROK_AUTHTOKEN", "")
    if _is_placeholder_or_empty(ngrok_token):
        print(
            _status_line(
                "NGROK_AUTHTOKEN",
                "OPTIONAL_UNSET",
                "Required only when launching a public Ngrok HTTPS tunnel (never commit)",
            )
        )
    else:
        print(_status_line("NGROK_AUTHTOKEN", "CONFIGURED", "Present (value hidden)"))

    ngrok_url = values.get("NGROK_PUBLIC_URL", "")
    if not ngrok_url.strip():
        print(
            _status_line(
                "NGROK_PUBLIC_URL",
                "OPTIONAL_UNSET",
                "Set to your active https:// Ngrok URL when running publicly",
            )
        )
    else:
        print(_status_line("NGROK_PUBLIC_URL", "CONFIGURED", "Public URL set (non-secret)"))

    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Safely create backend/.env (if missing), generate SECRET_KEY, and inspect readiness."
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="Do not create or modify backend/.env; print redacted status only.",
    )
    args = parser.parse_args()

    if not ENV_EXAMPLE_PATH.exists():
        print(f"ERROR: Missing template file: {ENV_EXAMPLE_PATH}", file=sys.stderr)
        return 1

    if args.check_only:
        if not ENV_PATH.exists():
            return _print_readiness({}, env_exists=False, secret_generated=False)
        lines = ENV_PATH.read_text(encoding="utf-8").splitlines(keepends=True)
        values = _parse_env_values(lines)
        return _print_readiness(values, env_exists=True, secret_generated=False)

    created = False
    if ENV_PATH.exists():
        lines = ENV_PATH.read_text(encoding="utf-8").splitlines(keepends=True)
        print("Found existing backend/.env (preserved without overwriting existing credentials).")
    else:
        lines = ENV_EXAMPLE_PATH.read_text(encoding="utf-8").splitlines(keepends=True)
        created = True

    updated_lines, secret_generated = _upsert_secret_key(lines, secrets.token_hex(32))

    if created or secret_generated:
        ENV_PATH.write_text("".join(updated_lines), encoding="utf-8")
        try:
            os.chmod(ENV_PATH, 0o600)
        except OSError:
            pass
        if created:
            print("Created backend/.env from backend/.env.example.")

    final_values = _parse_env_values(updated_lines)
    return _print_readiness(final_values, env_exists=True, secret_generated=secret_generated)


if __name__ == "__main__":
    raise SystemExit(main())
