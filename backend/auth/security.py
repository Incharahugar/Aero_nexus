"""Authentication security helpers: validation, JWT + session auth, CSRF, and rate limiting."""

from __future__ import annotations

from collections import deque
from datetime import datetime, timezone
import hmac
import re
import secrets
import threading
import time
import uuid

from flask import current_app, g, request, session
import jwt

from extensions import db
from models.enums import UserRole
from models.user import RevokedToken, User, utcnow

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
CSRF_HEADER_NAME = "X-CSRF-Token"
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 128
MAX_EMAIL_LENGTH = 120
MAX_NAME_LENGTH = 120

SESSION_USER_ID_KEY = "user_id"
SESSION_USER_ROLE_KEY = "role"
SESSION_TOKEN_VERSION_KEY = "token_version"
SESSION_CSRF_KEY = "csrf_token"


def normalize_email(raw: object) -> str:
    if not isinstance(raw, str):
        return ""
    return raw.strip().lower()


def validate_email(raw: object) -> tuple[bool, str]:
    email = normalize_email(raw)
    if not email:
        return False, "Email address is required."
    if len(email) > MAX_EMAIL_LENGTH:
        return False, f"Email address must be {MAX_EMAIL_LENGTH} characters or fewer."
    if not EMAIL_RE.match(email):
        return False, "Please enter a valid email address."
    return True, email


def validate_full_name(raw: object) -> tuple[bool, str]:
    if not isinstance(raw, str):
        return False, "Full name is required."
    name = " ".join(raw.strip().split())
    if len(name) < 2:
        return False, "Full name must be at least 2 characters."
    if len(name) > MAX_NAME_LENGTH:
        return False, f"Full name must be {MAX_NAME_LENGTH} characters or fewer."
    return True, name


def validate_password(raw: object) -> tuple[bool, str]:
    if not isinstance(raw, str):
        return False, "Password is required."
    if len(raw) < MIN_PASSWORD_LENGTH:
        return False, f"Password must be at least {MIN_PASSWORD_LENGTH} characters long."
    if len(raw) > MAX_PASSWORD_LENGTH:
        return False, f"Password must be {MAX_PASSWORD_LENGTH} characters or fewer."
    if not re.search(r"[a-z]", raw):
        return False, "Password must include at least one lowercase letter."
    if not re.search(r"[A-Z]", raw):
        return False, "Password must include at least one uppercase letter."
    if not re.search(r"\d", raw):
        return False, "Password must include at least one number."
    return True, ""


def parse_user_role(raw: object) -> UserRole | None:
    if isinstance(raw, UserRole):
        return raw
    if not isinstance(raw, str):
        return None
    normalized = raw.strip().upper()
    try:
        return UserRole(normalized)
    except ValueError:
        return None


def _jwt_settings() -> tuple[str, str, str, int]:
    secret_key = str(current_app.config["SECRET_KEY"])
    algorithm = str(current_app.config.get("JWT_ALGORITHM", "HS256"))
    issuer = str(current_app.config.get("JWT_ISSUER", "aeronexus-flask"))
    expires_minutes = max(5, int(current_app.config.get("JWT_ACCESS_EXPIRES_MINUTES", 60)))
    return secret_key, algorithm, issuer, expires_minutes


def issue_access_token(user: User) -> tuple[str, int]:
    """Mint a signed HS256 JWT access token with unique jti and user token_version."""
    secret_key, algorithm, issuer, expires_minutes = _jwt_settings()
    now_epoch = int(time.time())
    expires_in = expires_minutes * 60
    role_val = user.role.value if isinstance(user.role, UserRole) else str(user.role)
    payload = {
        "sub": user.id,
        "role": role_val,
        "jti": uuid.uuid4().hex,
        "tv": int(user.token_version or 1),
        "iss": issuer,
        "iat": now_epoch,
        "exp": now_epoch + expires_in,
    }
    token = jwt.encode(payload, secret_key, algorithm=algorithm)
    return token, expires_in


def extract_bearer_token(auth_header: str | None) -> str | None:
    """Extract raw token from an Authorization: Bearer <token> header."""
    if not auth_header or not isinstance(auth_header, str):
        return None
    parts = auth_header.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        return None
    token = parts[1].strip()
    return token or None


def revoke_jwt_payload(payload: dict[str, object], user_id: str) -> None:
    """Persist a JWT ID (jti) in revoked_tokens and prune expired entries."""
    jti = payload.get("jti")
    exp_raw = payload.get("exp")
    if not isinstance(jti, str) or not jti:
        return
    try:
        exp_ts = float(exp_raw) if exp_raw is not None else time.time() + 3600
    except (TypeError, ValueError):
        exp_ts = time.time() + 3600
    expires_at = datetime.fromtimestamp(exp_ts, tz=timezone.utc)
    now = utcnow()
    # Best-effort cleanup of already-expired denylist entries.
    db.session.query(RevokedToken).filter(RevokedToken.expires_at < now).delete()
    if db.session.get(RevokedToken, jti) is None:
        db.session.add(
            RevokedToken(
                jti=jti,
                user_id=user_id,
                expires_at=expires_at,
                revoked_at=now,
            )
        )
    db.session.commit()


def decode_and_verify_jwt(
    token: str,
) -> tuple[User | None, dict[str, object] | None, str | None]:
    """Validate JWT signature, expiry, issuer, revocation denylist, and token_version."""
    secret_key, algorithm, issuer, _ = _jwt_settings()
    try:
        payload = jwt.decode(
            token,
            secret_key,
            algorithms=[algorithm],
            issuer=issuer,
            options={"require": ["sub", "jti", "exp", "iat", "iss", "tv"]},
        )
    except jwt.ExpiredSignatureError:
        return None, None, "TOKEN_EXPIRED"
    except jwt.InvalidTokenError:
        return None, None, "TOKEN_INVALID"

    jti = payload.get("jti")
    user_id = payload.get("sub")
    token_ver = payload.get("tv")
    if not isinstance(jti, str) or not isinstance(user_id, str):
        return None, None, "TOKEN_INVALID"

    if db.session.get(RevokedToken, jti) is not None:
        return None, None, "TOKEN_REVOKED"

    user = db.session.get(User, user_id)
    if user is None or not user.is_active:
        return None, None, "TOKEN_INVALID"

    if not isinstance(token_ver, int) or int(token_ver) != int(user.token_version or 1):
        return None, None, "TOKEN_REVOKED"

    return user, payload, None


def ensure_csrf_token() -> str:
    """Return existing session CSRF token or mint a cryptographically random one."""
    token = session.get(SESSION_CSRF_KEY)
    if not isinstance(token, str) or len(token) < 32:
        token = secrets.token_urlsafe(32)
        session[SESSION_CSRF_KEY] = token
    return token


def validate_csrf_token(provided_token: str | None) -> bool:
    """Constant-time verification of client X-CSRF-Token against session token."""
    expected = session.get(SESSION_CSRF_KEY)
    if not isinstance(expected, str) or not expected:
        return False
    if not isinstance(provided_token, str) or not provided_token.strip():
        return False
    return hmac.compare_digest(expected, provided_token.strip())


def start_user_session(user: User) -> str:
    """Clear previous session (fixation prevention) and start a signed user session."""
    session.clear()
    session.permanent = True
    csrf_token = secrets.token_urlsafe(32)
    role_val = user.role.value if isinstance(user.role, UserRole) else str(user.role)
    session[SESSION_USER_ID_KEY] = user.id
    session[SESSION_USER_ROLE_KEY] = role_val
    session[SESSION_TOKEN_VERSION_KEY] = int(user.token_version or 1)
    session[SESSION_CSRF_KEY] = csrf_token
    return csrf_token


def clear_user_session() -> None:
    """Remove all session keys so the browser session is invalidated."""
    session.clear()


def get_authenticated_user() -> User | None:
    """Load the active User via Authorization: Bearer JWT (preferred) or session cookie.

    Sets g.auth_method to 'jwt' or 'cookie', g.jwt_payload when JWT is used,
    and g.auth_error_code when a provided Bearer token fails verification.
    """
    g.auth_error_code = None
    g.auth_method = None
    g.jwt_payload = None

    auth_header = request.headers.get("Authorization")
    if auth_header is not None and auth_header.strip():
        bearer = extract_bearer_token(auth_header)
        if not bearer:
            g.auth_error_code = "TOKEN_INVALID"
            return None
        user, payload, err_code = decode_and_verify_jwt(bearer)
        if user is None:
            g.auth_error_code = err_code or "TOKEN_INVALID"
            return None
        g.auth_method = "jwt"
        g.jwt_payload = payload
        return user

    user_id = session.get(SESSION_USER_ID_KEY)
    if not isinstance(user_id, str) or not user_id:
        return None
    user = db.session.get(User, user_id)
    if user is None or not user.is_active:
        clear_user_session()
        return None
    session_tv = session.get(SESSION_TOKEN_VERSION_KEY)
    if not isinstance(session_tv, int) or int(session_tv) != int(user.token_version or 1):
        clear_user_session()
        g.auth_error_code = "SESSION_REVOKED"
        return None
    g.auth_method = "cookie"
    return user


class LoginRateLimiter:
    """Bounded thread-safe in-memory sliding-window limiter for auth endpoints."""

    def __init__(
        self,
        max_attempts: int = 5,
        window_seconds: int = 300,
        max_keys: int = 10000,
    ) -> None:
        self._max_attempts = max(1, max_attempts)
        self._window_seconds = max(1, window_seconds)
        self._max_keys = max(100, max_keys)
        self._attempts: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _prune(self, bucket: deque[float], now: float) -> None:
        cutoff = now - self._window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def _evict_if_needed(self, now: float) -> None:
        if len(self._attempts) < self._max_keys:
            return
        stale_keys: list[str] = []
        for existing_key, bucket in self._attempts.items():
            self._prune(bucket, now)
            if not bucket:
                stale_keys.append(existing_key)
        for stale_key in stale_keys:
            self._attempts.pop(stale_key, None)
        while len(self._attempts) >= self._max_keys:
            oldest_key = next(iter(self._attempts))
            self._attempts.pop(oldest_key, None)

    def check(self, key: str) -> tuple[bool, int]:
        """Return (is_allowed, retry_after_seconds)."""
        now = time.monotonic()
        with self._lock:
            bucket = self._attempts.get(key)
            if not bucket:
                return True, 0
            self._prune(bucket, now)
            if not bucket:
                self._attempts.pop(key, None)
                return True, 0
            if len(bucket) >= self._max_attempts:
                retry_after = max(1, int(round(self._window_seconds - (now - bucket[0]))))
                return False, retry_after
            return True, 0

    def record_failure(self, key: str) -> tuple[bool, int]:
        """Record a hit/failure and return (now_blocked, retry_after_seconds)."""
        now = time.monotonic()
        with self._lock:
            if key not in self._attempts:
                self._evict_if_needed(now)
            bucket = self._attempts.setdefault(key, deque())
            self._prune(bucket, now)
            bucket.append(now)
            if len(bucket) >= self._max_attempts:
                retry_after = max(1, int(round(self._window_seconds - (now - bucket[0]))))
                return True, retry_after
            return False, 0

    def reset(self, key: str) -> None:
        with self._lock:
            self._attempts.pop(key, None)

    def clear_all(self) -> None:
        with self._lock:
            self._attempts.clear()
