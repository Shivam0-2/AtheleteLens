from __future__ import annotations

import hashlib
import tempfile
import unittest
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from app.api.v1 import admin as admin_api
from app.core.auth import get_auth_settings
from app.core.config import Settings
from app.db.migrations import upgrade_database
from app.db.session import create_database_engine, create_session_factory, database_url_for, get_db_session
from app.main import app
from app.models import AssessmentORM, AthleteProfileORM, UserORM, UserSessionORM


class AdminDashboardApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.settings = Settings(
            pose_model_path=Path(self.temp_dir.name) / "pose.task",
            max_upload_size_bytes=1024,
            assessment_database_path=Path(self.temp_dir.name) / "admin.sqlite3",
            session_cookie_secure=False,
        )
        database_url = database_url_for(self.settings)
        upgrade_database(database_url)
        self.engine = create_database_engine(database_url)
        self.addCleanup(self.engine.dispose)
        self.session_factory = create_session_factory(self.engine)

        def db_override():
            with self.session_factory() as session:
                yield session

        app.dependency_overrides[get_db_session] = db_override
        app.dependency_overrides[get_auth_settings] = lambda: self.settings
        self.addCleanup(app.dependency_overrides.clear)
        self.settings_patch = patch.object(admin_api, "get_settings", return_value=self.settings)
        self.settings_patch.start()
        self.addCleanup(self.settings_patch.stop)
        self.athlete_one = self._add_user("one@example.test", "athlete", "Avery One", "football")
        self.athlete_two = self._add_user("two@example.test", "athlete", None, None)
        self.admin = self._add_user("admin@example.test", "admin", None, None)
        self._add_assessment(self.athlete_one, "push_up", datetime(2026, 1, 2, tzinfo=UTC), 4)
        self._add_assessment(self.athlete_one, "standing_broad_jump", datetime(2026, 1, 3, tzinfo=UTC), 1)
        self._add_assessment(self.athlete_two, "curl_up", datetime(2026, 1, 1, tzinfo=UTC), 2)
        self._add_assessment(None, "vertical_jump", datetime(2025, 12, 31, tzinfo=UTC), 3)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def _add_user(self, email: str, role: str, full_name: str | None, sport: str | None) -> UserORM:
        with self.session_factory() as session:
            user = UserORM(email=email, role=role, is_active=True, email_verified_at=datetime.now(UTC))
            session.add(user)
            session.flush()
            if full_name is not None:
                session.add(AthleteProfileORM(user_id=user.id, full_name=full_name, primary_sport=sport))
            session.commit()
            session.refresh(user)
            return user

    def _add_assessment(self, user: UserORM | None, exercise: str, submitted_at: datetime, accepted: int) -> None:
        with self.session_factory() as session:
            session.add(AssessmentORM(
                assessment_id=uuid.uuid4(),
                athlete_id=str(user.id) if user else "legacy-record",
                user_id=user.id if user else None,
                exercise_type=exercise,
                submitted_at=submitted_at,
                response_json={
                    "exercise_type": exercise,
                    "processing_status": "completed",
                    "detected_repetitions": accepted,
                    "accepted_attempt_count": accepted,
                    "rejected_attempts": [],
                    "rejected_events": [],
                    "pose_detection_percentage": 98.0,
                    "measurement_coverage_percentage": 90.0,
                    "warnings": [],
                    "measurement_summary": {},
                },
                configuration_json={},
            ))
            session.commit()

    def _authenticate(self, user: UserORM, cookie: str) -> None:
        with self.session_factory() as session:
            session.add(UserSessionORM(
                user_id=user.id,
                session_token_digest=hashlib.sha256(cookie.encode("ascii")).hexdigest(),
                expires_at=datetime.now(UTC) + timedelta(hours=1),
            ))
            session.commit()
        self.client.cookies.set(self.settings.session_cookie_name, cookie)

    def test_admin_overview_uses_database_totals_and_real_recent_records(self) -> None:
        self._authenticate(self.admin, "admin-session")
        response = self.client.get("/api/v1/admin/overview")
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual(body["total_athletes"], 2)
        self.assertEqual(body["total_assessments"], 4)
        self.assertEqual({item["exercise_type"]: item["count"] for item in body["assessment_breakdown"]}["push_up"], 1)
        self.assertEqual(body["recent_assessments"][0]["exercise_type"], "standing_broad_jump")
        self.assertEqual(body["system_status"]["database"], "available")
        self.assertEqual(body["system_status"]["pose_model"], "unavailable")

    def test_athlete_directory_search_filters_pagination_and_role_boundary(self) -> None:
        self._authenticate(self.admin, "admin-directory")
        response = self.client.get("/api/v1/admin/athletes", params={"search": "Avery", "sport": "football", "page": 1, "page_size": 1})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["total"], 1)
        self.assertEqual(response.json()["items"][0]["email"], "one@example.test")
        complete = self.client.get("/api/v1/admin/athletes", params={"profile_status": "complete"})
        incomplete = self.client.get("/api/v1/admin/athletes", params={"profile_status": "incomplete"})
        self.assertEqual(complete.json()["total"], 1)
        self.assertEqual(incomplete.json()["total"], 1)
        self.assertEqual(self.client.get("/api/v1/admin/athletes", params={"page_size": 0}).status_code, 422)
        detail = self.client.get(f"/api/v1/admin/athletes/{self.athlete_one.id}")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["profile"]["full_name"], "Avery One")

        self.client.cookies.clear()
        self._authenticate(self.athlete_one, "athlete-directory")
        denied = self.client.get("/api/v1/admin/athletes")
        self.assertEqual(denied.status_code, 403)
        self.client.cookies.clear()
        self.assertEqual(self.client.get("/api/v1/admin/athletes").status_code, 401)

    def test_assessment_directory_filters_pages_and_returns_details(self) -> None:
        self._authenticate(self.admin, "admin-assessments")
        response = self.client.get("/api/v1/admin/assessments", params={"exercise_type": "push_up", "page_size": 1})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["total"], 1)
        item = response.json()["items"][0]
        self.assertEqual(item["athlete_email"], "one@example.test")
        detail = self.client.get(f"/api/v1/admin/assessments/{item['assessment_id']}")
        self.assertEqual(detail.status_code, 200)
        self.assertEqual(detail.json()["athlete_name"], "Avery One")
        self.assertEqual(detail.json()["response"]["detected_repetitions"], 4)

        oldest = self.client.get("/api/v1/admin/assessments", params={"sort": "oldest", "page": 1, "page_size": 2})
        self.assertEqual(oldest.status_code, 200)
        self.assertEqual(oldest.json()["items"][0]["exercise_type"], "vertical_jump")

