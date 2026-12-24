"""AeroNexus authentication, JWT, session, CSRF, and RBAC package."""

from auth.decorators import (
    csrf_protect,
    login_required,
    opensky_access_guard,
    roles_required,
)
from auth.security import (
    CSRF_HEADER_NAME,
    LoginRateLimiter,
    clear_user_session,
    decode_and_verify_jwt,
    ensure_csrf_token,
    extract_bearer_token,
    get_authenticated_user,
    issue_access_token,
    normalize_email,
    parse_user_role,
    revoke_jwt_payload,
    start_user_session,
    validate_csrf_token,
    validate_email,
    validate_full_name,
    validate_password,
)

__all__ = [
    "CSRF_HEADER_NAME",
    "LoginRateLimiter",
    "clear_user_session",
    "csrf_protect",
    "decode_and_verify_jwt",
    "ensure_csrf_token",
    "extract_bearer_token",
    "get_authenticated_user",
    "issue_access_token",
    "login_required",
    "normalize_email",
    "opensky_access_guard",
    "parse_user_role",
    "revoke_jwt_payload",
    "roles_required",
    "start_user_session",
    "validate_csrf_token",
    "validate_email",
    "validate_full_name",
    "validate_password",
]
