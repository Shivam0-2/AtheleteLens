"""Request and response contracts for an athlete's self-managed profile."""

from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

from pydantic import AnyHttpUrl, BaseModel, ConfigDict, Field, field_validator


class AthleteProfileUpdate(BaseModel):
    """Full replacement payload; omitted optional fields are cleared to null."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    full_name: str = Field(min_length=1, max_length=200)
    date_of_birth: date | None = None
    gender: str | None = Field(default=None, max_length=40)
    height_cm: Decimal | None = Field(default=None, ge=50, le=250)
    weight_kg: Decimal | None = Field(default=None, ge=20, le=300)
    dominant_hand: str | None = Field(default=None, max_length=40)
    fitness_experience_level: str | None = Field(default=None, max_length=80)
    primary_sport: str | None = Field(default=None, max_length=120)
    secondary_sport: str | None = Field(default=None, max_length=120)
    playing_position: str | None = Field(default=None, max_length=120)
    years_of_experience: int | None = Field(default=None, ge=0, le=100)
    training_frequency: str | None = Field(default=None, max_length=100)
    fitness_goals: list[str] | None = Field(default=None, max_length=20)
    profile_photo_url: AnyHttpUrl | None = None

    @field_validator(
        "full_name", "gender", "dominant_hand", "fitness_experience_level",
        "primary_sport", "secondary_sport", "playing_position", "training_frequency",
        mode="before",
    )
    @classmethod
    def normalize_optional_text(cls, value: object) -> object:
        if value is None:
            return None
        if not isinstance(value, str):
            return value
        normalized = value.strip()
        return normalized or None

    @field_validator("full_name")
    @classmethod
    def require_nonblank_name(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("full_name must not be blank")
        return value

    @field_validator("date_of_birth")
    @classmethod
    def reject_future_birth_date(cls, value: date | None) -> date | None:
        if value is not None and value > date.today():
            raise ValueError("date_of_birth cannot be in the future")
        return value

    @field_validator("gender", "dominant_hand", "fitness_experience_level", "primary_sport", "secondary_sport", "playing_position", "training_frequency")
    @classmethod
    def blank_optional_text_is_null(cls, value: str | None) -> str | None:
        return value or None

    @field_validator("fitness_goals")
    @classmethod
    def validate_goals(cls, value: list[str] | None) -> list[str] | None:
        if value is None:
            return None
        normalized = [goal.strip() for goal in value]
        if any(not goal for goal in normalized):
            raise ValueError("fitness_goals entries must not be blank")
        if any(len(goal) > 200 for goal in normalized):
            raise ValueError("fitness_goals entries must be at most 200 characters")
        return normalized or None


class AthleteProfileResponse(BaseModel):
    """Public profile representation without internal database identifiers."""

    model_config = ConfigDict(from_attributes=True)

    full_name: str
    date_of_birth: date | None
    gender: str | None
    height_cm: Decimal | None
    weight_kg: Decimal | None
    dominant_hand: str | None
    fitness_experience_level: str | None
    primary_sport: str | None
    secondary_sport: str | None
    playing_position: str | None
    years_of_experience: int | None
    training_frequency: str | None
    fitness_goals: list[str] | None
    profile_photo_url: AnyHttpUrl | None
    created_at: datetime
    updated_at: datetime


class ProfileCompletionResponse(BaseModel):
    """Transparent completion score over one required and five recommended fields."""

    completion_percentage: float = Field(ge=0, le=100)
    completed_fields: list[str]
    missing_required_fields: list[str]
    missing_recommended_fields: list[str]
    is_complete: bool
