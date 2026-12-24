"""Pytest suite for Milestone 3.1.3 dashboard overview, simulations, agents, and notifications.

Run locally inside VS Code after installing backend/requirements.txt:
    cd backend
    pytest tests/test_command_centre.py -v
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


def _jwt_headers(client, email: str, password: str) -> dict[str, str]:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200
    token = res.get_json()["accessToken"]
    return {"Authorization": f"Bearer {token}"}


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


def test_command_centre_requires_auth(client):
    assert client.get("/api/dashboard/overview").status_code == 401
    assert client.get("/api/simulations").status_code == 401
    assert client.post("/api/simulations/trigger", json={}).status_code == 401
    assert client.get("/api/agents").status_code == 401
    assert client.post("/api/agents/execute", json={}).status_code == 401
    assert client.get("/api/notifications").status_code == 401


def test_dashboard_overview_and_viewer_rbac(client):
    headers = _jwt_headers(client, "viewer@example.com", "ViewerPass123")
    res = client.get("/api/dashboard/overview", headers=headers)
    assert res.status_code == 200
    data = res.get_json()
    assert data["ok"] is True
    assert data["dataSource"] == "flask-sqlite"
    assert data["overallStatus"] in {"NORMAL", "DELAYED", "DISRUPTED", "CRITICAL"}
    assert len(data["airports"]) == 6
    assert len(data["flights"]) == 9
    assert len(data["gates"]) == 6
    assert data["unreadNotificationsCount"] == 2

    # VIEWER cannot trigger simulations, execute agents, or mutate notifications
    assert (
        client.post(
            "/api/simulations/trigger",
            headers=headers,
            json={"scenario": "DELAY_SPIKE", "flightId": "FLT-1001"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/agents/execute",
            headers=headers,
            json={"agentId": "disruption-detection-agent"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            "/api/notifications",
            headers=headers,
            json={"title": "Test alert", "message": "Should be denied for viewer."},
        ).status_code
        == 403
    )


def test_simulation_trigger_and_listing(client):
    headers = _jwt_headers(client, "operator@example.com", "OperatorPass123")

    bad = client.post(
        "/api/simulations/trigger",
        headers=headers,
        json={"scenario": "UNKNOWN_SCENARIO", "flightId": "FLT-1001"},
    )
    assert bad.status_code == 400

    res = client.post(
        "/api/simulations/trigger",
        headers=headers,
        json={
            "scenario": "WEATHER_HOLD",
            "flightId": "FLT-1002",
            "delayMinutes": 80,
            "reason": "Simulated convective storm arrival hold.",
        },
    )
    assert res.status_code == 201
    payload = res.get_json()
    assert payload["status"] == "COMPLETED"
    assert payload["disruption"]["severity"] == "HIGH"
    assert payload["affectedFlight"]["status"] == "DELAYED"
    assert payload["notification"]["category"] == "SIMULATION"

    listing = client.get("/api/simulations", headers=headers)
    assert listing.status_code == 200
    assert len(listing.get_json()["items"]) >= 1


def test_agent_execution_and_validation(client, monkeypatch):
    headers = _jwt_headers(client, "operator@example.com", "OperatorPass123")

    catalog = client.get("/api/agents", headers=headers)
    assert catalog.status_code == 200
    agent_ids = {a["id"] for a in catalog.get_json()["agents"]}
    assert "disruption-detection-agent" in agent_ids
    assert "gemini-recovery-advisor" in agent_ids
    assert "notification-dispatch-agent" in agent_ids

    invalid = client.post(
        "/api/agents/execute",
        headers=headers,
        json={"agentId": "nonexistent-agent"},
    )
    assert invalid.status_code == 400

    detect = client.post(
        "/api/agents/execute",
        headers=headers,
        json={"agentId": "disruption-detection-agent"},
    )
    assert detect.status_code == 200
    assert detect.get_json()["status"] == "COMPLETED"
    assert detect.get_json()["result"]["summary"]["flightsScanned"] == 9

    dispatch = client.post(
        "/api/agents/execute",
        headers=headers,
        json={"agentId": "notification-dispatch-agent"},
    )
    assert dispatch.status_code == 200
    assert dispatch.get_json()["status"] == "COMPLETED"

    # Without GEMINI_API_KEY, Gemini agent must honestly return 503 (never fake data)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    ai_missing = client.post(
        "/api/agents/execute",
        headers=headers,
        json={"agentId": "gemini-recovery-advisor", "parameters": {"disruptionId": "DIS-6001"}},
    )
    assert ai_missing.status_code == 503
    assert ai_missing.get_json()["code"] == "AI_NOT_CONFIGURED"


def test_notifications_crud_lifecycle(client):
    admin_headers = _jwt_headers(client, "admin@example.com", "AdminPass123")

    created = client.post(
        "/api/notifications",
        headers=admin_headers,
        json={
            "title": "Runway inspection notice",
            "message": "Scheduled 15-minute runway inspection window starting soon.",
            "severity": "WARNING",
            "category": "SYSTEM",
        },
    )
    assert created.status_code == 201
    nid = created.get_json()["item"]["id"]
    assert created.get_json()["item"]["status"] == "UNREAD"

    patched = client.patch(
        f"/api/notifications/{nid}",
        headers=admin_headers,
        json={"status": "ACKNOWLEDGED"},
    )
    assert patched.status_code == 200
    assert patched.get_json()["item"]["status"] == "ACKNOWLEDGED"
    assert patched.get_json()["item"]["readAt"] is not None

    mark_all = client.post("/api/notifications/mark-all-read", headers=admin_headers)
    assert mark_all.status_code == 200
    assert mark_all.get_json()["unreadCount"] == 0

    bad_status = client.patch(
        f"/api/notifications/{nid}",
        headers=admin_headers,
        json={"status": "INVALID"},
    )
    assert bad_status.status_code == 400

    deleted = client.delete(f"/api/notifications/{nid}", headers=admin_headers)
    assert deleted.status_code == 200
    assert deleted.get_json()["deleted"] is True

    missing = client.patch(
        "/api/notifications/NTF-DOESNOTEXIST",
        headers=admin_headers,
        json={"status": "READ"},
    )
    assert missing.status_code == 404
