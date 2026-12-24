"""Phase 2 pytest suite covering all 10 domain REST CRUD routes, dashboard summary, and engine APIs.

Run locally inside VS Code after installing backend/requirements.txt:
    cd backend
    pytest tests/test_domain_api.py -v
"""

from __future__ import annotations

import sys
import uuid
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app import create_app  # noqa: E402
from config import TestingConfig  # noqa: E402
from extensions import db  # noqa: E402
from models import User, UserRole  # noqa: E402
from seed import seed_database  # noqa: E402


def _seed_user(app, email: str, password: str, role: UserRole) -> None:
    with app.app_context():
        user = User(
            id=str(uuid.uuid4()),
            full_name=role.value.title(),
            email=email,
            role=role,
            is_active=True,
        )
        user.set_password(password)
        db.session.add(user)
        db.session.commit()


def _login(client, email: str, password: str) -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    return res.get_json()["csrfToken"]


@pytest.fixture()
def app():
    application = create_app(config_class=TestingConfig)
    with application.app_context():
        db.create_all()
        seed_database()
    _seed_user(application, "admin@example.com", "AdminPass123", UserRole.ADMIN)
    _seed_user(application, "operator@example.com", "OperatorPass123", UserRole.OPERATOR)
    _seed_user(application, "viewer@example.com", "ViewerPass123", UserRole.VIEWER)
    yield application
    with application.app_context():
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


def test_unauthenticated_domain_routes_return_401(client):
    for path in (
        "/api/airports",
        "/api/flights",
        "/api/passengers",
        "/api/bookings",
        "/api/gates",
        "/api/baggage",
        "/api/crew",
        "/api/disruptions",
        "/api/recovery-plans",
        "/api/operational-history",
        "/api/dashboard/summary",
        "/api/engine/thresholds",
        "/api/engine/history",
    ):
        assert client.get(path).status_code == 401, f"Expected 401 for {path}"


def test_viewer_read_only_and_dashboard_summary(client):
    csrf = _login(client, "viewer@example.com", "ViewerPass123")

    summary = client.get("/api/dashboard/summary")
    assert summary.status_code == 200
    counts = summary.get_json()["counts"]
    assert counts["airports"] == 6
    assert counts["flights"] == 9
    assert counts["passengers"] == 6
    assert counts["bookings"] == 8
    assert counts["gates"] == 6
    assert counts["baggage"] == 6
    assert counts["crew"] == 6
    assert counts["disruptions"] == 4
    assert counts["recoveryPlans"] == 5
    assert counts["operationalHistory"] == 6

    assert client.get("/api/airports").status_code == 200
    assert client.get("/api/flights?status=DELAYED").status_code == 200
    assert client.get("/api/disruptions?severity=CRITICAL").status_code == 200

    # VIEWER cannot mutate domain records
    deny_create = client.post(
        "/api/airports",
        headers={"X-CSRF-Token": csrf},
        json={"id": "APT-AMS-007", "name": "Schiphol", "iataCode": "AMS", "city": "Amsterdam", "country": "Netherlands"},
    )
    assert deny_create.status_code == 403


def test_operator_csrf_and_crud_permissions_without_delete(client):
    csrf = _login(client, "operator@example.com", "OperatorPass123")

    # Missing CSRF token rejected
    no_csrf = client.post(
        "/api/airports",
        json={"id": "APT-AMS-007", "name": "Amsterdam Schiphol", "iataCode": "AMS", "city": "Amsterdam", "country": "Netherlands"},
    )
    assert no_csrf.status_code == 403

    # Create + update airport succeeds for OPERATOR
    created = client.post(
        "/api/airports",
        headers={"X-CSRF-Token": csrf},
        json={"id": "APT-AMS-007", "name": "Amsterdam Schiphol", "iataCode": "AMS", "city": "Amsterdam", "country": "Netherlands"},
    )
    assert created.status_code == 201
    updated = client.patch(
        "/api/airports/APT-AMS-007",
        headers={"X-CSRF-Token": csrf},
        json={"city": "Haarlemmermeer"},
    )
    assert updated.status_code == 200
    assert updated.get_json()["item"]["city"] == "Haarlemmermeer"

    # OPERATOR cannot delete
    assert client.delete("/api/airports/APT-AMS-007", headers={"X-CSRF-Token": csrf}).status_code == 403


def test_admin_full_lifecycle_fk_constraints_and_seat_conflict(client):
    csrf = _login(client, "admin@example.com", "AdminPass123")
    headers = {"X-CSRF-Token": csrf}

    # Deleting referenced airport returns 409 Conflict
    fk_block = client.delete("/api/airports/APT-JFK-001", headers=headers)
    assert fk_block.status_code == 409

    # Create & delete unreferenced airport succeeds
    c_apt = client.post(
        "/api/airports",
        headers=headers,
        json={"id": "APT-ZRH-099", "name": "Zurich Airport", "iataCode": "ZRH", "city": "Zurich", "country": "Switzerland"},
    )
    assert c_apt.status_code == 201
    assert client.delete("/api/airports/APT-ZRH-099", headers=headers).status_code == 200

    # Duplicate active seat on same flight returns 409 Conflict
    dup_seat = client.post(
        "/api/bookings",
        headers=headers,
        json={
            "bookingReference": "ANX999",
            "passengerId": "PAX-2006",
            "flightId": "FLT-1001",
            "seatNumber": "12A",
            "bookingStatus": "CONFIRMED",
        },
    )
    assert dup_seat.status_code == 409

    # Flight origin == destination rejected (400)
    bad_flight = client.post(
        "/api/flights",
        headers=headers,
        json={
            "flightNumber": "AN999",
            "originAirportId": "APT-JFK-001",
            "destinationAirportId": "APT-JFK-001",
            "scheduledDepartureTime": "2026-12-25T10:00:00Z",
            "scheduledArrivalTime": "2026-12-25T14:00:00Z",
        },
    )
    assert bad_flight.status_code == 400


def test_engine_thresholds_manual_disruption_and_history(client):
    csrf = _login(client, "admin@example.com", "AdminPass123")
    headers = {"X-CSRF-Token": csrf}

    # Invalid threshold order rejected
    bad_th = client.patch(
        "/api/engine/thresholds",
        headers=headers,
        json={"delayThresholdMinutes": 45, "significantDelayThresholdMinutes": 30},
    )
    assert bad_th.status_code == 400

    ok_th = client.patch(
        "/api/engine/thresholds",
        headers=headers,
        json={"delayThresholdMinutes": 20, "significantDelayThresholdMinutes": 40, "majorDelayThresholdMinutes": 75},
    )
    assert ok_th.status_code == 200
    assert ok_th.get_json()["thresholds"]["delayThresholdMinutes"] == 20

    # Manual disruption creation + duplicate rejection
    manual_payload = {
        "flightId": "FLT-1002",
        "disruptionType": "WEATHER",
        "severity": "HIGH",
        "reason": "Crosswind gust alert holding departure lane",
        "delayMinutes": 35,
    }
    first = client.post("/api/engine/manual-disruption", headers=headers, json=manual_payload)
    assert first.status_code == 201
    assert first.get_json()["disruption"]["delayDurationMinutes"] == 35
    assert first.get_json()["historyEntry"]["action"] == "MANUAL_CREATED"

    dup = client.post("/api/engine/manual-disruption", headers=headers, json=manual_payload)
    assert dup.status_code == 409

    # History lists the entry and ADMIN can clear it
    hist = client.get("/api/engine/history?flightId=FLT-1002")
    assert hist.status_code == 200
    assert len(hist.get_json()["items"]) == 1

    cleared = client.delete("/api/engine/history", headers=headers)
    assert cleared.status_code == 200
    assert cleared.get_json()["deletedCount"] == 1


def test_engine_scan_and_disruption_fixes_with_jwt(client):
    login = client.post(
        "/api/auth/login", json={"email": "admin@example.com", "password": "AdminPass123"}
    )
    token = login.get_json()["accessToken"]
    bearer = {"Authorization": f"Bearer {token}"}

    # Strict boolean parsing: "false" string must persist as False
    created = client.post(
        "/api/disruptions",
        headers=bearer,
        json={
            "id": "DIS-BOOL-01",
            "disruptionType": "WEATHER",
            "severity": "LOW",
            "rootCause": "Light fog check",
            "description": "Minor visibility reduction near terminal ramp.",
            "affectedFlightIds": ["FLT-1001"],
            "detectedByEngine": "false",
        },
    )
    assert created.status_code == 201
    item = created.get_json()["item"]
    assert item["detectedByEngine"] is False
    assert item["flightNumber"] == "AN101"

    # Updating affectedFlightIds refreshes denormalized flight metadata
    updated = client.patch(
        "/api/disruptions/DIS-BOOL-01",
        headers=bearer,
        json={"affectedFlightIds": ["FLT-1003"]},
    )
    assert updated.status_code == 200
    assert updated.get_json()["item"]["flightNumber"] == "AN312"

    # Automated server-side detection scan succeeds with Bearer JWT
    scan = client.post("/api/engine/scan", headers=bearer)
    assert scan.status_code == 200
    summary = scan.get_json()["summary"]
    assert summary["flightsScanned"] == 9
    assert summary["created"] >= 1

