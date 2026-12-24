"""Thread-safe OpenSky Network OAuth2 Client Credentials manager.

Security invariants:
- Reads OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET strictly from server env.
- Never returns, logs, or embeds credentials or raw access tokens in responses/errors.
- Enforces HTTPS and official OpenSky host allowlists to prevent SSRF / secret leakage.
- Caches access tokens in memory only, refreshes proactively before expiry,
  and retries once on HTTP 401 after invalidating the cached token.
"""

from __future__ import annotations

import logging
import math
import os
import re
import socket
import threading
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable
from urllib.parse import urlsplit, urlunsplit

import requests

logger = logging.getLogger("aeronexus.opensky")

OFFICIAL_OPENSKY_TOKEN_URL = (
    "https://auth.opensky-network.org/auth/realms/opensky-network/"
    "protocol/openid-connect/token"
)
OFFICIAL_OPENSKY_API_BASE_URL = "https://opensky-network.org/api"
OFFICIAL_DISCOVERY_URL = (
    "https://auth.opensky-network.org/auth/realms/opensky-network/"
    ".well-known/openid-configuration"
)

ALLOWED_TOKEN_HOSTS = frozenset({"auth.opensky-network.org"})
ALLOWED_API_HOSTS = frozenset({"opensky-network.org"})

PLACEHOLDER_VALUES = frozenset(
    {
        "your_opensky_client_id_here",
        "your_opensky_client_secret_here",
        "replace_me",
        "changeme",
    }
)

DEFAULT_REFRESH_BUFFER_SECONDS = 60.0
DEFAULT_TIMEOUT_SECONDS = 10.0
TCP_PROBE_TIMEOUT_SECONDS = 4.0
MAX_STATE_ROWS_RETURNED = 50
DEFAULT_MAX_RETRIES = 2
DEFAULT_RETRY_DELAY_SECONDS = 0.25
TRANSIENT_HTTP_STATUSES = frozenset({500, 502, 503, 504})
ICAO24_RE = re.compile(r"^[0-9a-f]{6}$")


class OpenSkyAuthError(Exception):
    """Structured, secret-safe error raised by OpenSkyOAuthClient."""

    def __init__(
        self,
        code: str,
        message: str,
        status_code: int,
        diagnostics: dict[str, Any] | None = None,
        retry_after_seconds: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.diagnostics = diagnostics
        self.retry_after_seconds = retry_after_seconds


@dataclass
class _CachedToken:
    access_token: str
    token_type: str
    expires_at: float
    refresh_at: float


def _iso_utc(timestamp: float) -> str:
    return datetime.fromtimestamp(timestamp, tz=timezone.utc).isoformat().replace("+00:00", "Z")


def _is_proxy_configured() -> bool:
    return any(
        bool(os.getenv(key, "").strip())
        for key in ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy")
    )


def _redact_secrets(message: str, secrets: list[str]) -> str:
    safe = message
    for secret in secrets:
        if secret and len(secret) >= 4:
            safe = safe.replace(secret, "[REDACTED]")
    return safe


def _validate_allowed_url(raw_url: str, allowed_hosts: frozenset[str], label: str) -> str:
    parsed = urlsplit(raw_url.strip())
    if (
        parsed.scheme != "https"
        or not parsed.hostname
        or parsed.hostname.lower() not in allowed_hosts
    ):
        raise OpenSkyAuthError(
            "INVALID_ENDPOINT",
            f"{label} must use HTTPS on an official OpenSky host.",
            500,
        )
    if parsed.username or parsed.password:
        raise OpenSkyAuthError(
            "INVALID_ENDPOINT",
            f"{label} must not embed credentials in the URL.",
            500,
        )
    return urlunsplit((parsed.scheme, parsed.netloc, parsed.path, parsed.query, ""))


def _create_base_stages(route: str) -> list[dict[str, Any]]:
    return [
        {
            "id": "backend_reached",
            "label": "Backend endpoint reached",
            "status": "PASS",
            "elapsedMs": 0,
            "httpStatus": None,
            "errorCategory": None,
            "detail": f"Flask backend route {route} executed.",
        },
        {
            "id": "dns_network",
            "label": "DNS / network connection established",
            "status": "SKIPPED",
            "elapsedMs": 0,
            "httpStatus": None,
            "errorCategory": None,
            "detail": "Not executed.",
        },
        {
            "id": "oauth_contacted",
            "label": "OAuth2 token endpoint contacted",
            "status": "SKIPPED",
            "elapsedMs": 0,
            "httpStatus": None,
            "errorCategory": None,
            "detail": "Not executed.",
        },
        {
            "id": "oauth_response",
            "label": "OAuth2 response received",
            "status": "SKIPPED",
            "elapsedMs": 0,
            "httpStatus": None,
            "errorCategory": None,
            "detail": "Not executed.",
        },
        {
            "id": "api_contacted",
            "label": "OpenSky API endpoint contacted",
            "status": "SKIPPED",
            "elapsedMs": 0,
            "httpStatus": None,
            "errorCategory": None,
            "detail": "Not executed.",
        },
        {
            "id": "api_response",
            "label": "OpenSky API response received",
            "status": "SKIPPED",
            "elapsedMs": 0,
            "httpStatus": None,
            "errorCategory": None,
            "detail": "Not executed.",
        },
    ]


def _update_stage(stages: list[dict[str, Any]], stage_id: str, **updates: Any) -> None:
    for stage in stages:
        if stage["id"] == stage_id:
            stage.update(updates)
            return


def _map_root_cause(code: str) -> str:
    return {
        "NOT_CONFIGURED": "NOT_CONFIGURED",
        "INVALID_ENDPOINT": "INVALID_ENDPOINT",
        "INVALID_CREDENTIALS": "INVALID_CREDENTIALS",
        "FORBIDDEN": "FORBIDDEN",
        "RATE_LIMITED": "RATE_LIMITED",
        "TIMEOUT": "TIMEOUT",
        "NETWORK_ERROR": "NETWORK_OR_HOST_UNREACHABLE",
    }.get(code, "UPSTREAM_ERROR")


def _parse_retry_after(response: Any) -> int | None:
    headers = getattr(response, "headers", None)
    if not headers or not hasattr(headers, "get"):
        return None
    raw = headers.get("Retry-After") or headers.get("retry-after")
    if raw is None:
        return None
    try:
        parsed = float(str(raw).strip())
    except ValueError:
        return None
    if not math.isfinite(parsed) or parsed <= 0:
        return None
    return min(3600, int(math.ceil(parsed)))


def _build_summary(
    route: str,
    started_at: float,
    now_fn: Callable[[], float],
    stages: list[dict[str, Any]],
    root_cause: str,
) -> dict[str, Any]:
    return {
        "route": route,
        "startedAt": _iso_utc(started_at),
        "totalElapsedMs": max(0, int((now_fn() - started_at) * 1000)),
        "proxyConfigured": _is_proxy_configured(),
        "rootCauseCategory": root_cause,
        "stages": stages,
    }


def _log_safe_summary(summary: dict[str, Any], http_status: int) -> None:
    stage_tokens = [
        (
            f"{s['id']}={s['status']}({s['elapsedMs']}ms"
            f"{',' + str(s['httpStatus']) if s['httpStatus'] is not None else ''}"
            f"{',' + s['errorCategory'] if s['errorCategory'] else ''})"
        )
        for s in summary["stages"]
    ]
    logger.info(
        "[opensky] %s status=%d cause=%s total=%dms proxy=%s %s",
        summary["route"],
        http_status,
        summary["rootCauseCategory"],
        summary["totalElapsedMs"],
        summary["proxyConfigured"],
        " ".join(stage_tokens),
    )


def _probe_dns(hostname: str) -> tuple[bool, int, str | None, str]:
    t0 = time.monotonic()
    try:
        infos = socket.getaddrinfo(hostname, 443, type=socket.SOCK_STREAM)
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        families = sorted({"IPv6" if info[0] == socket.AF_INET6 else "IPv4" for info in infos})
        unique_ips = {info[4][0] for info in infos}
        return (
            True,
            elapsed_ms,
            None,
            f"Resolved {hostname} ({len(unique_ips)} record(s): {', '.join(families)}).",
        )
    except OSError as exc:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return (
            False,
            elapsed_ms,
            "DNS_ERROR",
            f"DNS lookup failed for {hostname} ({type(exc).__name__}).",
        )


def _probe_tcp(host: str, port: int, timeout_seconds: float) -> tuple[bool, int, str | None, str]:
    t0 = time.monotonic()
    try:
        with socket.create_connection((host, port), timeout=timeout_seconds):
            elapsed_ms = int((time.monotonic() - t0) * 1000)
            return True, elapsed_ms, None, f"Direct TCP connection to {host}:{port} succeeded."
    except TimeoutError:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return (
            False,
            elapsed_ms,
            "TCP_TIMEOUT",
            f"Direct TCP connection to {host}:{port} timed out after {int(timeout_seconds * 1000)}ms.",
        )
    except OSError as exc:
        elapsed_ms = int((time.monotonic() - t0) * 1000)
        return (
            False,
            elapsed_ms,
            "TCP_ERROR",
            f"Direct TCP connection to {host}:{port} failed ({type(exc).__name__}).",
        )


def validate_states_query(raw_args: dict[str, Any]) -> dict[str, Any]:
    """Validate optional OpenSky /states/all query parameters."""
    validated: dict[str, Any] = {}

    def _parse_bound(key: str, min_val: float, max_val: float) -> float | None:
        raw = raw_args.get(key)
        if raw is None or str(raw).strip() == "":
            return None
        try:
            num = float(str(raw).strip())
        except ValueError as exc:
            raise OpenSkyAuthError(
                "INVALID_QUERY",
                f'Query parameter "{key}" must be a valid number.',
                400,
            ) from exc
        if not math.isfinite(num) or not (min_val <= num <= max_val):
            raise OpenSkyAuthError(
                "INVALID_QUERY",
                f'Query parameter "{key}" must be between {min_val:g} and {max_val:g}.',
                400,
            )
        return num

    lamin = _parse_bound("lamin", -90.0, 90.0)
    lamax = _parse_bound("lamax", -90.0, 90.0)
    lomin = _parse_bound("lomin", -180.0, 180.0)
    lomax = _parse_bound("lomax", -180.0, 180.0)

    bbox_vals = (lamin, lomin, lamax, lomax)
    present_count = sum(1 for val in bbox_vals if val is not None)
    if 0 < present_count < 4:
        raise OpenSkyAuthError(
            "INVALID_QUERY",
            "Provide all four bounding box parameters (lamin, lomin, lamax, lomax) or none.",
            400,
        )
    if lamin is not None and lamax is not None and lamin >= lamax:
        raise OpenSkyAuthError(
            "INVALID_QUERY",
            'Parameter "lamin" must be strictly less than "lamax".',
            400,
        )
    if lomin is not None and lomax is not None and lomin >= lomax:
        raise OpenSkyAuthError(
            "INVALID_QUERY",
            'Parameter "lomin" must be strictly less than "lomax".',
            400,
        )

    if present_count == 4:
        validated["lamin"] = lamin
        validated["lomin"] = lomin
        validated["lamax"] = lamax
        validated["lomax"] = lomax

    raw_icao = raw_args.get("icao24")
    if raw_icao is not None and str(raw_icao).strip() != "":
        items = raw_icao if isinstance(raw_icao, list) else str(raw_icao).split(",")
        cleaned = [str(item).strip().lower() for item in items if str(item).strip()]
        if len(cleaned) > 10:
            raise OpenSkyAuthError(
                "INVALID_QUERY",
                "A maximum of 10 ICAO24 transponder codes can be requested at once.",
                400,
            )
        for code in cleaned:
            if not ICAO24_RE.match(code):
                raise OpenSkyAuthError(
                    "INVALID_QUERY",
                    "Each ICAO24 code must be a 6-character hexadecimal string.",
                    400,
                )
        if cleaned:
            validated["icao24"] = cleaned

    return validated


def _map_state_row(row: Any) -> dict[str, Any] | None:
    if not isinstance(row, list) or len(row) < 11:
        return None

    def _num(idx: int) -> float | None:
        if idx >= len(row):
            return None
        val = row[idx]
        if isinstance(val, (int, float)) and not isinstance(val, bool) and math.isfinite(val):
            return float(val)
        return None

    def _text(idx: int) -> str | None:
        if idx >= len(row):
            return None
        val = row[idx]
        if not isinstance(val, str):
            return None
        trimmed = val.strip()
        return trimmed if trimmed else None

    icao_raw = row[0] if isinstance(row[0], str) else ""
    origin_country = _text(2) or "Unknown"
    on_ground_val = row[8] if isinstance(row[8], bool) else None

    return {
        "icao24": icao_raw.strip().lower(),
        "callsign": _text(1),
        "originCountry": origin_country,
        "timePosition": _num(3),
        "lastContact": _num(4),
        "longitude": _num(5),
        "latitude": _num(6),
        "baroAltitude": _num(7),
        "onGround": on_ground_val,
        "velocity": _num(9),
        "trueTrack": _num(10),
        "verticalRate": _num(11),
        "geoAltitude": _num(13),
        "squawk": _text(14),
    }


map_state_row = _map_state_row


def _read_float_env(name: str, default: float, min_value: float) -> float:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        parsed = float(raw)
    except ValueError:
        return default
    return parsed if parsed >= min_value else default


class OpenSkyOAuthClient:
    """Thread-safe OpenSky OAuth2 Client Credentials client for Flask backend."""

    def __init__(
        self,
        *,
        client_id: str | None = None,
        client_secret: str | None = None,
        token_url: str | None = None,
        api_base_url: str | None = None,
        refresh_buffer_seconds: float | None = None,
        timeout_seconds: float | None = None,
        max_retries: int = DEFAULT_MAX_RETRIES,
        retry_delay_seconds: float = DEFAULT_RETRY_DELAY_SECONDS,
        sleep_fn: Callable[[float], None] | None = None,
        session: Any | None = None,
        now_fn: Callable[[], float] | None = None,
        skip_network_probes: bool | None = None,
    ) -> None:
        self._explicit_client_id = client_id
        self._explicit_client_secret = client_secret
        self._explicit_token_url = token_url
        self._explicit_api_base_url = api_base_url
        self._refresh_buffer_seconds = (
            refresh_buffer_seconds
            if refresh_buffer_seconds is not None
            else _read_float_env("OPENSKY_TOKEN_REFRESH_BUFFER_SECONDS", DEFAULT_REFRESH_BUFFER_SECONDS, 1.0)
        )
        self._timeout_seconds = (
            timeout_seconds
            if timeout_seconds is not None
            else _read_float_env("OPENSKY_TIMEOUT_SECONDS", DEFAULT_TIMEOUT_SECONDS, 1.0)
        )
        self._max_retries = max(0, min(3, int(max_retries)))
        self._retry_delay_seconds = max(0.0, float(retry_delay_seconds))
        self._sleep_fn = sleep_fn if sleep_fn is not None else time.sleep
        self._session = session if session is not None else requests.Session()
        self._now_fn = now_fn if now_fn is not None else time.time
        self._skip_network_probes = (
            skip_network_probes if skip_network_probes is not None else (session is not None)
        )
        self._lock = threading.Lock()
        self._cached_token: _CachedToken | None = None
        self._last_live_states_snapshot: dict[str, Any] | None = None

    def _execute_with_retry(self, operation: Callable[[], Any]) -> tuple[Any, int, int]:
        total_elapsed_ms = 0
        attempt = 0
        while True:
            attempt += 1
            t0 = self._now_fn()
            try:
                response = operation()
                total_elapsed_ms += max(0, int((self._now_fn() - t0) * 1000))
                if (
                    int(response.status_code) in TRANSIENT_HTTP_STATUSES
                    and attempt <= self._max_retries
                ):
                    delay = self._retry_delay_seconds * (2 ** (attempt - 1))
                    if delay > 0:
                        self._sleep_fn(delay)
                    continue
                return response, total_elapsed_ms, attempt
            except requests.Timeout:
                raise
            except requests.RequestException:
                if attempt <= self._max_retries:
                    delay = self._retry_delay_seconds * (2 ** (attempt - 1))
                    if delay > 0:
                        self._sleep_fn(delay)
                    continue
                raise

    def _get_credentials(self) -> tuple[str, str]:
        raw_id = (
            self._explicit_client_id
            if self._explicit_client_id is not None
            else os.getenv("OPENSKY_CLIENT_ID", "")
        ).strip()
        raw_secret = (
            self._explicit_client_secret
            if self._explicit_client_secret is not None
            else os.getenv("OPENSKY_CLIENT_SECRET", "")
        ).strip()
        client_id = "" if raw_id.lower() in PLACEHOLDER_VALUES else raw_id
        client_secret = "" if raw_secret.lower() in PLACEHOLDER_VALUES else raw_secret
        return client_id, client_secret

    def _get_endpoints(self) -> tuple[str, str, bool]:
        token_url = (
            self._explicit_token_url
            if self._explicit_token_url is not None
            else os.getenv("OPENSKY_TOKEN_URL", OFFICIAL_OPENSKY_TOKEN_URL)
        ).strip()
        api_base_url = (
            self._explicit_api_base_url
            if self._explicit_api_base_url is not None
            else os.getenv("OPENSKY_API_BASE_URL", OFFICIAL_OPENSKY_API_BASE_URL)
        ).strip().rstrip("/")
        try:
            valid_token = _validate_allowed_url(
                token_url, ALLOWED_TOKEN_HOSTS, "OpenSky token endpoint"
            )
            valid_api = _validate_allowed_url(
                api_base_url, ALLOWED_API_HOSTS, "OpenSky API base URL"
            )
            return valid_token, valid_api, True
        except OpenSkyAuthError:
            return OFFICIAL_OPENSKY_TOKEN_URL, OFFICIAL_OPENSKY_API_BASE_URL, False

    def _is_token_usable(self, token: _CachedToken | None) -> bool:
        return token is not None and self._now_fn() < token.refresh_at

    def invalidate_token(self) -> None:
        with self._lock:
            self._cached_token = None

    def get_auth_status(self) -> dict[str, Any]:
        client_id, client_secret = self._get_credentials()
        token_url, api_base_url, endpoint_valid = self._get_endpoints()
        now = self._now_fn()
        with self._lock:
            token = self._cached_token
        token_valid = self._is_token_usable(token)

        return {
            "configured": bool(client_id and client_secret),
            "clientIdConfigured": bool(client_id),
            "clientSecretConfigured": bool(client_secret),
            "tokenCached": token is not None,
            "tokenValid": token_valid,
            "expiresAt": _iso_utc(token.expires_at) if token is not None else None,
            "expiresInSeconds": (
                max(0, int(token.expires_at - now)) if token is not None else None
            ),
            "tokenEndpoint": token_url,
            "apiBaseUrl": api_base_url,
            "endpointValid": endpoint_valid,
            "proxyConfigured": _is_proxy_configured(),
            "hasCachedStatesSnapshot": self._last_live_states_snapshot is not None,
            "cachedStatesAtIso": (
                self._last_live_states_snapshot["cachedAtIso"]
                if self._last_live_states_snapshot is not None
                else None
            ),
        }

    def _request_new_token(self) -> tuple[_CachedToken, bool, int, int]:
        client_id, client_secret = self._get_credentials()
        if not client_id or not client_secret:
            raise OpenSkyAuthError(
                "NOT_CONFIGURED",
                "OpenSky OAuth2 credentials are not configured in backend/.env. "
                "Set OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET.",
                503,
            )

        token_url_raw = (
            self._explicit_token_url
            if self._explicit_token_url is not None
            else os.getenv("OPENSKY_TOKEN_URL", OFFICIAL_OPENSKY_TOKEN_URL)
        ).strip()
        token_url = _validate_allowed_url(
            token_url_raw, ALLOWED_TOKEN_HOSTS, "OpenSky token endpoint"
        )

        t0 = self._now_fn()
        try:
            response, elapsed_ms, _attempts = self._execute_with_retry(
                lambda: self._session.post(
                    token_url,
                    data={
                        "grant_type": "client_credentials",
                        "client_id": client_id,
                        "client_secret": client_secret,
                    },
                    headers={
                        "Content-Type": "application/x-www-form-urlencoded",
                        "Accept": "application/json",
                    },
                    timeout=self._timeout_seconds,
                )
            )
        except requests.Timeout as exc:
            elapsed_ms = max(0, int((self._now_fn() - t0) * 1000))
            raise OpenSkyAuthError(
                "TIMEOUT",
                f"OpenSky OAuth2 request timed out after {elapsed_ms}ms.",
                504,
            ) from exc
        except requests.RequestException as exc:
            safe_detail = _redact_secrets(str(exc), [client_id, client_secret])
            raise OpenSkyAuthError(
                "NETWORK_ERROR",
                f"Unable to reach OpenSky token endpoint ({safe_detail}).",
                502,
            ) from exc

        try:
            payload = response.json()
            if not isinstance(payload, dict):
                payload = {}
        except ValueError:
            payload = {}

        if not response.ok:
            self._cached_token = None
            oauth_error = str(payload.get("error", "")).lower()
            if response.status_code == 401 or oauth_error in (
                "invalid_client",
                "unauthorized_client",
            ):
                raise OpenSkyAuthError(
                    "INVALID_CREDENTIALS",
                    "OpenSky rejected the configured OAuth2 client credentials. "
                    "Verify OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET in backend/.env.",
                    401,
                )
            if response.status_code == 403:
                raise OpenSkyAuthError(
                    "FORBIDDEN",
                    "OpenSky denied access to the OAuth2 token endpoint (HTTP 403). "
                    "Check your OpenSky client permissions.",
                    403,
                )
            if response.status_code == 429:
                retry_after = _parse_retry_after(response)
                hint = f" Retry after {retry_after}s." if retry_after else " Wait before retrying."
                raise OpenSkyAuthError(
                    "RATE_LIMITED",
                    f"OpenSky token endpoint rate limit reached.{hint}",
                    429,
                    retry_after_seconds=retry_after,
                )
            raise OpenSkyAuthError(
                "TOKEN_ERROR",
                f"OpenSky OAuth2 token request failed (HTTP {response.status_code}).",
                502,
            )

        access_token = str(payload.get("access_token", "")).strip()
        token_type = str(payload.get("token_type", "Bearer")).strip() or "Bearer"
        try:
            expires_in = float(payload.get("expires_in", 1800))
        except (TypeError, ValueError):
            expires_in = 1800.0
        if expires_in <= 0:
            expires_in = 1800.0

        if not access_token:
            self._cached_token = None
            raise OpenSkyAuthError(
                "TOKEN_ERROR",
                "OpenSky token endpoint returned a response without a valid access token.",
                502,
            )

        now = self._now_fn()
        effective_buffer = min(self._refresh_buffer_seconds, expires_in / 2.0)
        token = _CachedToken(
            access_token=access_token,
            token_type=token_type,
            expires_at=now + expires_in,
            refresh_at=now + max(1.0, expires_in - effective_buffer),
        )
        self._cached_token = token
        return token, True, elapsed_ms, int(response.status_code)

    def _get_token_entry(self, *, force_refresh: bool = False) -> tuple[_CachedToken, bool, int, int]:
        with self._lock:
            if not force_refresh and self._is_token_usable(self._cached_token):
                return self._cached_token, False, 0, 200
            return self._request_new_token()

    def get_access_token(self, *, force_refresh: bool = False) -> str:
        token, _, _, _ = self._get_token_entry(force_refresh=force_refresh)
        return token.access_token

    def _record_dns_stage(self, stages: list[dict[str, Any]], hostname: str) -> bool:
        if self._skip_network_probes:
            _update_stage(
                stages,
                "dns_network",
                status="PASS",
                elapsedMs=0,
                detail=f"Network probe bypassed for mocked session ({hostname}).",
            )
            return True

        ok, elapsed_ms, error_code, detail = _probe_dns(hostname)
        if not ok:
            _update_stage(
                stages,
                "dns_network",
                status="FAIL",
                elapsedMs=elapsed_ms,
                errorCategory=error_code,
                detail=detail,
            )
            return False

        proxy_note = (
            " Outbound HTTP/HTTPS proxy detected."
            if _is_proxy_configured()
            else " Direct egress mode."
        )
        _update_stage(
            stages,
            "dns_network",
            status="PASS",
            elapsedMs=elapsed_ms,
            errorCategory=None,
            detail=f"{detail}{proxy_note}",
        )
        return True

    def check_token_acquisition(self, *, force_refresh: bool = False) -> dict[str, Any]:
        route = "POST /api/opensky/token-check"
        started_at = self._now_fn()
        stages = _create_base_stages(route)

        token_url, _, endpoint_valid = self._get_endpoints()
        if not endpoint_valid:
            _update_stage(
                stages,
                "dns_network",
                status="FAIL",
                errorCategory="INVALID_ENDPOINT",
                detail="Configured OpenSky endpoint failed HTTPS host allowlist validation.",
            )
            summary = _build_summary(route, started_at, self._now_fn, stages, "INVALID_ENDPOINT")
            _log_safe_summary(summary, 500)
            raise OpenSkyAuthError(
                "INVALID_ENDPOINT",
                "OpenSky token endpoint must use HTTPS on an official OpenSky host.",
                500,
                summary,
            )

        client_id, client_secret = self._get_credentials()
        if not client_id or not client_secret:
            _update_stage(
                stages,
                "oauth_contacted",
                status="SKIPPED",
                errorCategory="NOT_CONFIGURED",
                detail="Skipped because OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET are missing.",
            )
            summary = _build_summary(route, started_at, self._now_fn, stages, "NOT_CONFIGURED")
            _log_safe_summary(summary, 503)
            raise OpenSkyAuthError(
                "NOT_CONFIGURED",
                "OpenSky OAuth2 credentials are not configured in backend/.env. "
                "Set OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET.",
                503,
                summary,
            )

        token_host = urlsplit(token_url).hostname or "auth.opensky-network.org"
        if not self._record_dns_stage(stages, token_host):
            summary = _build_summary(route, started_at, self._now_fn, stages, "DNS_FAILURE")
            _log_safe_summary(summary, 502)
            raise OpenSkyAuthError(
                "NETWORK_ERROR",
                f"Unable to resolve {token_host} via DNS.",
                502,
                summary,
            )

        with self._lock:
            using_cached = not force_refresh and self._is_token_usable(self._cached_token)

        _update_stage(
            stages,
            "oauth_contacted",
            status="SKIPPED" if using_cached else "PASS",
            detail=(
                "Skipped outbound POST; valid token already cached in Flask memory."
                if using_cached
                else f"Initiated OAuth2 client_credentials POST to {token_host}."
            ),
        )

        token_t0 = self._now_fn()
        try:
            token, refreshed, elapsed_ms, http_status = self._get_token_entry(
                force_refresh=force_refresh
            )
        except OpenSkyAuthError as err:
            elapsed_ms = max(0, int((self._now_fn() - token_t0) * 1000))
            _update_stage(
                stages,
                "oauth_response",
                status="FAIL",
                elapsedMs=elapsed_ms,
                httpStatus=err.status_code if err.status_code in (401, 429) else None,
                errorCategory=err.code,
                detail=err.message,
            )
            summary = _build_summary(
                route, started_at, self._now_fn, stages, _map_root_cause(err.code)
            )
            _log_safe_summary(summary, err.status_code)
            raise OpenSkyAuthError(err.code, err.message, err.status_code, summary) from err

        _update_stage(
            stages,
            "oauth_response",
            status="PASS",
            elapsedMs=elapsed_ms,
            httpStatus=http_status if refreshed else None,
            detail=(
                f"Received valid {token.token_type} access token from OpenSky."
                if refreshed
                else "Reused valid cached OAuth2 access token."
            ),
        )
        _update_stage(stages, "api_contacted", status="SKIPPED", detail="Not invoked by token-check.")
        _update_stage(stages, "api_response", status="SKIPPED", detail="Not invoked by token-check.")

        summary = _build_summary(route, started_at, self._now_fn, stages, "NONE")
        _log_safe_summary(summary, 200)

        now = self._now_fn()
        return {
            "ok": True,
            "tokenType": token.token_type,
            "expiresAt": _iso_utc(token.expires_at),
            "expiresInSeconds": max(0, int(token.expires_at - now)),
            "refreshed": refreshed,
            "diagnostics": summary,
        }

    def fetch_states(
        self,
        query: dict[str, Any] | None = None,
        *,
        allow_fallback: bool = False,
    ) -> dict[str, Any]:
        query = query or {}
        route = "GET /api/opensky/states"
        started_at = self._now_fn()
        stages = _create_base_stages(route)

        token_url, api_base_url, endpoint_valid = self._get_endpoints()
        if not endpoint_valid:
            _update_stage(
                stages,
                "dns_network",
                status="FAIL",
                errorCategory="INVALID_ENDPOINT",
                detail="Configured OpenSky endpoint failed HTTPS host allowlist validation.",
            )
            summary = _build_summary(route, started_at, self._now_fn, stages, "INVALID_ENDPOINT")
            _log_safe_summary(summary, 500)
            raise OpenSkyAuthError(
                "INVALID_ENDPOINT",
                "OpenSky API base URL must use HTTPS on an official OpenSky host.",
                500,
                summary,
            )

        client_id, client_secret = self._get_credentials()
        if not client_id or not client_secret:
            _update_stage(
                stages,
                "oauth_contacted",
                status="SKIPPED",
                errorCategory="NOT_CONFIGURED",
                detail="Skipped because OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET are missing.",
            )
            summary = _build_summary(route, started_at, self._now_fn, stages, "NOT_CONFIGURED")
            _log_safe_summary(summary, 503)
            raise OpenSkyAuthError(
                "NOT_CONFIGURED",
                "OpenSky OAuth2 credentials are not configured in backend/.env. "
                "Set OPENSKY_CLIENT_ID and OPENSKY_CLIENT_SECRET.",
                503,
                summary,
            )

        api_host = urlsplit(api_base_url).hostname or "opensky-network.org"
        if not self._record_dns_stage(stages, api_host):
            summary = _build_summary(route, started_at, self._now_fn, stages, "DNS_FAILURE")
            _log_safe_summary(summary, 502)
            raise OpenSkyAuthError(
                "NETWORK_ERROR",
                f"Unable to resolve {api_host} via DNS.",
                502,
                summary,
            )

        with self._lock:
            using_cached = self._is_token_usable(self._cached_token)
        token_host = urlsplit(token_url).hostname or "auth.opensky-network.org"
        _update_stage(
            stages,
            "oauth_contacted",
            status="SKIPPED" if using_cached else "PASS",
            detail=(
                "Reused valid cached OAuth2 token from Flask memory."
                if using_cached
                else f"Initiated OAuth2 client_credentials POST to {token_host}."
            ),
        )

        token_t0 = self._now_fn()
        try:
            token, refreshed, token_elapsed_ms, token_http = self._get_token_entry()
        except OpenSkyAuthError as err:
            _update_stage(
                stages,
                "oauth_response",
                status="FAIL",
                elapsedMs=max(0, int((self._now_fn() - token_t0) * 1000)),
                httpStatus=err.status_code if err.status_code in (401, 429) else None,
                errorCategory=err.code,
                detail=err.message,
            )
            summary = _build_summary(
                route, started_at, self._now_fn, stages, _map_root_cause(err.code)
            )
            _log_safe_summary(summary, err.status_code)
            raise OpenSkyAuthError(err.code, err.message, err.status_code, summary) from err

        _update_stage(
            stages,
            "oauth_response",
            status="PASS",
            elapsedMs=token_elapsed_ms,
            httpStatus=token_http if refreshed else None,
            detail=(
                "Received valid Bearer access token from OpenSky."
                if refreshed
                else "Reused valid cached OAuth2 access token."
            ),
        )

        target_url = _validate_allowed_url(
            f"{api_base_url}/states/all", ALLOWED_API_HOSTS, "OpenSky states URL"
        )
        params: dict[str, Any] = {}
        for key in ("lamin", "lomin", "lamax", "lomax", "icao24"):
            if key in query:
                params[key] = query[key]

        _update_stage(
            stages,
            "api_contacted",
            status="PASS",
            detail=f"Initiated authenticated GET /states/all on {api_host}.",
        )

        def _call_api(access_token: str) -> Any:
            return self._session.get(
                target_url,
                params=params,
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Accept": "application/json",
                },
                timeout=self._timeout_seconds,
            )

        def _fallback_or_raise(err: OpenSkyAuthError, summary: dict[str, Any]) -> dict[str, Any]:
            if allow_fallback and self._last_live_states_snapshot is not None:
                snap = self._last_live_states_snapshot
                return {
                    "ok": True,
                    "dataSource": "cached",
                    "isFallback": True,
                    "cachedAtIso": snap["cachedAtIso"],
                    "fallbackReason": err.message,
                    "fallbackErrorCode": err.code,
                    "time": snap["time"],
                    "timestampIso": snap["timestampIso"],
                    "bbox": snap["bbox"],
                    "totalStates": snap["totalStates"],
                    "returnedCount": snap["returnedCount"],
                    "truncated": snap["truncated"],
                    "states": snap["states"],
                    "diagnostics": summary,
                }
            raise OpenSkyAuthError(
                err.code,
                err.message,
                err.status_code,
                summary,
                retry_after_seconds=err.retry_after_seconds,
            )

        access_token = token.access_token
        api_t0 = self._now_fn()
        attempts = 1
        try:
            response, _el, attempts = self._execute_with_retry(lambda: _call_api(access_token))
            if response.status_code == 401:
                self.invalidate_token()
                access_token = self.get_access_token(force_refresh=True)
                response = _call_api(access_token)
        except requests.Timeout as exc:
            elapsed_ms = max(0, int((self._now_fn() - api_t0) * 1000))
            err = OpenSkyAuthError(
                "TIMEOUT",
                f"OpenSky /states/all request timed out after {elapsed_ms}ms.",
                504,
            )
            _update_stage(
                stages,
                "api_response",
                status="FAIL",
                elapsedMs=elapsed_ms,
                errorCategory=err.code,
                detail=err.message,
            )
            summary = _build_summary(route, started_at, self._now_fn, stages, "TIMEOUT")
            _log_safe_summary(summary, err.status_code)
            return _fallback_or_raise(err, summary)
        except requests.RequestException as exc:
            elapsed_ms = max(0, int((self._now_fn() - api_t0) * 1000))
            safe_detail = _redact_secrets(str(exc), [client_id, client_secret, access_token])
            err = OpenSkyAuthError(
                "NETWORK_ERROR",
                f"Unable to reach OpenSky API ({safe_detail}).",
                502,
            )
            _update_stage(
                stages,
                "api_response",
                status="FAIL",
                elapsedMs=elapsed_ms,
                errorCategory=err.code,
                detail=err.message,
            )
            summary = _build_summary(
                route, started_at, self._now_fn, stages, "NETWORK_OR_HOST_UNREACHABLE"
            )
            _log_safe_summary(summary, err.status_code)
            return _fallback_or_raise(err, summary)
        except OpenSkyAuthError as err:
            elapsed_ms = max(0, int((self._now_fn() - api_t0) * 1000))
            _update_stage(
                stages,
                "api_response",
                status="FAIL",
                elapsedMs=elapsed_ms,
                httpStatus=err.status_code if err.status_code in (401, 403, 429) else None,
                errorCategory=err.code,
                detail=err.message,
            )
            summary = _build_summary(
                route, started_at, self._now_fn, stages, _map_root_cause(err.code)
            )
            _log_safe_summary(summary, err.status_code)
            return _fallback_or_raise(err, summary)

        api_elapsed_ms = max(0, int((self._now_fn() - api_t0) * 1000))
        if not response.ok:
            if response.status_code == 401:
                self.invalidate_token()
                err = OpenSkyAuthError(
                    "INVALID_CREDENTIALS",
                    "OpenSky API rejected the Bearer access token after re-authentication.",
                    401,
                )
            elif response.status_code == 403:
                err = OpenSkyAuthError(
                    "FORBIDDEN",
                    "OpenSky API denied access (HTTP 403). Verify account permissions or API credit status.",
                    403,
                )
            elif response.status_code == 429:
                retry_after = _parse_retry_after(response)
                hint = f" Retry after {retry_after}s." if retry_after else " Wait before retrying."
                err = OpenSkyAuthError(
                    "RATE_LIMITED",
                    f"OpenSky API rate limit exceeded (HTTP 429).{hint}",
                    429,
                    retry_after_seconds=retry_after,
                )
            elif response.status_code >= 500:
                err = OpenSkyAuthError(
                    "API_ERROR",
                    f"OpenSky API service is temporarily unavailable (HTTP {response.status_code}) after {attempts} attempt(s).",
                    502,
                )
            else:
                err = OpenSkyAuthError(
                    "API_ERROR",
                    f"OpenSky API request failed (HTTP {response.status_code}).",
                    502,
                )
            _update_stage(
                stages,
                "api_response",
                status="FAIL",
                elapsedMs=api_elapsed_ms,
                httpStatus=int(response.status_code),
                errorCategory=err.code,
                detail=err.message,
            )
            summary = _build_summary(
                route, started_at, self._now_fn, stages, _map_root_cause(err.code)
            )
            _log_safe_summary(summary, err.status_code)
            return _fallback_or_raise(err, summary)

        try:
            raw = response.json()
        except ValueError as exc:
            err = OpenSkyAuthError(
                "API_ERROR",
                "OpenSky API returned an invalid JSON payload.",
                502,
            )
            _update_stage(
                stages,
                "api_response",
                status="FAIL",
                elapsedMs=api_elapsed_ms,
                httpStatus=int(response.status_code),
                errorCategory=err.code,
                detail=err.message,
            )
            summary = _build_summary(route, started_at, self._now_fn, stages, "UPSTREAM_ERROR")
            _log_safe_summary(summary, err.status_code)
            raise OpenSkyAuthError(err.code, err.message, err.status_code, summary) from exc

        raw_states = raw.get("states") if isinstance(raw, dict) and isinstance(raw.get("states"), list) else []
        mapped = [
            item
            for item in (_map_state_row(row) for row in raw_states[:MAX_STATE_ROWS_RETURNED])
            if item is not None
        ]

        _update_stage(
            stages,
            "api_response",
            status="PASS",
            elapsedMs=api_elapsed_ms,
            httpStatus=int(response.status_code),
            detail=f"Received valid JSON response from OpenSky /states/all ({len(raw_states)} aircraft).",
        )
        summary = _build_summary(route, started_at, self._now_fn, stages, "NONE")
        _log_safe_summary(summary, 200)

        raw_time = raw.get("time") if isinstance(raw, dict) else None
        clean_time = (
            float(raw_time)
            if isinstance(raw_time, (int, float))
            and not isinstance(raw_time, bool)
            and math.isfinite(raw_time)
            else None
        )
        bbox = (
            {
                "lamin": query["lamin"],
                "lomin": query["lomin"],
                "lamax": query["lamax"],
                "lomax": query["lomax"],
            }
            if all(k in query for k in ("lamin", "lomin", "lamax", "lomax"))
            else None
        )
        timestamp_iso = _iso_utc(clean_time) if clean_time is not None else None
        self._last_live_states_snapshot = {
            "cachedAtIso": _iso_utc(self._now_fn()),
            "time": clean_time,
            "timestampIso": timestamp_iso,
            "bbox": bbox,
            "totalStates": len(raw_states),
            "returnedCount": len(mapped),
            "truncated": len(raw_states) > MAX_STATE_ROWS_RETURNED,
            "states": mapped,
        }
        return {
            "ok": True,
            "dataSource": "live",
            "isFallback": False,
            "cachedAtIso": None,
            "fallbackReason": None,
            "fallbackErrorCode": None,
            "time": clean_time,
            "timestampIso": timestamp_iso,
            "bbox": bbox,
            "totalStates": len(raw_states),
            "returnedCount": len(mapped),
            "truncated": len(raw_states) > MAX_STATE_ROWS_RETURNED,
            "states": mapped,
            "diagnostics": summary,
        }

    def run_diagnostics(self) -> dict[str, Any]:
        route = "GET /api/opensky/diagnostics"
        started_at = self._now_fn()
        stages = _create_base_stages(route)

        token_url, api_base_url, endpoint_valid = self._get_endpoints()
        if not endpoint_valid:
            _update_stage(
                stages,
                "dns_network",
                status="FAIL",
                errorCategory="INVALID_ENDPOINT",
                detail="Endpoint override rejected by HTTPS OpenSky host allowlist.",
            )
            summary = _build_summary(route, started_at, self._now_fn, stages, "INVALID_ENDPOINT")
            _log_safe_summary(summary, 200)
            return summary

        token_host = urlsplit(token_url).hostname or "auth.opensky-network.org"
        api_host = urlsplit(api_base_url).hostname or "opensky-network.org"

        if not self._skip_network_probes:
            dns_tok_ok, dns_tok_ms, dns_tok_err, dns_tok_detail = _probe_dns(token_host)
            dns_api_ok, dns_api_ms, dns_api_err, dns_api_detail = _probe_dns(api_host)
            if not dns_tok_ok or not dns_api_ok:
                _update_stage(
                    stages,
                    "dns_network",
                    status="FAIL",
                    elapsedMs=dns_tok_ms + dns_api_ms,
                    errorCategory=dns_tok_err or dns_api_err or "DNS_ERROR",
                    detail=f"{dns_tok_detail} {dns_api_detail}".strip(),
                )
                summary = _build_summary(route, started_at, self._now_fn, stages, "DNS_FAILURE")
                _log_safe_summary(summary, 200)
                return summary

            tcp_ok, tcp_ms, tcp_err, tcp_detail = _probe_tcp(
                token_host, 443, TCP_PROBE_TIMEOUT_SECONDS
            )
            proxy_note = (
                "HTTP/HTTPS egress proxy is active."
                if _is_proxy_configured()
                else "No egress proxy configured."
            )
            _update_stage(
                stages,
                "dns_network",
                status="PASS" if tcp_ok else "FAIL",
                elapsedMs=dns_tok_ms + tcp_ms,
                errorCategory=None if tcp_ok else tcp_err,
                detail=f"{dns_tok_detail} {tcp_detail} {proxy_note}",
            )

            if not tcp_ok:
                _update_stage(
                    stages,
                    "oauth_contacted",
                    status="PASS",
                    detail=f"Sent HTTPS probe to {token_host} discovery endpoint.",
                )
                probe_t0 = self._now_fn()
                try:
                    probe_resp = self._session.get(OFFICIAL_DISCOVERY_URL, timeout=5.0)
                    probe_ms = max(0, int((self._now_fn() - probe_t0) * 1000))
                    _update_stage(
                        stages,
                        "oauth_response",
                        status="PASS" if probe_resp.ok else "FAIL",
                        elapsedMs=probe_ms,
                        httpStatus=int(probe_resp.status_code),
                        errorCategory=None if probe_resp.ok else "UPSTREAM_ERROR",
                        detail=(
                            "OpenSky OAuth2 discovery responded."
                            if probe_resp.ok
                            else f"OpenSky discovery returned HTTP {probe_resp.status_code}."
                        ),
                    )
                except requests.RequestException as exc:
                    probe_ms = max(0, int((self._now_fn() - probe_t0) * 1000))
                    err_code = "TIMEOUT" if isinstance(exc, requests.Timeout) else "NETWORK_ERROR"
                    _update_stage(
                        stages,
                        "oauth_response",
                        status="FAIL",
                        elapsedMs=probe_ms,
                        errorCategory=err_code,
                        detail=f"OpenSky HTTPS endpoint unreachable ({err_code}).",
                    )
                    _update_stage(
                        stages,
                        "api_contacted",
                        status="SKIPPED",
                        detail=f"Skipped because {token_host}:443 is unreachable.",
                    )
                    _update_stage(
                        stages,
                        "api_response",
                        status="SKIPPED",
                        detail="Skipped because OAuth2 endpoint did not respond.",
                    )
                    summary = _build_summary(
                        route, started_at, self._now_fn, stages, "NETWORK_OR_HOST_UNREACHABLE"
                    )
                    _log_safe_summary(summary, 200)
                    return summary
        else:
            _update_stage(
                stages,
                "dns_network",
                status="PASS",
                detail=f"Network probe bypassed for mocked session ({token_host}).",
            )

        client_id, client_secret = self._get_credentials()
        if not client_id or not client_secret:
            _update_stage(
                stages,
                "oauth_contacted",
                status="SKIPPED",
                errorCategory="NOT_CONFIGURED",
                detail="Skipped because OPENSKY_CLIENT_ID / OPENSKY_CLIENT_SECRET are missing.",
            )
            summary = _build_summary(route, started_at, self._now_fn, stages, "NOT_CONFIGURED")
            _log_safe_summary(summary, 200)
            return summary

        try:
            states_result = self.fetch_states(
                {"lamin": 45.8389, "lomin": 5.9962, "lamax": 47.8229, "lomax": 10.5226}
            )
            return states_result["diagnostics"]
        except OpenSkyAuthError as err:
            if err.diagnostics is not None:
                return err.diagnostics
            summary = _build_summary(
                route, started_at, self._now_fn, stages, _map_root_cause(err.code)
            )
            _log_safe_summary(summary, 200)
            return summary
