"""Database-backed, read-only queries for the administrator workspace."""

from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.models import AssessmentORM, AthleteProfileORM, UserORM
from app.schemas.admin import AdminAssessmentItem, AdminAthleteItem
from app.services.athlete_profile import profile_completion


def _profile_status(profile: AthleteProfileORM | None, email: str) -> tuple[str, float]:
    completion = profile_completion(profile, email)
    return ("complete" if completion["is_complete"] else "incomplete", completion["completion_percentage"])


def _athlete_item(
    user: UserORM,
    profile: AthleteProfileORM | None,
    assessment_count: int,
) -> AdminAthleteItem:
    status, percentage = _profile_status(profile, user.email)
    return AdminAthleteItem(
        athlete_id=str(user.id), email=user.email,
        full_name=profile.full_name if profile else None,
        registered_at=user.created_at, is_active=user.is_active,
        profile_completion_status=status, profile_completion_percentage=percentage,
        primary_sport=profile.primary_sport if profile else None,
        assessment_count=assessment_count,
    )


def _profile_filter(status: str):
    complete = and_(
        AthleteProfileORM.full_name.is_not(None),
        func.trim(AthleteProfileORM.full_name) != "",
        func.lower(func.trim(AthleteProfileORM.full_name)) != func.lower(UserORM.email),
    )
    return complete if status == "complete" else or_(
        AthleteProfileORM.full_name.is_(None),
        func.trim(AthleteProfileORM.full_name) == "",
        func.lower(func.trim(AthleteProfileORM.full_name)) == func.lower(UserORM.email),
    )


def list_athletes(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 25,
    search: str | None = None,
    sport: str | None = None,
    profile_status: str | None = None,
) -> tuple[list[AdminAthleteItem], int]:
    assessment_counts = (
        select(AssessmentORM.user_id.label("user_id"), func.count(AssessmentORM.assessment_id).label("assessment_count"))
        .where(AssessmentORM.user_id.is_not(None))
        .group_by(AssessmentORM.user_id)
        .subquery()
    )
    conditions = [UserORM.role == "athlete"]
    if search:
        pattern = f"%{search.strip()}%"
        conditions.append(or_(UserORM.email.ilike(pattern), AthleteProfileORM.full_name.ilike(pattern)))
    if sport:
        conditions.append(func.lower(AthleteProfileORM.primary_sport) == sport.strip().casefold())
    if profile_status:
        conditions.append(_profile_filter(profile_status))

    count_statement = (
        select(func.count(UserORM.id)).select_from(UserORM)
        .outerjoin(AthleteProfileORM, AthleteProfileORM.user_id == UserORM.id)
        .where(*conditions)
    )
    total = int(db.scalar(count_statement) or 0)
    statement = (
        select(UserORM, AthleteProfileORM, func.coalesce(assessment_counts.c.assessment_count, 0))
        .outerjoin(AthleteProfileORM, AthleteProfileORM.user_id == UserORM.id)
        .outerjoin(assessment_counts, assessment_counts.c.user_id == UserORM.id)
        .where(*conditions)
        .order_by(UserORM.created_at.desc(), UserORM.id)
        .offset((page - 1) * page_size).limit(page_size)
    )
    rows = db.execute(statement).all()
    return [_athlete_item(user, profile, int(count)) for user, profile, count in rows], total


def get_athlete(db: Session, athlete_id: str) -> tuple[AdminAthleteItem, AthleteProfileORM | None] | None:
    try:
        identifier = uuid.UUID(athlete_id)
    except (ValueError, TypeError, AttributeError):
        return None
    row = db.execute(
        select(UserORM, AthleteProfileORM)
        .outerjoin(AthleteProfileORM, AthleteProfileORM.user_id == UserORM.id)
        .where(UserORM.id == identifier, UserORM.role == "athlete")
    ).first()
    if row is None:
        return None
    user, profile = row
    count = db.scalar(select(func.count(AssessmentORM.assessment_id)).where(AssessmentORM.user_id == user.id)) or 0
    return _athlete_item(user, profile, int(count)), profile


def _assessment_item(row: AssessmentORM, user: UserORM | None, profile: AthleteProfileORM | None) -> AdminAssessmentItem:
    payload = row.response_json if isinstance(row.response_json, dict) else {}
    accepted = payload.get("detected_repetitions", payload.get("accepted_attempt_count"))
    rejected = payload.get("rejected_events", payload.get("rejected_attempts"))
    summary = payload.get("measurement_summary")
    calibration = summary.get("calibration") if isinstance(summary, dict) else None
    warnings = payload.get("warnings")
    return AdminAssessmentItem(
        assessment_id=row.assessment_id.hex,
        athlete_id=str(row.user_id) if row.user_id else None,
        athlete_email=user.email if user else (row.athlete_id if "@" in row.athlete_id else None),
        athlete_name=profile.full_name if profile else None,
        exercise_type=row.exercise_type, submitted_at=row.submitted_at,
        processing_status=payload.get("processing_status") if isinstance(payload.get("processing_status"), str) else None,
        accepted_count=accepted if isinstance(accepted, int) and not isinstance(accepted, bool) else (len(accepted) if isinstance(accepted, list) else None),
        rejected_count=len(rejected) if isinstance(rejected, list) else None,
        pose_detection_percentage=payload.get("pose_detection_percentage") if isinstance(payload.get("pose_detection_percentage"), (int, float)) else None,
        measurement_coverage_percentage=payload.get("measurement_coverage_percentage") if isinstance(payload.get("measurement_coverage_percentage"), (int, float)) else None,
        warnings=warnings if isinstance(warnings, list) and all(isinstance(item, str) for item in warnings) else [],
        calibration=calibration if isinstance(calibration, dict) else None,
        annotated_video_url=row.annotated_video_url,
    )


def list_assessments(
    db: Session,
    *,
    page: int = 1,
    page_size: int = 25,
    exercise_type: str | None = None,
    search: str | None = None,
    athlete_id: str | None = None,
    sort: str = "newest",
) -> tuple[list[AdminAssessmentItem], int]:
    conditions = []
    if exercise_type:
        conditions.append(AssessmentORM.exercise_type == exercise_type)
    if athlete_id:
        try:
            conditions.append(AssessmentORM.user_id == uuid.UUID(athlete_id))
        except (ValueError, TypeError, AttributeError):
            return [], 0
    if search:
        pattern = f"%{search.strip()}%"
        conditions.append(or_(
            AssessmentORM.athlete_id.ilike(pattern),
            UserORM.email.ilike(pattern),
            AthleteProfileORM.full_name.ilike(pattern),
        ))
    total = int(db.scalar(
        select(func.count(AssessmentORM.assessment_id))
        .select_from(AssessmentORM)
        .outerjoin(UserORM, UserORM.id == AssessmentORM.user_id)
        .outerjoin(AthleteProfileORM, AthleteProfileORM.user_id == UserORM.id)
        .where(*conditions)
    ) or 0)
    direction = AssessmentORM.submitted_at.asc() if sort == "oldest" else AssessmentORM.submitted_at.desc()
    statement = (
        select(AssessmentORM, UserORM, AthleteProfileORM)
        .outerjoin(UserORM, UserORM.id == AssessmentORM.user_id)
        .outerjoin(AthleteProfileORM, AthleteProfileORM.user_id == UserORM.id)
        .where(*conditions)
        .order_by(direction, AssessmentORM.assessment_id.desc())
        .offset((page - 1) * page_size).limit(page_size)
    )
    rows = db.execute(statement).all()
    return [_assessment_item(record, user, profile) for record, user, profile in rows], total


def get_assessment_detail(db: Session, assessment_id: str) -> dict[str, Any] | None:
    try:
        identifier = uuid.UUID(hex=assessment_id)
    except (ValueError, TypeError, AttributeError):
        return None
    row = db.execute(
        select(AssessmentORM, UserORM, AthleteProfileORM)
        .outerjoin(UserORM, UserORM.id == AssessmentORM.user_id)
        .outerjoin(AthleteProfileORM, AthleteProfileORM.user_id == UserORM.id)
        .where(AssessmentORM.assessment_id == identifier)
    ).first()
    if row is None:
        return None
    record, user, profile = row
    return {
        "assessment_id": record.assessment_id.hex,
        "athlete_id": str(record.user_id) if record.user_id else None,
        "athlete_email": user.email if user else (record.athlete_id if "@" in record.athlete_id else None),
        "athlete_name": profile.full_name if profile else None,
        "exercise_type": record.exercise_type,
        "submitted_at": record.submitted_at,
        "response": record.response_json,
        "configuration": record.configuration_json,
        "algorithm_version": record.algorithm_version,
        "annotated_video_id": record.annotated_video_id,
        "annotated_video_url": record.annotated_video_url,
    }

