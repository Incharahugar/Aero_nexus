"""OpenSky OAuth2 and aircraft states proxy blueprint."""

from __future__ import annotations

from flask import Blueprint, current_app, jsonify, request

from auth import csrf_protect, opensky_access_guard
from opensky_auth import OpenSkyAuthError, OpenSkyOAuthClient, validate_states_query

opensky_bp = Blueprint("opensky", __name__, url_prefix="/api/opensky")


def _get_client() -> OpenSkyOAuthClient:
    client = current_app.extensions.get("opensky_client")
    if isinstance(client, OpenSkyOAuthClient):
        return client
    client = OpenSkyOAuthClient()
    current_app.extensions["opensky_client"] = client
    return client


def _error_response(error: OpenSkyAuthError):
    resp = jsonify(
        {
            "ok": False,
            "code": error.code,
            "error": error.message,
            "retryAfterSeconds": error.retry_after_seconds,
            "diagnostics": error.diagnostics,
        }
    )
    if error.retry_after_seconds is not None and error.status_code == 429:
        resp.headers["Retry-After"] = str(error.retry_after_seconds)
    return resp, error.status_code


@opensky_bp.get("/status")
@opensky_access_guard
def opensky_status():
    return jsonify({"ok": True, "status": _get_client().get_auth_status()})


@opensky_bp.get("/readiness")
@opensky_access_guard
def opensky_readiness():
    status = _get_client().get_auth_status()
    return jsonify(
        {
            "ok": True,
            "backend": "flask",
            "checks": [
                {
                    "id": "oauth_flow",
                    "label": "OAuth2 Client Credentials flow configured",
                    "status": "PASS",
                    "scope": "implementation",
                    "detail": "Uses grant_type=client_credentials with application/x-www-form-urlencoded POST.",
                },
                {
                    "id": "endpoint_allowlist",
                    "label": "Official HTTPS OpenSky endpoints validated",
                    "status": "PASS" if status["endpointValid"] else "FAIL",
                    "scope": "configuration",
                    "detail": (
                        "Token and API URLs restricted to official HTTPS OpenSky hosts."
                        if status["endpointValid"]
                        else "Endpoint override rejected by HTTPS OpenSky host allowlist."
                    ),
                },
                {
                    "id": "server_env_credentials",
                    "label": "Server-side credentials present",
                    "status": "PASS" if status["configured"] else "WARN",
                    "scope": "configuration",
                    "detail": (
                        "OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET are set in backend/.env (values hidden)."
                        if status["configured"]
                        else "Missing or placeholder OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET in backend/.env."
                    ),
                },
                {
                    "id": "token_cache_refresh",
                    "label": "Token caching, proactive expiry refresh, and 401 retry",
                    "status": "PASS",
                    "scope": "implementation",
                    "detail": "Thread-safe in-memory cache refreshes before expiry and retries once on HTTP 401.",
                },
                {
                    "id": "secret_protection",
                    "label": "Server-side secret isolation and no-store caching",
                    "status": "PASS",
                    "scope": "implementation",
                    "detail": "Credentials and access tokens stay server-side with Cache-Control: no-store and redaction.",
                },
                {
                    "id": "live_connectivity",
                    "label": "Live OpenSky token exchange & /states/all response",
                    "status": "PENDING_LOCAL",
                    "scope": "live",
                    "detail": "Run POST /api/opensky/token-check and GET /api/opensky/states locally in VS Code to verify live responses.",
                },
            ],
        }
    )


@opensky_bp.get("/diagnostics")
@opensky_access_guard
def opensky_diagnostics():
    try:
        diagnostics = _get_client().run_diagnostics()
        return jsonify({"ok": True, "diagnostics": diagnostics})
    except OpenSkyAuthError as err:
        return _error_response(err)


@opensky_bp.post("/token-check")
@opensky_access_guard
@csrf_protect
def opensky_token_check():
    payload = request.get_json(silent=True) or {}
    force_refresh = isinstance(payload, dict) and payload.get("forceRefresh") is True
    try:
        result = _get_client().check_token_acquisition(force_refresh=force_refresh)
        return jsonify(result)
    except OpenSkyAuthError as err:
        return _error_response(err)


@opensky_bp.get("/states")
@opensky_access_guard
def opensky_states():
    try:
        raw_args: dict[str, object] = {
            "lamin": request.args.get("lamin"),
            "lomin": request.args.get("lomin"),
            "lamax": request.args.get("lamax"),
            "lomax": request.args.get("lomax"),
        }
        icao_values = request.args.getlist("icao24")
        if icao_values:
            raw_args["icao24"] = icao_values
        validated = validate_states_query(raw_args)
        allow_fallback = request.args.get("allowFallback", "").strip().lower() == "true"
        result = _get_client().fetch_states(validated, allow_fallback=allow_fallback)
        return jsonify(result)
    except OpenSkyAuthError as err:
        return _error_response(err)
