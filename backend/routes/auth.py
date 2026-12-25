"""Authentication, JWT + session management, and RBAC user management routes."""

from __future__ import annotations

import os
import secrets
import uuid

from flask import Blueprint, current_app, g, jsonify, request
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from werkzeug.security import check_password_hash, generate_password_hash

from auth import (
    LoginRateLimiter,
    clear_user_session,
    csrf_protect,
    ensure_csrf_token,
    issue_access_token,
    login_required,
    normalize_email,
    parse_user_role,
    revoke_jwt_payload,
    roles_required,
    start_user_session,
    validate_email,
    validate_full_name,
    validate_password,
)
from extensions import db
from models.enums import UserRole
from models.user import User, utcnow

auth_bp = Blueprint("auth", __name__, url_prefix="/api/auth")

# Runtime-only dummy hash used when a login email does not exist to keep timing uniform.
_DUMMY_PASSWORD_HASH = generate_password_hash(secrets.token_hex(24), method="scrypt")


def _get_limiter(ext_key: str, max_attempts: int, window_seconds: int) -> LoginRateLimiter:
    limiter = current_app.extensions.get(ext_key)
    if isinstance(limiter, LoginRateLimiter):
        return limiter
    limiter = LoginRateLimiter(max_attempts=max_attempts, window_seconds=window_seconds)
    current_app.extensions[ext_key] = limiter
    return limiter


def _get_login_limiter() -> LoginRateLimiter:
    return _get_limiter(
        "login_rate_limiter",
        int(current_app.config.get("AUTH_LOGIN_MAX_ATTEMPTS", 5)),
        int(current_app.config.get("AUTH_LOGIN_WINDOW_SECONDS", 300)),
    )


def _get_login_ip_limiter() -> LoginRateLimiter:
    return _get_limiter(
        "login_ip_rate_limiter",
        int(current_app.config.get("AUTH_LOGIN_IP_MAX_ATTEMPTS", 25)),
        int(current_app.config.get("AUTH_LOGIN_WINDOW_SECONDS", 300)),
    )


def _get_register_limiter() -> LoginRateLimiter:
    return _get_limiter("register_rate_limiter", 20, 300)


def _get_password_limiter() -> LoginRateLimiter:
    return _get_limiter("password_rate_limiter", 10, 300)


def _client_ip() -> str:
    return (request.remote_addr or "unknown").strip()


def _login_rate_key(email: str) -> str:
    return f"{_client_ip()}:{email or 'unknown'}"


def _rate_limit_response(retry_after: int, message: str):
    resp = jsonify(
        {
            "ok": False,
            "code": "RATE_LIMITED",
            "error": message,
            "retryAfterSeconds": retry_after,
        }
    )
    resp.headers["Retry-After"] = str(retry_after)
    return resp, 429


def _json_object() -> dict[str, object] | None:
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return None
    return payload


def _count_active_admins() -> int:
    return int(
        db.session.query(func.count(User.id))
        .filter(User.role == UserRole.ADMIN, User.is_active.is_(True))
        .scalar()
        or 0
    )


@auth_bp.post("/register")
def register():
    reg_limiter = _get_register_limiter()
    ip_key = _client_ip()
    allowed, retry_after = reg_limiter.check(ip_key)
    if not allowed:
        return _rate_limit_response(
            retry_after,
            f"Too many registration requests. Please wait {retry_after} seconds and try again.",
        )

    payload = _json_object()
    if payload is None:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "INVALID_JSON",
                    "error": "Request body must be a JSON object.",
                }
            ),
            400,
        )

    ok_name, name_or_err = validate_full_name(payload.get("fullName"))
    if not ok_name:
        return jsonify({"ok": False, "code": "VALIDATION_ERROR", "error": name_or_err}), 400

    ok_email, email_or_err = validate_email(payload.get("email"))
    if not ok_email:
        return jsonify({"ok": False, "code": "VALIDATION_ERROR", "error": email_or_err}), 400

    raw_password = payload.get("password")
    ok_pw, pw_err = validate_password(raw_password)
    if not ok_pw:
        return jsonify({"ok": False, "code": "VALIDATION_ERROR", "error": pw_err}), 400

    existing = db.session.query(User).filter(func.lower(User.email) == email_or_err).first()
    if existing is not None:
        reg_limiter.record_failure(ip_key)
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "EMAIL_EXISTS",
                    "error": "An account with this email address already exists.",
                }
            ),
            409,
        )

    # Bootstrap the very first user as ADMIN in non-testing environments;
    # all subsequent self-registered accounts receive the least-privileged VIEWER role.
    is_first_user = (
        not current_app.config.get("TESTING")
        and (db.session.query(func.count(User.id)).scalar() or 0) == 0
    )
    user = User(
        id=str(uuid.uuid4()),
        full_name=name_or_err,
        email=email_or_err,
        role=UserRole.ADMIN if is_first_user else UserRole.VIEWER,
        is_active=True,
        token_version=1,
        last_login_at=utcnow(),
    )
    user.set_password(str(raw_password))

    try:
        db.session.add(user)
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "EMAIL_EXISTS",
                    "error": "An account with this email address already exists.",
                }
            ),
            409,
        )

    reg_limiter.record_failure(ip_key)
    csrf_token = start_user_session(user)
    access_token, expires_in = issue_access_token(user)
    return (
        jsonify(
            {
                "ok": True,
                "user": user.to_dict(),
                "accessToken": access_token,
                "tokenType": "Bearer",
                "expiresInSeconds": expires_in,
                "csrfToken": csrf_token,
                "message": "Account created successfully with VIEWER role.",
            }
        ),
        201,
    )


@auth_bp.post("/login")
def login():
    payload = _json_object()
    if payload is None:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "INVALID_JSON",
                    "error": "Request body must be a JSON object.",
                }
            ),
            400,
        )

    email = normalize_email(payload.get("email"))
    raw_password = payload.get("password")
    if not email or not isinstance(raw_password, str) or not raw_password:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "VALIDATION_ERROR",
                    "error": "Email and password are required.",
                }
            ),
            400,
        )

    limiter = _get_login_limiter()
    ip_limiter = _get_login_ip_limiter()
    key = _login_rate_key(email)
    ip_key = _client_ip()

    allowed, retry_after = limiter.check(key)
    if not allowed:
        return _rate_limit_response(
            retry_after,
            f"Too many failed login attempts. Please wait {retry_after} seconds and try again.",
        )

    ip_allowed, ip_retry = ip_limiter.check(ip_key)
    if not ip_allowed:
        return _rate_limit_response(
            ip_retry,
            f"Too many failed login attempts from this network. Please wait {ip_retry} seconds and try again.",
        )

    def _handle_failure():
        blocked, block_retry = limiter.record_failure(key)
        ip_blocked, ip_block_retry = ip_limiter.record_failure(ip_key)
        if blocked:
            return _rate_limit_response(
                block_retry,
                f"Too many failed login attempts. Please wait {block_retry} seconds and try again.",
            )
        if ip_blocked:
            return _rate_limit_response(
                ip_block_retry,
                f"Too many failed login attempts from this network. Please wait {ip_block_retry} seconds and try again.",
            )
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "INVALID_CREDENTIALS",
                    "error": "Invalid email or password.",
                }
            ),
            401,
        )

    user = db.session.query(User).filter(func.lower(User.email) == email).first()
    if user is None:
        check_password_hash(_DUMMY_PASSWORD_HASH, raw_password)
        return _handle_failure()

    if not user.check_password(raw_password):
        return _handle_failure()

    if not user.is_active:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "ACCOUNT_DISABLED",
                    "error": "This account has been deactivated. Contact an administrator.",
                }
            ),
            403,
        )

    limiter.reset(key)
    promote_email = os.getenv("PROMOTE_ADMIN_EMAIL", "").strip().lower()
    if (
        not current_app.config.get("TESTING")
        and user.role != UserRole.ADMIN
        and (
            (promote_email and user.email.lower() == promote_email)
            or (
                _count_active_admins() == 0
                and (db.session.query(func.count(User.id)).scalar() or 0) == 1
            )
        )
    ):
        user.role = UserRole.ADMIN
    user.last_login_at = utcnow()
    db.session.commit()

    csrf_token = start_user_session(user)
    access_token, expires_in = issue_access_token(user)
    return jsonify(
        {
            "ok": True,
            "user": user.to_dict(),
            "accessToken": access_token,
            "tokenType": "Bearer",
            "expiresInSeconds": expires_in,
            "csrfToken": csrf_token,
            "message": "Signed in successfully.",
        }
    )


@auth_bp.post("/logout")
@login_required
@csrf_protect
def logout():
    user: User = g.current_user
    jwt_payload = getattr(g, "jwt_payload", None)
    if getattr(g, "auth_method", None) == "jwt" and isinstance(jwt_payload, dict):
        revoke_jwt_payload(jwt_payload, user.id)
    else:
        # Invalidate copied session cookies server-side too when logging out via cookie auth.
        user.bump_token_version()
        db.session.commit()
    clear_user_session()
    return jsonify({"ok": True, "message": "Signed out successfully. Token revoked."})


@auth_bp.get("/me")
@login_required
def me():
    user: User = g.current_user
    auth_method = getattr(g, "auth_method", "cookie")
    payload: dict[str, object] = {
        "ok": True,
        "user": user.to_dict(),
        "authMethod": auth_method,
    }
    if auth_method == "cookie":
        payload["csrfToken"] = ensure_csrf_token()
    return jsonify(payload)


@auth_bp.post("/change-password")
@login_required
@csrf_protect
def change_password():
    user: User = g.current_user
    pw_limiter = _get_password_limiter()
    pw_key = f"pw:{user.id}"
    allowed, retry_after = pw_limiter.check(pw_key)
    if not allowed:
        return _rate_limit_response(
            retry_after,
            f"Too many password change attempts. Please wait {retry_after} seconds and try again.",
        )

    payload = _json_object()
    if payload is None:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "INVALID_JSON",
                    "error": "Request body must be a JSON object.",
                }
            ),
            400,
        )

    current_password = payload.get("currentPassword")
    new_password = payload.get("newPassword")

    if not isinstance(current_password, str) or not user.check_password(current_password):
        blocked, block_retry = pw_limiter.record_failure(pw_key)
        if blocked:
            return _rate_limit_response(
                block_retry,
                f"Too many incorrect password attempts. Please wait {block_retry} seconds and try again.",
            )
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "INVALID_CURRENT_PASSWORD",
                    "error": "Current password is incorrect.",
                }
            ),
            400,
        )

    ok_pw, pw_err = validate_password(new_password)
    if not ok_pw:
        return jsonify({"ok": False, "code": "VALIDATION_ERROR", "error": pw_err}), 400

    if new_password == current_password:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "VALIDATION_ERROR",
                    "error": "New password must be different from your current password.",
                }
            ),
            400,
        )

    pw_limiter.reset(pw_key)
    user.set_password(str(new_password))
    # Revoke all previously issued JWTs and session cookies across every device.
    user.bump_token_version()
    db.session.commit()

    csrf_token = start_user_session(user)
    access_token, expires_in = issue_access_token(user)
    return jsonify(
        {
            "ok": True,
            "user": user.to_dict(),
            "accessToken": access_token,
            "tokenType": "Bearer",
            "expiresInSeconds": expires_in,
            "csrfToken": csrf_token,
            "message": "Password updated successfully. Previous tokens were revoked.",
        }
    )


@auth_bp.get("/users")
@roles_required(UserRole.ADMIN)
def list_users():
    users = db.session.query(User).order_by(User.created_at.asc(), User.email.asc()).all()
    return jsonify({"ok": True, "users": [u.to_dict() for u in users]})


@auth_bp.patch("/users/<string:user_id>")
@roles_required(UserRole.ADMIN)
@csrf_protect
def update_user(user_id: str):
    payload = _json_object()
    if payload is None:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "INVALID_JSON",
                    "error": "Request body must be a JSON object.",
                }
            ),
            400,
        )

    target = db.session.get(User, user_id)
    if target is None:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "NOT_FOUND",
                    "error": "User not found.",
                }
            ),
            404,
        )

    actor: User = g.current_user
    has_role = "role" in payload
    has_active = "isActive" in payload
    if not has_role and not has_active:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "VALIDATION_ERROR",
                    "error": "Provide at least one field to update (role or isActive).",
                }
            ),
            400,
        )

    new_role = target.role
    if has_role:
        parsed_role = parse_user_role(payload.get("role"))
        if parsed_role is None:
            return (
                jsonify(
                    {
                        "ok": False,
                        "code": "VALIDATION_ERROR",
                        "error": "Role must be one of: ADMIN, OPERATOR, VIEWER.",
                    }
                ),
                400,
            )
        new_role = parsed_role

    new_active = target.is_active
    if has_active:
        if not isinstance(payload.get("isActive"), bool):
            return (
                jsonify(
                    {
                        "ok": False,
                        "code": "VALIDATION_ERROR",
                        "error": "isActive must be a boolean.",
                    }
                ),
                400,
            )
        new_active = bool(payload.get("isActive"))

    is_self = actor.id == target.id
    if is_self and new_role != UserRole.ADMIN:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "SELF_DEMOTION_BLOCKED",
                    "error": "You cannot remove your own ADMIN role.",
                }
            ),
            400,
        )
    if is_self and not new_active:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "SELF_DEACTIVATION_BLOCKED",
                    "error": "You cannot deactivate your own account.",
                }
            ),
            400,
        )

    was_active_admin = target.role == UserRole.ADMIN and target.is_active
    remains_active_admin = new_role == UserRole.ADMIN and new_active
    if was_active_admin and not remains_active_admin and _count_active_admins() <= 1:
        return (
            jsonify(
                {
                    "ok": False,
                    "code": "LAST_ADMIN_BLOCKED",
                    "error": "At least one active ADMIN account must remain enabled.",
                }
            ),
            409,
        )

    changed = (target.role != new_role) or (target.is_active != new_active)
    target.role = new_role
    target.is_active = new_active
    if changed:
        # Force existing JWTs/sessions carrying the old role or active status to re-authenticate.
        target.bump_token_version()
    db.session.commit()

    return jsonify(
        {
            "ok": True,
            "user": target.to_dict(),
            "message": "User updated successfully.",
        }
    )
