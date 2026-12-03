from datetime import date

from sqlalchemy import BigInteger, CheckConstraint, Double, ForeignKey, Identity, Text
from sqlalchemy.orm import Mapped, mapped_column

from backend.app.models.base import Base

LOCATION_FIELDS = ("latitude", "longitude", "south", "west", "north", "east")


class Trip(Base):
    __tablename__ = "trips"

    trip_id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    destination: Mapped[str] = mapped_column(Text)
    start_date: Mapped[date]
    end_date: Mapped[date]
    timezone: Mapped[str] = mapped_column(Text, server_default="UTC")
    organizer_id: Mapped[int] = mapped_column(
        BigInteger, ForeignKey("users.user_id", ondelete="CASCADE")
    )
    # Geocoded destination: center and map area, or all null when unknown.
    destination_latitude: Mapped[float | None] = mapped_column(Double)
    destination_longitude: Mapped[float | None] = mapped_column(Double)
    destination_south: Mapped[float | None] = mapped_column(Double)
    destination_west: Mapped[float | None] = mapped_column(Double)
    destination_north: Mapped[float | None] = mapped_column(Double)
    destination_east: Mapped[float | None] = mapped_column(Double)

    __table_args__ = (
        CheckConstraint("LENGTH(TRIM(name)) > 0", name="ck_trips_name_not_blank"),
        CheckConstraint("LENGTH(TRIM(destination)) > 0", name="ck_trips_destination_not_blank"),
        CheckConstraint("start_date <= end_date", name="ck_trips_dates"),
        CheckConstraint(
            "(destination_latitude IS NULL AND destination_longitude IS NULL AND "
            "destination_south IS NULL AND destination_west IS NULL AND "
            "destination_north IS NULL AND destination_east IS NULL) OR "
            "(destination_south <= destination_latitude AND destination_latitude <= "
            "destination_north AND destination_south >= -90 AND destination_north <= 90 AND "
            "destination_longitude BETWEEN -180 AND 180 AND "
            "destination_west BETWEEN -180 AND 180 AND destination_east BETWEEN -180 AND 180)",
            name="ck_trips_destination_location",
        ),
    )

    def set_destination_location(self, place) -> None:
        """Store a geocoded place, or clear the location when place is None."""
        for field in LOCATION_FIELDS:
            setattr(self, f"destination_{field}", getattr(place, field) if place else None)

    @property
    def destination_location(self) -> dict[str, float] | None:
        if self.destination_latitude is None:
            return None
        return {field: getattr(self, f"destination_{field}") for field in LOCATION_FIELDS}
