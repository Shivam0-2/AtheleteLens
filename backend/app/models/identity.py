"""Persistent identity, athlete profile, OTP challenge, and session models."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    Boolean, CheckConstraint, Date, DateTime, ForeignKey, Index, Integer,
    JSON, Numeric, String, Text, Uuid, UniqueConstraint, func, text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship, validates

from app.db.base import Base


def _utc_now() -> datetime:
    return datetime.now(UTC)


class UserORM(Base):
    """An email-verified account; public registration should create athletes only."""

    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint("role IN ('athlete', 'admin')", name="ck_users_role"),
        Index("uq_users_email_normalized", text("lower(email)"), unique=True),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False, default="athlete", server_default="athlete")
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, server_default=text("true"))
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utc_now, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utc_now, onupdate=_utc_now, server_default=func.now())

    profile: Mapped["AthleteProfileORM | None"] = relationship(
        "AthleteProfileORM", back_populates="user", uselist=False,
        cascade="all, delete-orphan", passive_deletes=True,
    )
    sessions: Mapped[list["UserSessionORM"]] = relationship(
        "UserSessionORM", back_populates="user", cascade="all, delete-orphan",
        passive_deletes=True,
    )
    assessments: Mapped[list["AssessmentORM"]] = relationship(
        "AssessmentORM", back_populates="user", passive_deletes=True,
    )

    @validates("email")
    def normalize_email(self, _key: str, value: str) -> str:
        return value.strip().casefold()


class AthleteProfileORM(Base):
    """Optional athlete details kept separate from authentication data."""

    __tablename__ = "athlete_profiles"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False, unique=True,
    )
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    date_of_birth: Mapped[date | None] = mapped_column(Date, nullable=True)
    gender: Mapped[str | None] = mapped_column(String(40), nullable=True)
    height_cm: Mapped[Decimal | None] = mapped_column(Numeric(6, 2), nullable=True)
    weight_kg: Mapped[Decimal | None] = mapped_column(Numeric(6, 2), nullable=True)
    dominant_hand: Mapped[str | None] = mapped_column(String(40), nullable=True)
    fitness_experience_level: Mapped[str | None] = mapped_column(String(80), nullable=True)
    primary_sport: Mapped[str | None] = mapped_column(String(120), nullable=True)
    secondary_sport: Mapped[str | None] = mapped_column(String(120), nullable=True)
    playing_position: Mapped[str | None] = mapped_column(String(120), nullable=True)
    years_of_experience: Mapped[int | None] = mapped_column(Integer, nullable=True)
    training_frequency: Mapped[str | None] = mapped_column(String(100), nullable=True)
    fitness_goals: Mapped[dict[str, Any] | list[Any] | None] = mapped_column(JSON, nullable=True)
    profile_photo_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utc_now, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utc_now, onupdate=_utc_now, server_default=func.now())

    user: Mapped["UserORM"] = relationship("UserORM", back_populates="profile")


class OTPChallengeORM(Base):
    """Persisted OTP metadata and keyed digest; plaintext codes are never stored."""

    __tablename__ = "otp_challenges"
    __table_args__ = (
        CheckConstraint("purpose IN ('registration', 'login')", name="ck_otp_challenges_purpose"),
        CheckConstraint("attempts >= 0", name="ck_otp_challenges_attempts_nonnegative"),
        CheckConstraint("max_attempts > 0", name="ck_otp_challenges_max_attempts_positive"),
        UniqueConstraint("email", "purpose", name="uq_otp_challenges_email_purpose"),
        Index("ix_otp_challenges_email_purpose_created", "email", "purpose", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    purpose: Mapped[str] = mapped_column(String(16), nullable=False)
    otp_digest: Mapped[str] = mapped_column(String(128), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0, server_default="0")
    max_attempts: Mapped[int] = mapped_column(Integer, nullable=False)
    resend_available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utc_now, server_default=func.now())

    @validates("email")
    def normalize_email(self, _key: str, value: str) -> str:
        return value.strip().casefold()


class UserSessionORM(Base):
    """Server-side session metadata; only a digest of the cookie token is stored."""

    __tablename__ = "user_sessions"
    __table_args__ = (Index("ix_user_sessions_user_expires", "user_id", "expires_at"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False,
    )
    session_token_digest: Mapped[str] = mapped_column(String(128), nullable=False, unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utc_now, server_default=func.now())
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["UserORM"] = relationship("UserORM", back_populates="sessions")
