"""Keep one current OTP challenge per normalized email and purpose.

Revision ID: 20261129_01
Revises: 20261128_01
"""

from __future__ import annotations

from alembic import op


revision = "20261129_01"
down_revision = "20261128_01"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("otp_challenges") as batch_op:
        batch_op.create_unique_constraint(
            "uq_otp_challenges_email_purpose", ["email", "purpose"],
        )


def downgrade() -> None:
    with op.batch_alter_table("otp_challenges") as batch_op:
        batch_op.drop_constraint("uq_otp_challenges_email_purpose", type_="unique")
