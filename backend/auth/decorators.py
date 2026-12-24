"""Reusable authentication, CSRF, and RBAC route decorators for AeroNexus."""

from __future__ import annotations

from functools import wraps
from typing import Callable, TypeVar

from flask import current_app, g, jsonify, request

from auth.security import CSRF_HEADER_NAME, get_authenticated_user, validate_csrf_token
from models.enums import UserRole

F = TypeVar("F", bound=Callable)


def _unauthorized_response(default_message: str):
    code = getattr(g, "auth_error_code", None) or "UNAUTHORIZED"
    if code == "TOKEN_EXPIRED":
        message = "Your access token has expired. Please sign in again."
    elif code == "TOKEN_REVOKED":
        message = "This access token has been revoked. Please sign in again."
    elif code == "SESSION_REVOKED":
        message = "Your session has been invalidated. Please sign in again."
    elif code == "TOKEN_INVALID":
        message = "Invalid authentication token."
    else:
        message = default_message
    return jsonify({"ok": False, "code": code, "error": message}), 401


def login_required(fn: F) -> F:
    """Require an active authenticated user via Bearer JWT or session cookie."""

    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = get_authenticated_user()
        if user is None:
            return _unauthorized_response("Authentication is required to access this resource.")
        g.current_user = user
        return fn(*args, **kwargs)

    return wrapper  # type: ignore[return-value]


def roles_required(*allowed_roles: UserRole) -> Callable[[F], F]:
    """Require an authenticated user holding one of the specified roles."""
    allowed_values = {
        role.value if isinstance(role, UserRole) else str(role).upper()
        for role in allowed_roles
    }

    def decorator(fn: F) -> F:
        @wraps(fn)
        def wrapper(*args, **kwargs):
            user = get_authenticated_user()
            if user is None:
                return _unauthorized_response(
                    "Authentication is required to access this resource."
                )
            user_role = (
                user.role.value if isinstance(user.role, UserRole) else str(user.role).upper()
            )
            if user_role not in allowed_values:
                return (
                    jsonify(
                        {
                            "ok": False,
                            "code": "FORBIDDEN",
                            "error": "You do not have permission to perform this action.",
                        }
                    ),
                    403,
                )
            g.current_user = user
            return fn(*args, **kwargs)

        return wrapper  # type: ignore[return-value]

    return decorator


def csrf_protect(fn: F) -> F:
    """Verify X-CSRF-Token on cookie-authenticated mutations.

    Requests authenticated via Authorization: Bearer JWT are immune to cookie CSRF
    and skip this check automatically.
    """

    @wraps(fn)
    def wrapper(*args, **kwargs):
        if getattr(g, "auth_method", None) == "jwt":
            return fn(*args, **kwargs)
        provided = request.headers.get(CSRF_HEADER_NAME)
        if not validate_csrf_token(provided):
            return (
                jsonify(
                    {
                        "ok": False,
                        "code": "CSRF_INVALID",
                        "error": "Missing or invalid CSRF token. Please refresh your session and try again.",
                    }
                ),
                403,
            )
        return fn(*args, **kwargs)

    return wrapper  # type: ignore[return-value]


def opensky_access_guard(fn: F) -> F:
    """Enforce OPERATOR/ADMIN login on OpenSky endpoints when configured."""

    @wraps(fn)
    def wrapper(*args, **kwargs):
        if not current_app.config.get("AUTH_REQUIRE_LOGIN_FOR_OPENSKY", False):
            return fn(*args, **kwargs)
        user = get_authenticated_user()
        if user is None:
            return _unauthorized_response(
                "Sign in as an OPERATOR or ADMIN to access OpenSky backend endpoints."
            )
        user_role = (
            user.role.value if isinstance(user.role, UserRole) else str(user.role).upper()
        )
        if user_role not in {UserRole.ADMIN.value, UserRole.OPERATOR.value}:
            return (
                jsonify(
                    {
                        "ok": False,
                        "code": "FORBIDDEN",
                        "error": "OPERATOR or ADMIN role is required to access OpenSky backend endpoints.",
                    }
                ),
                403,
            )
        g.current_user = user
        return fn(*args, **kwargs)

    return wrapper  # type: ignore[return-value]
