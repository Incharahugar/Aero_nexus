-- AeroNexus Initial Database Schema Migration (001_initial_schema.sql)
-- Portable SQLite DDL matching backend/models/* SQLAlchemy definitions.
-- Safe and repeatable: uses IF NOT EXISTS and never drops tables or deletes data.

CREATE TABLE IF NOT EXISTS airports (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    iata_code VARCHAR(3) NOT NULL UNIQUE,
    city VARCHAR(80) NOT NULL,
    country VARCHAR(80) NOT NULL
);

CREATE TABLE IF NOT EXISTS flights (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    flight_number VARCHAR(16) NOT NULL,
    origin_airport_id VARCHAR(32) NOT NULL,
    destination_airport_id VARCHAR(32) NOT NULL,
    scheduled_departure_time DATETIME NOT NULL,
    estimated_departure_time DATETIME NOT NULL,
    scheduled_arrival_time DATETIME NOT NULL,
    estimated_arrival_time DATETIME NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED',
    CONSTRAINT fk_flights_origin_airport
        FOREIGN KEY (origin_airport_id) REFERENCES airports (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_flights_destination_airport
        FOREIGN KEY (destination_airport_id) REFERENCES airports (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_flights_distinct_airports
        CHECK (origin_airport_id <> destination_airport_id),
    CONSTRAINT chk_flights_scheduled_window
        CHECK (scheduled_arrival_time > scheduled_departure_time),
    CONSTRAINT chk_flights_estimated_window
        CHECK (estimated_arrival_time > estimated_departure_time),
    CONSTRAINT chk_flights_status
        CHECK (status IN ('SCHEDULED', 'BOARDING', 'DEPARTED', 'IN_AIR', 'ARRIVED', 'DELAYED', 'CANCELLED', 'DIVERTED'))
);
CREATE INDEX IF NOT EXISTS idx_flights_origin_airport ON flights (origin_airport_id);
CREATE INDEX IF NOT EXISTS idx_flights_destination_airport ON flights (destination_airport_id);

CREATE TABLE IF NOT EXISTS passengers (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    phone_number VARCHAR(24) NOT NULL,
    identification_number VARCHAR(40) NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    CONSTRAINT chk_passengers_timestamps CHECK (updated_at >= created_at)
);

CREATE TABLE IF NOT EXISTS bookings (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    booking_reference VARCHAR(6) NOT NULL UNIQUE,
    passenger_id VARCHAR(32) NOT NULL,
    flight_id VARCHAR(32) NOT NULL,
    booking_date DATETIME NOT NULL,
    seat_number VARCHAR(8) NOT NULL,
    booking_status VARCHAR(20) NOT NULL DEFAULT 'CONFIRMED',
    travel_status VARCHAR(20) NOT NULL DEFAULT 'UPCOMING',
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    CONSTRAINT fk_bookings_passenger
        FOREIGN KEY (passenger_id) REFERENCES passengers (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_bookings_flight
        FOREIGN KEY (flight_id) REFERENCES flights (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_bookings_timestamps CHECK (updated_at >= created_at),
    CONSTRAINT chk_bookings_booking_status
        CHECK (booking_status IN ('CONFIRMED', 'PENDING', 'CANCELLED', 'COMPLETED')),
    CONSTRAINT chk_bookings_travel_status
        CHECK (travel_status IN ('UPCOMING', 'CHECKED_IN', 'BOARDED', 'COMPLETED'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_passenger ON bookings (passenger_id);
CREATE INDEX IF NOT EXISTS idx_bookings_flight ON bookings (flight_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_bookings_active_seat_per_flight
    ON bookings (flight_id, seat_number)
    WHERE booking_status <> 'CANCELLED';

CREATE TABLE IF NOT EXISTS gates (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    airport_id VARCHAR(32) NOT NULL,
    terminal VARCHAR(40) NOT NULL,
    gate_code VARCHAR(8) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'AVAILABLE',
    assigned_flight_id VARCHAR(32),
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    CONSTRAINT uq_gates_airport_code UNIQUE (airport_id, gate_code),
    CONSTRAINT fk_gates_airport
        FOREIGN KEY (airport_id) REFERENCES airports (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_gates_assigned_flight
        FOREIGN KEY (assigned_flight_id) REFERENCES flights (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_gates_timestamps CHECK (updated_at >= created_at),
    CONSTRAINT chk_gates_status
        CHECK (status IN ('AVAILABLE', 'OCCUPIED', 'BOARDING', 'MAINTENANCE', 'CLOSED'))
);
CREATE INDEX IF NOT EXISTS idx_gates_airport ON gates (airport_id);
CREATE INDEX IF NOT EXISTS idx_gates_assigned_flight ON gates (assigned_flight_id);

CREATE TABLE IF NOT EXISTS baggage (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    tag_number VARCHAR(16) NOT NULL UNIQUE,
    booking_id VARCHAR(32) NOT NULL,
    passenger_id VARCHAR(32) NOT NULL,
    flight_id VARCHAR(32) NOT NULL,
    weight_kg NUMERIC(5, 1) NOT NULL,
    baggage_type VARCHAR(20) NOT NULL DEFAULT 'CHECKED',
    status VARCHAR(20) NOT NULL DEFAULT 'CHECKED_IN',
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    CONSTRAINT fk_baggage_booking
        FOREIGN KEY (booking_id) REFERENCES bookings (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_baggage_passenger
        FOREIGN KEY (passenger_id) REFERENCES passengers (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_baggage_flight
        FOREIGN KEY (flight_id) REFERENCES flights (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_baggage_weight CHECK (weight_kg >= 0.1 AND weight_kg <= 100.0),
    CONSTRAINT chk_baggage_timestamps CHECK (updated_at >= created_at),
    CONSTRAINT chk_baggage_type
        CHECK (baggage_type IN ('CHECKED', 'CABIN', 'SPECIAL', 'OVERSIZED')),
    CONSTRAINT chk_baggage_status
        CHECK (status IN ('CHECKED_IN', 'SCREENED', 'LOADED', 'IN_TRANSIT', 'ARRIVED', 'CLAIMED', 'DELAYED', 'LOST'))
);
CREATE INDEX IF NOT EXISTS idx_baggage_booking ON baggage (booking_id);
CREATE INDEX IF NOT EXISTS idx_baggage_passenger ON baggage (passenger_id);
CREATE INDEX IF NOT EXISTS idx_baggage_flight ON baggage (flight_id);

CREATE TABLE IF NOT EXISTS crew (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    employee_code VARCHAR(20) NOT NULL UNIQUE,
    full_name VARCHAR(120) NOT NULL,
    role VARCHAR(24) NOT NULL,
    base_airport_id VARCHAR(32) NOT NULL,
    assigned_flight_id VARCHAR(32),
    email VARCHAR(120) NOT NULL UNIQUE,
    phone_number VARCHAR(24) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    CONSTRAINT fk_crew_base_airport
        FOREIGN KEY (base_airport_id) REFERENCES airports (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_crew_assigned_flight
        FOREIGN KEY (assigned_flight_id) REFERENCES flights (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_crew_timestamps CHECK (updated_at >= created_at),
    CONSTRAINT chk_crew_role
        CHECK (role IN ('CAPTAIN', 'FIRST_OFFICER', 'PURSER', 'FLIGHT_ATTENDANT', 'FLIGHT_ENGINEER', 'GROUND_CREW')),
    CONSTRAINT chk_crew_status
        CHECK (status IN ('ACTIVE', 'ON_DUTY', 'STANDBY', 'OFF_DUTY', 'ON_LEAVE'))
);
CREATE INDEX IF NOT EXISTS idx_crew_base_airport ON crew (base_airport_id);
CREATE INDEX IF NOT EXISTS idx_crew_assigned_flight ON crew (assigned_flight_id);

CREATE TABLE IF NOT EXISTS disruptions (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    disruption_type VARCHAR(24) NOT NULL,
    severity VARCHAR(16) NOT NULL,
    root_cause VARCHAR(160) NOT NULL,
    description TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'DETECTED',
    reported_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    flight_number VARCHAR(16),
    origin_airport_id VARCHAR(32),
    destination_airport_id VARCHAR(32),
    delay_duration_minutes INTEGER,
    detection_reason TEXT,
    detection_rule_code VARCHAR(40),
    detected_by_engine BOOLEAN NOT NULL DEFAULT 0,
    CONSTRAINT chk_disruptions_timestamps CHECK (updated_at >= reported_at),
    CONSTRAINT chk_disruptions_type
        CHECK (disruption_type IN ('WEATHER', 'TECHNICAL', 'SECURITY', 'RUNWAY', 'AIR_TRAFFIC', 'OTHER')),
    CONSTRAINT chk_disruptions_severity
        CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    CONSTRAINT chk_disruptions_status
        CHECK (status IN ('DETECTED', 'INVESTIGATING', 'ACTIVE', 'RESOLVED'))
);

CREATE TABLE IF NOT EXISTS disruption_flights (
    disruption_id VARCHAR(32) NOT NULL,
    flight_id VARCHAR(32) NOT NULL,
    PRIMARY KEY (disruption_id, flight_id),
    CONSTRAINT fk_disruption_flights_disruption
        FOREIGN KEY (disruption_id) REFERENCES disruptions (id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_disruption_flights_flight
        FOREIGN KEY (flight_id) REFERENCES flights (id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_disruption_flights_flight ON disruption_flights (flight_id);

CREATE TABLE IF NOT EXISTS recovery_plans (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    disruption_id VARCHAR(32) NOT NULL,
    recovery_strategy VARCHAR(160) NOT NULL,
    action_description TEXT NOT NULL,
    assigned_team VARCHAR(120) NOT NULL,
    priority VARCHAR(16) NOT NULL DEFAULT 'MEDIUM',
    estimated_recovery_time VARCHAR(40) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING',
    created_at DATETIME NOT NULL,
    completed_at DATETIME,
    CONSTRAINT fk_recovery_plans_disruption
        FOREIGN KEY (disruption_id) REFERENCES disruptions (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT chk_recovery_plans_timestamps
        CHECK (completed_at IS NULL OR completed_at >= created_at),
    CONSTRAINT chk_recovery_plans_priority
        CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    CONSTRAINT chk_recovery_plans_status
        CHECK (status IN ('PENDING', 'IN_PROGRESS', 'COMPLETED'))
);
CREATE INDEX IF NOT EXISTS idx_recovery_plans_disruption ON recovery_plans (disruption_id);

CREATE TABLE IF NOT EXISTS operational_history (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    disruption_id VARCHAR(32) NOT NULL,
    flight_id VARCHAR(32) NOT NULL,
    event_description TEXT NOT NULL,
    action_taken TEXT NOT NULL,
    previous_status VARCHAR(40),
    new_status VARCHAR(40) NOT NULL,
    timestamp DATETIME NOT NULL,
    CONSTRAINT fk_operational_history_disruption
        FOREIGN KEY (disruption_id) REFERENCES disruptions (id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_operational_history_flight
        FOREIGN KEY (flight_id) REFERENCES flights (id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_operational_history_disruption ON operational_history (disruption_id);
CREATE INDEX IF NOT EXISTS idx_operational_history_flight ON operational_history (flight_id);

CREATE TABLE IF NOT EXISTS detection_thresholds (
    id INTEGER NOT NULL PRIMARY KEY,
    delay_threshold_minutes INTEGER NOT NULL DEFAULT 15,
    significant_delay_threshold_minutes INTEGER NOT NULL DEFAULT 30,
    major_delay_threshold_minutes INTEGER NOT NULL DEFAULT 60,
    updated_at DATETIME NOT NULL,
    CONSTRAINT chk_detection_thresholds_order
        CHECK (
            delay_threshold_minutes >= 1
            AND significant_delay_threshold_minutes > delay_threshold_minutes
            AND major_delay_threshold_minutes > significant_delay_threshold_minutes
        )
);

CREATE TABLE IF NOT EXISTS detection_history (
    id VARCHAR(64) NOT NULL PRIMARY KEY,
    rule_code VARCHAR(40) NOT NULL,
    rule_label VARCHAR(80) NOT NULL,
    flight_id VARCHAR(32) NOT NULL,
    flight_number VARCHAR(16) NOT NULL,
    disruption_id VARCHAR(32) NOT NULL,
    action VARCHAR(32) NOT NULL,
    detection_reason TEXT NOT NULL,
    delay_minutes INTEGER NOT NULL DEFAULT 0,
    timestamp DATETIME NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_detection_history_flight_id ON detection_history (flight_id);
CREATE INDEX IF NOT EXISTS idx_detection_history_disruption_id ON detection_history (disruption_id);

CREATE TABLE IF NOT EXISTS notifications (
    id VARCHAR(40) NOT NULL PRIMARY KEY,
    title VARCHAR(160) NOT NULL,
    message TEXT NOT NULL,
    severity VARCHAR(16) NOT NULL DEFAULT 'INFO',
    category VARCHAR(20) NOT NULL DEFAULT 'SYSTEM',
    status VARCHAR(20) NOT NULL DEFAULT 'UNREAD',
    related_entity_type VARCHAR(40),
    related_entity_id VARCHAR(40),
    created_at DATETIME NOT NULL,
    read_at DATETIME,
    CONSTRAINT chk_notifications_severity
        CHECK (severity IN ('INFO', 'WARNING', 'HIGH', 'CRITICAL')),
    CONSTRAINT chk_notifications_category
        CHECK (category IN ('DISRUPTION', 'SIMULATION', 'AGENT', 'RECOVERY', 'SYSTEM')),
    CONSTRAINT chk_notifications_status
        CHECK (status IN ('UNREAD', 'READ', 'ACKNOWLEDGED'))
);
CREATE INDEX IF NOT EXISTS idx_notifications_status_created ON notifications (status, created_at);
CREATE INDEX IF NOT EXISTS idx_notifications_related ON notifications (related_entity_type, related_entity_id);

CREATE TABLE IF NOT EXISTS users (
    id VARCHAR(36) NOT NULL PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    email VARCHAR(120) NOT NULL UNIQUE,
    password_hash VARCHAR(255) NOT NULL,
    role VARCHAR(16) NOT NULL DEFAULT 'VIEWER',
    is_active BOOLEAN NOT NULL DEFAULT 1,
    token_version INTEGER NOT NULL DEFAULT 1,
    last_login_at DATETIME,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    CONSTRAINT chk_users_role CHECK (role IN ('ADMIN', 'OPERATOR', 'VIEWER'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_email ON users (email);

CREATE TABLE IF NOT EXISTS revoked_tokens (
    jti VARCHAR(64) NOT NULL PRIMARY KEY,
    user_id VARCHAR(36) NOT NULL,
    expires_at DATETIME NOT NULL,
    revoked_at DATETIME NOT NULL,
    CONSTRAINT fk_revoked_tokens_user
        FOREIGN KEY (user_id) REFERENCES users (id)
        ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_revoked_tokens_user_id ON revoked_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_revoked_tokens_expires_at ON revoked_tokens (expires_at);

CREATE TABLE IF NOT EXISTS whatsapp_messages (
    id VARCHAR(32) NOT NULL PRIMARY KEY,
    event_type VARCHAR(40) NOT NULL,
    passenger_id VARCHAR(32),
    passenger_name VARCHAR(120) NOT NULL,
    booking_id VARCHAR(32),
    booking_reference VARCHAR(12),
    flight_id VARCHAR(32),
    flight_number VARCHAR(16),
    to_phone VARCHAR(24) NOT NULL,
    message_body TEXT NOT NULL,
    provider VARCHAR(32) NOT NULL,
    mode VARCHAR(16) NOT NULL,
    twilio_message_sid VARCHAR(64),
    delivery_status VARCHAR(32) NOT NULL,
    error_message TEXT,
    included_link TEXT,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    CONSTRAINT fk_wa_messages_passenger
        FOREIGN KEY (passenger_id) REFERENCES passengers (id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT fk_wa_messages_booking
        FOREIGN KEY (booking_id) REFERENCES bookings (id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT fk_wa_messages_flight
        FOREIGN KEY (flight_id) REFERENCES flights (id)
        ON UPDATE CASCADE ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_wa_messages_booking ON whatsapp_messages (booking_id);
CREATE INDEX IF NOT EXISTS idx_wa_messages_created ON whatsapp_messages (created_at);

CREATE TABLE IF NOT EXISTS passenger_tokens (
    jti VARCHAR(32) NOT NULL PRIMARY KEY,
    purpose VARCHAR(16) NOT NULL,
    booking_id VARCHAR(32) NOT NULL,
    passenger_id VARCHAR(32) NOT NULL,
    flight_id VARCHAR(32) NOT NULL,
    booking_reference VARCHAR(12) NOT NULL,
    token_preview VARCHAR(40) NOT NULL,
    created_at DATETIME NOT NULL,
    expires_at DATETIME NOT NULL,
    used_at DATETIME,
    used_action VARCHAR(32),
    rebooked_to_flight_id VARCHAR(32),
    CONSTRAINT fk_passenger_tokens_booking
        FOREIGN KEY (booking_id) REFERENCES bookings (id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_passenger_tokens_passenger
        FOREIGN KEY (passenger_id) REFERENCES passengers (id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_passenger_tokens_flight
        FOREIGN KEY (flight_id) REFERENCES flights (id)
        ON UPDATE CASCADE ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_passenger_tokens_booking ON passenger_tokens (booking_id);
CREATE INDEX IF NOT EXISTS idx_passenger_tokens_purpose ON passenger_tokens (purpose);
