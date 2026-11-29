"""Brevo transactional OTP email delivery, isolated behind an injectable interface."""

from __future__ import annotations

import html
import re
from collections.abc import Mapping
from typing import Protocol

from brevo.core.api_error import ApiError

from app.core.config import Settings


class EmailDeliveryError(RuntimeError):
    """Raised when the configured email provider cannot accept a message."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int | None = None,
        safe_message: str | None = None,
        provider_error_type: str | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.safe_message = safe_message
        self.provider_error_type = provider_error_type


_EMAIL_PATTERN = re.compile(r"\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b")
_OTP_PATTERN = re.compile(r"(?<!\d)\d{6}(?!\d)")
_CREDENTIAL_PATTERN = re.compile(
    r"(?i)\b(?:xkeysib-|bearer\s+|api[_ -]?key\s*[:=]\s*)[A-Za-z0-9._-]+"
)
_LONG_TOKEN_PATTERN = re.compile(r"\b[A-Za-z0-9_+/=-]{32,}\b")


def _safe_provider_message(body: object) -> str | None:
    """Extract only a short provider message and redact common sensitive values."""
    message: object = None
    if isinstance(body, Mapping):
        message = body.get("message") or body.get("error") or body.get("code")
    elif isinstance(body, str):
        message = body
    if not isinstance(message, str):
        return None
    safe = _EMAIL_PATTERN.sub("[email]", message)
    safe = _OTP_PATTERN.sub("[code]", safe)
    safe = _CREDENTIAL_PATTERN.sub("[credential]", safe)
    safe = _LONG_TOKEN_PATTERN.sub("[token]", safe)
    safe = " ".join(safe.split())
    return safe[:240] or None


class OTPSender(Protocol):
    def send_otp(self, email: str, code: str, expires_in_minutes: int) -> None:
        """Send a one-time code without logging its destination or value."""


class BrevoOTPSender:
    """Synchronous wrapper around Brevo's official transactional email SDK."""

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    def send_otp(self, email: str, code: str, expires_in_minutes: int) -> None:
        if not self._settings.brevo_api_key or not self._settings.brevo_sender_email:
            raise EmailDeliveryError("Transactional email is not configured")
        try:
            from brevo import Brevo
            from brevo.transactional_emails import (
                SendTransacEmailRequestSender,
                SendTransacEmailRequestToItem,
            )

            client = Brevo(
                api_key=self._settings.brevo_api_key,
                timeout=12.0,
                max_retries=0,
            )
            escaped_code = html.escape(code)
            client.transactional_emails.send_transac_email(
                subject="Your AthleteLens verification code",
                html_content=(
                    "<html><body><p>Your AthleteLens verification code is:</p>"
                    f"<p><strong>{escaped_code}</strong></p>"
                    f"<p>It expires in {expires_in_minutes} minutes. "
                    "If you did not request this code, you can ignore this email.</p>"
                    "</body></html>"
                ),
                text_content=(
                    f"Your AthleteLens verification code is {code}. "
                    f"It expires in {expires_in_minutes} minutes. "
                    "If you did not request this code, you can ignore this email."
                ),
                sender=SendTransacEmailRequestSender(
                    email=self._settings.brevo_sender_email,
                    name=self._settings.brevo_sender_name,
                ),
                to=[SendTransacEmailRequestToItem(email=email)],
                request_options={"max_retries": 0, "timeout_in_seconds": 12},
            )
        except ApiError as exc:
            raise EmailDeliveryError(
                "Transactional email delivery failed",
                status_code=exc.status_code,
                safe_message=_safe_provider_message(exc.body),
                provider_error_type=type(exc).__name__,
            ) from None
        except Exception as exc:
            # SDK exceptions may contain recipient details or response bodies.
            # Deliberately omit provider exception details and credentials.
            raise EmailDeliveryError(
                "Transactional email delivery failed",
                provider_error_type=type(exc).__name__,
            ) from None
