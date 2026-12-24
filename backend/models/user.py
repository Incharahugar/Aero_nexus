"""User model for authentication and role-based access control (RBAC)."""

from __future__ import annotations

from datetime import datetime, timezone

from werkzeug.security import check_password_hash, generate_password_hash

from extensions import db
from models.enums import UserRole


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def format_iso_utc(value: datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    else:
        value = value.astimezone(timezone.utc)
    return value.isoformat().replace("+00:00", "Z")


class User(db.Model):
    __tablename__ = "users"

    id = db.Column(db.String(36), primary_key=True)
    full_name = db.Column(db.String(120), nullable=False)
    email = db.Column(db.String(120), unique=True, nullable=False, index=True)
    password_hash = db.Column(db.String(255), nullable=False)
    role = db.Column(
        db.Enum(UserRole, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
        default=UserRole.VIEWER,
    )
    is_active = db.Column(db.Boolean, nullable=False, default=True)
    token_version = db.Column(db.Integer, nullable=False, default=1)
    last_login_at = db.Column(db.DateTime(timezone=True), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True),
        nullable=False,
        default=utcnow,
        onupdate=utcnow,
    )

    def set_password(self, raw_password: str) -> None:
        """Hash password using Werkzeug's scrypt algorithm."""
        self.password_hash = generate_password_hash(raw_password, method="scrypt")

    def check_password(self, raw_password: str) -> bool:
        """Verify plaintext password against stored hash in constant time."""
        if not self.password_hash or not raw_password:
            return False
        return check_password_hash(self.password_hash, raw_password)

    def bump_token_version(self) -> None:
        """Increment token_version to invalidate all previously issued JWTs and sessions."""
        self.token_version = int(self.token_version or 1) + 1

    def to_dict(self) -> dict[str, object]:
        """Serialize user safely — never exposes password_hash."""
        role_val = self.role.value if isinstance(self.role, UserRole) else str(self.role)
        return {
            "id": self.id,
            "fullName": self.full_name,
            "email": self.email,
            "role": role_val,
            "isActive": bool(self.is_active),
            "lastLoginAt": format_iso_utc(self.last_login_at),
            "createdAt": format_iso_utc(self.created_at),
            "updatedAt": format_iso_utc(self.updated_at),
        }


class RevokedToken(db.Model):
    """Server-side denylist of revoked JWT IDs (jti) for immediate logout invalidation."""

    __tablename__ = "revoked_tokens"

    jti = db.Column(db.String(64), primary_key=True)
    user_id = db.Column(
        db.String(36),
        db.ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False, index=True)
    revoked_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

