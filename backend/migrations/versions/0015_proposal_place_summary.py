"""Store a short introduction of each proposal's place, shown on maps.

Filled from a curated attraction's summary, or from an AI draft's place
introduction. Null for places typed in by hand.
"""

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("proposals", sa.Column("place_summary", sa.Text(), nullable=True))
    op.create_check_constraint(
        "ck_proposals_place_summary",
        "proposals",
        "place_summary IS NULL OR length(trim(place_summary)) BETWEEN 1 AND 1000",
    )


def downgrade() -> None:
    op.drop_constraint("ck_proposals_place_summary", "proposals", type_="check")
    op.drop_column("proposals", "place_summary")
