"""Read-only response contracts for the administrator workspace."""

from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from pydantic import BaseModel, Field


class AdminPage(BaseModel):
    page: int = Field(ge=1)
    page_size: int = Field(ge=1, le=100)
    total: int = Field(ge=0)


class AdminAthleteItem(BaseModel):
    athlete_id: str
    email: str
    full_name: str | None
    registered_at: datetime
    is_active: bool
    profile_completion_status: Literal["complete", "incomplete"]
    profile_completion_percentage: float = Field(ge=0, le=100)
    primary_sport: str | None
    assessment_count: int = Field(ge=0)


class AdminAthletePage(AdminPage):
    items: list[AdminAthleteItem]


class AdminAssessmentItem(BaseModel):
    assessment_id: str
    athlete_id: str | None
    athlete_email: str | None
    athlete_name: str | None
    exercise_type: str
    submitted_at: datetime
    processing_status: str | None
    accepted_count: int | None
    rejected_count: int | None
    pose_detection_percentage: float | None
    measurement_coverage_percentage: float | None
    warnings: list[str]
    calibration: dict[str, Any] | None
    annotated_video_url: str | None


class AdminAssessmentPage(AdminPage):
    items: list[AdminAssessmentItem]


class AdminAthleteDetail(BaseModel):
    athlete: AdminAthleteItem
    profile: dict[str, Any] | None


class ExerciseCount(BaseModel):
    exercise_type: str
    count: int = Field(ge=0)


class AdminSystemStatus(BaseModel):
    api: Literal["available"] = "available"
    database: Literal["available"] = "available"
    pose_model: Literal["available", "unavailable"]


class AdminOverviewResponse(BaseModel):
    total_athletes: int = Field(ge=0)
    total_assessments: int = Field(ge=0)
    assessment_breakdown: list[ExerciseCount]
    recent_assessments: list[AdminAssessmentItem]
    recently_registered_athletes: list[AdminAthleteItem]
    system_status: AdminSystemStatus

