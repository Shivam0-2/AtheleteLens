from __future__ import annotations

import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from pathlib import Path
from threading import Barrier
from unittest.mock import patch
from uuid import UUID

from fastapi.testclient import TestClient
from sqlalchemy import select

from app.api.v1.auth import get_otp_sender
from app.core.auth import get_auth_settings
from app.core.config import Settings
from app.db.migrations import upgrade_database
from app.db.session import create_database_engine, create_session_factory, database_url_for, get_db_session
from app.main import app
from app.models import AthleteProfileORM, OTPChallengeORM, UserORM, UserSessionORM
from app.services.auth_email import EmailDeliveryError
from app.services.auth_service import InvalidOTPError, promote_existing_user_to_admin, verify_otp


class FakeSender:
    def __init__(self) -> None:
        self.messages: list[dict[str, str | int]] = []
        self.fail = False

    def send_otp(self, email: str, code: str, expires_in_minutes: int) -> None:
        if self.fail:
            raise EmailDeliveryError(
                "Transactional email delivery failed",
                status_code=400,
                safe_message="htmlContent is required",
                provider_error_type="BadRequestError",
            )
        self.messages.append({"email": email, "code": code, "expires_in_minutes": expires_in_minutes})


class BackendAuthTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp_dir.cleanup)
        self.database = Path(self.temp_dir.name) / "auth.sqlite3"
        self.settings = Settings(
            pose_model_path=Path(self.temp_dir.name) / "pose.task",
            max_upload_size_bytes=1024,
            assessment_database_path=self.database,
            otp_hmac_secret="unit-test-hmac-secret-at-least-32-bytes-long",
            brevo_api_key="test-key-placeholder",
            brevo_sender_email="athletelens@example.com",
            otp_max_attempts=2,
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

    def add_user(self, email: str, *, active: bool = True, role: str = "athlete") -> UserORM:
        with self.session_factory() as session:
            user = UserORM(
                email=email,
                is_active=active,
                role=role,
                email_verified_at=datetime.now(UTC),
            )
            session.add(user)
            session.commit()
            session.refresh(user)
            return user

    def request_otp(self, email: str, purpose: str = "registration"):
        return self.client.post(
            "/api/v1/auth/otp/request",
            json={"email": email, "purpose": purpose},
        )

    def verify_payload(self, response, email: str, purpose: str, code: str | None = None) -> dict[str, str]:
        challenge_id = response.json()["challenge_id"]
        return {
            "challenge_id": challenge_id,
            "email": email,
            "purpose": purpose,
            "code": code or str(self.sender.messages[-1]["code"]),
        }

    def challenge(self, challenge_id: str | None = None) -> OTPChallengeORM:
        with self.session_factory() as session:
            if challenge_id is None:
                return session.scalar(select(OTPChallengeORM).order_by(OTPChallengeORM.created_at.desc()))
            from uuid import UUID
            return session.get(OTPChallengeORM, UUID(challenge_id))

    def test_otp_request_persists_digest_and_fake_sender_delivers_code(self) -> None:
        response = self.request_otp("New.Athlete@example.com")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json()["message"], "If the address is eligible, a verification code has been sent.")
        sent_code = str(self.sender.messages[0]["code"])
        self.assertRegex(sent_code, r"^\d{6}$")
        challenge = self.challenge(response.json()["challenge_id"])
        self.assertEqual(challenge.email, "new.athlete@example.com")
        self.assertEqual(challenge.purpose, "registration")
        self.assertNotEqual(challenge.otp_digest, sent_code)
        self.assertEqual(len(challenge.otp_digest), 64)
        self.assertEqual(challenge.attempts, 0)
        self.assertEqual(challenge.max_attempts, 2)
        self.assertGreater(challenge.expires_at, datetime.now(UTC).replace(tzinfo=None))
        self.assertGreater(challenge.resend_available_at, challenge.created_at)

    def test_expired_otp_is_rejected(self) -> None:
        response = self.request_otp("expiry@example.com")
        challenge_id = response.json()["challenge_id"]
        with self.session_factory() as session:
            challenge = self.challenge(challenge_id)
            challenge.expires_at = datetime.now(UTC) - timedelta(seconds=1)
            session.merge(challenge)
            session.commit()
        verify = self.client.post(
            "/api/v1/auth/otp/verify",
            json=self.verify_payload(response, "expiry@example.com", "registration"),
        )
        self.assertEqual(verify.status_code, 400)
        self.assertIn("invalid, expired", verify.json()["detail"])

    def test_invalid_otp_increments_attempts_and_attempt_exhaustion_locks_challenge(self) -> None:
        response = self.request_otp("attempts@example.com")
        sent_code = str(self.sender.messages[-1]["code"])
        wrong = "000000" if sent_code != "000000" else "999999"
        for expected_attempts in (1, 2):
            verify = self.client.post(
                "/api/v1/auth/otp/verify",
                json=self.verify_payload(response, "attempts@example.com", "registration", wrong),
            )
            self.assertEqual(verify.status_code, 400)
            current = self.challenge(response.json()["challenge_id"])
            self.assertEqual(current.attempts, expected_attempts)
        self.assertIsNotNone(current.consumed_at)
        locked = self.client.post(
            "/api/v1/auth/otp/verify",
            json=self.verify_payload(response, "attempts@example.com", "registration", sent_code),
        )
        self.assertEqual(locked.status_code, 400)

    def test_resend_cooldown_returns_same_challenge_without_sending_again(self) -> None:
        first = self.request_otp("cooldown@example.com")
        second = self.request_otp("cooldown@example.com")
        self.assertEqual(first.status_code, second.status_code)
        self.assertEqual(first.json(), second.json())
        self.assertEqual(len(self.sender.messages), 1)

    def test_registration_creates_athlete_profile_and_http_only_session(self) -> None:
        requested = self.request_otp("register@example.com")
        verified = self.client.post(
            "/api/v1/auth/otp/verify",
            json=self.verify_payload(requested, "register@example.com", "registration"),
        )
        self.assertEqual(verified.status_code, 200, verified.text)
        body = verified.json()
        self.assertEqual(body["user"]["role"], "athlete")
        self.assertTrue(body["user"]["is_active"])
        self.assertNotIn("session_token", verified.text)
        cookie_header = verified.headers["set-cookie"]
        self.assertIn("HttpOnly", cookie_header)
        self.assertIn("SameSite=lax", cookie_header)
        self.assertIn("Path=/", cookie_header)
        self.assertNotIn("Secure", cookie_header)

        raw_token = self.client.cookies.get("athletelens_session")
        self.assertTrue(raw_token)
        with self.session_factory() as session:
            user = session.scalar(select(UserORM).where(UserORM.email == "register@example.com"))
            self.assertEqual(user.role, "athlete")
            self.assertIsNotNone(user.email_verified_at)
            self.assertEqual(user.profile.full_name, user.email)
            self.assertEqual(session.scalar(select(AthleteProfileORM).where(AthleteProfileORM.user_id == user.id)).full_name, user.email)
            session_row = session.scalar(select(UserSessionORM).where(UserSessionORM.user_id == user.id))
            self.assertNotEqual(session_row.session_token_digest, raw_token)
            self.assertEqual(session_row.session_token_digest, __import__("hashlib").sha256(raw_token.encode("ascii")).hexdigest())

        me = self.client.get("/api/v1/auth/me")
        self.assertEqual(me.status_code, 200)
        self.assertEqual(me.json()["profile_completion_status"], "incomplete")
        self.assertEqual(me.json()["id"], body["user"]["id"])

    def test_successful_otp_is_single_use(self) -> None:
        requested = self.request_otp("single-use@example.com")
        payload = self.verify_payload(requested, "single-use@example.com", "registration")
        first = self.client.post("/api/v1/auth/otp/verify", json=payload)
        second = self.client.post("/api/v1/auth/otp/verify", json=payload)
        self.assertEqual(first.status_code, 200)
        self.assertEqual(second.status_code, 400)

    def test_concurrent_verification_consumes_challenge_only_once(self) -> None:
        requested = self.request_otp("concurrent@example.com")
        challenge_id = requested.json()["challenge_id"]
        code = str(self.sender.messages[-1]["code"])
        barrier = Barrier(2)

        def verify_once() -> str:
            barrier.wait(timeout=5)
            with self.session_factory() as session:
                try:
                    verify_otp(
                        session,
                        self.settings,
                        challenge_id=UUID(challenge_id),
                        email="concurrent@example.com",
                        purpose="registration",
                        code=code,
                    )
                    return "success"
                except InvalidOTPError:
                    return "rejected"

        with ThreadPoolExecutor(max_workers=2) as pool:
            results = [pool.submit(verify_once), pool.submit(verify_once)]
            outcomes = sorted(future.result(timeout=10) for future in results)

        self.assertEqual(outcomes, ["rejected", "success"])
        with self.session_factory() as session:
            self.assertEqual(session.scalar(select(UserORM).where(UserORM.email == "concurrent@example.com")).role, "athlete")
            self.assertEqual(len(session.scalars(select(UserSessionORM)).all()), 1)

    def test_duplicate_registration_is_not_disclosed_or_emailed(self) -> None:
        self.add_user("already@example.com")
        response = self.request_otp("already@example.com", "registration")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json()["message"], "If the address is eligible, a verification code has been sent.")
        self.assertEqual(self.sender.messages, [])
        challenge = self.challenge(response.json()["challenge_id"])
        self.assertIsNone(challenge.consumed_at)

    def test_existing_active_user_can_log_in(self) -> None:
        user = self.add_user("login@example.com")
        response = self.request_otp("login@example.com", "login")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(len(self.sender.messages), 1)
        verified = self.client.post(
            "/api/v1/auth/otp/verify",
            json=self.verify_payload(response, "login@example.com", "login"),
        )
        self.assertEqual(verified.status_code, 200)
        self.assertEqual(verified.json()["user"]["id"], str(user.id))
        self.assertEqual(verified.json()["user"]["role"], "athlete")

    def test_unknown_login_is_generic_and_does_not_send_email(self) -> None:
        with patch("app.services.auth_service.secrets.randbelow", return_value=123456):
            response = self.request_otp("unknown@example.com", "login")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json()["message"], "If the address is eligible, a verification code has been sent.")
        self.assertEqual(self.sender.messages, [])
        verify = self.client.post(
            "/api/v1/auth/otp/verify",
            json=self.verify_payload(response, "unknown@example.com", "login", "999999"),
        )
        self.assertEqual(verify.status_code, 400)
        self.assertEqual(verify.json()["detail"], "The verification code is invalid, expired, or no longer usable.")

    def test_inactive_account_cannot_log_in(self) -> None:
        self.add_user("inactive@example.com", active=False)
        with patch("app.services.auth_service.secrets.randbelow", return_value=123456):
            response = self.request_otp("inactive@example.com", "login")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(self.sender.messages, [])
        verify = self.client.post(
            "/api/v1/auth/otp/verify",
            json=self.verify_payload(response, "inactive@example.com", "login", "999999"),
        )
        self.assertEqual(verify.status_code, 400)

    def test_session_expiration_is_enforced_by_me(self) -> None:
        requested = self.request_otp("expired-session@example.com")
        self.client.post("/api/v1/auth/otp/verify", json=self.verify_payload(requested, "expired-session@example.com", "registration"))
        raw_token = self.client.cookies.get("athletelens_session")
        with self.session_factory() as session:
            row = session.scalar(select(UserSessionORM))
            row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
            session.commit()
        self.assertTrue(raw_token)
        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 401)

    def test_logout_revokes_session_and_clears_cookie(self) -> None:
        requested = self.request_otp("logout@example.com")
        self.client.post("/api/v1/auth/otp/verify", json=self.verify_payload(requested, "logout@example.com", "registration"))
        raw_token = self.client.cookies.get("athletelens_session")
        response = self.client.post("/api/v1/auth/logout")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"message": "Signed out."})
        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 401)
        with self.session_factory() as session:
            row = session.scalar(select(UserSessionORM))
            self.assertIsNotNone(row.revoked_at)
            self.assertEqual(row.session_token_digest, __import__("hashlib").sha256(raw_token.encode("ascii")).hexdigest())

    def test_secure_cookie_flag_is_set_when_configured(self) -> None:
        self.settings = self.settings.__class__(**{
            **self.settings.__dict__,
            "session_cookie_secure": True,
        })
        response = self.request_otp("secure-cookie@example.com")
        verified = self.client.post(
            "/api/v1/auth/otp/verify",
            json=self.verify_payload(response, "secure-cookie@example.com", "registration"),
        )
        self.assertEqual(verified.status_code, 200)
        self.assertIn("Secure", verified.headers["set-cookie"])
        self.assertIn("HttpOnly", verified.headers["set-cookie"])

    def test_role_cannot_be_selected_during_public_registration_and_cli_can_promote(self) -> None:
        escalation = self.client.post(
            "/api/v1/auth/otp/request",
            json={"email": "role@example.com", "purpose": "registration", "role": "admin"},
        )
        self.assertEqual(escalation.status_code, 422)
        requested = self.request_otp("role@example.com", "registration")
        verified = self.client.post(
            "/api/v1/auth/otp/verify",
            json=self.verify_payload(requested, "role@example.com", "registration"),
        )
        self.assertEqual(verified.json()["user"]["role"], "athlete")
        with self.session_factory() as session:
            user_id = promote_existing_user_to_admin(session, "ROLE@example.com")
        with self.session_factory() as session:
            self.assertEqual(session.get(UserORM, user_id).role, "admin")

    def test_provider_failure_invalidates_challenge_without_disclosing_details(self) -> None:
        self.sender.fail = True
        with patch("app.services.auth_service.logger.warning") as warning:
            response = self.request_otp("provider-failure@example.com")
        self.assertEqual(response.status_code, 202)
        self.assertEqual(response.json()["message"], "If the address is eligible, a verification code has been sent.")
        warning.assert_called_once()
        logged_message = " ".join(str(value) for value in warning.call_args.args)
        self.assertIn("provider_status=%s", logged_message)
        self.assertIn("provider_error_type=%s", logged_message)
        self.assertEqual(warning.call_args.args[1:], (400, "BadRequestError", "htmlContent is required"))
        challenge = self.challenge(response.json()["challenge_id"])
        self.assertIsNotNone(challenge.consumed_at)
        self.assertNotIn(str(self.sender.messages), response.text)

    def test_request_response_does_not_enumerate_accounts(self) -> None:
        self.add_user("exists@example.com")
        existing = self.request_otp("exists@example.com", "login")
        unknown = self.request_otp("missing@example.com", "login")
        self.assertEqual(existing.status_code, unknown.status_code)
        self.assertEqual(existing.json()["message"], unknown.json()["message"])


if __name__ == "__main__":
    unittest.main()
