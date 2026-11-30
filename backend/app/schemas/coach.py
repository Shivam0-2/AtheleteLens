"""Request and response contracts for the AthleteLens AI Coach."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class CoachRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CreateConversationRequest(CoachRequest):
    assessment_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")


class SendCoachMessageRequest(CoachRequest):
    content: str = Field(min_length=1, max_length=4000)

    @field_validator("content")
    @classmethod
    def trim_content(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("Message content cannot be blank.")
        return value


class CoachMessageResponse(BaseModel):
    message_id: str
    role: Literal["user", "assistant"]
    content: str
    created_at: datetime


class CoachConversationSummary(BaseModel):
    conversation_id: str
    title: str
    assessment_id: str | None
    created_at: datetime
    updated_at: datetime
    message_count: int


class CoachConversationDetail(CoachConversationSummary):
    messages: list[CoachMessageResponse]


class SendCoachMessageResponse(BaseModel):
    user_message: CoachMessageResponse
    assistant_message: CoachMessageResponse

