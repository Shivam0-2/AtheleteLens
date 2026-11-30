"""Version 1 routes for preliminary AthleteLens assessments."""

from __future__ import annotations

import logging
import tempfile
from collections.abc import Callable
from pathlib import Path
from typing import Annotated, Any
import re

from athletelens_ai.assessments.broad_jump import BroadJumpAssessment, BroadJumpConfig
from athletelens_ai.assessments.calibration import GroundReferenceCalibration
from athletelens_ai.assessments.curl_up import CurlUpAssessment, CurlUpConfig
from athletelens_ai.assessments.vertical_jump import VerticalJumpAssessment, VerticalJumpConfig
from athletelens_ai.video import VideoMetadata as EngineVideoMetadata
from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel, ValidationError
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings
from app.schemas.assessment import ExerciseAssessmentResponse, PushUpAssessmentResponse
from app.schemas.assessment_requests import (
    BroadJumpRequestConfig,
    CurlUpRequestConfig,
    PushUpRequestConfig,
    VerticalJumpRequestConfig,
)
from app.services.errors import (
    AssessmentProcessingError,
    InvalidVideoError,
    MissingPoseModelError,
)
from app.services.protocol_assessment import assess_protocol_video
from app.services.pushup_assessment import assess_pushup_video
from app.services.assessment_store import get_assessment, list_assessments, save_assessment
from app.db.session import database_url_for
from app.core.auth import get_current_user, require_role
from app.models import UserORM
from app.api.v1.auth import router as auth_router
from app.api.v1.athlete_profile import router as athlete_profile_router
from app.api.v1.admin import router as admin_router
from app.api.v1.coach import router as coach_router

router = APIRouter()
router.include_router(auth_router)
router.include_router(athlete_profile_router)
router.include_router(admin_router)
router.include_router(coach_router)
logger = logging.getLogger(__name__)
ANNOTATED_VIDEO_ID_PATTERN = re.compile(r"^[a-f0-9]{32}$")
SUPPORTED_VIDEO_SUFFIXES = {".avi", ".m4v", ".mkv", ".mov", ".mp4", ".webm"}
UPLOAD_CHUNK_SIZE = 1024 * 1024
UploadProcessor = Callable[[Path, Path, str], Any]


def _request_config(
    config_json: str | None,
    schema: type[BaseModel],
    *,
    required: bool = False,
    video: UploadFile | None = None,
) -> BaseModel:
    try:
        if config_json is None:
            if required:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                    detail="Assessment configuration is required for this exercise.",
                )
            return schema()
        return schema.model_validate_json(config_json)
    except HTTPException:
        if video is not None:
            video.file.close()
        raise
    except ValidationError as exc:
        if video is not None:
            video.file.close()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=exc.errors(include_url=False),
        ) from exc


def _handle_video_upload(video: UploadFile, processor: UploadProcessor) -> Any:
    """Validate, stage, process, and always remove one multipart video upload."""
    filename = (video.filename or "").replace("\\", "/").rsplit("/", 1)[-1]
    suffix = Path(filename).suffix.lower()
    if suffix not in SUPPORTED_VIDEO_SUFFIXES:
        video.file.close()
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Unsupported video format. Use MP4, MOV, AVI, MKV, M4V, or WebM.",
        )

    try:
        settings = get_settings()
    except ValueError as exc:
        video.file.close()
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(exc)) from exc

    if not settings.pose_model_path.is_file():
        video.file.close()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Pose Landmarker model is unavailable on the server.",
        )

    temporary_path: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="wb", suffix=suffix, prefix="athletelens-upload-", delete=False
        ) as temporary_file:
            temporary_path = Path(temporary_file.name)
            total_bytes = 0
            while chunk := video.file.read(UPLOAD_CHUNK_SIZE):
                total_bytes += len(chunk)
                if total_bytes > settings.max_upload_size_bytes:
                    raise HTTPException(
                        status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                        detail=("Video exceeds the configured upload limit of "
                                f"{settings.max_upload_size_bytes} bytes."),
                    )
                temporary_file.write(chunk)
        if total_bytes == 0:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail="Uploaded video is empty.",
            )
        return processor(temporary_path, settings.pose_model_path, filename)
    except HTTPException:
        raise
    except MissingPoseModelError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Pose Landmarker model is unavailable on the server.",
        ) from exc
    except InvalidVideoError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT, detail=str(exc)
        ) from exc
    except AssessmentProcessingError as exc:
        logger.exception("Assessment processing failed for uploaded video")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Video assessment could not be completed.",
        ) from exc
    except OSError as exc:
        logger.exception("Assessment upload could not be stored or read")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Uploaded video could not be processed.",
        ) from exc
    finally:
        video.file.close()
        if temporary_path is not None:
            try:
                temporary_path.unlink(missing_ok=True)
            except OSError:
                logger.warning("Could not remove temporary upload %s", temporary_path)


def _save_completed_assessment(
    result: Any,
    user: UserORM,
    configuration: dict[str, Any],
    response: Response | None,
) -> Any:
    """Persist a response under the authenticated account without changing its body."""
    identity = str(user.id)
    try:
        record = save_assessment(
            database_url_for(get_settings()),
            identity,
            result,
            configuration,
            user_id=user.id,
        )
    except (OSError, ValueError, SQLAlchemyError) as exc:
        logger.exception("Completed assessment could not be persisted")
        raise HTTPException(status_code=500, detail="Assessment completed but could not be saved to history.") from exc
    if response is not None:
        response.headers["X-Assessment-ID"] = record.assessment_id
    return result


@router.get(
    "/assessments/annotated-videos/{video_id}",
    tags=["assessments"],
    summary="Retrieve a generated annotated assessment video",
)
def get_annotated_video(video_id: str) -> FileResponse:
    """Serve only generated UUID-named MP4s from the configured output folder."""
    if not ANNOTATED_VIDEO_ID_PATTERN.fullmatch(video_id):
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Annotated video not found")
    try:
        root = get_settings().annotated_video_dir.expanduser().resolve()
    except (OSError, ValueError) as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Annotated video not found") from exc
    candidate = (root / f"{video_id}.mp4").resolve()
    if candidate.parent != root or not candidate.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Annotated video not found")
    return FileResponse(
        candidate,
        media_type="video/mp4",
        filename=f"athletelens-{video_id}.mp4",
        content_disposition_type="inline",
        headers={"Cache-Control": "private, max-age=0"},
    )


@router.get("/health", tags=["health"])
async def versioned_health_check() -> dict[str, str]:
    """Report that the version 1 API router is responding."""
    return {"status": "healthy", "api_version": "v1"}


@router.post(
    "/assessments/pushups",
    response_model=PushUpAssessmentResponse,
    status_code=status.HTTP_200_OK,
    tags=["assessments"],
    summary="Run a preliminary push-up assessment on an uploaded video",
)
def create_pushup_assessment(
    video: UploadFile = File(..., description="Video file to assess"),
    config_json: Annotated[str | None, Form(description="Optional JSON push-up detector configuration.")] = None,
    user: UserORM = Depends(require_role("athlete")),
    response: Response = None,
) -> PushUpAssessmentResponse:
    options = _request_config(config_json, PushUpRequestConfig, video=video)
    assert isinstance(options, PushUpRequestConfig)
    if config_json is None:
        processor = lambda path, model, filename: assess_pushup_video(path, model, filename)
    else:
        from athletelens_ai.assessments.push_up import DetectorConfig

        detector_config = DetectorConfig(**options.model_dump())
        processor = lambda path, model, filename: assess_pushup_video(
            path, model, filename, detector_config=detector_config,
        )
    result = _handle_video_upload(video, processor)
    return _save_completed_assessment(result, user, options.model_dump(), response)


@router.post(
    "/assessments/curlups",
    response_model=ExerciseAssessmentResponse,
    status_code=status.HTTP_200_OK,
    tags=["assessments"],
    summary="Run an experimental curl-up assessment",
)
def create_curlup_assessment(
    video: Annotated[UploadFile, File(description="Video file to assess")],
    config_json: Annotated[str, Form(
        description="JSON options; extended_angle_deg and flexed_angle_deg are required because the repository has no standardized curl-up thresholds.",
    )],
    user: UserORM = Depends(require_role("athlete")),
    response: Response = None,
) -> ExerciseAssessmentResponse:
    options = _request_config(config_json, CurlUpRequestConfig, required=True, video=video)
    assert isinstance(options, CurlUpRequestConfig)

    def factory(metadata: EngineVideoMetadata) -> CurlUpAssessment:
        config = CurlUpConfig(
            image_aspect_ratio=metadata.width / metadata.height,
            **options.model_dump(),
        )
        return CurlUpAssessment(config)

    result = _handle_video_upload(
        video,
        lambda path, model, filename: assess_protocol_video(path, model, filename, factory),
    )
    return _save_completed_assessment(result, user, options.model_dump(), response)


@router.post(
    "/assessments/vertical-jumps",
    response_model=ExerciseAssessmentResponse,
    status_code=status.HTTP_200_OK,
    tags=["assessments"],
    summary="Run an experimental standing vertical-jump assessment",
)
def create_vertical_jump_assessment(
    video: UploadFile = File(..., description="Video file to assess"),
    config_json: Annotated[str | None, Form(description="Optional JSON vertical-jump detector configuration.")] = None,
    user: UserORM = Depends(require_role("athlete")),
    response: Response = None,
) -> ExerciseAssessmentResponse:
    options = _request_config(config_json, VerticalJumpRequestConfig, video=video)
    assert isinstance(options, VerticalJumpRequestConfig)
    config = VerticalJumpConfig(**options.model_dump())
    factory = lambda _metadata: VerticalJumpAssessment(config)
    result = _handle_video_upload(
        video,
        lambda path, model, filename: assess_protocol_video(path, model, filename, factory),
    )
    return _save_completed_assessment(result, user, options.model_dump(), response)


@router.post(
    "/assessments/broad-jumps",
    response_model=ExerciseAssessmentResponse,
    status_code=status.HTTP_200_OK,
    tags=["assessments"],
    summary="Run an experimental standing broad-jump assessment",
)
def create_broad_jump_assessment(
    video: UploadFile = File(..., description="Video file to assess"),
    config_json: Annotated[str | None, Form(
        description="Optional JSON broad-jump configuration, including a ground-reference endpoint pair and its known length in meters.",
    )] = None,
    user: UserORM = Depends(require_role("athlete")),
    response: Response = None,
) -> ExerciseAssessmentResponse:
    options = _request_config(config_json, BroadJumpRequestConfig, video=video)
    assert isinstance(options, BroadJumpRequestConfig)
    values = options.model_dump()
    reference = None
    if options.reference_length_m is not None:
        reference = GroundReferenceCalibration(
            endpoint_a_px=(options.reference_endpoint_a_x_px, options.reference_endpoint_a_y_px),
            endpoint_b_px=(options.reference_endpoint_b_x_px, options.reference_endpoint_b_y_px),
            known_length_m=options.reference_length_m,
        )
    detector_values = {
        key: value for key, value in values.items()
        if not key.startswith("reference_endpoint_") and key != "reference_length_m"
    }
    config = BroadJumpConfig(**detector_values, ground_reference=reference)
    factory = lambda _metadata: BroadJumpAssessment(config)
    result = _handle_video_upload(
        video,
        lambda path, model, filename: assess_protocol_video(path, model, filename, factory),
    )
    return _save_completed_assessment(result, user, options.model_dump(), response)


@router.get("/assessments/history", tags=["assessments"], summary="Retrieve the authenticated athlete's assessment history")
def assessment_history(
    user: UserORM = Depends(require_role("athlete")),
) -> list[dict[str, Any]]:
    """Return only records linked to the authenticated account."""
    try:
        return [item.model_dump(mode="json") for item in list_assessments(
            database_url_for(get_settings()), user_id=user.id,
        )]
    except (OSError, ValueError, SQLAlchemyError) as exc:
        raise HTTPException(status_code=500, detail="Assessment history is unavailable.") from exc


@router.get("/assessments/history/admin", tags=["assessments"], summary="List persisted assessment records for admin diagnostics")
def admin_assessment_history(
    _user: UserORM = Depends(require_role("admin")),
) -> list[dict[str, Any]]:
    """Admin diagnostics include current records and unlinked legacy records."""
    try:
        return [item.model_dump(mode="json") for item in list_assessments(database_url_for(get_settings()))]
    except (OSError, ValueError, SQLAlchemyError) as exc:
        raise HTTPException(status_code=500, detail="Assessment history is unavailable.") from exc


@router.get("/assessments/history/{assessment_id}", tags=["assessments"], summary="Retrieve an individual assessment record")
def assessment_detail(
    assessment_id: str,
    user: UserORM = Depends(get_current_user),
) -> dict[str, Any]:
    if not re.fullmatch(r"[a-f0-9]{32}", assessment_id):
        raise HTTPException(status_code=404, detail="Assessment record not found.")
    try:
        record = get_assessment(
            database_url_for(get_settings()),
            assessment_id,
            user_id=user.id if user.role != "admin" else None,
        )
    except (OSError, ValueError, SQLAlchemyError) as exc:
        raise HTTPException(status_code=500, detail="Assessment history is unavailable.") from exc
    if record is None:
        raise HTTPException(status_code=404, detail="Assessment record not found.")
    return record.model_dump(mode="json")
