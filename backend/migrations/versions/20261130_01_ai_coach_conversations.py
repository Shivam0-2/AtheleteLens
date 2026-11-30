"""Persist athlete AI Coach conversations and messages.

Revision ID: 20261130_01
Revises: 20261129_01
"""

from __future__ import annotations

from alembic import op
import sqlalchemy as sa


revision = "20261130_01"
down_revision = "20261129_01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "coach_conversations",
        sa.Column("conversation_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("user_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("assessment_id", sa.Uuid(as_uuid=True), nullable=True),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.ForeignKeyConstraint(["assessment_id"], ["assessments.assessment_id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("conversation_id"),
    )
    op.create_index("ix_coach_conversations_user_id", "coach_conversations", ["user_id"])
    op.create_index("ix_coach_conversations_user_updated", "coach_conversations", ["user_id", "updated_at"])
    op.create_table(
        "coach_messages",
        sa.Column("message_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("conversation_id", sa.Uuid(as_uuid=True), nullable=False),
        sa.Column("role", sa.String(length=16), nullable=False),
        sa.Column("content", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint("role IN ('user', 'assistant')", name="ck_coach_messages_role"),
        sa.ForeignKeyConstraint(["conversation_id"], ["coach_conversations.conversation_id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("message_id"),
    )
    op.create_index("ix_coach_messages_conversation_created", "coach_messages", ["conversation_id", "created_at"])


def downgrade() -> None:
    op.drop_index("ix_coach_messages_conversation_created", table_name="coach_messages")
    op.drop_table("coach_messages")
    op.drop_index("ix_coach_conversations_user_updated", table_name="coach_conversations")
    op.drop_index("ix_coach_conversations_user_id", table_name="coach_conversations")
    op.drop_table("coach_conversations")
