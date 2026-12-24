"""Disruption Engine configuration and detection history SQLAlchemy models."""

from __future__ import annotations

from sqlalchemy import CheckConstraint

from extensions import db
from models.user import format_iso_utc, utcnow


class DetectionThreshold(db.Model):
    __tablename__ = "detection_thresholds"
    __table_args__ = (
        CheckConstraint(
            "delay_threshold_minutes >= 1 AND "
            "significant_delay_threshold_minutes > delay_threshold_minutes AND "
            "major_delay_threshold_minutes > significant_delay_threshold_minutes",
            name="chk_detection_thresholds_order",
        ),
    )

    id = db.Column(db.Integer, primary_key=True, default=1)
    delay_threshold_minutes = db.Column(db.Integer, nullable=False, default=15)
    significant_delay_threshold_minutes = db.Column(db.Integer, nullable=False, default=30)
    major_delay_threshold_minutes = db.Column(db.Integer, nullable=False, default=60)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    def to_dict(self) -> dict[str, object]:
        return {
            "delayThresholdMinutes": self.delay_threshold_minutes,
            "significantDelayThresholdMinutes": self.significant_delay_threshold_minutes,
            "majorDelayThresholdMinutes": self.major_delay_threshold_minutes,
            "updatedAt": format_iso_utc(self.updated_at),
        }


class DetectionHistory(db.Model):
    __tablename__ = "detection_history"

    id = db.Column(db.String(64), primary_key=True)
    rule_code = db.Column(db.String(40), nullable=False)
    rule_label = db.Column(db.String(80), nullable=False)
    flight_id = db.Column(db.String(32), nullable=False, index=True)
    flight_number = db.Column(db.String(16), nullable=False)
    disruption_id = db.Column(db.String(32), nullable=False, index=True)
    action = db.Column(db.String(32), nullable=False)
    detection_reason = db.Column(db.Text, nullable=False)
    delay_minutes = db.Column(db.Integer, nullable=False, default=0)
    timestamp = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    def to_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "ruleCode": self.rule_code,
            "ruleLabel": self.rule_label,
            "flightId": self.flight_id,
            "flightNumber": self.flight_number,
            "disruptionId": self.disruption_id,
            "action": self.action,
            "detectionReason": self.detection_reason,
            "delayMinutes": self.delay_minutes,
            "timestamp": format_iso_utc(self.timestamp),
        }
