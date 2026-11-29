"""Current-user and role dependencies for opaque cookie sessions."""

from __future__ import annotations

import hashlib
from datetime import UTC, datetime
from typing import Callable

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import Settings, get_settings
from app.db.session import get_db_session
from app.models import UserORM, UserSessionORM


def get_auth_settings() -> Settings:
    return get_settings()


def get_current_user(
    request: Request,
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_auth_settings),
) -> UserORM:
    raw_token = request.cookies.get(settings.session_cookie_name)
    if not raw_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication is required.")
    digest = hashlib.sha256(raw_token.encode("ascii", errors="ignore")).hexdigest()
    now = datetime.now(UTC)
    session_record = db.scalar(
        select(UserSessionORM).where(
            UserSessionORM.session_token_digest == digest,
            UserSessionORM.revoked_at.is_(None),
            UserSessionORM.expires_at > now,
        )
    )
    if session_record is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session is invalid or expired.")
    user = db.get(UserORM, session_record.user_id)
    if user is None or not user.is_active:
        session_record.revoked_at = now
        db.commit()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account is unavailable.")
    session_record.last_seen_at = now
    db.commit()
    return user


def require_role(role: str) -> Callable[..., UserORM]:
    def dependency(user: UserORM = Depends(get_current_user)) -> UserORM:
        if user.role != role:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This account is not authorized.")
        return user

    return dependency


def require_allowed_origin(request: Request, settings: Settings) -> None:
    """Reject cross-origin browser mutations outside configured frontend origins."""
    origin = request.headers.get("origin")
    if origin and origin.rstrip("/") not in settings.cors_origins:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Request origin is not allowed.")
