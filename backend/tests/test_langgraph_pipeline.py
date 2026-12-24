"""Pytest suite for Milestone 3.2 Six-Agent LangGraph sequential pipeline.

Run locally inside VS Code after installing backend/requirements.txt:
    cd backend
    pytest tests/test_langgraph_pipeline.py -v
"""

from __future__ import annotations

import sys
import uuid
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from agents.pipeline import PIPELINE_AGENT_ORDER  # noqa: E402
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
    return {"Authorization": f"Bearer {res.get_json()['accessToken']}"}


@pytest.fixture()
def app():
    application = create_app(config_class=TestingConfig)
    with application.app_context():
        db.create_all()
        seed_database()
    _seed_user(application, "operator@example.com", "OperatorPass123", UserRole.OPERATOR)
    _seed_user(application, "viewer@example.com", "ViewerPass123", UserRole.VIEWER)
    yield application
    with application.app_context():
        db.session.remove()
        db.drop_all()


@pytest.fixture()
def client(app):
    return app.test_client()


def test_pipeline_requires_auth_and_rbac(client):
    assert client.get("/api/pipeline/runs").status_code == 401
    assert client.post("/api/pipeline/run", json={}).status_code == 401

    viewer = _jwt_headers(client, "viewer@example.com", "ViewerPass123")
    assert client.get("/api/pipeline/runs", headers=viewer).status_code == 200
    assert client.post("/api/pipeline/run", headers=viewer, json={}).status_code == 403


def test_six_agent_sequential_execution_and_retrieval(client):
    op = _jwt_headers(client, "operator@example.com", "OperatorPass123")

    res = client.post("/api/pipeline/run", headers=op, json={"useGeminiSummary": False})
    assert res.status_code == 200
    run = res.get_json()["run"]
    assert run["status"] == "COMPLETED"
    assert run["executionOrder"] == PIPELINE_AGENT_ORDER
    assert len(run["executionOrder"]) == 6

    for agent_id in PIPELINE_AGENT_ORDER:
        assert run["agentStatuses"][agent_id]["status"] == "COMPLETED"
        assert run["agentOutputs"][agent_id] is not None

    rec = run["finalRecommendation"]
    assert rec["executionMode"] == "RECOMMENDATION_ONLY"
    assert rec["impactSummary"]["disruptedFlights"] >= 1
    assert len(rec["prioritizedActions"]) >= 1

    run_id = run["runId"]
    assert client.get(f"/api/pipeline/runs/{run_id}", headers=op).status_code == 200
    assert (
        client.get(f"/api/pipeline/runs/{run_id}/agents/crew_agent", headers=op).status_code == 200
    )
    assert (
        client.get(f"/api/pipeline/runs/{run_id}/recommendation", headers=op).status_code == 200
    )

    assert (
        client.get(f"/api/pipeline/runs/{run_id}/agents/bad_agent", headers=op).status_code == 400
    )
    assert (
        client.post("/api/pipeline/run", headers=op, json={"flightId": "FLT-NOPE"}).status_code
        == 404
    )
    assert client.get("/api/pipeline/runs/WF-MISSING", headers=op).status_code == 404
