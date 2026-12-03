"""Look up the map position of trips that do not have one yet. Safe to rerun.

Usage (Docker development setup):
    docker exec group-travel-planner-backend-1 python backend/scripts/geocode_trips.py

Requests are spaced one second apart, as Nominatim's usage policy requires.
Trips whose destination cannot be found keep no location and are retried on
the next run. Pass --all to look up every trip again.
"""

import argparse
import sys
from pathlib import Path

from sqlalchemy import select

sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from backend.app.core.config import get_settings  # noqa: E402
from backend.app.core.database import SessionLocal  # noqa: E402
from backend.app.core.Geocoder import NominatimGeocoder, locate  # noqa: E402
from backend.app.models.trip import Trip  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--all", action="store_true", help="Also refresh trips with a location.")
    args = parser.parse_args()
    settings = get_settings()
    geocoder = NominatimGeocoder(
        str(settings.nominatim_url),
        settings.geocoding_user_agent,
        settings.geocoding_timeout_seconds,
    )
    with SessionLocal() as session:
        query = select(Trip.trip_id, Trip.destination).order_by(Trip.trip_id)
        if not args.all:
            query = query.where(Trip.destination_latitude.is_(None))
        pending = session.execute(query).all()
    found = 0
    for trip_id, destination in pending:
        place = locate(geocoder, destination)
        with SessionLocal() as session, session.begin():
            trip = session.get(Trip, trip_id, with_for_update=True)
            # Skip trips deleted or renamed while this script was running.
            if trip is None or trip.destination != destination:
                continue
            trip.set_destination_location(place)
        found += place is not None
        print(f"Trip {trip_id}: {'located' if place else 'not found'}")
    print(f"Located {found} of {len(pending)} trips.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
