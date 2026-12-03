"""Store each trip destination's geocoded center and map area."""

import sqlalchemy as sa
from alembic import op

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None

COLUMNS = (
    "destination_latitude",
    "destination_longitude",
    "destination_south",
    "destination_west",
    "destination_north",
    "destination_east",
)


def upgrade() -> None:
    for column in COLUMNS:
        op.add_column("trips", sa.Column(column, sa.Double(), nullable=True))
    op.create_check_constraint(
        "ck_trips_destination_location",
        "trips",
        "(destination_latitude IS NULL AND destination_longitude IS NULL AND "
        "destination_south IS NULL AND destination_west IS NULL AND "
        "destination_north IS NULL AND destination_east IS NULL) OR "
        "(destination_south <= destination_latitude AND destination_latitude <= "
        "destination_north AND destination_south >= -90 AND destination_north <= 90 AND "
        "destination_longitude BETWEEN -180 AND 180 AND "
        "destination_west BETWEEN -180 AND 180 AND destination_east BETWEEN -180 AND 180)",
    )


def downgrade() -> None:
    op.drop_constraint("ck_trips_destination_location", "trips", type_="check")
    for column in reversed(COLUMNS):
        op.drop_column("trips", column)
