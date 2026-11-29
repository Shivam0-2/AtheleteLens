"""Database-backed OTP challenge and opaque session operations."""

from __future__ import annotations

import hashlib
import hmac
import logging
import math
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import case, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import Settings
from app.models import AthleteProfileORM, OTPChallengeORM, UserORM, UserSessionORM
from app.services.auth_email import EmailDeliveryError, OTPSender


logger = logging.getLogger(__name__)
OTP_REQUEST_MESSAGE = "If the address is eligible, a verification code has been sent."
OTP_INVALID_MESSAGE = "The verification code is invalid, expired, or no longer usable."


class AuthNotConfiguredError(RuntimeError):
    """Authentication secrets or transactional email settings are not configured."""


class InvalidOTPError(RuntimeError):
    """A challenge cannot be used or the supplied code did not match."""


@dataclass(frozen=True)
class AuthenticatedSession:
    user: UserORM
    raw_token: str


def normalize_email(email: str) -> str:
    return email.strip().casefold()


def _require_auth_config(settings: Settings) -> bytes:
    secret = settings.otp_hmac_secret
    if not secret or len(secret.encode("utf-8")) < 32:
        raise AuthNotConfiguredError("Authentication is not configured")
    if not settings.brevo_api_key or not settings.brevo_sender_email:
        raise AuthNotConfiguredError("Authentication is not configured")
    return secret.encode("utf-8")


def _otp_digest(secret: bytes, challenge_id: UUID, email: str, purpose: str, code: str) -> str:
    message = f"athletelens:otp:{challenge_id.hex}:{email}:{purpose}:{code}".encode("utf-8")
    return hmac.new(secret, message, hashlib.sha256).hexdigest()


def _session_digest(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("ascii")).hexdigest()


def _as_utc(value: datetime) -> datetime:
    return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)


def request_otp(
    db: Session,
    settings: Settings,
    sender: OTPSender,
    email: str,
    purpose: str,
) -> UUID:
    """Create/update the one current challenge and send only for eligible accounts.

    The response shape is identical for existing, unknown, and ineligible accounts.
    Decoy challenges receive the same database treatment but their random code is
    never emailed, preventing account enumeration through the request endpoint.
    """
    secret = _require_auth_config(settings)
    email = normalize_email(email)
    now = datetime.now(UTC)
    user = db.scalar(select(UserORM).where(UserORM.email == email))
    should_deliver = (
        purpose == "registration" and user is None
    ) or (
        purpose == "login" and user is not None and user.is_active
    )

    challenge = db.scalar(
        select(OTPChallengeORM)
        .where(OTPChallengeORM.email == email, OTPChallengeORM.purpose == purpose)
        .with_for_update()
    )
    if challenge is not None and _as_utc(challenge.resend_available_at) > now:
        return challenge.id

    code = f"{secrets.randbelow(1_000_000):06d}"
    if challenge is None:
        challenge = OTPChallengeORM(
            email=email,
            purpose=purpose,
            otp_digest="0" * 64,
            expires_at=now + timedelta(seconds=settings.otp_expiry_seconds),
            attempts=0,
            max_attempts=settings.otp_max_attempts,
            resend_available_at=now + timedelta(seconds=settings.otp_resend_cooldown_seconds),
            created_at=now,
        )
        db.add(challenge)
        try:
            db.flush()
            challenge.otp_digest = _otp_digest(secret, challenge.id, email, purpose, code)
            challenge_id = challenge.id
            db.commit()
        except IntegrityError:
            # A concurrent first request won the unique email/purpose slot.
            db.rollback()
            winner = db.scalar(
                select(OTPChallengeORM).where(
                    OTPChallengeORM.email == email, OTPChallengeORM.purpose == purpose,
                )
            )
            if winner is None:
                raise AuthNotConfiguredError("Authentication request could not be stored") from None
            return winner.id
    else:
        challenge_id = challenge.id
        result = db.execute(
            update(OTPChallengeORM)
            .where(
                OTPChallengeORM.id == challenge_id,
                OTPChallengeORM.resend_available_at <= now,
            )
            .values(
                otp_digest=_otp_digest(secret, challenge_id, email, purpose, code),
                expires_at=now + timedelta(seconds=settings.otp_expiry_seconds),
                attempts=0,
                max_attempts=settings.otp_max_attempts,
                resend_available_at=now + timedelta(seconds=settings.otp_resend_cooldown_seconds),
                consumed_at=None,
                created_at=now,
            )
            .execution_options(synchronize_session=False)
        )
        if result.rowcount != 1:
            db.rollback()
            latest = db.scalar(select(OTPChallengeORM).where(OTPChallengeORM.id == challenge_id))
            return latest.id if latest is not None else challenge_id
        db.commit()

    if should_deliver:
        try:
            sender.send_otp(
                email,
                code,
                max(1, math.ceil(settings.otp_expiry_seconds / 60)),
            )
        except EmailDeliveryError as exc:
            db.execute(
                update(OTPChallengeORM)
                .where(OTPChallengeORM.id == challenge_id, OTPChallengeORM.consumed_at.is_(None))
                .values(consumed_at=now)
            )
            db.commit()
            # Only the sanitized HTTP status/message or exception class is logged.
            logger.warning(
                "OTP email delivery failed; challenge was invalidated "
                "(provider_status=%s provider_error_type=%s provider_message=%s)",
                exc.status_code if exc.status_code is not None else "unavailable",
                exc.provider_error_type or "unavailable",
                exc.safe_message or "No safe provider message available",
            )
    return challenge_id


def _invalidate_after_failed_attempt(db: Session, challenge: OTPChallengeORM, now: datetime) -> None:
    next_attempt = OTPChallengeORM.attempts + 1
    db.execute(
        update(OTPChallengeORM)
        .where(
            OTPChallengeORM.id == challenge.id,
            OTPChallengeORM.consumed_at.is_(None),
            OTPChallengeORM.expires_at > now,
            OTPChallengeORM.attempts < OTPChallengeORM.max_attempts,
        )
        .values(
            attempts=next_attempt,
            consumed_at=case(
                (next_attempt >= OTPChallengeORM.max_attempts, now),
                else_=OTPChallengeORM.consumed_at,
            ),
        )
        .execution_options(synchronize_session=False)
    )
    db.commit()


def verify_otp(
    db: Session,
    settings: Settings,
    *,
    challenge_id: UUID,
    email: str,
    purpose: str,
    code: str,
    existing_cookie_token: str | None = None,
) -> AuthenticatedSession:
    """Atomically consume one valid OTP and create a new persisted session."""
    secret = _require_auth_config(settings)
    email = normalize_email(email)
    now = datetime.now(UTC)
    # SQLite does not implement SELECT FOR UPDATE. A conditional no-op update
    # obtains its write lock before reading, while PostgreSQL uses row locking.
    bind = db.get_bind()
    if bind.dialect.name == "sqlite":
        db.execute(
            update(OTPChallengeORM)
            .where(OTPChallengeORM.id == challenge_id)
            .values(attempts=OTPChallengeORM.attempts)
        )
    challenge = db.scalar(
        select(OTPChallengeORM)
        .where(
            OTPChallengeORM.id == challenge_id,
            OTPChallengeORM.email == email,
            OTPChallengeORM.purpose == purpose,
        )
        .with_for_update()
    )
    if (
        challenge is None
        or challenge.consumed_at is not None
        or _as_utc(challenge.expires_at) <= now
        or challenge.attempts >= challenge.max_attempts
    ):
        raise InvalidOTPError(OTP_INVALID_MESSAGE)

    expected = _otp_digest(secret, challenge.id, email, purpose, code)
    if not hmac.compare_digest(challenge.otp_digest, expected):
        _invalidate_after_failed_attempt(db, challenge, now)
        raise InvalidOTPError(OTP_INVALID_MESSAGE)

    user = db.scalar(select(UserORM).where(UserORM.email == email).with_for_update())
    if purpose == "registration":
        if user is not None:
            # Registration challenges for existing accounts are decoys.
            _invalidate_after_failed_attempt(db, challenge, now)
            raise InvalidOTPError(OTP_INVALID_MESSAGE)
        user = UserORM(email=email, role="athlete", is_active=True, email_verified_at=now)
        user.profile = AthleteProfileORM(full_name=email)
        db.add(user)
    elif user is None or not user.is_active:
        _invalidate_after_failed_attempt(db, challenge, now)
        raise InvalidOTPError(OTP_INVALID_MESSAGE)
    elif user.email_verified_at is None:
        user.email_verified_at = now

    consumed = db.execute(
        update(OTPChallengeORM)
        .where(
            OTPChallengeORM.id == challenge.id,
            OTPChallengeORM.consumed_at.is_(None),
            OTPChallengeORM.expires_at > now,
            OTPChallengeORM.attempts < OTPChallengeORM.max_attempts,
        )
        .values(consumed_at=now)
        .execution_options(synchronize_session=False)
    )
    if consumed.rowcount != 1:
        db.rollback()
        raise InvalidOTPError(OTP_INVALID_MESSAGE)

    if existing_cookie_token:
        db.execute(
            update(UserSessionORM)
            .where(
                UserSessionORM.session_token_digest == _session_digest(existing_cookie_token),
                UserSessionORM.revoked_at.is_(None),
            )
            .values(revoked_at=now)
        )

    raw_token = secrets.token_urlsafe(32)
    session_record = UserSessionORM(
        user=user,
        session_token_digest=_session_digest(raw_token),
        expires_at=now + timedelta(seconds=settings.session_expiry_seconds),
        created_at=now,
    )
    db.add(session_record)
    try:
        db.commit()
        db.refresh(user)
    except IntegrityError:
        db.rollback()
        raise InvalidOTPError(OTP_INVALID_MESSAGE) from None
    return AuthenticatedSession(user=user, raw_token=raw_token)


def revoke_session(db: Session, raw_token: str | None) -> None:
    """Revoke a cookie session idempotently; raw tokens are never persisted."""
    if not raw_token:
        return
    db.execute(
        update(UserSessionORM)
        .where(
            UserSessionORM.session_token_digest == _session_digest(raw_token),
            UserSessionORM.revoked_at.is_(None),
        )
        .values(revoked_at=datetime.now(UTC))
        .execution_options(synchronize_session=False)
    )
    db.commit()


def promote_existing_user_to_admin(db: Session, email: str) -> UUID:
    """Operator-only action: promote an existing verified active account."""
    normalized = normalize_email(email)
    user = db.scalar(select(UserORM).where(UserORM.email == normalized).with_for_update())
    if user is None or not user.is_active or user.email_verified_at is None:
        raise ValueError("An existing active, email-verified account is required")
    user.role = "admin"
    db.commit()
    return user.id
