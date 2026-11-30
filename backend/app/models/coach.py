"""Persistent AI Coach conversations and messages."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Text, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def _utc_now() -> datetime:
    return datetime.now(UTC)


class CoachConversationORM(Base):
    __tablename__ = "coach_conversations"
    __table_args__ = (
        Index("ix_coach_conversations_user_updated", "user_id", "updated_at"),
    )

    conversation_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True,
    )
    assessment_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("assessments.assessment_id", ondelete="SET NULL"), nullable=True,
    )
    title: Mapped[str] = mapped_column(String(120), nullable=False, default="New conversation")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utc_now, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utc_now, onupdate=_utc_now, server_default=func.now())

    messages: Mapped[list["CoachMessageORM"]] = relationship(
        "CoachMessageORM", back_populates="conversation", cascade="all, delete-orphan",
        passive_deletes=True, order_by="CoachMessageORM.created_at",
    )


class CoachMessageORM(Base):
    __tablename__ = "coach_messages"
    __table_args__ = (
        CheckConstraint("role IN ('user', 'assistant')", name="ck_coach_messages_role"),
        Index("ix_coach_messages_conversation_created", "conversation_id", "created_at"),
    )

    message_id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    conversation_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("coach_conversations.conversation_id", ondelete="CASCADE"), nullable=False,
    )
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=_utc_now, server_default=func.now())

    conversation: Mapped[CoachConversationORM] = relationship("CoachConversationORM", back_populates="messages")
