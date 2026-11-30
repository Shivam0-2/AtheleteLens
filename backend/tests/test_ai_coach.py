from __future__ import annotations

import tempfile
import unittest
import uuid
from datetime import UTC, datetime
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.core.auth import get_current_user
from app.core.config import Settings, get_settings
from app.db.migrations import upgrade_database
from app.db.session import create_database_engine, create_session_factory, database_url_for, get_db_session
from app.main import app
from app.models import AssessmentORM, AthleteProfileORM, CoachConversationORM, CoachMessageORM, UserORM
from app.services.ai_provider import AIProviderError, AIProviderRateLimitError, AIProviderTimeoutError
from app.services.groq_provider import GROQ_CHAT_COMPLETIONS_URL, GroqChatProvider, get_ai_provider


class FakeProvider:
    def __init__(self, response: str = "Use gradual, pain-free practice.", error: Exception | None = None) -> None:
        self.response = response
        self.error = error
        self.system_prompt = ""
        self.messages: list[dict[str, str]] = []

    def generate(self, *, system_prompt: str, messages: list[dict[str, str]]) -> str:
        self.system_prompt = system_prompt
        self.messages = messages
        if self.error:
            raise self.error
        return self.response


class AICoachApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.settings = Settings(
            pose_model_path=Path(self.temp_dir.name) / "pose.task",
            max_upload_size_bytes=1024,
            assessment_database_path=Path(self.temp_dir.name) / "coach.sqlite3",
            session_cookie_secure=False,
            coach_context_assessment_limit=10,
            coach_provider_history_messages=20,
        )
        self.database_url = database_url_for(self.settings)
        upgrade_database(self.database_url)
        self.engine = create_database_engine(self.database_url)
        self.addCleanup(self.engine.dispose)
        self.factory = create_session_factory(self.engine)
        self.athlete = self._add_user("coach-athlete@example.test", "athlete")
        self.other = self._add_user("other-athlete@example.test", "athlete")
        self.admin = self._add_user("coach-admin@example.test", "admin")
        self.provider = FakeProvider()
        self.current_user = self.athlete

        def db_override():
            with self.factory() as session:
                yield session

        app.dependency_overrides[get_db_session] = db_override
        app.dependency_overrides[get_current_user] = lambda: self.current_user
        app.dependency_overrides[get_settings] = lambda: self.settings
        app.dependency_overrides[get_ai_provider] = lambda: self.provider
        self.addCleanup(app.dependency_overrides.clear)
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def _add_user(self, email: str, role: str) -> UserORM:
        with self.factory() as session:
            user = UserORM(email=email, role=role, is_active=True, email_verified_at=datetime.now(UTC))
            session.add(user)
            session.commit()
            session.refresh(user)
            return user

    def _assessment(self, user: UserORM) -> uuid.UUID:
        with self.factory() as session:
            row = AssessmentORM(
                athlete_id=user.id.hex,
                user_id=user.id,
                exercise_type="push_up",
                submitted_at=datetime.now(UTC),
                response_json={
                    "exercise_type": "push_up", "detected_repetitions": 4,
                    "average_elbow_angle_degrees": 112.0,
                    "pose_detection_percentage": 96.0,
                    "input_filename": "private-name.mp4",
                },
                configuration_json={"detector": {"example": True}},
            )
            session.add(row)
            session.commit()
            return row.assessment_id

    def test_create_contextual_conversation_and_send_persisted_messages(self) -> None:
        assessment_id = self._assessment(self.athlete)
        with self.factory() as session:
            session.add(AthleteProfileORM(
                user_id=self.athlete.id, full_name="Test Athlete", primary_sport="Soccer",
                fitness_goals=["Improve consistency"], height_cm=180,
            ))
            session.commit()

        created = self.client.post("/api/v1/coach/conversations", json={"assessment_id": assessment_id.hex})
        self.assertEqual(created.status_code, 201, created.text)
        conversation_id = created.json()["conversation_id"]
        self.assertEqual(created.json()["assessment_id"], assessment_id.hex)

        sent = self.client.post(
            f"/api/v1/coach/conversations/{conversation_id}/messages",
            json={"content": "What does my recorded result say?"},
        )
        self.assertEqual(sent.status_code, 200, sent.text)
        self.assertEqual(sent.json()["assistant_message"]["content"], self.provider.response)
        self.assertIn('"detected_repetitions":4', self.provider.system_prompt)
        self.assertIn('"primary_sport":"Soccer"', self.provider.system_prompt)
        self.assertNotIn("private-name.mp4", self.provider.system_prompt)
        self.assertNotIn("180", self.provider.system_prompt)
        self.assertEqual([item["role"] for item in self.provider.messages], ["user"])

        history = self.client.get("/api/v1/coach/conversations")
        detail = self.client.get(f"/api/v1/coach/conversations/{conversation_id}")
        self.assertEqual(history.status_code, 200)
        self.assertEqual(history.json()[0]["message_count"], 2)
        self.assertEqual(detail.status_code, 200)
        self.assertEqual([m["role"] for m in detail.json()["messages"]], ["user", "assistant"])
        with self.factory() as session:
            self.assertEqual(session.scalar(select(CoachMessageORM).where(
                CoachMessageORM.conversation_id == uuid.UUID(hex=conversation_id),
                CoachMessageORM.role == "assistant",
            )).content, self.provider.response)

    def test_assessment_and_conversation_ownership_are_enforced(self) -> None:
        foreign_assessment_id = self._assessment(self.other)
        denied_context = self.client.post(
            "/api/v1/coach/conversations", json={"assessment_id": foreign_assessment_id.hex},
        )
        self.assertEqual(denied_context.status_code, 404)

        self.current_user = self.other
        foreign_conversation = self.client.post("/api/v1/coach/conversations", json={})
        self.current_user = self.athlete
        conversation_id = foreign_conversation.json()["conversation_id"]
        self.assertEqual(self.client.get(f"/api/v1/coach/conversations/{conversation_id}").status_code, 404)
        self.assertEqual(self.client.post(
            f"/api/v1/coach/conversations/{conversation_id}/messages", json={"content": "hello"},
        ).status_code, 404)

    def test_auth_role_and_payload_limits(self) -> None:
        self.current_user = self.admin
        self.assertEqual(self.client.get("/api/v1/coach/conversations").status_code, 403)
        self.current_user = self.athlete
        self.assertEqual(self.client.post("/api/v1/coach/conversations", json={"role": "admin"}).status_code, 422)
        conversation = self.client.post("/api/v1/coach/conversations", json={}).json()
        conversation_id = conversation["conversation_id"]
        self.assertEqual(self.client.post(
            f"/api/v1/coach/conversations/{conversation_id}/messages", json={"content": "  "},
        ).status_code, 422)
        self.settings = Settings(**{**self.settings.__dict__, "coach_max_message_length": 5})
        self.assertEqual(self.client.post(
            f"/api/v1/coach/conversations/{conversation_id}/messages", json={"content": "123456"},
        ).status_code, 422)

    def test_unauthenticated_requests_are_rejected(self) -> None:
        app.dependency_overrides.pop(get_current_user, None)
        anonymous = TestClient(app)
        self.addCleanup(anonymous.close)
        self.assertEqual(anonymous.get("/api/v1/coach/conversations").status_code, 401)

    def test_missing_provider_and_provider_failures_are_safe(self) -> None:
        conversation_id = self.client.post("/api/v1/coach/conversations", json={}).json()["conversation_id"]
        app.dependency_overrides[get_ai_provider] = lambda: None
        missing = self.client.post(f"/api/v1/coach/conversations/{conversation_id}/messages", json={"content": "hello"})
        self.assertEqual(missing.status_code, 503)
        self.assertNotIn("sk-", missing.text)

        for error, expected_status in (
            (AIProviderRateLimitError(), 429),
            (AIProviderTimeoutError(), 504),
            (AIProviderError("provider secret payload"), 502),
        ):
            app.dependency_overrides[get_ai_provider] = lambda error=error: FakeProvider(error=error)
            response = self.client.post(
                f"/api/v1/coach/conversations/{conversation_id}/messages", json={"content": "hello"},
            )
            self.assertEqual(response.status_code, expected_status)
            self.assertNotIn("provider secret payload", response.text)
        with self.factory() as session:
            self.assertEqual(session.scalar(select(CoachMessageORM).where(
                CoachMessageORM.conversation_id == uuid.UUID(hex=conversation_id),
            )), None)


class GroqProviderTests(unittest.TestCase):
    @patch("app.services.groq_provider.httpx.post")
    def test_sends_official_chat_completion_payload_without_exposing_credentials(self, post) -> None:
        post.return_value.status_code = 200
        post.return_value.json.return_value = {"choices": [{"message": {"content": " grounded reply "}}]}
        provider = GroqChatProvider("secret-test-key", "configured-model", timeout_seconds=7)
        reply = provider.generate(system_prompt="grounding", messages=[{"role": "user", "content": "question"}])
        self.assertEqual(reply, "grounded reply")
        call = post.call_args
        self.assertEqual(call.args[0], GROQ_CHAT_COMPLETIONS_URL)
        self.assertEqual(call.kwargs["headers"]["Authorization"], "Bearer secret-test-key")
        self.assertEqual(call.kwargs["json"], {
            "model": "configured-model",
            "messages": [
                {"role": "system", "content": "grounding"},
                {"role": "user", "content": "question"},
            ],
            "stream": False,
            "max_completion_tokens": 1200,
        })
        self.assertEqual(call.kwargs["timeout"], 7)

    @patch("app.services.groq_provider.httpx.post")
    def test_provider_maps_rate_limit_and_timeout(self, post) -> None:
        post.return_value.status_code = 429
        with self.assertRaises(AIProviderRateLimitError):
            GroqChatProvider("secret", "model").generate(system_prompt="safe", messages=[])
        import httpx
        post.side_effect = httpx.TimeoutException("sensitive transport detail")
        with self.assertRaises(AIProviderTimeoutError):
            GroqChatProvider("secret", "model").generate(system_prompt="safe", messages=[])


if __name__ == "__main__":
    unittest.main()
