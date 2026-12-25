"""Local Flask backend for AeroNexus authentication, database, and OpenSky OAuth2 proxy.

Security notes:
- Loads configuration strictly from backend/.env (or process environment).
- Never exposes OPENSKY_CLIENT_ID, OPENSKY_CLIENT_SECRET, access tokens, or password hashes.
- Uses signed HttpOnly session cookies with SameSite protection and X-CSRF-Token checks.
- Restricts CORS to explicit allowed origins (never wildcard '*' on credentialed endpoints).
- Runs with debug=False by default.
"""

from __future__ import annotations

import logging
import os
import secrets
from pathlib import Path

from dotenv import load_dotenv
from flask import Flask, Response, jsonify, request
from flask_cors import CORS

BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env", override=False)

from auth import LoginRateLimiter  # noqa: E402
from config import BaseConfig, get_config_class  # noqa: E402
from extensions import db, migrate  # noqa: E402
import models  # noqa: E402,F401  (ensures SQLAlchemy metadata registers all models)
from opensky_auth import OpenSkyOAuthClient  # noqa: E402
from routes import (  # noqa: E402
    agents_bp,
    ai_bp,
    auth_bp,
    bookings_comms_bp,
    checkin_bp,
    comms_bp,
    dashboard_bp,
    domain_bp,
    engine_bp,
    health_bp,
    notifications_bp,
    opensky_bp,
    pipeline_bp,
    rebooking_bp,
    reports_bp,
    simulations_bp,
)
from seed import seed_database  # noqa: E402

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s: %(message)s",
)

logger = logging.getLogger(__name__)


def _register_error_handlers(app: Flask) -> None:
    def _json_error(status_code: int, code: str, message: str):
        return jsonify({"ok": False, "code": code, "error": message}), status_code

    @app.errorhandler(400)
    def bad_request(_error):
        return _json_error(400, "BAD_REQUEST", "Invalid request payload or parameters.")

    @app.errorhandler(401)
    def unauthorized(_error):
        return _json_error(401, "UNAUTHORIZED", "Authentication is required.")

    @app.errorhandler(403)
    def forbidden(_error):
        return _json_error(403, "FORBIDDEN", "You do not have permission to access this resource.")

    @app.errorhandler(404)
    def not_found(_error):
        return _json_error(404, "NOT_FOUND", "API route not found.")

    @app.errorhandler(405)
    def method_not_allowed(_error):
        return _json_error(405, "METHOD_NOT_ALLOWED", "HTTP method is not allowed for this route.")

    @app.errorhandler(413)
    def payload_too_large(_error):
        return _json_error(413, "PAYLOAD_TOO_LARGE", "Request body exceeds the 1 MB limit.")

    @app.errorhandler(429)
    def too_many_requests(_error):
        return _json_error(429, "RATE_LIMITED", "Too many requests. Please slow down and try again.")

    @app.errorhandler(500)
    def internal_server_error(error):
        logger.exception("Unhandled server error: %s", type(error).__name__)
        db.session.rollback()
        return _json_error(500, "INTERNAL_ERROR", "An unexpected server error occurred.")


def _register_cli_commands(app: Flask) -> None:
    @app.cli.command("init-db")
    def init_db_command() -> None:
        """Create all AeroNexus database tables safely without dropping existing data."""
        from sqlalchemy import text
        from sqlalchemy.exc import SQLAlchemyError
        from config import redact_database_uri

        safe_uri = redact_database_uri(str(app.config.get("SQLALCHEMY_DATABASE_URI", "")))
        try:
            with app.app_context():
                db.session.execute(text("SELECT 1"))
                db.create_all()
        except (SQLAlchemyError, OSError) as exc:
            logger.exception("Database initialization failed (%s): %s", safe_uri, type(exc).__name__)
            raise SystemExit(
                f"ERROR: Could not initialize database ({safe_uri}). "
                "Verify DATABASE_URL, directory permissions, and driver availability."
            ) from exc
        print(f"AeroNexus database tables verified/created ({safe_uri}).")

    @app.cli.command("seed-db")
    def seed_db_command() -> None:
        """Seed idempotent AeroNexus sample records and optional bootstrap ADMIN."""
        from sqlalchemy import text
        from sqlalchemy.exc import SQLAlchemyError
        from config import redact_database_uri
        from models import Airport

        safe_uri = redact_database_uri(str(app.config.get("SQLALCHEMY_DATABASE_URI", "")))
        try:
            with app.app_context():
                db.session.execute(text("SELECT 1"))
                db.create_all()
                summary = seed_database()
                airport_count = db.session.query(Airport).count()
        except (SQLAlchemyError, OSError) as exc:
            logger.exception("Database seeding failed (%s): %s", safe_uri, type(exc).__name__)
            raise SystemExit(
                f"ERROR: Could not seed database ({safe_uri}). "
                "Existing records were preserved and the failed transaction was rolled back."
            ) from exc
        print(f"AeroNexus database seeded ({safe_uri}): {summary} (total airports: {airport_count})")

    import click

    @app.cli.command("promote-admin")
    @click.option("--email", required=True, help="Email address of the account to promote to ADMIN.")
    def promote_admin_command(email: str) -> None:
        """Promote a single existing user account to ADMIN by email."""
        from sqlalchemy import func
        from sqlalchemy.exc import SQLAlchemyError
        from auth import normalize_email, validate_email
        from models.enums import UserRole
        from models.user import User

        ok_email, email_or_err = validate_email(email)
        if not ok_email:
            raise SystemExit(f"ERROR: Invalid email address: {email_or_err}")

        target_email = normalize_email(email_or_err)
        try:
            with app.app_context():
                user = db.session.query(User).filter(func.lower(User.email) == target_email).first()
                if user is None:
                    raise SystemExit(f"ERROR: No account found for email '{target_email}'.")
                previous_role = user.role.value if isinstance(user.role, UserRole) else str(user.role)
                user.role = UserRole.ADMIN
                db.session.commit()
                db.session.refresh(user)
                verified_role = user.role.value if isinstance(user.role, UserRole) else str(user.role)
                if verified_role != UserRole.ADMIN.value:
                    raise SystemExit("ERROR: Role update verification failed.")
        except SQLAlchemyError as exc:
            db.session.rollback()
            logger.exception("promote-admin failed: %s", type(exc).__name__)
            raise SystemExit("ERROR: Database error while promoting user.") from exc

        print(f"Promoted '{target_email}' from {previous_role} to {verified_role}.")


def create_app(
    config_class: type[BaseConfig] | None = None,
    client: OpenSkyOAuthClient | None = None,
) -> Flask:
    cfg = config_class or get_config_class()

    app = Flask(__name__)
    app.config.from_object(cfg)

    if cfg.TESTING:
        app.config["SECRET_KEY"] = app.config.get("SECRET_KEY") or secrets.token_hex(32)
    else:
        app.config["SECRET_KEY"] = cfg.resolve_secret_key()

    db.init_app(app)
    migrate.init_app(app, db)

    if not cfg.TESTING:
        with app.app_context():
            try:
                db.create_all()
                seed_database()
                promote_email = os.getenv("PROMOTE_ADMIN_EMAIL", "").strip().lower()
                if promote_email:
                    from sqlalchemy import func
                    from models.enums import UserRole
                    from models.user import User

                    target = (
                        db.session.query(User)
                        .filter(func.lower(User.email) == promote_email)
                        .first()
                    )
                    if target is not None and target.role != UserRole.ADMIN:
                        target.role = UserRole.ADMIN
                        db.session.commit()
                        logger.info("Promoted configured PROMOTE_ADMIN_EMAIL account to ADMIN.")
            except Exception as exc:
                logger.warning("Startup db.create_all()/seed_database() skipped: %s", type(exc).__name__)

    app.extensions["opensky_client"] = client or OpenSkyOAuthClient()
    app.extensions["login_rate_limiter"] = LoginRateLimiter(
        max_attempts=int(app.config.get("AUTH_LOGIN_MAX_ATTEMPTS", 5)),
        window_seconds=int(app.config.get("AUTH_LOGIN_WINDOW_SECONDS", 300)),
    )
    app.extensions["login_ip_rate_limiter"] = LoginRateLimiter(
        max_attempts=int(app.config.get("AUTH_LOGIN_IP_MAX_ATTEMPTS", 25)),
        window_seconds=int(app.config.get("AUTH_LOGIN_WINDOW_SECONDS", 300)),
    )
    app.extensions["register_rate_limiter"] = LoginRateLimiter(
        max_attempts=20,
        window_seconds=300,
    )
    app.extensions["password_rate_limiter"] = LoginRateLimiter(
        max_attempts=10,
        window_seconds=300,
    )

    allowed_origins = app.config.get("CORS_ORIGINS") or []
    CORS(
        app,
        resources={
            r"/api/*": {
                "origins": allowed_origins,
                "methods": ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
                "allow_headers": ["Content-Type", "Accept", "Authorization", "X-CSRF-Token"],
                "expose_headers": ["Retry-After"],
                "supports_credentials": True,
            }
        },
    )

    @app.after_request
    def _apply_security_headers(response: Response) -> Response:
        if (
            request.path.startswith("/api/opensky")
            or request.path.startswith("/api/auth")
            or request.path.startswith("/api/ai")
            or request.path.startswith("/api/dashboard")
            or request.path.startswith("/api/simulations")
            or request.path.startswith("/api/agents")
            or request.path.startswith("/api/notifications")
            or request.path.startswith("/api/pipeline")
            or request.path.startswith("/api/communications")
            or request.path.startswith("/api/checkin")
            or request.path.startswith("/api/rebooking")
            or request.path.startswith("/api/bookings")
            or request.path.startswith("/api/reports")
        ):
            response.headers["Cache-Control"] = "no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response

    app.register_blueprint(health_bp)
    app.register_blueprint(auth_bp)
    app.register_blueprint(opensky_bp)
    app.register_blueprint(domain_bp)
    app.register_blueprint(dashboard_bp)
    app.register_blueprint(engine_bp)
    app.register_blueprint(ai_bp)
    app.register_blueprint(simulations_bp)
    app.register_blueprint(agents_bp)
    app.register_blueprint(notifications_bp)
    app.register_blueprint(pipeline_bp)
    app.register_blueprint(comms_bp)
    app.register_blueprint(bookings_comms_bp)
    app.register_blueprint(checkin_bp)
    app.register_blueprint(rebooking_bp)
    app.register_blueprint(reports_bp)

    _register_error_handlers(app)
    _register_cli_commands(app)

    return app


app = create_app()


if __name__ == "__main__":
    host = os.getenv("FLASK_HOST", "127.0.0.1").strip() or "127.0.0.1"
    try:
        port = int(os.getenv("FLASK_PORT", "5000"))
    except ValueError:
        port = 5000
    app.run(host=host, port=port, debug=False)
