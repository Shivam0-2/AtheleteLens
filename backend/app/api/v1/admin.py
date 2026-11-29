"""Admin-only read APIs for athlete and assessment management."""

from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session

from app.core.auth import require_role
from app.core.config import get_settings
from app.db.session import get_db_session
from app.models import AssessmentORM, UserORM
from app.schemas.admin import (
    AdminAssessmentItem,
    AdminAssessmentPage,
    AdminAthleteDetail,
    AdminAthleteItem,
    AdminAthletePage,
    AdminOverviewResponse,
    AdminSystemStatus,
    ExerciseCount,
)
from app.schemas.athlete_profile import AthleteProfileResponse
from app.services.admin_dashboard import (
    get_assessment_detail,
    get_athlete,
    list_assessments,
    list_athletes,
)


router = APIRouter(
    prefix="/admin",
    tags=["admin"],
    dependencies=[Depends(require_role("admin"))],
)


@router.get("/overview", response_model=AdminOverviewResponse)
def admin_overview(db: Session = Depends(get_db_session)) -> AdminOverviewResponse:
    """Return database-derived totals, exercise counts and bounded recent activity."""
    try:
        athlete_total = int(db.scalar(select(func.count(UserORM.id)).where(UserORM.role == "athlete")) or 0)
        assessment_total = int(db.scalar(select(func.count(AssessmentORM.assessment_id))) or 0)
        rows = db.execute(
            select(AssessmentORM.exercise_type, func.count(AssessmentORM.assessment_id))
            .group_by(AssessmentORM.exercise_type)
        ).all()
        counts = {str(exercise): int(count) for exercise, count in rows}
        known_exercises = ("push_up", "curl_up", "vertical_jump", "standing_broad_jump")
        breakdown = [ExerciseCount(exercise_type=exercise, count=counts.pop(exercise, 0)) for exercise in known_exercises]
        breakdown.extend(ExerciseCount(exercise_type=exercise, count=count) for exercise, count in sorted(counts.items()))
        recent_assessments, _ = list_assessments(db, page=1, page_size=5)
        recent_athletes, _ = list_athletes(db, page=1, page_size=5)
        pose_model_available = get_settings().pose_model_path.expanduser().is_file()
        return AdminOverviewResponse(
            total_athletes=athlete_total,
            total_assessments=assessment_total,
            assessment_breakdown=breakdown,
            recent_assessments=recent_assessments,
            recently_registered_athletes=recent_athletes,
            system_status=AdminSystemStatus(pose_model="available" if pose_model_available else "unavailable"),
        )
    except (OSError, ValueError, SQLAlchemyError) as exc:
        raise HTTPException(status_code=500, detail="Admin overview is unavailable.") from exc


@router.get("/athletes", response_model=AdminAthletePage)
def admin_athletes(
    db: Session = Depends(get_db_session),
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
    search: Annotated[str | None, Query(max_length=200)] = None,
    sport: Annotated[str | None, Query(max_length=120)] = None,
    profile_status: Annotated[Literal["complete", "incomplete"] | None, Query()] = None,
) -> AdminAthletePage:
    try:
        items, total = list_athletes(
            db, page=page, page_size=page_size, search=search, sport=sport,
            profile_status=profile_status,
        )
        return AdminAthletePage(items=items, page=page, page_size=page_size, total=total)
    except SQLAlchemyError as exc:
        raise HTTPException(status_code=500, detail="Athlete directory is unavailable.") from exc


@router.get("/athletes/{athlete_id}", response_model=AdminAthleteDetail)
def admin_athlete_detail(
    athlete_id: str,
    db: Session = Depends(get_db_session),
) -> AdminAthleteDetail:
    try:
        result = get_athlete(db, athlete_id)
    except SQLAlchemyError as exc:
        raise HTTPException(status_code=500, detail="Athlete profile is unavailable.") from exc
    if result is None:
        raise HTTPException(status_code=404, detail="Athlete not found.")
    athlete, profile = result
    profile_data = AthleteProfileResponse.model_validate(profile).model_dump(mode="json") if profile else None
    return AdminAthleteDetail(athlete=athlete, profile=profile_data)


@router.get("/assessments", response_model=AdminAssessmentPage)
def admin_assessments(
    db: Session = Depends(get_db_session),
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 25,
    exercise_type: Annotated[str | None, Query(max_length=64)] = None,
    search: Annotated[str | None, Query(max_length=200)] = None,
    athlete_id: Annotated[str | None, Query(max_length=64)] = None,
    sort: Annotated[Literal["newest", "oldest"], Query()] = "newest",
) -> AdminAssessmentPage:
    try:
        items, total = list_assessments(
            db, page=page, page_size=page_size, exercise_type=exercise_type,
            search=search, athlete_id=athlete_id, sort=sort,
        )
        return AdminAssessmentPage(items=items, page=page, page_size=page_size, total=total)
    except SQLAlchemyError as exc:
        raise HTTPException(status_code=500, detail="Assessment directory is unavailable.") from exc


@router.get("/assessments/{assessment_id}")
def admin_assessment_detail(
    assessment_id: str,
    db: Session = Depends(get_db_session),
) -> dict:
    try:
        record = get_assessment_detail(db, assessment_id)
    except SQLAlchemyError as exc:
        raise HTTPException(status_code=500, detail="Assessment details are unavailable.") from exc
    if record is None:
        raise HTTPException(status_code=404, detail="Assessment record not found.")
    return record

