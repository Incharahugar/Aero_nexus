"""Database initialization, migration, integrity, and airport verification tests.

Uses Python standard library unittest + sqlite3 so it runs in environments
without external Python packages installed:
    python3 -m unittest backend/scripts/test_airport_db.py -v
"""

from __future__ import annotations

import sqlite3
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from init_db import (  # noqa: E402
    DatabaseInitError,
    initialize_and_verify,
    resolve_database_target,
)


class TestAeroNexusAirportDatabase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp_dir = tempfile.TemporaryDirectory()
        self.db_path = Path(self.tmp_dir.name) / "test_aeronexus.db"
        self.db_url = f"sqlite:///{self.db_path.as_posix()}"

    def tearDown(self) -> None:
        self.tmp_dir.cleanup()

    def test_initial_migration_and_seed_creates_all_six_airports(self) -> None:
        result = initialize_and_verify(override_url=self.db_url)
        self.assertTrue(result["ok"])
        self.assertEqual(result["seeded"]["airports"], 6)
        self.assertEqual(result["seeded"]["flights"], 9)
        self.assertEqual(len(result["migrations"]["appliedNow"]), 1)

        ver = result["verification"]
        self.assertTrue(ver["integrityOk"])
        self.assertEqual(ver["foreignKeyViolations"], 0)
        self.assertEqual(ver["missingTables"], [])
        self.assertEqual(ver["missingRequiredAirports"], [])
        self.assertEqual(ver["counts"]["airports"], 6)
        self.assertEqual(ver["counts"]["flights"], 9)
        self.assertEqual(ver["counts"]["gates"], 6)
        self.assertEqual(ver["counts"]["baggage"], 6)
        self.assertEqual(ver["counts"]["crew"], 6)
        self.assertEqual(ver["counts"]["disruptions"], 4)

        by_code = {a["iataCode"]: a for a in ver["airports"]}
        expected = {
            "JFK": ("John F. Kennedy International Airport", "New York", "United States"),
            "LHR": ("London Heathrow Airport", "London", "United Kingdom"),
            "FRA": ("Frankfurt Airport", "Frankfurt", "Germany"),
            "DXB": ("Dubai International Airport", "Dubai", "United Arab Emirates"),
            "SIN": ("Singapore Changi Airport", "Singapore", "Singapore"),
            "HND": ("Tokyo Haneda Airport", "Tokyo", "Japan"),
        }
        for code, (name, city, country) in expected.items():
            self.assertIn(code, by_code)
            self.assertEqual(by_code[code]["name"], name)
            self.assertEqual(by_code[code]["city"], city)
            self.assertEqual(by_code[code]["country"], country)
            self.assertIn(by_code[code]["healthStatus"], {"NORMAL", "DELAYED", "DISRUPTED", "CRITICAL"})
            self.assertGreater(by_code[code]["linkedFlights"], 0)

    def test_rerun_is_idempotent_and_preserves_custom_records(self) -> None:
        first = initialize_and_verify(override_url=self.db_url)
        self.assertEqual(first["seeded"]["airports"], 6)

        conn = sqlite3.connect(str(self.db_path))
        conn.execute("PRAGMA foreign_keys = ON")
        conn.execute(
            "INSERT INTO airports (id, name, iata_code, city, country) VALUES (?, ?, ?, ?, ?)",
            ("APT-CDG-999", "Paris Charles de Gaulle Airport", "CDG", "Paris", "France"),
        )
        conn.commit()
        conn.close()

        second = initialize_and_verify(override_url=self.db_url)
        self.assertEqual(len(second["migrations"]["appliedNow"]), 0)
        self.assertEqual(len(second["migrations"]["alreadyApplied"]), 1)
        self.assertEqual(second["seeded"]["airports"], 0)
        self.assertEqual(second["seeded"]["flights"], 0)
        self.assertEqual(second["verification"]["counts"]["airports"], 7)

        codes = {a["iataCode"] for a in second["verification"]["airports"]}
        self.assertIn("CDG", codes)

    def test_constraints_block_duplicate_iata_and_referenced_delete(self) -> None:
        initialize_and_verify(override_url=self.db_url)
        conn = sqlite3.connect(str(self.db_path))
        conn.execute("PRAGMA foreign_keys = ON")
        try:
            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute(
                    "INSERT INTO airports (id, name, iata_code, city, country) VALUES (?, ?, ?, ?, ?)",
                    ("APT-DUP-001", "Duplicate JFK", "JFK", "New York", "United States"),
                )
            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute("DELETE FROM airports WHERE id = 'APT-JFK-001'")
            with self.assertRaises(sqlite3.IntegrityError):
                conn.execute(
                    """INSERT INTO flights (
                        id, flight_number, origin_airport_id, destination_airport_id,
                        scheduled_departure_time, estimated_departure_time,
                        scheduled_arrival_time, estimated_arrival_time, status
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        "FLT-BAD-SAME",
                        "AN999",
                        "APT-JFK-001",
                        "APT-JFK-001",
                        "2026-12-22T10:00:00.000Z",
                        "2026-12-22T10:00:00.000Z",
                        "2026-12-22T12:00:00.000Z",
                        "2026-12-22T12:00:00.000Z",
                        "SCHEDULED",
                    ),
                )
        finally:
            conn.close()

    def test_invalid_database_urls_and_redaction(self) -> None:
        with self.assertRaises(DatabaseInitError):
            resolve_database_target("mysql://user:secret@localhost:3306/aeronexus")
        with self.assertRaises(DatabaseInitError):
            resolve_database_target("sqlite:///:memory:")
        engine, path, safe_target = resolve_database_target(
            "postgresql://admin:super_secret_pw@db.internal:5432/aeronexus"
        )
        self.assertEqual(engine, "postgresql")
        self.assertIsNone(path)
        self.assertNotIn("super_secret_pw", safe_target)
        self.assertNotIn("admin", safe_target)

    def test_verify_only_fails_cleanly_on_missing_database(self) -> None:
        missing = Path(self.tmp_dir.name) / "does_not_exist.db"
        with self.assertRaises(DatabaseInitError):
            initialize_and_verify(verify_only=True, override_url=f"sqlite:///{missing.as_posix()}")


if __name__ == "__main__":
    unittest.main()
