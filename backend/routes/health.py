"""Health check blueprint for AeroNexus Flask backend."""

from __future__ import annotations

import logging

from flask import Blueprint, jsonify
from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from extensions import db

logger = logging.getLogger(__name__)
health_bp = Blueprint("health", __name__, url_prefix="/api")


@health_bp.get("/health")
def health():
    db_status = "connected"
    try:
        db.session.execute(text("SELECT 1"))
    except SQLAlchemyError as exc:
        db.session.rollback()
        logger.warning("Database health check failed: %s", type(exc).__name__)
        db_status = "unavailable"

    payload = {
        "ok": db_status == "connected",
        "service": "aeronexus-flask",
        "database": db_status,
    }
    return jsonify(payload), (200 if db_status == "connected" else 503)
