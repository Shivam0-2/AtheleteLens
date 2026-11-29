"""Request and response contracts for backend email OTP authentication."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


OtpPurpose = Literal["registration", "login"]
AccountRole = Literal["athlete", "admin"]


class AuthRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class OTPRequest(AuthRequest):
    email: EmailStr
    purpose: OtpPurpose

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().casefold()


class OTPRequestResponse(BaseModel):
    challenge_id: UUID
    message: str


class OTPVerifyRequest(AuthRequest):
    challenge_id: UUID
    email: EmailStr
    purpose: OtpPurpose
    code: str = Field(pattern=r"^\d{6}$")

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().casefold()


class AuthUserResponse(BaseModel):
    id: UUID
    email: EmailStr
    role: AccountRole
    is_active: bool
    email_verified_at: datetime | None


class OTPVerifyResponse(BaseModel):
    message: str
    user: AuthUserResponse


class CurrentUserResponse(AuthUserResponse):
    profile_completion_status: Literal["incomplete", "complete"]


class LogoutResponse(BaseModel):
    message: str
