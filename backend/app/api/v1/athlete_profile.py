"""Authenticated athlete self-service profile endpoints."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.auth import get_current_user, require_role
from app.db.session import get_db_session
from app.models import AthleteProfileORM, UserORM
from app.schemas.athlete_profile import (
    AthleteProfileResponse,
    AthleteProfileUpdate,
    ProfileCompletionResponse,
)
from app.services.athlete_profile import get_athlete_profile, profile_completion, replace_athlete_profile


router = APIRouter(
    prefix="/athlete/profile",
    tags=["athlete profile"],
    dependencies=[Depends(require_role("athlete"))],
)


@router.get("/", response_model=AthleteProfileResponse)
def read_athlete_profile(
    user: UserORM = Depends(get_current_user),
) -> AthleteProfileResponse:
    """Return the profile owned by the authenticated athlete."""
    profile = get_athlete_profile(user)
    if profile is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Athlete profile not found.")
    return AthleteProfileResponse.model_validate(profile)


@router.put("/", response_model=AthleteProfileResponse)
def put_athlete_profile(
    payload: AthleteProfileUpdate,
    db: Session = Depends(get_db_session),
    user: UserORM = Depends(get_current_user),
) -> AthleteProfileResponse:
    """Create or replace the authenticated athlete's profile."""
    profile = replace_athlete_profile(db, user, payload)
    return AthleteProfileResponse.model_validate(profile)


@router.get("/completion", response_model=ProfileCompletionResponse)
def read_profile_completion(
    user: UserORM = Depends(get_current_user),
) -> ProfileCompletionResponse:
    """Return completion using one required and five equally weighted recommended fields."""
    profile: AthleteProfileORM | None = get_athlete_profile(user)
    return ProfileCompletionResponse(**profile_completion(profile, user.email))
