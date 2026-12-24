"""Operational Notification SQLAlchemy model (Milestone 3.1.3)."""

from __future__ import annotations

from sqlalchemy import Index

from extensions import db
from models.enums import NotificationCategory, NotificationSeverity, NotificationStatus
from models.user import format_iso_utc, utcnow


class Notification(db.Model):
    __tablename__ = "notifications"
    __table_args__ = (
        Index("idx_notifications_status_created", "status", "created_at"),
        Index("idx_notifications_related", "related_entity_type", "related_entity_id"),
    )

    id = db.Column(db.String(40), primary_key=True)
    title = db.Column(db.String(160), nullable=False)
    message = db.Column(db.Text, nullable=False)
    severity = db.Column(
        db.Enum(
            NotificationSeverity,
            native_enum=False,
            validate_strings=True,
            create_constraint=True,
        ),
        nullable=False,
        default=NotificationSeverity.INFO,
    )
    category = db.Column(
        db.Enum(
            NotificationCategory,
            native_enum=False,
            validate_strings=True,
            create_constraint=True,
        ),
        nullable=False,
        default=NotificationCategory.SYSTEM,
    )
    status = db.Column(
        db.Enum(
            NotificationStatus,
            native_enum=False,
            validate_strings=True,
            create_constraint=True,
        ),
        nullable=False,
        default=NotificationStatus.UNREAD,
    )
    related_entity_type = db.Column(db.String(40), nullable=True)
    related_entity_id = db.Column(db.String(40), nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    read_at = db.Column(db.DateTime(timezone=True), nullable=True)

    def to_dict(self) -> dict[str, object]:
        sev = (
            self.severity.value
            if isinstance(self.severity, NotificationSeverity)
            else str(self.severity)
        )
        cat = (
            self.category.value
            if isinstance(self.category, NotificationCategory)
            else str(self.category)
        )
        st = (
            self.status.value
            if isinstance(self.status, NotificationStatus)
            else str(self.status)
        )
        return {
            "id": self.id,
            "title": self.title,
            "message": self.message,
            "severity": sev,
            "category": cat,
            "status": st,
            "relatedEntityType": self.related_entity_type,
            "relatedEntityId": self.related_entity_id,
            "createdAt": format_iso_utc(self.created_at),
            "readAt": format_iso_utc(self.read_at),
        }
