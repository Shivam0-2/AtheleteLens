from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from brevo.core.api_error import ApiError

from app.core.config import Settings
from app.services.auth_email import BrevoOTPSender, EmailDeliveryError


class BrevoOTPSenderTests(unittest.TestCase):
    def make_settings(self) -> Settings:
        return Settings(
            pose_model_path=Path("pose.task"),
            max_upload_size_bytes=1024,
            brevo_api_key="test-only-api-key",
            brevo_sender_email="verified@example.com",
            brevo_sender_name="AthleteLens Test",
        )

    def test_uses_official_brevo_transactional_email_sdk(self) -> None:
        with patch("brevo.Brevo") as client_factory:
            sender = BrevoOTPSender(self.make_settings())
            sender.send_otp("athlete@example.com", "123456", 5)
        client_factory.assert_called_once_with(api_key="test-only-api-key", timeout=12.0, max_retries=0)
        client = client_factory.return_value
        client.transactional_emails.send_transac_email.assert_called_once()
        call = client.transactional_emails.send_transac_email.call_args.kwargs
        self.assertIn("123456", call["text_content"])
        self.assertIn("123456", call["html_content"])
        self.assertIn("<html>", call["html_content"])
        self.assertEqual(call["subject"], "Your AthleteLens verification code")
        self.assertEqual(call["to"][0].email, "athlete@example.com")
        self.assertEqual(call["sender"].email, "verified@example.com")
        self.assertEqual(call["request_options"], {"max_retries": 0, "timeout_in_seconds": 12})

    def test_provider_exception_is_sanitized(self) -> None:
        with patch("brevo.Brevo") as client_factory:
            client_factory.return_value.transactional_emails.send_transac_email.side_effect = RuntimeError("credential response body")
            with self.assertRaises(EmailDeliveryError) as raised:
                BrevoOTPSender(self.make_settings()).send_otp("athlete@example.com", "654321", 5)
        self.assertEqual(str(raised.exception), "Transactional email delivery failed")
        self.assertNotIn("credential response body", str(raised.exception))
        self.assertEqual(raised.exception.provider_error_type, "RuntimeError")

    def test_provider_api_error_exposes_only_sanitized_status_and_message(self) -> None:
        provider_error = ApiError(
            status_code=401,
            body={
                "message": (
                    "Invalid API key xkeysib-abcdefghijklmnopqrstuvwxyz0123456789 "
                    "for athlete@example.com; submitted code 654321"
                ),
            },
            headers={"x-secret-header": "never-log-this"},
        )
        with patch("brevo.Brevo") as client_factory:
            client_factory.return_value.transactional_emails.send_transac_email.side_effect = provider_error
            with self.assertRaises(EmailDeliveryError) as raised:
                BrevoOTPSender(self.make_settings()).send_otp("athlete@example.com", "654321", 5)

        self.assertEqual(raised.exception.status_code, 401)
        self.assertEqual(raised.exception.provider_error_type, "ApiError")
        self.assertIn("Invalid API key", raised.exception.safe_message)
        self.assertNotIn("xkeysib-", raised.exception.safe_message)
        self.assertNotIn("athlete@example.com", raised.exception.safe_message)
        self.assertNotIn("654321", raised.exception.safe_message)
        self.assertNotIn("never-log-this", str(raised.exception))

    def test_missing_provider_configuration_fails_without_a_network_call(self) -> None:
        settings = self.make_settings()
        settings = Settings(
            pose_model_path=settings.pose_model_path,
            max_upload_size_bytes=settings.max_upload_size_bytes,
            brevo_sender_email=settings.brevo_sender_email,
        )
        with patch("brevo.Brevo") as client_factory:
            with self.assertRaises(EmailDeliveryError):
                BrevoOTPSender(settings).send_otp("athlete@example.com", "123456", 5)
        client_factory.assert_not_called()


if __name__ == "__main__":
    unittest.main()
