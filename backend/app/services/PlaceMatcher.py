"""Pin AI-drafted activities to curated attractions, whose positions are checked."""

import math
from dataclasses import dataclass

from sqlalchemy.orm import Session

from backend.app.models.attraction import Attraction
from backend.app.models.trip import Trip
from backend.app.repositories.AttractionRepository import AttractionRepository, compact
from backend.app.schemas.activity import LocatedProposal
from backend.app.schemas.AiChat import AiChatDraftActivity, AiChatDraftContent

MAX_SAVED_PLACES = 40
SAVED_PLACE_SUMMARY = 160
# Padding around the destination's area, in degrees (roughly 20 km).
AREA_PADDING = 0.2


@dataclass(frozen=True)
class MatchedActivity:
    activity: AiChatDraftActivity
    attraction_id: int | None


def _distance_km(a: tuple[float, float], b: tuple[float, float]) -> float:
    lat1, lng1, lat2, lng2 = map(math.radians, (*a, *b))
    h = (
        math.sin((lat2 - lat1) / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin((lng2 - lng1) / 2) ** 2
    )
    return 2 * 6371 * math.asin(math.sqrt(h))


class PlaceMatcher:
    def __init__(self, session: Session):
        self.repository = AttractionRepository(session)

    def saved_places(self, trip: Trip) -> list[dict[str, object]]:
        """Curated attractions around the destination, offered to the AI as reliable places."""
        area = trip.destination_location
        if area is not None:
            rows = self.repository.search(
                bounds=(
                    max(-90.0, area["south"] - AREA_PADDING),
                    min(90.0, area["north"] + AREA_PADDING),
                    max(-180.0, area["west"] - AREA_PADDING),
                    min(180.0, area["east"] + AREA_PADDING),
                ),
                limit=MAX_SAVED_PLACES,
            )
        else:
            city = trip.destination.split(",")[0].strip()
            rows = self.repository.search(q=city, limit=MAX_SAVED_PLACES) if city else []
        return [
            {
                "name": row.name,
                "city": row.city,
                "latitude": round(row.latitude, 5),
                "longitude": round(row.longitude, 5),
                "summary": row.summary[:SAVED_PLACE_SUMMARY],
            }
            for row in rows
        ]

    def _best(self, activity: AiChatDraftActivity, found: list[Attraction]) -> Attraction | None:
        keys = [compact(activity.location), compact(activity.title)]
        candidates = [row for key in keys for row in found if compact(row.name) == key]
        if not candidates:
            return None
        if activity.latitude is None or activity.longitude is None:
            return candidates[0]
        point = (activity.latitude, activity.longitude)
        return min(candidates, key=lambda row: _distance_km(point, (row.latitude, row.longitude)))

    def match(self, draft: AiChatDraftContent) -> list[MatchedActivity]:
        """Use a curated attraction's name, position and introduction when the place is one."""
        found = self.repository.by_names(
            [name for item in draft.proposals for name in (item.location, item.title)]
        )
        matched = []
        for activity in draft.proposals:
            attraction = self._best(activity, found)
            if attraction is None:
                matched.append(MatchedActivity(activity, None))
                continue
            update = {
                "location": attraction.name,
                "latitude": attraction.latitude,
                "longitude": attraction.longitude,
                "place_summary": attraction.summary,
            }
            matched.append(
                MatchedActivity(activity.model_copy(update=update), attraction.attraction_id)
            )
        return matched

    def pin(self, draft: AiChatDraftContent) -> AiChatDraftContent:
        """The draft with curated places filled in, as saved and shown to members."""
        items = [item.activity for item in self.match(draft)]
        return draft.model_copy(update={"proposals": items})

    def located(self, draft: AiChatDraftContent) -> list[LocatedProposal]:
        """Proposals to create when a draft is accepted, linked to curated attractions."""
        return [
            LocatedProposal.model_validate(
                item.activity.model_dump() | {"attraction_id": item.attraction_id}
            )
            for item in self.match(draft)
        ]
