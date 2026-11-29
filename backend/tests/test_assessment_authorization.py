from __future__ import annotations

import tempfile
import unittest
import uuid
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.api.v1 import router as api_v1
from app.api.v1.auth import get_otp_sender
from app.core.auth import get_auth_settings
from app.core.config import Settings
from app.db.migrations import upgrade_database
from app.db.session import (
    create_database_engine,
    create_session_factory,
    database_url_for,
    get_db_session,
)
from app.main import app
from app.models import AssessmentORM, UserORM
from app.schemas.assessment import ExerciseAssessmentResponse, PushUpAssessmentResponse
from app.services.assessment_store import save_assessment


def sample_pushup_response() -> PushUpAssessmentResponse:
    return PushUpAssessmentResponse(
        input_filename="sample.mp4",
        video={"fps": 30, "width": 640, "height": 480},
        total_frames_processed=2,
        frames_with_detected_poses=2,
        frames_with_valid_elbow_angle=2,
        pose_detection_percentage=100,
        detected_repetitions=1,
        detector_configuration={
            "bottom_angle_deg": 90, "top_angle_deg": 160, "hysteresis_deg": 5,
            "confirmation_frames": 2, "min_repetition_duration_s": .25,
            "max_repetition_duration_s": 3, "max_measurement_gap_s": .25,
            "smoothing_window_frames": 7,
        },
        accepted_repetition_timestamps=[],
        rejected_events=[],
    )


def sample_protocol_response(exercise: str) -> ExerciseAssessmentResponse:
    return ExerciseAssessmentResponse(
        exercise_type=exercise,
        processing_status="completed",
        input_filename="sample.mp4",
        video={"fps": 30, "width": 640, "height": 480},
        total_frames_processed=1,
        frames_with_detected_poses=1,
        frames_with_valid_measurements=1,
        pose_detection_percentage=100,
        measurement_coverage_percentage=100,
        measurement_quality={},
        accepted_attempt_count=0,
        accepted_attempts=[],
        rejected_attempt_count=0,
        rejected_attempts=[],
        measurement_summary={},
        detector_configuration={},
        annotated_video_available=False,
        annotated_video_path=None,
        warnings=[],
    )


class FakeSender:
    def __init__(self) -> None:
        self.codes: dict[str, str] = {}

    def send_otp(self, email: str, code: str, expires_in_minutes: int) -> None:
        self.codes[email] = code


class AssessmentAuthorizationTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.settings = Settings(
            pose_model_path=Path(self.temp_dir.name) / "pose.task",
            max_upload_size_bytes=1024,
            assessment_database_path=Path(self.temp_dir.name) / "assessment-auth.sqlite3",
            otp_hmac_secret="assessment-auth-test-secret-at-least-32-bytes",
            brevo_api_key="test-placeholder",
            brevo_sender_email="verified@example.com",
            session_cookie_secure=False,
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
        self.settings_patch = patch.object(api_v1, "get_settings", return_value=self.settings)
        self.settings_patch.start()
        self.addCleanup(self.settings_patch.stop)

        self.athlete = self.add_user("athlete-one@example.com", "athlete")
        self.other_athlete = self.add_user("athlete-two@example.com", "athlete")
        self.admin = self.add_user("admin@example.com", "admin")
        self.client = TestClient(app)
        self.addCleanup(self.client.close)
        self.login(self.client, self.athlete.email)

    def add_user(self, email: str, role: str) -> UserORM:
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

    def login(self, client: TestClient, email: str) -> None:
        requested = client.post(
            "/api/v1/auth/otp/request",
            json={"email": email, "purpose": "login"},
        )
        self.assertEqual(requested.status_code, 202, requested.text)
        verified = client.post(
            "/api/v1/auth/otp/verify",
            json={
                "challenge_id": requested.json()["challenge_id"],
                "email": email,
                "purpose": "login",
                "code": self.sender.codes[email],
            },
        )
        self.assertEqual(verified.status_code, 200, verified.text)

    def save_for(self, user: UserORM | None, athlete_label: str) -> str:
        saved = save_assessment(
            self.database_url,
            athlete_label,
            sample_pushup_response(),
            {"source": "test"},
            user_id=user.id if user else None,
        )
        return saved.assessment_id

    def test_unauthenticated_uploads_and_forged_demo_headers_are_rejected(self) -> None:
        anonymous = TestClient(app)
        self.addCleanup(anonymous.close)
        routes = (
            ("/api/v1/assessments/pushups", {}),
            ("/api/v1/assessments/curlups", {"config_json": '{"extended_angle_deg":150,"flexed_angle_deg":100}'}),
            ("/api/v1/assessments/vertical-jumps", {}),
            ("/api/v1/assessments/broad-jumps", {}),
        )
        for route, data in routes:
            with self.subTest(route=route):
                response = anonymous.post(
                    route,
                    files={"video": ("sample.mp4", b"video", "video/mp4")},
                    data=data,
                    headers={
                        "X-Demo-User-ID": str(self.athlete.id),
                        "X-Demo-Role": "admin",
                    },
                )
                self.assertEqual(response.status_code, 401, response.text)

    def test_authenticated_submissions_ignore_forged_identity_and_preserve_response_contract(self) -> None:
        cases = (
            ("pushups", "push_up", sample_pushup_response(), {}),
            ("curlups", "curl_up", sample_protocol_response("curl_up"), {
                "config_json": '{"extended_angle_deg":150,"flexed_angle_deg":100}',
            }),
            ("vertical-jumps", "vertical_jump", sample_protocol_response("vertical_jump"), {}),
            ("broad-jumps", "standing_broad_jump", sample_protocol_response("standing_broad_jump"), {}),
        )
        created_ids: list[str] = []
        for route, exercise, result, form_data in cases:
            with self.subTest(exercise=exercise), patch.object(
                api_v1, "_handle_video_upload", return_value=result,
            ):
                response = self.client.post(
                    f"/api/v1/assessments/{route}",
                    files={"video": ("sample.mp4", b"video", "video/mp4")},
                    data=form_data,
                    headers={"X-Demo-User-ID": str(self.other_athlete.id)},
                )
            self.assertEqual(response.status_code, 200, response.text)
            body = response.json()
            self.assertEqual(body["exercise_type"], exercise)
            self.assertNotIn("user_id", body)
            if exercise == "push_up":
                self.assertEqual(body["detected_repetitions"], 1)
            assessment_id = response.headers["X-Assessment-ID"]
            created_ids.append(assessment_id)
            with self.session_factory() as session:
                row = session.get(AssessmentORM, uuid.UUID(hex=assessment_id))
                self.assertEqual(row.user_id, self.athlete.id)
                self.assertEqual(row.athlete_id, str(self.athlete.id))
        self.assertEqual(len(created_ids), 4)

    def test_athlete_history_and_detail_are_scoped_to_authenticated_user(self) -> None:
        own_id = self.save_for(self.athlete, "old-athlete-label")
        other_id = self.save_for(self.other_athlete, "other-athlete-label")
        legacy_id = self.save_for(None, "legacy-demo-athlete")

        history = self.client.get("/api/v1/assessments/history")
        self.assertEqual(history.status_code, 200)
        self.assertEqual([item["assessment_id"] for item in history.json()], [own_id])
        self.assertEqual(self.client.get(f"/api/v1/assessments/history/{own_id}").status_code, 200)
        self.assertEqual(self.client.get(f"/api/v1/assessments/history/{other_id}").status_code, 404)
        self.assertEqual(self.client.get(f"/api/v1/assessments/history/{legacy_id}").status_code, 404)
        # Forged identity headers cannot change the authenticated query scope.
        forged = self.client.get(
            "/api/v1/assessments/history",
            headers={"X-Demo-User-ID": str(self.other_athlete.id)},
        )
        self.assertEqual([item["assessment_id"] for item in forged.json()], [own_id])

    def test_admin_role_can_read_all_records_including_legacy_but_athlete_cannot(self) -> None:
        own_id = self.save_for(self.athlete, str(self.athlete.id))
        legacy_id = self.save_for(None, "legacy-demo-label")
        denied = self.client.get(
            "/api/v1/assessments/history/admin",
            headers={"X-Demo-Role": "admin"},
        )
        self.assertEqual(denied.status_code, 403)

        admin_client = TestClient(app)
        self.addCleanup(admin_client.close)
        self.login(admin_client, self.admin.email)
        admin_history = admin_client.get("/api/v1/assessments/history/admin")
        self.assertEqual(admin_history.status_code, 200)
        self.assertEqual(
            {item["assessment_id"] for item in admin_history.json()},
            {own_id, legacy_id},
        )
        self.assertEqual(
            admin_client.get(f"/api/v1/assessments/history/{legacy_id}").status_code,
            200,
        )

    def test_existing_legacy_rows_remain_unlinked_and_are_not_claimed_by_new_accounts(self) -> None:
        legacy_id = self.save_for(None, "demo-athlete")
        with self.session_factory() as session:
            legacy = session.get(AssessmentORM, uuid.UUID(hex=legacy_id))
            self.assertIsNone(legacy.user_id)
            self.assertEqual(legacy.athlete_id, "demo-athlete")
        self.assertEqual(self.client.get("/api/v1/assessments/history").json(), [])
        self.assertEqual(self.client.get("/api/v1/assessments/history/admin").status_code, 403)


if __name__ == "__main__":
    unittest.main()
