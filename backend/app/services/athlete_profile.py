"""Persistence and completion rules for authenticated athlete profiles."""

from __future__ import annotations

from typing import Any

from sqlalchemy.orm import Session

from app.models import AthleteProfileORM, UserORM
from app.schemas.athlete_profile import AthleteProfileUpdate


REQUIRED_PROFILE_FIELDS = ("full_name",)
RECOMMENDED_PROFILE_FIELDS = (
    "date_of_birth",
    "height_cm",
    "weight_kg",
    "primary_sport",
    "fitness_experience_level",
)
SCORED_PROFILE_FIELDS = REQUIRED_PROFILE_FIELDS + RECOMMENDED_PROFILE_FIELDS


def profile_completion(
    profile: AthleteProfileORM | None,
    account_email: str,
) -> dict[str, Any]:
    """Score six fields equally; treat the registration email placeholder as missing.

    ``is_complete`` means the one required field (a name distinct from the
    registration email placeholder) is present. Recommended fields affect the
    percentage and missing-recommended list, but are not required for completion.
    Optional profile fields do not affect the score.
    """
    completed: list[str] = []
    for field in SCORED_PROFILE_FIELDS:
        value = getattr(profile, field, None) if profile is not None else None
        if field == "full_name":
            is_present = bool(
                isinstance(value, str)
                and value.strip()
                and value.strip().casefold() != account_email.strip().casefold()
            )
        else:
            is_present = value is not None
        if is_present:
            completed.append(field)

    missing_required = [field for field in REQUIRED_PROFILE_FIELDS if field not in completed]
    missing_recommended = [field for field in RECOMMENDED_PROFILE_FIELDS if field not in completed]
    return {
        "completion_percentage": round(len(completed) * 100 / len(SCORED_PROFILE_FIELDS), 1),
        "completed_fields": completed,
        "missing_required_fields": missing_required,
        "missing_recommended_fields": missing_recommended,
        "is_complete": not missing_required,
    }


def get_athlete_profile(user: UserORM) -> AthleteProfileORM | None:
    """Return only the profile belonging to the authenticated user."""
    return user.profile


def replace_athlete_profile(
    db: Session,
    user: UserORM,
    payload: AthleteProfileUpdate,
) -> AthleteProfileORM:
    """Create or replace the current athlete's profile fields."""
    profile = user.profile
    # The profile primary key is independent from the user ID; use its unique
    # user_id relationship and never accept an identity from the request.
    if profile is None:
        profile = AthleteProfileORM(user_id=user.id, full_name=payload.full_name)
        db.add(profile)

    values = payload.model_dump()
    if values["profile_photo_url"] is not None:
        values["profile_photo_url"] = str(values["profile_photo_url"])
    for field, value in values.items():
        setattr(profile, field, value)
    db.commit()
    db.refresh(profile)
    return profile
