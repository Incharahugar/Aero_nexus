"""Unit tests for the local Flask OpenSky OAuth2 client (no live network or real secrets).

Runnable both in Google AI Studio (without third-party packages installed) and locally in VS Code:
    python -m unittest backend/test_opensky_auth.py
"""

from __future__ import annotations

import sys
import types
import unittest
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

# Fall back to lightweight stdlib stub when requests is not installed in the sandbox.
if "requests" not in sys.modules:
    try:
        import requests  # noqa: F401
    except ImportError:
        requests_stub = types.ModuleType("requests")

        class _RequestException(Exception):
            pass

        class _Timeout(_RequestException):
            pass

        class _Session:
            pass

        requests_stub.RequestException = _RequestException  # type: ignore[attr-defined]
        requests_stub.Timeout = _Timeout  # type: ignore[attr-defined]
        requests_stub.Session = _Session  # type: ignore[attr-defined]
        sys.modules["requests"] = requests_stub

import opensky_auth as mod  # noqa: E402


class _FakeResponse:
    def __init__(
        self,
        status_code: int,
        payload: object,
        headers: dict[str, str] | None = None,
    ) -> None:
        self.status_code = status_code
        self.ok = 200 <= status_code < 300
        self._payload = payload
        self.headers = headers or {}

    def json(self) -> object:
        return self._payload


class _FakeSession:
    def __init__(self, *, fail_first_api_401: bool = False, invalid_client: bool = False) -> None:
        self.token_calls = 0
        self.api_calls = 0
        self.auth_headers: list[str] = []
        self.fail_first_api_401 = fail_first_api_401
        self.invalid_client = invalid_client

    def post(self, url: str, data: dict[str, str] | None = None, headers: dict[str, str] | None = None, timeout: float | None = None) -> _FakeResponse:
        self.token_calls += 1
        assert url == mod.OFFICIAL_OPENSKY_TOKEN_URL
        assert data is not None and data["grant_type"] == "client_credentials"
        assert headers is not None and headers["Content-Type"] == "application/x-www-form-urlencoded"
        if self.invalid_client:
            return _FakeResponse(401, {"error": "invalid_client"})
        return _FakeResponse(
            200,
            {
                "access_token": f"mock-token-{self.token_calls}",
                "token_type": "Bearer",
                "expires_in": 1800,
            },
        )

    def get(self, url: str, params: dict[str, object] | None = None, headers: dict[str, str] | None = None, timeout: float | None = None) -> _FakeResponse:
        self.api_calls += 1
        assert headers is not None
        self.auth_headers.append(headers["Authorization"])
        if self.fail_first_api_401 and self.api_calls == 1:
            return _FakeResponse(401, {"error": "expired"})
        return _FakeResponse(
            200,
            {
                "time": 1700000000,
                "states": [
                    [
                        "3c675a",
                        "DLH123 ",
                        "Germany",
                        1700000000,
                        1700000000,
                        8.5,
                        50.0,
                        10000,
                        False,
                        230,
                        90,
                        0,
                        None,
                        10100,
                        "1234",
                    ]
                ],
            },
        )


class OpenSkyOAuthClientTests(unittest.TestCase):
    def test_token_acquisition_caching_and_redaction(self) -> None:
        now = [1_700_000_000.0]
        session = _FakeSession()
        client = mod.OpenSkyOAuthClient(
            client_id="unit-client-id",
            client_secret="unit-secret-9999",
            session=session,
            now_fn=lambda: now[0],
        )

        first = client.check_token_acquisition()
        self.assertTrue(first["ok"])
        self.assertTrue(first["refreshed"])
        self.assertEqual(session.token_calls, 1)
        self.assertEqual(len(first["diagnostics"]["stages"]), 6)
        self.assertNotIn("unit-secret-9999", str(first))
        self.assertNotIn("mock-token-1", str(first))

        second = client.check_token_acquisition()
        self.assertFalse(second["refreshed"])
        self.assertEqual(session.token_calls, 1)

        status = client.get_auth_status()
        self.assertTrue(status["configured"])
        self.assertTrue(status["tokenValid"])
        self.assertNotIn("unit-client-id", str(status))
        self.assertNotIn("unit-secret-9999", str(status))
        self.assertNotIn("mock-token-1", str(status))

    def test_proactive_refresh_before_expiry(self) -> None:
        now = [1_700_000_000.0]
        session = _FakeSession()
        client = mod.OpenSkyOAuthClient(
            client_id="cid",
            client_secret="csec",
            refresh_buffer_seconds=60.0,
            session=session,
            now_fn=lambda: now[0],
        )
        client.check_token_acquisition()
        self.assertEqual(session.token_calls, 1)
        # Move inside the 60s refresh buffer
        now[0] += 1741.0
        refreshed = client.check_token_acquisition()
        self.assertTrue(refreshed["refreshed"])
        self.assertEqual(session.token_calls, 2)

    def test_bearer_header_and_single_401_retry(self) -> None:
        session = _FakeSession(fail_first_api_401=True)
        client = mod.OpenSkyOAuthClient(
            client_id="cid",
            client_secret="csec",
            session=session,
        )
        result = client.fetch_states(
            mod.validate_states_query(
                {"lamin": "45.8", "lomin": "6.0", "lamax": "47.8", "lomax": "10.5"}
            )
        )
        self.assertEqual(session.token_calls, 2)
        self.assertEqual(session.api_calls, 2)
        self.assertEqual(session.auth_headers, ["Bearer mock-token-1", "Bearer mock-token-2"])
        self.assertEqual(result["totalStates"], 1)
        self.assertEqual(result["states"][0]["callsign"], "DLH123")

    def test_rejects_placeholder_credentials(self) -> None:
        client = mod.OpenSkyOAuthClient(
            client_id="your_opensky_client_id_here",
            client_secret="your_opensky_client_secret_here",
            session=_FakeSession(),
        )
        self.assertFalse(client.get_auth_status()["configured"])
        with self.assertRaises(mod.OpenSkyAuthError) as ctx:
            client.check_token_acquisition()
        self.assertEqual(ctx.exception.code, "NOT_CONFIGURED")
        self.assertEqual(ctx.exception.status_code, 503)

    def test_invalid_credentials_error_no_secret_leak(self) -> None:
        secret = "super-sensitive-secret"
        client = mod.OpenSkyOAuthClient(
            client_id="bad-id",
            client_secret=secret,
            session=_FakeSession(invalid_client=True),
        )
        with self.assertRaises(mod.OpenSkyAuthError) as ctx:
            client.check_token_acquisition()
        self.assertEqual(ctx.exception.code, "INVALID_CREDENTIALS")
        self.assertEqual(ctx.exception.status_code, 401)
        self.assertNotIn(secret, ctx.exception.message)

    def test_endpoint_allowlist_blocks_untrusted_hosts(self) -> None:
        client = mod.OpenSkyOAuthClient(
            client_id="cid",
            client_secret="csec",
            token_url="https://evil.example.com/token",
            api_base_url="http://opensky-network.org/api",
            session=_FakeSession(),
        )
        self.assertFalse(client.get_auth_status()["endpointValid"])
        with self.assertRaises(mod.OpenSkyAuthError) as ctx:
            client.check_token_acquisition()
        self.assertEqual(ctx.exception.code, "INVALID_ENDPOINT")

    def test_query_validation(self) -> None:
        for bad in (
            {"lamin": "45"},
            {"lamin": "99", "lamax": "100", "lomin": "0", "lomax": "5"},
            {"lamin": "48", "lamax": "45", "lomin": "0", "lomax": "5"},
            {"icao24": "INVALID"},
        ):
            with self.assertRaises(mod.OpenSkyAuthError) as ctx:
                mod.validate_states_query(bad)
            self.assertEqual(ctx.exception.code, "INVALID_QUERY")
            self.assertEqual(ctx.exception.status_code, 400)

        valid = mod.validate_states_query(
            {"lamin": "45.8", "lomin": "6.0", "lamax": "47.8", "lomax": "10.5", "icao24": "3C675A"}
        )
        self.assertEqual(valid["icao24"], ["3c675a"])

        for bad_nonfinite in (
            {"lamin": "NaN", "lamax": "47", "lomin": "6", "lomax": "10"},
            {"lamin": "45", "lamax": "inf", "lomin": "6", "lomax": "10"},
        ):
            with self.assertRaises(mod.OpenSkyAuthError) as ctx:
                mod.validate_states_query(bad_nonfinite)
            self.assertEqual(ctx.exception.code, "INVALID_QUERY")
            self.assertEqual(ctx.exception.status_code, 400)

    def test_state_vector_full_telemetry_and_bbox(self) -> None:
        session = _FakeSession()
        client = mod.OpenSkyOAuthClient(client_id="cid", client_secret="csec", session=session)
        query = mod.validate_states_query(
            {"lamin": "45.8389", "lomin": "5.9962", "lamax": "47.8229", "lomax": "10.5226"}
        )
        res = client.fetch_states(query)
        self.assertEqual(
            res["bbox"],
            {"lamin": 45.8389, "lomin": 5.9962, "lamax": 47.8229, "lomax": 10.5226},
        )
        self.assertEqual(res["timestampIso"], "2023-11-14T22:13:20Z")
        ac = res["states"][0]
        self.assertEqual(ac["icao24"], "3c675a")
        self.assertEqual(ac["callsign"], "DLH123")
        self.assertEqual(ac["originCountry"], "Germany")
        self.assertEqual(ac["longitude"], 8.5)
        self.assertEqual(ac["latitude"], 50.0)
        self.assertEqual(ac["baroAltitude"], 10000.0)
        self.assertFalse(ac["onGround"])
        self.assertEqual(ac["velocity"], 230.0)
        self.assertEqual(ac["trueTrack"], 90.0)
        self.assertEqual(ac["verticalRate"], 0.0)
        self.assertEqual(ac["timePosition"], 1700000000.0)
        self.assertEqual(ac["lastContact"], 1700000000.0)

    def test_missing_null_and_nan_telemetry_fields(self) -> None:
        self.assertIsNone(mod.map_state_row(["3c675a", "SHORT"]))
        row = [
            "4B1805 ",
            "   ",
            None,
            None,
            float("nan"),
            float("inf"),
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            None,
            "",
        ]
        mapped = mod.map_state_row(row)
        self.assertIsNotNone(mapped)
        assert mapped is not None
        self.assertEqual(mapped["icao24"], "4b1805")
        self.assertIsNone(mapped["callsign"])
        self.assertEqual(mapped["originCountry"], "Unknown")
        self.assertIsNone(mapped["timePosition"])
        self.assertIsNone(mapped["lastContact"])
        self.assertIsNone(mapped["longitude"])
        self.assertIsNone(mapped["latitude"])
        self.assertIsNone(mapped["baroAltitude"])
        self.assertIsNone(mapped["onGround"])
        self.assertIsNone(mapped["velocity"])
        self.assertIsNone(mapped["trueTrack"])
        self.assertIsNone(mapped["verticalRate"])
        self.assertIsNone(mapped["squawk"])

    def test_empty_and_null_states_responses(self) -> None:
        class _EmptySession(_FakeSession):
            def __init__(self, states_val: object) -> None:
                super().__init__()
                self._states_val = states_val

            def get(self, url: str, params=None, headers=None, timeout=None):
                return _FakeResponse(200, {"time": 1700000000, "states": self._states_val})

        for states_val in ([], None):
            client = mod.OpenSkyOAuthClient(
                client_id="cid",
                client_secret="csec",
                session=_EmptySession(states_val),
            )
            res = client.fetch_states()
            self.assertEqual(res["totalStates"], 0)
            self.assertEqual(res["returnedCount"], 0)
            self.assertFalse(res["truncated"])
            self.assertEqual(res["states"], [])

    def test_states_api_errors_and_invalid_json(self) -> None:
        class _ErrorSession(_FakeSession):
            def __init__(self, mode: str) -> None:
                super().__init__()
                self._mode = mode

            def get(self, url: str, params=None, headers=None, timeout=None):
                if self._mode == "timeout":
                    raise sys.modules["requests"].Timeout("timed out")
                if self._mode == "429":
                    return _FakeResponse(429, {})
                if self._mode == "500":
                    return _FakeResponse(500, {})
                if self._mode == "bad_json":
                    class _BadJsonResp:
                        status_code = 200
                        ok = True
                        def json(self):
                            raise ValueError("invalid json")
                    return _BadJsonResp()
                return super().get(url, params, headers, timeout)

        expected = {
            "timeout": ("TIMEOUT", 504),
            "429": ("RATE_LIMITED", 429),
            "500": ("API_ERROR", 502),
            "bad_json": ("API_ERROR", 502),
        }
        for mode, (code, status) in expected.items():
            client = mod.OpenSkyOAuthClient(
                client_id="cid",
                client_secret="csec",
                session=_ErrorSession(mode),
                max_retries=1,
                sleep_fn=lambda _s: None,
            )
            with self.assertRaises(mod.OpenSkyAuthError) as ctx:
                client.fetch_states()
            self.assertEqual(ctx.exception.code, code)
            self.assertEqual(ctx.exception.status_code, status)

    def test_forbidden_403_on_token_and_states(self) -> None:
        class _Token403Session(_FakeSession):
            def post(self, url, data=None, headers=None, timeout=None):
                self.token_calls += 1
                return _FakeResponse(403, {"error": "access_denied"})

        class _States403Session(_FakeSession):
            def get(self, url, params=None, headers=None, timeout=None):
                self.api_calls += 1
                return _FakeResponse(403, {"error": "forbidden"})

        tok_sess = _Token403Session()
        tok_client = mod.OpenSkyOAuthClient(
            client_id="cid",
            client_secret="secret-403",
            session=tok_sess,
            max_retries=2,
            sleep_fn=lambda _s: None,
        )
        with self.assertRaises(mod.OpenSkyAuthError) as ctx:
            tok_client.check_token_acquisition()
        self.assertEqual(ctx.exception.code, "FORBIDDEN")
        self.assertEqual(ctx.exception.status_code, 403)
        self.assertEqual(tok_sess.token_calls, 1)
        self.assertNotIn("secret-403", ctx.exception.message)

        api_sess = _States403Session()
        api_client = mod.OpenSkyOAuthClient(
            client_id="cid",
            client_secret="secret-403",
            session=api_sess,
            max_retries=2,
            sleep_fn=lambda _s: None,
        )
        with self.assertRaises(mod.OpenSkyAuthError) as ctx2:
            api_client.fetch_states()
        self.assertEqual(ctx2.exception.code, "FORBIDDEN")
        self.assertEqual(ctx2.exception.status_code, 403)
        self.assertEqual(api_sess.api_calls, 1)

    def test_rate_limit_429_parses_retry_after_header_without_retry(self) -> None:
        class _RateLimitSession(_FakeSession):
            def get(self, url, params=None, headers=None, timeout=None):
                self.api_calls += 1
                return _FakeResponse(429, {"error": "too_many_requests"}, headers={"Retry-After": "42"})

        session = _RateLimitSession()
        client = mod.OpenSkyOAuthClient(
            client_id="cid",
            client_secret="csec",
            session=session,
            max_retries=2,
            sleep_fn=lambda _s: None,
        )
        with self.assertRaises(mod.OpenSkyAuthError) as ctx:
            client.fetch_states()
        self.assertEqual(ctx.exception.code, "RATE_LIMITED")
        self.assertEqual(ctx.exception.status_code, 429)
        self.assertEqual(ctx.exception.retry_after_seconds, 42)
        self.assertEqual(session.api_calls, 1)

    def test_retry_recovers_from_transient_503_and_network_error(self) -> None:
        delays: list[float] = []

        class _Flaky503Session(_FakeSession):
            def get(self, url, params=None, headers=None, timeout=None):
                self.api_calls += 1
                if self.api_calls == 1:
                    return _FakeResponse(503, {"error": "temporarily_unavailable"})
                return _FakeResponse(
                    200,
                    {
                        "time": 1700000000,
                        "states": [
                            ["3c675a", "DLH123 ", "Germany", 1700000000, 1700000000, 8.5, 50.0, 10000, False, 230, 90, 0, None, 10100, "1234"]
                        ],
                    },
                )

        sess_503 = _Flaky503Session()
        client_503 = mod.OpenSkyOAuthClient(
            client_id="cid",
            client_secret="csec",
            session=sess_503,
            max_retries=2,
            retry_delay_seconds=0.1,
            sleep_fn=delays.append,
        )
        res_503 = client_503.fetch_states()
        self.assertEqual(sess_503.api_calls, 2)
        self.assertEqual(res_503["dataSource"], "live")
        self.assertFalse(res_503["isFallback"])
        self.assertEqual(res_503["totalStates"], 1)
        self.assertEqual(len(delays), 1)

        net_delays: list[float] = []

        class _FlakyNetworkSession(_FakeSession):
            def get(self, url, params=None, headers=None, timeout=None):
                self.api_calls += 1
                if self.api_calls == 1:
                    raise sys.modules["requests"].RequestException("connection reset")
                return _FakeResponse(
                    200,
                    {
                        "time": 1700000000,
                        "states": [
                            ["3c675a", "DLH123 ", "Germany", 1700000000, 1700000000, 8.5, 50.0, 10000, False, 230, 90, 0, None, 10100, "1234"]
                        ],
                    },
                )

        sess_net = _FlakyNetworkSession()
        client_net = mod.OpenSkyOAuthClient(
            client_id="cid",
            client_secret="csec",
            session=sess_net,
            max_retries=2,
            retry_delay_seconds=0.1,
            sleep_fn=net_delays.append,
        )
        res_net = client_net.fetch_states()
        self.assertEqual(sess_net.api_calls, 2)
        self.assertEqual(res_net["dataSource"], "live")
        self.assertEqual(len(net_delays), 1)

    def test_exhausted_retries_and_explicit_cached_fallback(self) -> None:
        delays: list[float] = []

        class _FailAfterFirstSession(_FakeSession):
            def __init__(self) -> None:
                super().__init__()
                self.should_fail = False

            def get(self, url, params=None, headers=None, timeout=None):
                self.api_calls += 1
                if self.should_fail:
                    return _FakeResponse(503, {"error": "down"})
                return super().get(url, params, headers, timeout)

        session = _FailAfterFirstSession()
        client = mod.OpenSkyOAuthClient(
            client_id="cid",
            client_secret="secret-xyz",
            session=session,
            max_retries=2,
            retry_delay_seconds=0.05,
            sleep_fn=delays.append,
        )

        # 1. Initial live success populates cached snapshot
        live = client.fetch_states()
        self.assertEqual(live["dataSource"], "live")
        self.assertFalse(live["isFallback"])
        self.assertTrue(client.get_auth_status()["hasCachedStatesSnapshot"])
        self.assertIsNotNone(client.get_auth_status()["cachedStatesAtIso"])

        # 2. Upstream outage without allow_fallback raises after max_retries + 1 attempts
        session.should_fail = True
        session.api_calls = 0
        delays.clear()
        with self.assertRaises(mod.OpenSkyAuthError) as ctx:
            client.fetch_states()
        self.assertEqual(ctx.exception.code, "API_ERROR")
        self.assertEqual(session.api_calls, 3)
        self.assertEqual(delays, [0.05, 0.1])
        self.assertNotIn("secret-xyz", ctx.exception.message)

        # 3. With allow_fallback=True, returns clearly labelled cached snapshot (never live)
        fallback = client.fetch_states(allow_fallback=True)
        self.assertEqual(fallback["dataSource"], "cached")
        self.assertTrue(fallback["isFallback"])
        self.assertIsNotNone(fallback["cachedAtIso"])
        self.assertIsNotNone(fallback["fallbackReason"])
        self.assertEqual(fallback["fallbackErrorCode"], "API_ERROR")
        self.assertEqual(fallback["totalStates"], 1)
        self.assertNotIn("secret-xyz", str(fallback))
        self.assertNotIn("mock-token-1", str(fallback))


if __name__ == "__main__":
    unittest.main()
