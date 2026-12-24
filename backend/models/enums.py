"""Shared Python enums mirroring AeroNexus TypeScript models + RBAC roles."""

from __future__ import annotations

from enum import Enum


class UserRole(str, Enum):
    ADMIN = "ADMIN"
    OPERATOR = "OPERATOR"
    VIEWER = "VIEWER"


class FlightStatus(str, Enum):
    SCHEDULED = "SCHEDULED"
    BOARDING = "BOARDING"
    DEPARTED = "DEPARTED"
    IN_AIR = "IN_AIR"
    ARRIVED = "ARRIVED"
    DELAYED = "DELAYED"
    CANCELLED = "CANCELLED"
    DIVERTED = "DIVERTED"


class BookingStatus(str, Enum):
    CONFIRMED = "CONFIRMED"
    PENDING = "PENDING"
    CANCELLED = "CANCELLED"
    COMPLETED = "COMPLETED"


class TravelStatus(str, Enum):
    UPCOMING = "UPCOMING"
    CHECKED_IN = "CHECKED_IN"
    BOARDED = "BOARDED"
    COMPLETED = "COMPLETED"


class GateStatus(str, Enum):
    AVAILABLE = "AVAILABLE"
    OCCUPIED = "OCCUPIED"
    BOARDING = "BOARDING"
    MAINTENANCE = "MAINTENANCE"
    CLOSED = "CLOSED"


class BaggageType(str, Enum):
    CHECKED = "CHECKED"
    CABIN = "CABIN"
    SPECIAL = "SPECIAL"
    OVERSIZED = "OVERSIZED"


class BaggageStatus(str, Enum):
    CHECKED_IN = "CHECKED_IN"
    SCREENED = "SCREENED"
    LOADED = "LOADED"
    IN_TRANSIT = "IN_TRANSIT"
    ARRIVED = "ARRIVED"
    CLAIMED = "CLAIMED"
    DELAYED = "DELAYED"
    LOST = "LOST"


class CrewRole(str, Enum):
    CAPTAIN = "CAPTAIN"
    FIRST_OFFICER = "FIRST_OFFICER"
    PURSER = "PURSER"
    FLIGHT_ATTENDANT = "FLIGHT_ATTENDANT"
    FLIGHT_ENGINEER = "FLIGHT_ENGINEER"
    GROUND_CREW = "GROUND_CREW"


class CrewStatus(str, Enum):
    ACTIVE = "ACTIVE"
    ON_DUTY = "ON_DUTY"
    STANDBY = "STANDBY"
    OFF_DUTY = "OFF_DUTY"
    ON_LEAVE = "ON_LEAVE"


class DisruptionType(str, Enum):
    WEATHER = "WEATHER"
    TECHNICAL = "TECHNICAL"
    SECURITY = "SECURITY"
    RUNWAY = "RUNWAY"
    AIR_TRAFFIC = "AIR_TRAFFIC"
    OTHER = "OTHER"


class DisruptionSeverity(str, Enum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class DisruptionStatus(str, Enum):
    DETECTED = "DETECTED"
    INVESTIGATING = "INVESTIGATING"
    ACTIVE = "ACTIVE"
    RESOLVED = "RESOLVED"


class RecoveryPriority(str, Enum):
    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class RecoveryStatus(str, Enum):
    PENDING = "PENDING"
    IN_PROGRESS = "IN_PROGRESS"
    COMPLETED = "COMPLETED"


class NotificationSeverity(str, Enum):
    INFO = "INFO"
    WARNING = "WARNING"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class NotificationCategory(str, Enum):
    DISRUPTION = "DISRUPTION"
    SIMULATION = "SIMULATION"
    AGENT = "AGENT"
    RECOVERY = "RECOVERY"
    SYSTEM = "SYSTEM"


class NotificationStatus(str, Enum):
    UNREAD = "UNREAD"
    READ = "READ"
    ACKNOWLEDGED = "ACKNOWLEDGED"

