"""Phase 1 tests for AeroNexus SQLAlchemy models, seeding, auth, CSRF, and RBAC.

Run locally inside VS Code after installing backend/requirements.txt:
    cd backend
    pytest tests/test_auth_and_db.py -v
"""

from __future__ import annotations

import os
import sys
import uuid
from datetime import datetime, timezone
from pathlib import Path

import pytest
from sqlalchemy.exc import IntegrityError

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import create_app  # noqa: E402
from config import TestingConfig  # noqa: E402
from extensions import db  # noqa: E402
from models import (  # noqa: E402
    Airport,
    Baggage,
    Booking,
    BookingStatus,
    Crew,
    DetectionThreshold,
    Disruption,
    Flight,
    Gate,
    OperationalHistory,
    Passenger,
    RecoveryPlan,
    TravelStatus,
    User,
    UserRole,
)
from seed import seed_database  # noqa: E402


class OpenSkyProtectedTestConfig(TestingConfig):
    AUTH_REQUIRE_LOGIN_FOR_OPENSKY = True


class LowRateLimitTestConfig(TestingConfig):
    AUTH_LOGIN_MAX_ATTEMPTS = 3
    AUTH_LOGIN_WINDOW_SECONDS = 60


def _make_app(config_cls=TestingConfig):
    app = create_app(config_class=config_cls)
    with app.app_context():
        db.create_all()
        seed_database()
    return app


def _create_user(app, email: str, password: str, role: UserRole = UserRole.VIEWER, is_active: bool = True) -> str:
    with app.app_context():
        user = User(
            id=str(uuid.uuid4()),
            full_name=email.split("@")[0].replace(".", " ").title(),
            email=email.lower(),
            role=role,
            is_active=is_active,
        )
        user.set_password(password)
        db.session.add(user)
        db.session.commit()
        return user.id


@pytest.fixture()
def app():
    application = _make_app(TestingConfig)
    yield application
    with application.app_context():
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


def test_seed_database_counts_and_idempotency(app):
    with app.app_context():
        assert db.session.query(Airport).count() == 6
        assert db.session.query(Flight).count() == 9
        assert db.session.query(Passenger).count() == 6
        assert db.session.query(Booking).count() == 8
        assert db.session.query(Gate).count() == 6
        assert db.session.query(Baggage).count() == 6
        assert db.session.query(Crew).count() == 6
        assert db.session.query(Disruption).count() == 4
        assert db.session.query(RecoveryPlan).count() == 5
        assert db.session.query(OperationalHistory).count() == 6
        assert db.session.query(DetectionThreshold).count() == 1

        second_summary = seed_database()
        assert second_summary["airports"] == 0
        assert second_summary["flights"] == 0
        assert second_summary["bookings"] == 0
        assert second_summary["detectionThresholds"] == 0
        assert db.session.query(Airport).count() == 6
        assert db.session.query(Flight).count() == 9


def test_health_endpoint_reports_database_connected(client):
    resp = client.get("/api/health")
    assert resp.status_code == 200
    data = resp.get_json()
    assert data["ok"] is True
    assert data["database"] == "connected"
    assert "sqlite" not in str(data).lower()


def test_sqlite_foreign_key_restrict_prevents_deleting_referenced_airport(app):
    with app.app_context():
        jfk = db.session.get(Airport, "APT-JFK-001")
        assert jfk is not None
        db.session.delete(jfk)
        with pytest.raises(IntegrityError):
            db.session.commit()
        db.session.rollback()


def test_partial_unique_index_blocks_duplicate_active_seat_on_same_flight(app):
    with app.app_context():
        dup = Booking(
            id="BKG-DUP-TEST",
            booking_reference="ANXDUP",
            passenger_id="PAX-2006",
            flight_id="FLT-1001",
            booking_date=datetime.now(timezone.utc),
            seat_number="12A",  # Already occupied by BKG-3001 (CONFIRMED)
            booking_status=BookingStatus.CONFIRMED,
            travel_status=TravelStatus.UPCOMING,
        )
        db.session.add(dup)
        with pytest.raises(IntegrityError):
            db.session.commit()
        db.session.rollback()

        cancelled_dup = Booking(
            id="BKG-CANCELLED-TEST",
            booking_reference="ANXCAN",
            passenger_id="PAX-2006",
            flight_id="FLT-1001",
            booking_date=datetime.now(timezone.utc),
            seat_number="12A",
            booking_status=BookingStatus.CANCELLED,
            travel_status=TravelStatus.UPCOMING,
        )
        db.session.add(cancelled_dup)
        db.session.commit()


def test_user_password_hashing_and_safe_serialization(app):
    raw_pw = "SecurePass123"
    uid = _create_user(app, "safe.user@example.com", raw_pw, UserRole.OPERATOR)
    with app.app_context():
        user = db.session.get(User, uid)
        assert user is not None
        assert user.password_hash != raw_pw
        assert user.password_hash.startswith("scrypt:")
        assert user.check_password(raw_pw) is True
        assert user.check_password("WrongPass123") is False
        serialized = user.to_dict()
        assert "password_hash" not in serialized
        assert "passwordHash" not in serialized
        assert serialized["role"] == "OPERATOR"


def test_register_defaults_to_viewer_and_validates_inputs(client):
    weak = client.post(
        "/api/auth/register",
        json={"fullName": "Weak Pw", "email": "weak@example.com", "password": "short"},
    )
    assert weak.status_code == 400

    res = client.post(
        "/api/auth/register",
        json={
            "fullName": "Jordan Rivera",
            "email": "Jordan.Rivera@Example.com",
            "password": "Password123",
            "role": "ADMIN",  # Must be ignored server-side
        },
    )
    assert res.status_code == 201
    data = res.get_json()
    assert data["ok"] is True
    assert data["user"]["email"] == "jordan.rivera@example.com"
    assert data["user"]["role"] == "VIEWER"
    assert isinstance(data["csrfToken"], str) and len(data["csrfToken"]) >= 32
    assert "password_hash" not in data["user"]

    dup = client.post(
        "/api/auth/register",
        json={
            "fullName": "Duplicate User",
            "email": "jordan.rivera@example.com",
            "password": "Password123",
        },
    )
    assert dup.status_code == 409


def test_login_cookie_attributes_me_csrf_and_logout(app, client):
    _create_user(app, "op@example.com", "OpPass1234", UserRole.OPERATOR)

    unauth_me = client.get("/api/auth/me")
    assert unauth_me.status_code == 401

    bad_login = client.post(
        "/api/auth/login",
        json={"email": "op@example.com", "password": "WrongPassword9"},
    )
    assert bad_login.status_code == 401

    login_res = client.post(
        "/api/auth/login",
        json={"email": "op@example.com", "password": "OpPass1234"},
    )
    assert login_res.status_code == 200
    assert login_res.headers.get("Cache-Control") == "no-store"

    set_cookie = login_res.headers.get("Set-Cookie", "")
    assert "aeronexus_session=" in set_cookie
    assert "HttpOnly" in set_cookie
    assert "SameSite=Lax" in set_cookie

    csrf_token = login_res.get_json()["csrfToken"]
    me_res = client.get("/api/auth/me")
    assert me_res.status_code == 200
    assert me_res.get_json()["user"]["role"] == "OPERATOR"

    # Missing CSRF token rejected on logout
    no_csrf = client.post("/api/auth/logout")
    assert no_csrf.status_code == 403
    assert no_csrf.get_json()["code"] == "CSRF_INVALID"

    # Valid CSRF token succeeds
    logout_res = client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf_token})
    assert logout_res.status_code == 200

    # Session is now invalidated
    after_me = client.get("/api/auth/me")
    assert after_me.status_code == 401


def test_login_rate_limiting_returns_429_with_retry_after():
    limited_app = _make_app(LowRateLimitTestConfig)
    _create_user(limited_app, "rate@example.com", "ValidPass123", UserRole.VIEWER)
    c = limited_app.test_client()

    r1 = c.post("/api/auth/login", json={"email": "rate@example.com", "password": "bad"})
    r2 = c.post("/api/auth/login", json={"email": "rate@example.com", "password": "bad"})
    r3 = c.post("/api/auth/login", json={"email": "rate@example.com", "password": "bad"})
    assert r1.status_code == 401
    assert r2.status_code == 401
    assert r3.status_code == 429
    assert int(r3.headers.get("Retry-After", "0")) >= 1


def test_change_password_rotates_csrf_and_rejects_old_password(app, client):
    _create_user(app, "pwchange@example.com", "OldPass123", UserRole.VIEWER)
    login = client.post(
        "/api/auth/login", json={"email": "pwchange@example.com", "password": "OldPass123"}
    )
    old_csrf = login.get_json()["csrfToken"]

    no_csrf = client.post(
        "/api/auth/change-password",
        json={"currentPassword": "OldPass123", "newPassword": "NewPass456"},
    )
    assert no_csrf.status_code == 403

    changed = client.post(
        "/api/auth/change-password",
        headers={"X-CSRF-Token": old_csrf},
        json={"currentPassword": "OldPass123", "newPassword": "NewPass456"},
    )
    assert changed.status_code == 200
    new_csrf = changed.get_json()["csrfToken"]
    assert new_csrf != old_csrf

    client.post("/api/auth/logout", headers={"X-CSRF-Token": new_csrf})
    old_login = client.post(
        "/api/auth/login", json={"email": "pwchange@example.com", "password": "OldPass123"}
    )
    assert old_login.status_code == 401
    new_login = client.post(
        "/api/auth/login", json={"email": "pwchange@example.com", "password": "NewPass456"}
    )
    assert new_login.status_code == 200


def test_rbac_admin_user_management_and_last_admin_protection(app, client):
    admin_id = _create_user(app, "admin@example.com", "AdminPass123", UserRole.ADMIN)
    operator_id = _create_user(app, "operator@example.com", "OperatorPass123", UserRole.OPERATOR)
    viewer_id = _create_user(app, "viewer@example.com", "ViewerPass123", UserRole.VIEWER)

    # VIEWER blocked from listing users
    client.post(
        "/api/auth/login", json={"email": "viewer@example.com", "password": "ViewerPass123"}
    )
    assert client.get("/api/auth/users").status_code == 403

    # OPERATOR blocked from listing users
    client.post(
        "/api/auth/login", json={"email": "operator@example.com", "password": "OperatorPass123"}
    )
    assert client.get("/api/auth/users").status_code == 403

    # ADMIN can list and update roles
    admin_login = client.post(
        "/api/auth/login", json={"email": "admin@example.com", "password": "AdminPass123"}
    )
    admin_csrf = admin_login.get_json()["csrfToken"]
    listed = client.get("/api/auth/users")
    assert listed.status_code == 200
    assert len(listed.get_json()["users"]) == 3

    # Self-demotion and self-deactivation blocked
    demote_self = client.patch(
        f"/api/auth/users/{admin_id}",
        headers={"X-CSRF-Token": admin_csrf},
        json={"role": "VIEWER"},
    )
    assert demote_self.status_code == 400

    disable_self = client.patch(
        f"/api/auth/users/{admin_id}",
        headers={"X-CSRF-Token": admin_csrf},
        json={"isActive": False},
    )
    assert disable_self.status_code == 400

    # Promote viewer -> OPERATOR succeeds
    promote = client.patch(
        f"/api/auth/users/{viewer_id}",
        headers={"X-CSRF-Token": admin_csrf},
        json={"role": "OPERATOR"},
    )
    assert promote.status_code == 200
    assert promote.get_json()["user"]["role"] == "OPERATOR"

    # Disable operator succeeds
    disable_op = client.patch(
        f"/api/auth/users/{operator_id}",
        headers={"X-CSRF-Token": admin_csrf},
        json={"isActive": False},
    )
    assert disable_op.status_code == 200
    assert disable_op.get_json()["user"]["isActive"] is False

    # Disabled user cannot log in
    disabled_login = client.post(
        "/api/auth/login", json={"email": "operator@example.com", "password": "OperatorPass123"}
    )
    assert disabled_login.status_code == 403


def test_opensky_access_guard_when_login_required():
    guarded_app = _make_app(OpenSkyProtectedTestConfig)
    _create_user(guarded_app, "v@example.com", "ViewerPass123", UserRole.VIEWER)
    _create_user(guarded_app, "o@example.com", "OperatorPass123", UserRole.OPERATOR)
    c = guarded_app.test_client()

    assert c.get("/api/opensky/status").status_code == 401

    c.post("/api/auth/login", json={"email": "v@example.com", "password": "ViewerPass123"})
    assert c.get("/api/opensky/status").status_code == 403

    c.post("/api/auth/login", json={"email": "o@example.com", "password": "OperatorPass123"})
    assert c.get("/api/opensky/status").status_code == 200


def test_bootstrap_admin_via_env_is_idempotent(monkeypatch):
    monkeypatch.setenv("BOOTSTRAP_ADMIN_EMAIL", "boot.admin@example.com")
    monkeypatch.setenv("BOOTSTRAP_ADMIN_PASSWORD", "BootstrapPass123")
    monkeypatch.setenv("BOOTSTRAP_ADMIN_NAME", "Bootstrap Admin")
    try:
        app = _make_app(TestingConfig)
        with app.app_context():
            first = db.session.query(User).filter_by(email="boot.admin@example.com").one()
            assert first.role == UserRole.ADMIN
            second_summary = seed_database()
            assert second_summary["bootstrapAdmin"] == 0
    finally:
        for var in ("BOOTSTRAP_ADMIN_EMAIL", "BOOTSTRAP_ADMIN_PASSWORD", "BOOTSTRAP_ADMIN_NAME"):
            os.environ.pop(var, None)


def test_bootstrap_admin_rejects_weak_password(monkeypatch):
    monkeypatch.setenv("BOOTSTRAP_ADMIN_EMAIL", "weak.admin@example.com")
    monkeypatch.setenv("BOOTSTRAP_ADMIN_PASSWORD", "weak")
    try:
        app = _make_app(TestingConfig)
        with app.app_context():
            assert db.session.query(User).filter_by(email="weak.admin@example.com").first() is None
    finally:
        for var in ("BOOTSTRAP_ADMIN_EMAIL", "BOOTSTRAP_ADMIN_PASSWORD"):
            os.environ.pop(var, None)


def test_jwt_login_bearer_auth_logout_revocation_and_invalid_token(app, client):
    _create_user(app, "jwt.op@example.com", "JwtPass1234", UserRole.OPERATOR)

    login_res = client.post(
        "/api/auth/login",
        json={"email": "jwt.op@example.com", "password": "JwtPass1234"},
    )
    assert login_res.status_code == 200
    payload = login_res.get_json()
    token = payload["accessToken"]
    assert isinstance(token, str) and len(token.split(".")) == 3
    assert payload["tokenType"] == "Bearer"
    assert payload["expiresInSeconds"] >= 300

    # Bearer auth works on /api/auth/me without requiring CSRF header
    me_res = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_res.status_code == 200
    assert me_res.get_json()["authMethod"] == "jwt"
    assert me_res.get_json()["user"]["email"] == "jwt.op@example.com"

    # Tampered Bearer token must return 401 even though a valid session cookie exists
    bad_me = client.get("/api/auth/me", headers={"Authorization": "Bearer invalid.jwt.value"})
    assert bad_me.status_code == 401
    assert bad_me.get_json()["code"] == "TOKEN_INVALID"

    # Logout using Bearer token revokes its jti server-side
    logout_res = client.post("/api/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert logout_res.status_code == 200

    revoked_me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert revoked_me.status_code == 401
    assert revoked_me.get_json()["code"] == "TOKEN_REVOKED"


def test_jwt_invalidated_on_password_change_and_role_update(app, client):
    admin_id = _create_user(app, "jwt.admin@example.com", "AdminPass123", UserRole.ADMIN)
    user_id = _create_user(app, "jwt.user@example.com", "UserPass123", UserRole.VIEWER)
    assert admin_id != user_id

    user_login = client.post(
        "/api/auth/login", json={"email": "jwt.user@example.com", "password": "UserPass123"}
    )
    old_user_token = user_login.get_json()["accessToken"]

    # Password change bumps token_version and invalidates prior JWT
    pw_res = client.post(
        "/api/auth/change-password",
        headers={"Authorization": f"Bearer {old_user_token}"},
        json={"currentPassword": "UserPass123", "newPassword": "UserPass456"},
    )
    assert pw_res.status_code == 200
    new_user_token = pw_res.get_json()["accessToken"]
    assert new_user_token != old_user_token

    assert (
        client.get("/api/auth/me", headers={"Authorization": f"Bearer {old_user_token}"}).status_code
        == 401
    )
    assert (
        client.get("/api/auth/me", headers={"Authorization": f"Bearer {new_user_token}"}).status_code
        == 200
    )

    # Admin updates role -> bumps token_version -> invalidates active JWT
    admin_login = client.post(
        "/api/auth/login", json={"email": "jwt.admin@example.com", "password": "AdminPass123"}
    )
    admin_token = admin_login.get_json()["accessToken"]

    role_res = client.patch(
        f"/api/auth/users/{user_id}",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"role": "OPERATOR"},
    )
    assert role_res.status_code == 200
    assert (
        client.get("/api/auth/me", headers={"Authorization": f"Bearer {new_user_token}"}).status_code
        == 401
    )


def test_promote_admin_cli_command(app):
    target_id = _create_user(app, "owner@example.com", "OwnerPass123", UserRole.VIEWER)
    other_id = _create_user(app, "viewer@example.com", "ViewerPass123", UserRole.VIEWER)
    runner = app.test_cli_runner()

    missing = runner.invoke(args=["promote-admin", "--email", "nobody@example.com"])
    assert missing.exit_code != 0
    assert "No account found" in missing.output

    result = runner.invoke(args=["promote-admin", "--email", "OWNER@example.com"])
    assert result.exit_code == 0
    assert "Promoted 'owner@example.com' from VIEWER to ADMIN." in result.output

    with app.app_context():
        target = db.session.get(User, target_id)
        other = db.session.get(User, other_id)
        assert target is not None and target.role == UserRole.ADMIN
        assert other is not None and other.role == UserRole.VIEWER

