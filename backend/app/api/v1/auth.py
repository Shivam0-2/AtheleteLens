"""Email OTP and server-side session endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from app.core.auth import get_auth_settings, get_current_user, require_allowed_origin
from app.core.config import Settings
from app.db.session import get_db_session
from app.models import UserORM
from app.schemas.auth import (
    AuthUserResponse,
    CurrentUserResponse,
    LogoutResponse,
    OTPRequest,
    OTPRequestResponse,
    OTPVerifyRequest,
    OTPVerifyResponse,
)
from app.services.auth_email import BrevoOTPSender, OTPSender
from app.services.auth_service import (
    AuthNotConfiguredError,
    InvalidOTPError,
    request_otp,
    revoke_session,
    verify_otp,
)


router = APIRouter(prefix="/auth", tags=["authentication"])


def get_otp_sender(settings: Settings = Depends(get_auth_settings)) -> OTPSender:
    return BrevoOTPSender(settings)


def _user_response(user: UserORM) -> AuthUserResponse:
    return AuthUserResponse(
        id=user.id,
        email=user.email,
        role=user.role,
        is_active=user.is_active,
        email_verified_at=user.email_verified_at,
    )


@router.post(
    "/otp/request",
    response_model=OTPRequestResponse,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Request a registration or login verification code",
)
def otp_request(
    payload: OTPRequest,
    request: Request,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_auth_settings),
    sender: OTPSender = Depends(get_otp_sender),
) -> OTPRequestResponse:
    require_allowed_origin(request, settings)
    try:
        challenge_id = request_otp(db, settings, sender, str(payload.email), payload.purpose)
    except AuthNotConfiguredError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email verification is temporarily unavailable.",
        ) from None
    return OTPRequestResponse(challenge_id=challenge_id, message="If the address is eligible, a verification code has been sent.")


@router.post(
    "/otp/verify",
    response_model=OTPVerifyResponse,
    summary="Verify an OTP and issue an HTTP-only session cookie",
)
def otp_verify(
    payload: OTPVerifyRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_auth_settings),
) -> OTPVerifyResponse:
    require_allowed_origin(request, settings)
    try:
        authenticated = verify_otp(
            db,
            settings,
            challenge_id=payload.challenge_id,
            email=str(payload.email),
            purpose=payload.purpose,
            code=payload.code,
            existing_cookie_token=request.cookies.get(settings.session_cookie_name),
        )
    except AuthNotConfiguredError:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Email verification is temporarily unavailable.",
        ) from None
    except InvalidOTPError:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="The verification code is invalid, expired, or no longer usable.") from None

    response.set_cookie(
        key=settings.session_cookie_name,
        value=authenticated.raw_token,
        max_age=settings.session_expiry_seconds,
        path="/",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite=settings.session_cookie_samesite,
    )
    return OTPVerifyResponse(message="Signed in successfully.", user=_user_response(authenticated.user))


@router.get("/me", response_model=CurrentUserResponse, summary="Return the current account and profile status")
def current_account(
    user: UserORM = Depends(get_current_user),
) -> CurrentUserResponse:
    profile = user.profile
    is_complete = bool(profile and profile.full_name.strip() and profile.full_name.casefold() != user.email.casefold())
    return CurrentUserResponse(
        id=user.id,
        email=user.email,
        role=user.role,
        is_active=user.is_active,
        email_verified_at=user.email_verified_at,
        profile_completion_status="complete" if is_complete else "incomplete",
    )


@router.post("/logout", response_model=LogoutResponse, summary="Revoke the current server-side session")
def logout(
    request: Request,
    response: Response,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_auth_settings),
) -> LogoutResponse:
    require_allowed_origin(request, settings)
    revoke_session(db, request.cookies.get(settings.session_cookie_name))
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        secure=settings.session_cookie_secure,
        httponly=True,
        samesite=settings.session_cookie_samesite,
    )
    return LogoutResponse(message="Signed out.")
