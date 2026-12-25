"""Environment-driven Flask configuration for AeroNexus.

Supports SQLite (default local development) and PostgreSQL via DATABASE_URL
without redesigning models. Keeps secrets strictly server-side.
"""

from __future__ import annotations

import logging
import os
import secrets
from datetime import timedelta
from pathlib import Path
from urllib.parse import urlparse

BACKEND_DIR = Path(__file__).resolve().parent
INSTANCE_DIR = BACKEND_DIR / "instance"
DEFAULT_SQLITE_PATH = INSTANCE_DIR / "aeronexus.db"

DEFAULT_ALLOWED_ORIGINS = [
    "http://localhost:3000",
    "http://127.0.0.1:3000",
    "http://localhost:5173",
    "http://127.0.0.1:5173",
]

PRODUCTION_ALLOWED_ORIGINS = [
    "https://aero-nexus-jmc09s397-inchara740-7832s-projects.vercel.app",
    "https://aeronexus-ops.vercel.app",
]

PLACEHOLDER_SECRET_MARKERS = (
    "replace_with",
    "change_me",
    "your_secret",
    "example_secret",
)

logger = logging.getLogger(__name__)


def _parse_bool(raw: str | None, default: bool) -> bool:
    if raw is None or not raw.strip():
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _parse_int(raw: str | None, default: int, minimum: int = 1) -> int:
    if raw is None or not raw.strip():
        return default
    try:
        value = int(raw.strip())
    except ValueError:
        return default
    return max(minimum, value)


def _resolve_ngrok_public_url() -> str:
    raw = os.getenv("NGROK_PUBLIC_URL", "").strip().rstrip("/")
    if not raw:
        return ""
    parsed = urlparse(raw)
    if parsed.scheme in {"http", "https"} and parsed.netloc and "*" not in raw:
        return raw
    return ""


def parse_allowed_origins() -> list[str]:
    """Parse explicit CORS origins from env (never permits wildcard '*')."""
    raw = os.getenv("CORS_ORIGINS", "").strip()
    if not raw:
        origins = list(DEFAULT_ALLOWED_ORIGINS)
    else:
        origins = [
            origin.strip().rstrip("/")
            for origin in raw.split(",")
            if origin.strip() and origin.strip() != "*"
        ] or list(DEFAULT_ALLOWED_ORIGINS)
    ngrok_url = _resolve_ngrok_public_url()
    if ngrok_url and ngrok_url not in origins:
        origins.append(ngrok_url)
    if os.getenv("FLASK_ENV", "").strip().lower() == "production":
        for prod_origin in PRODUCTION_ALLOWED_ORIGINS:
            if prod_origin not in origins:
                origins.append(prod_origin)
    return origins


def redact_database_uri(uri: str) -> str:
    """Return a non-sensitive summary of a SQLAlchemy URI with credentials stripped."""
    cleaned = (uri or "").strip()
    if not cleaned:
        return "unset"
    lowered = cleaned.lower()
    if lowered.startswith("sqlite:"):
        return "sqlite"
    parsed = urlparse(cleaned)
    scheme = parsed.scheme.split("+", 1)[0] if parsed.scheme else "unknown"
    host = parsed.hostname or "unknown-host"
    port = f":{parsed.port}" if parsed.port else ""
    db_name = (parsed.path or "/").lstrip("/") or "(default)"
    return f"{scheme}://{host}{port}/{db_name}"


def resolve_database_uri() -> str:
    """Resolve SQLAlchemy database URI (SQLite default, PostgreSQL compatible)."""
    raw = os.getenv("DATABASE_URL", "").strip()
    if not raw:
        INSTANCE_DIR.mkdir(parents=True, exist_ok=True)
        return f"sqlite:///{DEFAULT_SQLITE_PATH.as_posix()}"
    # Normalize legacy Heroku-style postgres:// URLs for SQLAlchemy 2.x.
    if raw.startswith("postgres://"):
        raw = "postgresql+psycopg://" + raw[len("postgres://") :]
    lowered = raw.lower()
    if not (lowered.startswith("sqlite:") or lowered.startswith("postgresql")):
        scheme = raw.split(":", 1)[0]
        raise ValueError(
            f"Unsupported DATABASE_URL scheme '{scheme}'. Expected sqlite:///... or postgresql://..."
        )
    return raw


def _is_placeholder_secret(value: str) -> bool:
    lowered = value.strip().lower()
    if not lowered or len(lowered) < 16:
        return True
    return any(marker in lowered for marker in PLACEHOLDER_SECRET_MARKERS)


class BaseConfig:
    """Shared defaults across all environments."""

    ENV_NAME = "base"
    DEBUG = False
    TESTING = False

    # Session & Cookie Security
    SESSION_COOKIE_NAME = "aeronexus_session"
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = os.getenv("SESSION_COOKIE_SAMESITE", "Lax").strip() or "Lax"
    SESSION_COOKIE_SECURE = _parse_bool(os.getenv("SESSION_COOKIE_SECURE"), False)
    SESSION_REFRESH_EACH_REQUEST = False
    PERMANENT_SESSION_LIFETIME = timedelta(
        minutes=_parse_int(os.getenv("SESSION_LIFETIME_MINUTES"), 480, minimum=5)
    )

    # SQLAlchemy
    SQLALCHEMY_TRACK_MODIFICATIONS = False
    SQLALCHEMY_ENGINE_OPTIONS: dict[str, object] = {
        "pool_pre_ping": True,
    }

    # JWT Authentication (Milestone 3.1)
    JWT_ALGORITHM = "HS256"
    JWT_ISSUER = "aeronexus-flask"
    JWT_ACCESS_EXPIRES_MINUTES = _parse_int(
        os.getenv("JWT_ACCESS_EXPIRES_MINUTES"), 60, minimum=5
    )

    # Security / Auth Policies
    AUTH_REQUIRE_LOGIN_FOR_OPENSKY = _parse_bool(
        os.getenv("AUTH_REQUIRE_LOGIN_FOR_OPENSKY"), False
    )
    AUTH_LOGIN_MAX_ATTEMPTS = _parse_int(
        os.getenv("AUTH_LOGIN_MAX_ATTEMPTS"), 5, minimum=1
    )
    AUTH_LOGIN_WINDOW_SECONDS = _parse_int(
        os.getenv("AUTH_LOGIN_WINDOW_SECONDS"), 300, minimum=30
    )
    AUTH_LOGIN_IP_MAX_ATTEMPTS = _parse_int(
        os.getenv("AUTH_LOGIN_IP_MAX_ATTEMPTS"), 25, minimum=5
    )

    # Milestone 3.3: AI Fallback, Twilio WhatsApp & Signed Passenger Links
    GEMINI_TIMEOUT_SECONDS = _parse_int(os.getenv("GEMINI_TIMEOUT_SECONDS"), 25, minimum=3)
    GROQ_MODEL = (os.getenv("GROQ_MODEL") or "llama-3.3-70b-versatile").strip() or "llama-3.3-70b-versatile"
    GROQ_TIMEOUT_SECONDS = _parse_int(os.getenv("GROQ_TIMEOUT_SECONDS"), 20, minimum=3)
    TWILIO_TIMEOUT_SECONDS = _parse_int(os.getenv("TWILIO_TIMEOUT_SECONDS"), 12, minimum=3)
    NGROK_PUBLIC_URL = _resolve_ngrok_public_url()
    PASSENGER_PUBLIC_APP_URL = (
        NGROK_PUBLIC_URL
        or (os.getenv("PASSENGER_PUBLIC_APP_URL") or "http://localhost:3000").strip().rstrip("/")
    )

    # Request size cap (1 MB)
    MAX_CONTENT_LENGTH = 1 * 1024 * 1024

    # CORS
    CORS_ORIGINS = parse_allowed_origins()

    @classmethod
    def resolve_secret_key(cls) -> str:
        raw = os.getenv("SECRET_KEY", "").strip()
        if raw and not _is_placeholder_secret(raw):
            return raw
        if cls.ENV_NAME == "production":
            raise RuntimeError(
                "SECRET_KEY must be set to a strong non-placeholder value in production."
            )
        logger.warning(
            "SECRET_KEY is missing or placeholder; using an ephemeral key for this process only."
        )
        return secrets.token_hex(32)


class DevelopmentConfig(BaseConfig):
    ENV_NAME = "development"
    DEBUG = False  # Keep debug disabled by default for safer local runs.
    SESSION_COOKIE_SECURE = _parse_bool(os.getenv("SESSION_COOKIE_SECURE"), False)
    SQLALCHEMY_DATABASE_URI = resolve_database_uri()


class TestingConfig(BaseConfig):
    ENV_NAME = "testing"
    TESTING = True
    DEBUG = False
    SECRET_KEY = "testing-only-ephemeral-secret-key-not-for-production"
    SESSION_COOKIE_SECURE = False
    SQLALCHEMY_DATABASE_URI = "sqlite:///:memory:"
    AUTH_LOGIN_MAX_ATTEMPTS = 5
    AUTH_LOGIN_WINDOW_SECONDS = 300
    AUTH_REQUIRE_LOGIN_FOR_OPENSKY = False


class ProductionConfig(BaseConfig):
    ENV_NAME = "production"
    DEBUG = False
    SESSION_COOKIE_SECURE = _parse_bool(os.getenv("SESSION_COOKIE_SECURE"), True)
    AUTH_REQUIRE_LOGIN_FOR_OPENSKY = _parse_bool(
        os.getenv("AUTH_REQUIRE_LOGIN_FOR_OPENSKY"), True
    )
    SQLALCHEMY_DATABASE_URI = resolve_database_uri()


CONFIG_MAP: dict[str, type[BaseConfig]] = {
    "development": DevelopmentConfig,
    "testing": TestingConfig,
    "production": ProductionConfig,
}


def get_config_class(env_name: str | None = None) -> type[BaseConfig]:
    name = (env_name or os.getenv("FLASK_ENV", "development")).strip().lower()
    return CONFIG_MAP.get(name, DevelopmentConfig)
