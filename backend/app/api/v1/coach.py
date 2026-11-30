"""Authenticated AthleteLens AI Coach conversation endpoints."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.auth import require_role
from app.core.config import Settings, get_settings
from app.db.session import get_db_session
from app.models import AssessmentORM, CoachConversationORM, CoachMessageORM, UserORM
from app.schemas.coach import (
    CoachConversationDetail,
    CoachConversationSummary,
    CreateConversationRequest,
    SendCoachMessageRequest,
    SendCoachMessageResponse,
)
from app.services.ai_provider import (
    AIProvider,
    AIProviderError,
    AIProviderRateLimitError,
    AIProviderTimeoutError,
)
from app.services.coach_service import (
    build_athlete_context,
    coach_system_prompt,
    owned_conversation,
    parse_identifier,
    serialize_detail,
    serialize_message,
    serialize_summary,
)
from app.services.groq_provider import get_ai_provider

router = APIRouter(prefix="/coach", tags=["ai-coach"])


@router.post("/conversations", response_model=CoachConversationDetail, status_code=status.HTTP_201_CREATED)
def start_conversation(
    payload: CreateConversationRequest,
    user: UserORM = Depends(require_role("athlete")),
    db: Session = Depends(get_db_session),
) -> CoachConversationDetail:
    assessment_uuid = parse_identifier(payload.assessment_id) if payload.assessment_id else None
    if payload.assessment_id and assessment_uuid is None:
        raise HTTPException(status_code=422, detail="Assessment ID is invalid.")
    if assessment_uuid is not None:
        owned_assessment = db.scalar(select(AssessmentORM).where(
            AssessmentORM.assessment_id == assessment_uuid,
            AssessmentORM.user_id == user.id,
        ))
        if owned_assessment is None:
            raise HTTPException(status_code=404, detail="Assessment record not found.")
        title = f"{owned_assessment.exercise_type.replace('_', ' ').title()} discussion"
    else:
        title = "New conversation"
    conversation = CoachConversationORM(
        user_id=user.id,
        assessment_id=assessment_uuid,
        title=title,
    )
    db.add(conversation)
    db.commit()
    db.refresh(conversation)
    return serialize_detail(db, conversation)


@router.get("/conversations", response_model=list[CoachConversationSummary])
def list_conversations(
    user: UserORM = Depends(require_role("athlete")),
    db: Session = Depends(get_db_session),
) -> list[CoachConversationSummary]:
    conversations = db.scalars(select(CoachConversationORM).where(
        CoachConversationORM.user_id == user.id,
    ).order_by(CoachConversationORM.updated_at.desc()).limit(100)).all()
    return [serialize_summary(db, conversation) for conversation in conversations]


@router.get("/conversations/{conversation_id}", response_model=CoachConversationDetail)
def get_conversation(
    conversation_id: str,
    user: UserORM = Depends(require_role("athlete")),
    db: Session = Depends(get_db_session),
) -> CoachConversationDetail:
    conversation = owned_conversation(db, conversation_id, user.id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")
    return serialize_detail(db, conversation)


@router.post("/conversations/{conversation_id}/messages", response_model=SendCoachMessageResponse)
def send_message(
    conversation_id: str,
    payload: SendCoachMessageRequest,
    user: UserORM = Depends(require_role("athlete")),
    db: Session = Depends(get_db_session),
    settings: Settings = Depends(get_settings),
    provider: AIProvider | None = Depends(get_ai_provider),
) -> SendCoachMessageResponse:
    if len(payload.content) > settings.coach_max_message_length:
        raise HTTPException(status_code=422, detail=f"Message must be {settings.coach_max_message_length} characters or fewer.")
    if provider is None:
        raise HTTPException(status_code=503, detail="AI Coach is not configured. Set GROQ_API_KEY in the backend environment.")
    conversation = owned_conversation(db, conversation_id, user.id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="Conversation not found.")

    # The conversation owner is checked before profile or assessment context is read.
    context = build_athlete_context(db, user.id, conversation, settings)
    previous_messages = db.scalars(select(CoachMessageORM).where(
        CoachMessageORM.conversation_id == conversation.conversation_id,
    ).order_by(CoachMessageORM.created_at.desc(), CoachMessageORM.message_id.desc())
        .limit(settings.coach_provider_history_messages)).all()
    provider_messages = [
        {"role": message.role, "content": message.content}
        for message in reversed(previous_messages)
    ]
    provider_messages.append({"role": "user", "content": payload.content})
    try:
        reply = provider.generate(
            system_prompt=coach_system_prompt(context),
            messages=provider_messages,
        )
    except AIProviderRateLimitError as exc:
        raise HTTPException(status_code=429, detail="AI Coach is busy. Please wait briefly and try again.") from exc
    except AIProviderTimeoutError as exc:
        raise HTTPException(status_code=504, detail="AI Coach took too long to respond. Please try again.") from exc
    except AIProviderError as exc:
        raise HTTPException(status_code=502, detail="AI Coach is temporarily unavailable. Please try again later.") from exc
    except Exception:
        # Keep unexpected provider adapter failures sanitized at this API boundary.
        raise HTTPException(status_code=502, detail="AI Coach is temporarily unavailable. Please try again later.") from None

    user_message = CoachMessageORM(
        conversation_id=conversation.conversation_id,
        role="user",
        content=payload.content,
    )
    if conversation.title == "New conversation":
        title = " ".join(payload.content.split())
        conversation.title = title if len(title) <= 117 else title[:114].rstrip() + "…"
    assistant_message = CoachMessageORM(
        conversation_id=conversation.conversation_id,
        role="assistant",
        content=reply,
    )
    conversation.updated_at = datetime.now(UTC)
    db.add_all([user_message, assistant_message])
    db.commit()
    db.refresh(user_message)
    db.refresh(assistant_message)
    return SendCoachMessageResponse(
        user_message=serialize_message(user_message),
        assistant_message=serialize_message(assistant_message),
    )

