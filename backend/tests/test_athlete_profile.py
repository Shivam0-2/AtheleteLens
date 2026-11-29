from __future__ import annotations

import tempfile
import unittest
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.api.v1.auth import get_otp_sender
from app.core.auth import get_auth_settings
from app.core.config import Settings
from app.db.migrations import upgrade_database
from app.db.session import create_database_engine, create_session_factory, database_url_for, get_db_session
from app.main import app
from app.models import AthleteProfileORM, UserORM


class FakeSender:
    def __init__(self) -> None:
        self.codes: dict[str, str] = {}

    def send_otp(self, email: str, code: str, expires_in_minutes: int) -> None:
        self.codes[email] = code


class AthleteProfileApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.settings = Settings(
            pose_model_path=Path(self.temp_dir.name) / "pose.task",
            max_upload_size_bytes=1024,
            assessment_database_path=Path(self.temp_dir.name) / "profiles.sqlite3",
            otp_hmac_secret="profile-test-hmac-secret-at-least-32-bytes-long",
            brevo_api_key="fake-test-key",
            brevo_sender_email="athletelens@example.com",
            session_cookie_secure=False,
            cors_origins=("http://testserver",),
        )
        self.database_url = database_url_for(self.settings)
        upgrade_database(self.database_url)
        self.engine = create_database_engine(self.database_url)
        self.addCleanup(self.engine.dispose)
        self.session_factory = create_session_factory(self.engine)
        self.sender = FakeSender()

        def db_override():
            with self.session_factory() as session:
                yield session

        app.dependency_overrides[get_db_session] = db_override
        app.dependency_overrides[get_auth_settings] = lambda: self.settings
        app.dependency_overrides[get_otp_sender] = lambda: self.sender
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.athlete = self.add_user("athlete@example.com")
        self.login_as(self.athlete.email)

    def add_user(self, email: str, role: str = "athlete") -> UserORM:
        with self.session_factory() as session:
            user = UserORM(
                email=email,
                role=role,
                is_active=True,
                email_verified_at=datetime.now(UTC),
            )
            session.add(user)
            session.commit()
            session.refresh(user)
            return user

    def login_as(self, email: str) -> None:
        requested = self.client.post(
            "/api/v1/auth/otp/request",
            json={"email": email, "purpose": "login"},
        )
        self.assertEqual(requested.status_code, 202, requested.text)
        verified = self.client.post(
            "/api/v1/auth/otp/verify",
            json={
                "challenge_id": requested.json()["challenge_id"],
                "email": email,
                "purpose": "login",
                "code": self.sender.codes[email],
            },
        )
        self.assertEqual(verified.status_code, 200, verified.text)

    def profile_payload(self, **overrides: object) -> dict[str, object]:
        payload: dict[str, object] = {"full_name": "Test Athlete"}
        payload.update(overrides)
        return payload

    def test_profile_creation_and_retrieval(self) -> None:
        response = self.client.put(
            "/api/v1/athlete/profile/",
            json=self.profile_payload(
                date_of_birth="2000-04-12",
                gender="self-described",
                height_cm=178.5,
                weight_kg=72.4,
                dominant_hand="right",
                fitness_experience_level="recreational",
                primary_sport="football",
                secondary_sport="running",
                playing_position="midfielder",
                years_of_experience=8,
                training_frequency="3 sessions per week",
                fitness_goals=["Improve endurance", "Build strength"],
                profile_photo_url="https://example.test/athlete.jpg",
            ),
        )
        self.assertEqual(response.status_code, 200, response.text)
        self.assertNotIn("user_id", response.json())
        self.assertNotIn("id", response.json())
        self.assertEqual(response.json()["full_name"], "Test Athlete")
        self.assertEqual(response.json()["fitness_goals"], ["Improve endurance", "Build strength"])
        self.assertEqual(response.json()["height_cm"], "178.50")

        retrieved = self.client.get("/api/v1/athlete/profile/")
        self.assertEqual(retrieved.status_code, 200)
        self.assertEqual(retrieved.json()["primary_sport"], "football")
        self.assertEqual(retrieved.json()["profile_photo_url"], "https://example.test/athlete.jpg")

    def test_put_replaces_profile_and_clears_omitted_optional_fields(self) -> None:
        self.client.put(
            "/api/v1/athlete/profile/",
            json=self.profile_payload(height_cm=180, primary_sport="rowing"),
        )
        updated = self.client.put(
            "/api/v1/athlete/profile/",
            json=self.profile_payload(full_name="Updated Athlete"),
        )
        self.assertEqual(updated.status_code, 200)
        self.assertEqual(updated.json()["full_name"], "Updated Athlete")
        self.assertIsNone(updated.json()["height_cm"])
        self.assertIsNone(updated.json()["primary_sport"])

    def test_missing_profile_returns_404_and_zero_completion(self) -> None:
        missing = self.client.get("/api/v1/athlete/profile/")
        self.assertEqual(missing.status_code, 404)
        completion = self.client.get("/api/v1/athlete/profile/completion")
        self.assertEqual(completion.status_code, 200)
        self.assertEqual(completion.json(), {
            "completion_percentage": 0.0,
            "completed_fields": [],
            "missing_required_fields": ["full_name"],
            "missing_recommended_fields": [
                "date_of_birth", "height_cm", "weight_kg", "primary_sport",
                "fitness_experience_level",
            ],
            "is_complete": False,
        })

    def test_completion_calculation_is_transparent_and_matches_auth_me_status(self) -> None:
        first = self.client.put(
            "/api/v1/athlete/profile/",
            json=self.profile_payload(fitness_goals=["General fitness"]),
        )
        self.assertEqual(first.status_code, 200)
        completion = self.client.get("/api/v1/athlete/profile/completion").json()
        self.assertEqual(completion["completion_percentage"], 16.7)
        self.assertEqual(completion["completed_fields"], ["full_name"])
        self.assertEqual(len(completion["missing_recommended_fields"]), 5)
        self.assertTrue(completion["is_complete"])
        self.assertEqual(self.client.get("/api/v1/auth/me").json()["profile_completion_status"], "complete")

        completed = self.client.put(
            "/api/v1/athlete/profile/",
            json=self.profile_payload(
                date_of_birth="1998-01-10", height_cm=170, weight_kg=65,
                primary_sport="tennis", fitness_experience_level="recreational",
            ),
        )
        self.assertEqual(completed.status_code, 200)
        final = self.client.get("/api/v1/athlete/profile/completion").json()
        self.assertEqual(final["completion_percentage"], 100.0)
        self.assertEqual(final["missing_recommended_fields"], [])
        self.assertEqual(len(final["completed_fields"]), 6)

    def test_profile_validation_rejects_invalid_values_and_extra_identity_fields(self) -> None:
        invalid_payloads = [
            self.profile_payload(height_cm=0),
            self.profile_payload(height_cm=301),
            self.profile_payload(weight_kg=0),
            self.profile_payload(date_of_birth="2999-01-01"),
            self.profile_payload(years_of_experience=-1),
            self.profile_payload(full_name="   "),
            self.profile_payload(profile_photo_url="file:///private/profile.jpg"),
            self.profile_payload(fitness_goals=[" "]),
            self.profile_payload(user_id="attacker-controlled-id"),
            self.profile_payload(role="admin"),
        ]
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                response = self.client.put("/api/v1/athlete/profile/", json=payload)
                self.assertEqual(response.status_code, 422, response.text)

    def test_profile_access_is_derived_only_from_current_session(self) -> None:
        own = self.client.put(
            "/api/v1/athlete/profile/",
            json=self.profile_payload(full_name="First Athlete"),
        )
        self.assertEqual(own.status_code, 200)
        other = self.add_user("other@example.com")
        with self.session_factory() as session:
            session.add(AthleteProfileORM(user_id=other.id, full_name="Other Athlete"))
            session.commit()

        read = self.client.get("/api/v1/athlete/profile/")
        self.assertEqual(read.json()["full_name"], "First Athlete")
        attempt = self.client.put(
            "/api/v1/athlete/profile/",
            json=self.profile_payload(full_name="Changed", user_id=str(other.id)),
        )
        self.assertEqual(attempt.status_code, 422)
        with self.session_factory() as session:
            self.assertEqual(session.scalar(select(AthleteProfileORM).where(
                AthleteProfileORM.user_id == other.id,
            )).full_name, "Other Athlete")

    def test_unauthenticated_requests_are_rejected(self) -> None:
        anonymous = TestClient(app)
        self.addCleanup(anonymous.close)
        self.assertEqual(anonymous.get("/api/v1/athlete/profile/").status_code, 401)
        self.assertEqual(anonymous.get("/api/v1/athlete/profile/completion").status_code, 401)
        self.assertEqual(anonymous.put(
            "/api/v1/athlete/profile/", json=self.profile_payload(),
        ).status_code, 401)

    def test_admin_role_is_denied_athlete_self_service_routes(self) -> None:
        admin = self.add_user("admin@example.com", role="admin")
        admin_client = TestClient(app)
        self.addCleanup(admin_client.close)
        requested = admin_client.post(
            "/api/v1/auth/otp/request",
            json={"email": admin.email, "purpose": "login"},
        )
        verified = admin_client.post(
            "/api/v1/auth/otp/verify",
            json={
                "challenge_id": requested.json()["challenge_id"],
                "email": admin.email,
                "purpose": "login",
                "code": self.sender.codes[admin.email],
            },
        )
        self.assertEqual(verified.status_code, 200)
        self.assertEqual(admin_client.get("/api/v1/athlete/profile/completion").status_code, 403)
        self.assertEqual(admin_client.put(
            "/api/v1/athlete/profile/", json=self.profile_payload(),
        ).status_code, 403)


if __name__ == "__main__":
    unittest.main()
