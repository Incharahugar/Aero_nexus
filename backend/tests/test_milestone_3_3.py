"""Pytest suite for AeroNexus Milestone 3.3 (Groq fallback, Twilio WhatsApp, QR check-in & rebooking)."""

from __future__ import annotations

from app import create_app
from config import TestingConfig
from extensions import db
from models import Booking, BookingStatus, TravelStatus, User, UserRole
from seed import seed_database


def _build_client_and_login(role: UserRole = UserRole.OPERATOR):
    app = create_app(TestingConfig)
    with app.app_context():
        db.create_all()
        seed_database()
        user = User(
            full_name=f"Test {role.value}",
            email=f"{role.value.lower()}@aeronexus.test",
            role=role,
            is_active=True,
        )
        user.set_password("StrongPass123!@#")
        db.session.add(user)
        db.session.commit()

    client = app.test_client()
    resp = client.post(
        "/api/auth/login",
        json={"email": f"{role.value.lower()}@aeronexus.test", "password": "StrongPass123!@#"},
    )
    assert resp.status_code == 200
    csrf = resp.get_json()["csrfToken"]
    return app, client, {"X-CSRF-Token": csrf}


def test_ai_providers_status_and_simulated_fallback(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    _app, client, headers = _build_client_and_login(UserRole.OPERATOR)

    status = client.get("/api/ai/providers")
    assert status.status_code == 200
    data = status.get_json()
    assert data["fallbackOrder"] == ["gemini", "groq"]
    assert data["fallback"]["configured"] is False

    res = client.post(
        "/api/ai/analyze-disruption",
        json={
            "disruptionType": "AIR_TRAFFIC",
            "severity": "HIGH",
            "rootCause": "Sector congestion",
            "description": "Air traffic flow delay affecting outbound bank.",
            "delayDurationMinutes": 45,
            "affectedFlights": ["AN312"],
            "simulatePrimaryFailure": True,
        },
        headers=headers,
    )
    assert res.status_code == 200
    body = res.get_json()
    assert body["fallbackUsed"] is True
    assert body["mode"] == "SIMULATED"
    assert body["provider"] == "simulated_fallback"


def test_whatsapp_phone_validation_and_simulated_send(monkeypatch):
    monkeypatch.delenv("TWILIO_ACCOUNT_SID", raising=False)
    monkeypatch.delenv("TWILIO_AUTH_TOKEN", raising=False)
    monkeypatch.delenv("TWILIO_WHATSAPP_FROM", raising=False)
    _app, client, headers = _build_client_and_login(UserRole.OPERATOR)

    st = client.get("/api/communications/whatsapp/status")
    assert st.status_code == 200
    assert st.get_json()["mode"] == "SIMULATED"

    bad = client.post(
        "/api/communications/whatsapp/send",
        json={"bookingId": "BKG-3007", "eventType": "FLIGHT_DELAY", "phoneOverride": "invalid"},
        headers=headers,
    )
    assert bad.status_code == 400
    assert bad.get_json()["code"] == "INVALID_PHONE_NUMBER"

    ok = client.post(
        "/api/communications/whatsapp/send",
        json={"bookingId": "BKG-3007", "eventType": "FLIGHT_DELAY", "phoneOverride": "+14155550199"},
        headers=headers,
    )
    assert ok.status_code == 201
    item = ok.get_json()["item"]
    assert item["mode"] == "SIMULATED"
    assert item["deliveryStatus"] == "SIMULATED_SENT"


def test_twilio_config_format_validation_and_redaction(monkeypatch):
    fake_sk = "SK" + "a" * 32
    fake_tok = "b" * 32
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", fake_sk)
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", fake_tok)
    monkeypatch.setenv("TWILIO_WHATSAPP_FROM", "not-a-phone")
    _app, client, headers = _build_client_and_login(UserRole.OPERATOR)

    st = client.get("/api/communications/whatsapp/status")
    assert st.status_code == 200
    body = st.get_json()
    assert body["configured"] is True
    assert body["configValid"] is False
    assert body["sidFormatValid"] is False
    assert body["senderFormatValid"] is False
    raw_text = str(body)
    assert fake_sk not in raw_text
    assert fake_tok not in raw_text

    verify = client.post("/api/communications/whatsapp/verify-credentials", headers=headers)
    assert verify.status_code == 503
    assert verify.get_json()["code"] == "TWILIO_CONFIG_INVALID"
    assert fake_sk not in str(verify.get_json())
    assert fake_tok not in str(verify.get_json())


def test_twilio_auth_failure_redacts_secrets_and_classifies_errors(monkeypatch):
    fake_ac = "AC" + "1" * 32
    fake_tok = "2" * 32
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", fake_ac)
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", fake_tok)
    monkeypatch.setenv("TWILIO_WHATSAPP_FROM", "whatsapp:+14155238886")
    _app, client, headers = _build_client_and_login(UserRole.OPERATOR)

    class _FakeResp:
        def __init__(self, status_code: int, payload: dict):
            self.status_code = status_code
            self._payload = payload
            self.content = b"{}"

        def json(self):
            return self._payload

    # 1. Verify-credentials rejects invalid auth with 401 and redacts SID/token
    monkeypatch.setattr(
        "routes.communications.requests.get",
        lambda *args, **kwargs: _FakeResp(
            401,
            {"code": 20003, "message": f"authentication failed, auth token is not valid for account {fake_ac}"},
        ),
    )
    verify = client.post("/api/communications/whatsapp/verify-credentials", headers=headers)
    assert verify.status_code == 401
    v_body = verify.get_json()
    assert v_body["code"] == "TWILIO_AUTH_FAILED"
    assert fake_ac not in str(v_body)
    assert fake_tok not in str(v_body)

    # 2. Send handles Twilio 401/20003 and returns redacted TWILIO_AUTH_FAILED
    monkeypatch.setattr(
        "routes.communications.requests.post",
        lambda *args, **kwargs: _FakeResp(
            401,
            {"code": 20003, "message": f"authentication failed for {fake_ac}"},
        ),
    )
    send_fail = client.post(
        "/api/communications/whatsapp/send",
        json={"bookingId": "BKG-3007", "eventType": "FLIGHT_DELAY"},
        headers=headers,
    )
    assert send_fail.status_code == 502
    sf_body = send_fail.get_json()
    assert sf_body["code"] == "TWILIO_AUTH_FAILED"
    assert sf_body["item"]["deliveryStatus"] == "FAILED"
    assert sf_body["item"]["toPhone"] == "+12125550148"
    assert fake_ac not in str(sf_body)
    assert fake_tok not in str(sf_body)

    # 3. Send succeeds when Twilio confirms queued with SID
    monkeypatch.setattr(
        "routes.communications.requests.post",
        lambda *args, **kwargs: _FakeResp(201, {"status": "queued", "sid": "SM" + "9" * 32}),
    )
    send_ok = client.post(
        "/api/communications/whatsapp/send",
        json={"bookingId": "BKG-3007", "eventType": "FLIGHT_DELAY"},
        headers=headers,
    )
    assert send_ok.status_code == 201
    so_body = send_ok.get_json()
    assert so_body["item"]["mode"] == "LIVE"
    assert so_body["item"]["deliveryMode"] == "BODY"
    assert so_body["item"]["deliveryStatus"] == "QUEUED"
    assert so_body["item"]["twilioMessageSid"] == "SM" + "9" * 32


def test_twilio_content_sid_template_and_body_modes(monkeypatch):
    fake_ac = "AC" + "3" * 32
    fake_tok = "4" * 32
    fake_hx = "HX" + "5" * 32
    monkeypatch.setenv("TWILIO_ACCOUNT_SID", fake_ac)
    monkeypatch.setenv("TWILIO_AUTH_TOKEN", fake_tok)
    monkeypatch.setenv("TWILIO_WHATSAPP_FROM", "whatsapp:+14155238886")
    monkeypatch.delenv("TWILIO_CONTENT_SID", raising=False)
    _app, client, headers = _build_client_and_login(UserRole.OPERATOR)

    class _FakeResp:
        def __init__(self, status_code: int, payload: dict):
            self.status_code = status_code
            self._payload = payload
            self.content = b"{}"

        def json(self):
            return self._payload

    # 1. Without TWILIO_CONTENT_SID, template mode fails clearly without exposing secrets
    missing_tpl = client.post(
        "/api/communications/whatsapp/send",
        json={"bookingId": "BKG-3007", "eventType": "FLIGHT_DELAY", "sendMode": "template"},
        headers=headers,
    )
    assert missing_tpl.status_code == 503
    assert missing_tpl.get_json()["code"] == "TWILIO_CONTENT_SID_NOT_CONFIGURED"

    # 2. Body mode receiving "ContentSid Required" (63016) classifies cleanly as TWILIO_CONTENT_SID_REQUIRED
    monkeypatch.setattr(
        "routes.communications.requests.post",
        lambda *args, **kwargs: _FakeResp(400, {"code": 63016, "message": "ContentSid Required"}),
    )
    need_tpl = client.post(
        "/api/communications/whatsapp/send",
        json={"bookingId": "BKG-3007", "eventType": "FLIGHT_DELAY", "sendMode": "body"},
        headers=headers,
    )
    assert need_tpl.status_code == 502
    assert need_tpl.get_json()["code"] == "TWILIO_CONTENT_SID_REQUIRED"

    # 3. Invalid TWILIO_CONTENT_SID is flagged and redacted, yet Sandbox Body-mode testing is NOT blocked
    monkeypatch.setenv("TWILIO_CONTENT_SID", "BAD_TEMPLATE_ID")
    bad_st = client.get("/api/communications/whatsapp/status")
    assert bad_st.status_code == 200
    assert bad_st.get_json()["contentSidConfigured"] is True
    assert bad_st.get_json()["contentSidFormatValid"] is False
    assert bad_st.get_json()["baseConfigValid"] is True
    assert bad_st.get_json()["isSandboxSender"] is True
    assert bad_st.get_json()["configValid"] is False
    assert "BAD_TEMPLATE_ID" not in str(bad_st.get_json())

    monkeypatch.setattr(
        "routes.communications.requests.post",
        lambda *args, **kwargs: _FakeResp(201, {"status": "queued", "sid": "SM" + "8" * 32}),
    )
    body_ok = client.post(
        "/api/communications/whatsapp/send",
        json={"bookingId": "BKG-3007", "eventType": "FLIGHT_DELAY", "sendMode": "body"},
        headers=headers,
    )
    assert body_ok.status_code == 201
    assert body_ok.get_json()["item"]["deliveryMode"] == "BODY"
    assert body_ok.get_json()["item"]["templateUsed"] is False

    # 4. Valid HX ContentSid sends ContentSid + ContentVariables JSON and never leaks HX value
    monkeypatch.setenv("TWILIO_CONTENT_SID", fake_hx)
    ok_st = client.get("/api/communications/whatsapp/status")
    assert ok_st.status_code == 200
    assert ok_st.get_json()["contentSidConfigured"] is True
    assert ok_st.get_json()["contentSidFormatValid"] is True
    assert ok_st.get_json()["defaultDeliveryMode"] == "TEMPLATE"
    assert fake_hx not in str(ok_st.get_json())

    captured: dict = {}

    def _fake_get(url, *args, **kwargs):
        if "content.twilio.com" in url:
            return _FakeResp(200, {"variables": {"1": "Passenger", "2": "Flight"}})
        return _FakeResp(200, {"status": "active", "friendly_name": f"Test {fake_hx}"})

    def _fake_post(url, *args, **kwargs):
        captured["data"] = kwargs.get("data", {})
        return _FakeResp(201, {"status": "queued", "sid": "SM" + "7" * 32})

    monkeypatch.setattr("routes.communications.requests.get", _fake_get)
    monkeypatch.setattr("routes.communications.requests.post", _fake_post)

    tpl_send = client.post(
        "/api/communications/whatsapp/send",
        json={"bookingId": "BKG-3007", "eventType": "FLIGHT_DELAY", "sendMode": "auto"},
        headers=headers,
    )
    assert tpl_send.status_code == 201
    assert captured["data"]["ContentSid"] == fake_hx
    assert "Body" not in captured["data"]
    assert "ContentVariables" in captured["data"]
    body = tpl_send.get_json()
    assert body["item"]["deliveryMode"] == "TEMPLATE"
    assert body["item"]["templateUsed"] is True
    assert fake_hx not in str(body)
    assert fake_ac not in str(body)
    assert fake_tok not in str(body)


def test_qr_checkin_valid_tampered_and_duplicate():
    app, client, headers = _build_client_and_login(UserRole.OPERATOR)

    gen = client.post("/api/bookings/BKG-3007/qr-checkin/generate", headers=headers)
    assert gen.status_code == 201
    token = gen.get_json()["token"]

    tampered = client.post("/api/checkin/validate", json={"token": token[:-3] + "XYZ"})
    assert tampered.status_code == 401
    assert tampered.get_json()["code"] == "INVALID_SIGNATURE"

    ok = client.post("/api/checkin/validate", json={"token": token})
    assert ok.status_code == 200
    assert ok.get_json()["status"] == "CHECKED_IN"

    dup = client.post("/api/checkin/validate", json={"token": token})
    assert dup.status_code == 409
    assert dup.get_json()["code"] == "ALREADY_CHECKED_IN"

    with app.app_context():
        b = db.session.get(Booking, "BKG-3007")
        assert b is not None and b.travel_status == TravelStatus.CHECKED_IN


def test_rebooking_link_options_confirm_and_replay():
    app, client, headers = _build_client_and_login(UserRole.OPERATOR)

    gen = client.post("/api/bookings/BKG-3004/rebooking-link/generate", headers=headers)
    assert gen.status_code == 201
    token = gen.get_json()["token"]

    opts = client.get(f"/api/rebooking/options?token={token}")
    assert opts.status_code == 200
    options = opts.get_json()["options"]
    assert len(options) > 0
    target_flight = options[0]["flightId"]

    confirm = client.post("/api/rebooking/confirm", json={"token": token, "newFlightId": target_flight})
    assert confirm.status_code == 200
    assert confirm.get_json()["status"] == "REBOOKED"

    replay = client.post("/api/rebooking/confirm", json={"token": token, "newFlightId": target_flight})
    assert replay.status_code == 409
    assert replay.get_json()["code"] == "TOKEN_ALREADY_USED"

    with app.app_context():
        b = db.session.get(Booking, "BKG-3004")
        assert b is not None and b.flight_id == target_flight and b.booking_status == BookingStatus.CONFIRMED
