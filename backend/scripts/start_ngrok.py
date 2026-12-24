"""Safe Ngrok HTTPS tunnel launcher and token validator for AeroNexus (Flask port 5000).

Security guarantees:
- Reads NGROK_AUTHTOKEN strictly from the process environment or backend/.env.
- Never prints, logs, or passes the token as a CLI argument.
- Validates missing, placeholder, and malformed tokens with clear error messages.
- Preserves existing local development settings and never modifies backend/.env.

Usage:
  python3 backend/scripts/start_ngrok.py --check-only
  python3 backend/scripts/start_ngrok.py --port 5000
"""

from __future__ import annotations

import argparse
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
BACKEND_ENV_PATH = BACKEND_DIR / ".env"

PLACEHOLDER_MARKERS = (
    "your_ngrok",
    "replace_with",
    "change_me",
    "example",
    "placeholder",
    "<your",
)

# Typical Ngrok authtokens are long base62/underscore/hyphen strings with no whitespace.
TOKEN_FORMAT_RE = re.compile(r"^[A-Za-z0-9_-]{20,256}$")


def _load_env_file_value(env_path: Path, key: str) -> str | None:
    """Read a single key from a .env file without external dependencies."""
    if not env_path.is_file():
        return None
    try:
        for raw_line in env_path.read_text(encoding="utf-8").splitlines():
            line = raw_line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            if k.strip() == key:
                return v.strip().strip('"').strip("'")
    except OSError:
        return None
    return None


def resolve_env_value(key: str, default: str = "") -> str:
    env_val = os.environ.get(key)
    if env_val is not None and env_val.strip():
        return env_val.strip()
    file_val = _load_env_file_value(BACKEND_ENV_PATH, key)
    if file_val is not None and file_val.strip():
        return file_val.strip()
    return default


def validate_ngrok_token(token: str) -> tuple[bool, str]:
    cleaned = (token or "").strip()
    if not cleaned:
        return (
            False,
            "NGROK_AUTHTOKEN is not set. Add it to your environment or backend/.env "
            "(obtain from https://dashboard.ngrok.com/get-started/your-authtoken).",
        )
    lowered = cleaned.lower()
    if any(marker in lowered for marker in PLACEHOLDER_MARKERS):
        return (
            False,
            "NGROK_AUTHTOKEN appears to be a placeholder value. Replace it with your genuine Ngrok token.",
        )
    if any(ch.isspace() for ch in cleaned):
        return (
            False,
            "NGROK_AUTHTOKEN contains whitespace. Copy the token cleanly with no spaces or newlines.",
        )
    if not TOKEN_FORMAT_RE.match(cleaned):
        return (
            False,
            "NGROK_AUTHTOKEN format is invalid (expected 20-256 characters using letters, digits, '_' or '-').",
        )
    return True, "NGROK_AUTHTOKEN format check passed (value hidden)."


def parse_port(raw_port: str | int | None) -> int:
    try:
        port = int(str(raw_port).strip())
    except (TypeError, ValueError) as exc:
        raise ValueError("Port must be an integer between 1 and 65535.") from exc
    if port < 1 or port > 65535:
        raise ValueError("Port must be an integer between 1 and 65535.")
    return port


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate NGROK_AUTHTOKEN and start a secure HTTPS tunnel for AeroNexus."
    )
    parser.add_argument(
        "--port",
        default=None,
        help="Local HTTP port to expose (defaults to FLASK_PORT or 5000).",
    )
    parser.add_argument(
        "--check-only",
        action="store_true",
        help="Verify ngrok binary and NGROK_AUTHTOKEN format without starting a tunnel.",
    )
    args = parser.parse_args(argv)

    try:
        port = parse_port(args.port or resolve_env_value("FLASK_PORT", "5000"))
    except ValueError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    ngrok_bin = shutil.which("ngrok")
    token = resolve_env_value("NGROK_AUTHTOKEN")
    token_ok, token_msg = validate_ngrok_token(token)

    print(f"Target local port : http://127.0.0.1:{port}")
    print(f"Ngrok binary      : {'FOUND (' + ngrok_bin + ')' if ngrok_bin else 'NOT INSTALLED'}")
    print(f"NGROK_AUTHTOKEN   : {'VALID FORMAT (hidden)' if token_ok else 'MISSING OR INVALID'}")

    if not token_ok:
        print(f"ERROR: {token_msg}", file=sys.stderr)
        if not ngrok_bin:
            print(
                "NOTE: Install Ngrok from https://ngrok.com/download (or winget/brew/apt) before launching.",
                file=sys.stderr,
            )
        return 1

    if not ngrok_bin:
        print(
            "ERROR: 'ngrok' CLI is not installed in this environment. "
            "Install it from https://ngrok.com/download and re-run this script.",
            file=sys.stderr,
        )
        return 1

    if args.check_only:
        print("Check passed. Ready to start Ngrok tunnel with:")
        print(f"  python3 backend/scripts/start_ngrok.py --port {port}")
        return 0

    print("Starting Ngrok HTTPS tunnel (token passed via environment, never logged).")
    print("Press Ctrl+C to stop the tunnel safely.")
    print("Inspect the active HTTPS URL at http://127.0.0.1:4040 once started.")

    child_env = os.environ.copy()
    child_env["NGROK_AUTHTOKEN"] = token
    try:
        return subprocess.call([ngrok_bin, "http", f"http://127.0.0.1:{port}"], env=child_env)
    except KeyboardInterrupt:
        print("\nNgrok tunnel stopped cleanly.")
        return 0
    except OSError as exc:
        print(f"ERROR: Failed to launch ngrok ({type(exc).__name__}).", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
