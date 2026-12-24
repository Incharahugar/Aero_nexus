"""SQLAlchemy models for Milestone 3.3 WhatsApp notifications and signed passenger tokens."""

from __future__ import annotations

from sqlalchemy import Index

from extensions import db
from models.user import format_iso_utc, utcnow


class WhatsAppMessage(db.Model):
    __tablename__ = "whatsapp_messages"
    __table_args__ = (
        Index("idx_wa_messages_booking", "booking_id"),
        Index("idx_wa_messages_created", "created_at"),
    )

    id = db.Column(db.String(32), primary_key=True)
    event_type = db.Column(db.String(40), nullable=False)
    passenger_id = db.Column(
        db.String(32),
        db.ForeignKey("passengers.id", onupdate="CASCADE", ondelete="SET NULL"),
        nullable=True,
    )
    passenger_name = db.Column(db.String(120), nullable=False)
    booking_id = db.Column(
        db.String(32),
        db.ForeignKey("bookings.id", onupdate="CASCADE", ondelete="SET NULL"),
        nullable=True,
    )
    booking_reference = db.Column(db.String(12), nullable=True)
    flight_id = db.Column(
        db.String(32),
        db.ForeignKey("flights.id", onupdate="CASCADE", ondelete="SET NULL"),
        nullable=True,
    )
    flight_number = db.Column(db.String(16), nullable=True)
    to_phone = db.Column(db.String(24), nullable=False)
    message_body = db.Column(db.Text, nullable=False)
    provider = db.Column(db.String(32), nullable=False)
    mode = db.Column(db.String(16), nullable=False)
    twilio_message_sid = db.Column(db.String(64), nullable=True)
    delivery_status = db.Column(db.String(32), nullable=False)
    error_message = db.Column(db.Text, nullable=True)
    included_link = db.Column(db.Text, nullable=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    updated_at = db.Column(
        db.DateTime(timezone=True), nullable=False, default=utcnow, onupdate=utcnow
    )

    def to_dict(self) -> dict[str, object]:
        return {
            "id": self.id,
            "eventType": self.event_type,
            "passengerId": self.passenger_id,
            "passengerName": self.passenger_name,
            "bookingId": self.booking_id,
            "bookingReference": self.booking_reference,
            "flightId": self.flight_id,
            "flightNumber": self.flight_number,
            "toPhone": self.to_phone,
            "messageBody": self.message_body,
            "provider": self.provider,
            "mode": self.mode,
            "twilioMessageSid": self.twilio_message_sid,
            "deliveryStatus": self.delivery_status,
            "errorMessage": self.error_message,
            "includedLink": self.included_link,
            "createdAt": format_iso_utc(self.created_at),
            "updatedAt": format_iso_utc(self.updated_at),
        }


class PassengerToken(db.Model):
    __tablename__ = "passenger_tokens"
    __table_args__ = (
        Index("idx_passenger_tokens_booking", "booking_id"),
        Index("idx_passenger_tokens_purpose", "purpose"),
    )

    jti = db.Column(db.String(32), primary_key=True)
    purpose = db.Column(db.String(16), nullable=False)  # CHECK_IN or REBOOK
    booking_id = db.Column(
        db.String(32),
        db.ForeignKey("bookings.id", onupdate="CASCADE", ondelete="CASCADE"),
        nullable=False,
    )
    passenger_id = db.Column(
        db.String(32),
        db.ForeignKey("passengers.id", onupdate="CASCADE", ondelete="CASCADE"),
        nullable=False,
    )
    flight_id = db.Column(
        db.String(32),
        db.ForeignKey("flights.id", onupdate="CASCADE", ondelete="CASCADE"),
        nullable=False,
    )
    booking_reference = db.Column(db.String(12), nullable=False)
    token_preview = db.Column(db.String(40), nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=utcnow)
    expires_at = db.Column(db.DateTime(timezone=True), nullable=False)
    used_at = db.Column(db.DateTime(timezone=True), nullable=True)
    used_action = db.Column(db.String(32), nullable=True)
    rebooked_to_flight_id = db.Column(db.String(32), nullable=True)

    def to_dict(self) -> dict[str, object]:
        return {
            "jti": self.jti,
            "purpose": self.purpose,
            "bookingId": self.booking_id,
            "passengerId": self.passenger_id,
            "flightId": self.flight_id,
            "bookingReference": self.booking_reference,
            "tokenPreview": self.token_preview,
            "createdAt": format_iso_utc(self.created_at),
            "expiresAt": format_iso_utc(self.expires_at),
            "usedAt": format_iso_utc(self.used_at),
            "usedAction": self.used_action,
            "rebookedToFlightId": self.rebooked_to_flight_id,
        }
