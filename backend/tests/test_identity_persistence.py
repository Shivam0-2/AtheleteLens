from __future__ import annotations

import json
import sqlite3
import tempfile
import unittest
import uuid
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path

from alembic import command
from alembic.config import Config
from sqlalchemy import inspect, select
from sqlalchemy.exc import IntegrityError

from app.core.config import Settings
from app.db.migrations import upgrade_database
from app.db.session import create_database_engine, create_session_factory, database_url_for
from app.models import AssessmentORM, AthleteProfileORM, OTPChallengeORM, UserORM, UserSessionORM


class IdentityPersistenceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.db_path = Path(self.temp_dir.name) / "identity.sqlite3"
        self.database_url = database_url_for(Settings(Path("pose.task"), 1024, assessment_database_path=self.db_path))
        upgrade_database(self.database_url)
        self.engine = create_database_engine(self.database_url)
        self.addCleanup(self.engine.dispose)
        self.session_factory = create_session_factory(self.engine)

    def test_user_email_is_normalized_unique_and_defaults_to_athlete(self) -> None:
        with self.session_factory() as session:
            user = UserORM(email="  Athlete@Example.COM ")
            session.add(user)
            session.commit()
            session.refresh(user)
            self.assertEqual(user.email, "athlete@example.com")
            self.assertEqual(user.role, "athlete")
            self.assertTrue(user.is_active)
            self.assertIsNotNone(user.created_at)
            self.assertIsNotNone(user.updated_at)

            session.add(UserORM(email="ATHLETE@example.com"))
            with self.assertRaises(IntegrityError):
                session.commit()
            session.rollback()

    def test_athlete_profile_is_one_to_one_and_optional_fields_are_nullable(self) -> None:
        with self.session_factory() as session:
            user = UserORM(email="profile@example.com")
            profile = AthleteProfileORM(full_name="Example Athlete")
            user.profile = profile
            session.add(user)
            session.commit()
            session.refresh(user)
            self.assertEqual(user.profile.full_name, "Example Athlete")
            self.assertEqual(profile.user_id, user.id)
            for field in (
                "date_of_birth", "gender", "height_cm", "weight_kg", "dominant_hand",
                "fitness_experience_level", "primary_sport", "secondary_sport",
                "playing_position", "years_of_experience", "training_frequency",
                "fitness_goals", "profile_photo_url",
            ):
                self.assertIsNone(getattr(profile, field), field)

            session.add(AthleteProfileORM(user_id=user.id, full_name="Duplicate profile"))
            with self.assertRaises(IntegrityError):
                session.commit()
            session.rollback()

    def test_otp_challenge_persists_digest_and_expiry_controls(self) -> None:
        now = datetime.now(UTC)
        challenge = OTPChallengeORM(
            email=" OTP@Example.com ", purpose="registration", otp_digest="a" * 64,
            expires_at=now + timedelta(minutes=5), attempts=1, max_attempts=5,
            resend_available_at=now + timedelta(seconds=60), created_at=now,
        )
        with self.session_factory() as session:
            session.add(challenge)
            session.commit()
            loaded = session.get(OTPChallengeORM, challenge.id)
            self.assertEqual(loaded.email, "otp@example.com")
            self.assertEqual(loaded.otp_digest, "a" * 64)
            self.assertEqual(loaded.purpose, "registration")
            self.assertEqual(loaded.attempts, 1)
            self.assertEqual(loaded.max_attempts, 5)
            self.assertIsNotNone(loaded.expires_at)
            self.assertIsNotNone(loaded.resend_available_at)
            self.assertIsNone(loaded.consumed_at)

    def test_session_persists_digest_expiry_and_revocation(self) -> None:
        now = datetime.now(UTC)
        with self.session_factory() as session:
            user = UserORM(email="session@example.com")
            session.add(user)
            session.flush()
            session_record = UserSessionORM(
                user_id=user.id, session_token_digest="b" * 64,
                expires_at=now + timedelta(hours=2), created_at=now,
            )
            session.add(session_record)
            session.commit()
            session_record.revoked_at = now + timedelta(minutes=1)
            session_record.last_seen_at = now
            session.commit()
            loaded = session.get(UserSessionORM, session_record.id)
            self.assertEqual(loaded.user_id, user.id)
            self.assertEqual(loaded.session_token_digest, "b" * 64)
            self.assertIsNotNone(loaded.expires_at)
            self.assertIsNotNone(loaded.revoked_at)
            self.assertIsNotNone(loaded.last_seen_at)

    def test_assessment_can_be_owned_by_user_without_changing_legacy_identity(self) -> None:
        with self.session_factory() as session:
            user = UserORM(email="owner@example.com")
            session.add(user)
            session.flush()
            assessment = AssessmentORM(
                athlete_id="legacy-demo-label", user_id=user.id, exercise_type="push_up",
                submitted_at=datetime.now(UTC), response_json={"detected_repetitions": 3},
                configuration_json={"source": "test"},
            )
            session.add(assessment)
            session.commit()
            loaded = session.scalar(select(AssessmentORM).where(AssessmentORM.assessment_id == assessment.assessment_id))
            self.assertEqual(loaded.user_id, user.id)
            self.assertEqual(loaded.user.email, "owner@example.com")
            self.assertEqual(loaded.athlete_id, "legacy-demo-label")

    def test_migration_preserves_existing_assessment_rows_without_assigning_owner(self) -> None:
        legacy_path = Path(self.temp_dir.name) / "legacy.sqlite3"
        assessment_id = uuid.uuid4().hex
        payload = {"detected_repetitions": 4}
        with closing(sqlite3.connect(legacy_path)) as connection:
            with connection:
                connection.execute("""CREATE TABLE assessments (
                    assessment_id TEXT PRIMARY KEY, athlete_id TEXT NOT NULL,
                    exercise_type TEXT NOT NULL, submitted_at TEXT NOT NULL,
                    response_json TEXT NOT NULL, configuration_json TEXT NOT NULL,
                    algorithm_version TEXT, annotated_video_id TEXT, annotated_video_url TEXT
                )""")
                connection.execute(
                    "INSERT INTO assessments VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                    (assessment_id, "demo-athlete", "push_up", "2026-11-21T10:00:00+00:00",
                     json.dumps(payload), json.dumps({"legacy": True}), None, None, None),
                )

        legacy_url = database_url_for(Settings(Path("pose.task"), 1024, assessment_database_path=legacy_path))
        upgrade_database(legacy_url)
        with closing(sqlite3.connect(legacy_path)) as connection:
            connection.row_factory = sqlite3.Row
            row = connection.execute("SELECT * FROM assessments WHERE assessment_id = ?", (assessment_id,)).fetchone()
            self.assertEqual(row["athlete_id"], "demo-athlete")
            self.assertIsNone(row["user_id"])
            self.assertEqual(json.loads(row["response_json"]), payload)
            self.assertEqual(json.loads(row["configuration_json"]), {"legacy": True})
            tables = {item[0] for item in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            self.assertTrue({"users", "athlete_profiles", "otp_challenges", "user_sessions"}.issubset(tables))

    def test_downgrade_removes_new_schema_and_keeps_assessment_rows(self) -> None:
        with self.session_factory() as session:
            user = UserORM(email="downgrade@example.com")
            session.add(user)
            session.flush()
            assessment = AssessmentORM(
                athlete_id="kept-demo-record", user_id=user.id, exercise_type="curl_up",
                submitted_at=datetime.now(UTC), response_json={"accepted_attempt_count": 2},
                configuration_json={},
            )
            session.add(assessment)
            session.commit()
            assessment_id = assessment.assessment_id.hex

        backend_root = Path(__file__).resolve().parents[1]
        config = Config(str(backend_root / "alembic.ini"))
        config.attributes["database_url"] = self.database_url
        command.downgrade(config, "20261121_01")

        with closing(sqlite3.connect(self.db_path)) as connection:
            tables = {item[0] for item in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
            self.assertFalse({"users", "athlete_profiles", "otp_challenges", "user_sessions"} & tables)
            columns = {item[1] for item in connection.execute("PRAGMA table_info(assessments)")}
            self.assertNotIn("user_id", columns)
            self.assertEqual(connection.execute(
                "SELECT athlete_id FROM assessments WHERE assessment_id = ?", (assessment_id,),
            ).fetchone()[0], "kept-demo-record")

    def test_sqlalchemy_model_metadata_contains_new_tables_and_ownership_fk(self) -> None:
        metadata = inspect(self.engine)
        self.assertTrue({"users", "athlete_profiles", "otp_challenges", "user_sessions"}.issubset(metadata.get_table_names()))
        foreign_keys = metadata.get_foreign_keys("assessments")
        self.assertTrue(any(item["referred_table"] == "users" and item["constrained_columns"] == ["user_id"] for item in foreign_keys))


if __name__ == "__main__":
    unittest.main()
