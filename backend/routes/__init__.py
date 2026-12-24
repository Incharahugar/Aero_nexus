"""AeroNexus Flask route blueprints."""

from routes.ai import ai_bp
from routes.auth import auth_bp
from routes.command_centre import agents_bp, notifications_bp, simulations_bp
from routes.communications import bookings_comms_bp, checkin_bp, comms_bp, rebooking_bp
from routes.dashboard_and_engine import dashboard_bp, engine_bp, reports_bp
from routes.domain import domain_bp
from routes.health import health_bp
from routes.opensky import opensky_bp
from routes.pipeline import pipeline_bp

__all__ = [
    "agents_bp",
    "ai_bp",
    "auth_bp",
    "bookings_comms_bp",
    "checkin_bp",
    "comms_bp",
    "dashboard_bp",
    "domain_bp",
    "engine_bp",
    "health_bp",
    "notifications_bp",
    "opensky_bp",
    "pipeline_bp",
    "rebooking_bp",
    "reports_bp",
    "simulations_bp",
]
