"""Disruption, RecoveryPlan, OperationalHistory, and join table SQLAlchemy models."""

from __future__ import annotations

from sqlalchemy import CheckConstraint, Index

from extensions import db
from models.enums import (
    DisruptionSeverity,
    DisruptionStatus,
    DisruptionType,
    RecoveryPriority,
    RecoveryStatus,
)
from models.user import format_iso_utc, utcnow

disruption_flights = db.Table(
    "disruption_flights",
    db.Column(
        "disruption_id",
        db.String(32),
        db.ForeignKey("disruptions.id", onupdate="CASCADE", ondelete="CASCADE"),
        primary_key=True,
    ),
    db.Column(
        "flight_id",
        db.String(32),
        db.ForeignKey("flights.id", onupdate="CASCADE", ondelete="RESTRICT"),
        primary_key=True,
    ),
    Index("idx_disruption_flights_flight", "flight_id"),
)


class Disruption(db.Model):
    __tablename__ = "disruptions"
    __table_args__ = (
        CheckConstraint("updated_at >= reported_at", name="chk_disruptions_timestamps"),
    )

    id = db.Column(db.String(32), primary_key=True)
    disruption_type = db.Column(
        db.Enum(DisruptionType, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
    )
    severity = db.Column(
        db.Enum(
            DisruptionSeverity,
            native_enum=False,
            validate_strings=True,
            create_constraint=True,
        ),
        nullable=False,
    )
    root_cause = db.Column(db.String(160), nullable=False)
    description = db.Column(db.Text, nullable=False)
    status = db.Column(
        db.Enum(DisruptionStatus, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
        default=DisruptionStatus.DETECTED,
    )
    reported_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    # Optional Disruption Engine metadata fields (Subtasks 2.2.1–2.2.3)
    flight_number = db.Column(db.String(16), nullable=True)
    origin_airport_id = db.Column(db.String(32), nullable=True)
    destination_airport_id = db.Column(db.String(32), nullable=True)
    delay_duration_minutes = db.Column(db.Integer, nullable=True)
    detection_reason = db.Column(db.Text, nullable=True)
    detection_rule_code = db.Column(db.String(40), nullable=True)
    detected_by_engine = db.Column(db.Boolean, nullable=False, default=False)

    affected_flights = db.relationship(
        "Flight",
        secondary=disruption_flights,
        lazy="selectin",
    )
    recovery_plans = db.relationship(
        "RecoveryPlan", back_populates="disruption", passive_deletes="all"
    )
    history_records = db.relationship(
        "OperationalHistory", back_populates="disruption", passive_deletes="all"
    )

    def to_dict(self) -> dict[str, object]:
        dt = self.disruption_type.value if isinstance(self.disruption_type, DisruptionType) else str(self.disruption_type)
        sev = self.severity.value if isinstance(self.severity, DisruptionSeverity) else str(self.severity)
        st = self.status.value if isinstance(self.status, DisruptionStatus) else str(self.status)
        payload: dict[str, object] = {
            "id": self.id,
            "disruptionType": dt,
            "severity": sev,
            "affectedFlightIds": [f.id for f in self.affected_flights],
            "rootCause": self.root_cause,
            "description": self.description,
            "status": st,
            "reportedAt": format_iso_utc(self.reported_at),
            "updatedAt": format_iso_utc(self.updated_at),
            "detectedByEngine": bool(self.detected_by_engine),
        }
        if self.flight_number is not None:
            payload["flightNumber"] = self.flight_number
        if self.origin_airport_id is not None:
            payload["originAirportId"] = self.origin_airport_id
        if self.destination_airport_id is not None:
            payload["destinationAirportId"] = self.destination_airport_id
        if self.delay_duration_minutes is not None:
            payload["delayDurationMinutes"] = self.delay_duration_minutes
        if self.detection_reason is not None:
            payload["detectionReason"] = self.detection_reason
        if self.detection_rule_code is not None:
            payload["detectionRuleCode"] = self.detection_rule_code
        return payload


class RecoveryPlan(db.Model):
    __tablename__ = "recovery_plans"
    __table_args__ = (
        CheckConstraint(
            "completed_at IS NULL OR completed_at >= created_at",
            name="chk_recovery_plans_timestamps",
        ),
        Index("idx_recovery_plans_disruption", "disruption_id"),
    )

    id = db.Column(db.String(32), primary_key=True)
    disruption_id = db.Column(
        db.String(32),
        db.ForeignKey("disruptions.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    recovery_strategy = db.Column(db.String(160), nullable=False)
    action_description = db.Column(db.Text, nullable=False)
    assigned_team = db.Column(db.String(120), nullable=False)
    priority = db.Column(
        db.Enum(RecoveryPriority, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
        default=RecoveryPriority.MEDIUM,
    )
    estimated_recovery_time = db.Column(db.String(40), nullable=False)
    status = db.Column(
        db.Enum(RecoveryStatus, native_enum=False, validate_strings=True, create_constraint=True),
        nullable=False,
        default=RecoveryStatus.PENDING,
    )
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    completed_at = db.Column(db.DateTime(timezone=True), nullable=True)

    disruption = db.relationship("Disruption", back_populates="recovery_plans")

    def to_dict(self) -> dict[str, object]:
        pri = self.priority.value if isinstance(self.priority, RecoveryPriority) else str(self.priority)
        st = self.status.value if isinstance(self.status, RecoveryStatus) else str(self.status)
        return {
            "id": self.id,
            "disruptionId": self.disruption_id,
            "recoveryStrategy": self.recovery_strategy,
            "actionDescription": self.action_description,
            "assignedTeam": self.assigned_team,
            "priority": pri,
            "estimatedRecoveryTime": self.estimated_recovery_time,
            "status": st,
            "createdAt": format_iso_utc(self.created_at),
            "completedAt": format_iso_utc(self.completed_at),
        }


class OperationalHistory(db.Model):
    __tablename__ = "operational_history"
    __table_args__ = (
        Index("idx_operational_history_disruption", "disruption_id"),
        Index("idx_operational_history_flight", "flight_id"),
    )

    id = db.Column(db.String(32), primary_key=True)
    disruption_id = db.Column(
        db.String(32),
        db.ForeignKey("disruptions.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    flight_id = db.Column(
        db.String(32),
        db.ForeignKey("flights.id", onupdate="CASCADE", ondelete="RESTRICT"),
        nullable=False,
    )
    event_description = db.Column(db.Text, nullable=False)
    action_taken = db.Column(db.Text, nullable=False)
    previous_status = db.Column(db.String(40), nullable=True)
    new_status = db.Column(db.String(40), nullable=False)
    timestamp = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)

    disruption = db.relationship("Disruption", back_populates="history_records")
    flight = db.relationship("Flight")

    def to_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "disruptionId": self.disruption_id,
            "flightId": self.flight_id,
            "eventDescription": self.event_description,
            "actionTaken": self.action_taken,
            "previousStatus": self.previous_status,
            "newStatus": self.new_status,
            "timestamp": format_iso_utc(self.timestamp),
        }
