#!/usr/bin/env bash
# Starts the AeroNexus standalone Flask backend on Linux/macOS.
# Usage:
#   bash backend/scripts/start_backend.sh          # development (127.0.0.1:5000, debug=False)
#   bash backend/scripts/start_backend.sh --prod   # Gunicorn WSGI (0.0.0.0:5000)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"
VENV_PYTHON="${BACKEND_DIR}/.venv/bin/python"
PROD_MODE=false

if [[ "${1:-}" == "--prod" ]]; then
  PROD_MODE=true
fi

if [[ ! -x "${VENV_PYTHON}" ]]; then
  echo "Virtual environment not found at backend/.venv."
  echo "Create it first:"
  echo "  cd backend && python3 -m venv .venv && source .venv/bin/activate && pip install -r requirements.txt"
  exit 1
fi

cd "${BACKEND_DIR}"
"${VENV_PYTHON}" scripts/prepare_env.py --check-only || "${VENV_PYTHON}" scripts/prepare_env.py

HOST="${FLASK_HOST:-127.0.0.1}"
PORT="${FLASK_PORT:-5000}"

if [[ "${PROD_MODE}" == "true" ]]; then
  GUNICORN_BIN="${BACKEND_DIR}/.venv/bin/gunicorn"
  if [[ ! -x "${GUNICORN_BIN}" ]]; then
    echo "ERROR: gunicorn is not installed in backend/.venv. Install it with: pip install gunicorn" >&2
    exit 1
  fi
  echo "Starting AeroNexus Flask backend with Gunicorn on http://0.0.0.0:${PORT} (Ctrl+C to stop)..."
  exec "${GUNICORN_BIN}" -w 2 -b "0.0.0.0:${PORT}" "app:app"
fi

echo "Starting AeroNexus Flask backend on http://${HOST}:${PORT} (debug=False, Ctrl+C to stop)..."
exec "${VENV_PYTHON}" app.py
